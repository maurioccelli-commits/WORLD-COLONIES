// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

interface ISaleSeasonRouter {
    function owner() external view returns (address);
    function activeLandSalesSeason() external view returns (uint256);
    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool);
    function isLandSalesWindowOpen(uint256 seasonId) external view returns (bool);
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
    function landPresaleDurationOf(uint256 seasonId) external view returns (uint64);
    function seasonLandNFT(uint256 seasonId) external view returns (address);
    function landPriceOf(uint256 seasonId) external view returns (uint256);
}

interface ISeasonTokenRankingView { function rankingEngine() external view returns (address); }
interface ISeasonRankingRefresh { function refreshAccount(address account) external; }

interface IPrizeVaultRecorder {
    function isSeasonReady(uint256 seasonId) external view returns (bool);
    function recordDeposit(uint256 seasonId, uint256 amount) external;
}

interface IParcelLiquidityAccounting {
    function supportsParcelLiquidityAccounting() external pure returns (bool);
    function recordParcelLiquidity(uint256 amount) external;
}

interface ISeasonalLandNFT {
    function mintTo(address recipient, uint256 landId) external;
    function totalMinted() external view returns (uint256);
    function MAX_LANDS() external view returns (uint256);
    function exists(uint256 landId) external view returns (bool);
    function seasonId() external view returns (uint256);
    function seasonIdentityConfigured() external view returns (bool);
}

/// @notice Primary land sale. Splits every WLD payment atomically: 72.5/12.5/10/5.
contract SeasonalLandSale is Ownable, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    uint256 public constant PRIZE_BPS = 7_250;
    uint256 public constant DEVELOPMENT_BPS = 1_250;
    uint256 public constant LIQUIDITY_BPS = 500;
    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant MAX_SALE_LAND_ID = 16_500;
    uint256 public constant MAX_LAND_BATCH = 100;

    IERC20 public immutable wld;
    ISeasonalLandNFT public immutable landNFT;
    ISaleSeasonRouter public immutable seasonManager;
    address public immutable prizeVault;
    address public immutable developmentTreasury;
    address public immutable creatorTreasury;
    address public liquidityTreasury;
    uint256 public liquidityReserveAccrued;
    uint256 public parcelSalesSinceLiquidityBatch;
    uint256 public constant LIQUIDITY_BATCH_LANDS = 10;
    bool public presaleRemainderFlushed;
    bool public liquidityTreasuryConfigured;
    uint256 public immutable initialLandPrice;

    bool public saleStarted;
    uint256 public nextAvailableLandId = 1;
    /// @notice Exact number of unsold IDs in the 1–16,500 public sale inventory.
    uint256 public saleParcelsRemaining = MAX_SALE_LAND_ID;
    mapping(uint256 => uint256) private _soldLandBitmap;

    error ZeroAddress();
    error InvalidPrice();
    error SaleAlreadyStarted();
    error SaleNotStarted();
    error SoldOut();
    error InvalidLandId();
    error ParcelAlreadySold();
    error InvalidBatchSize();
    error InvalidPrizeSeason();
    error SaleWindowClosed();
    error AdminOwnerMismatch();
    error InvalidLiquidityTreasury();
    error LiquidityTreasuryAlreadyConfigured();
    error LiquidityBatchNotReady();
    error LiquidityBatchAlreadyForwarded();

    event SaleStarted(uint256 indexed landPrice);
    modifier onlySeasonAdmin() {
        _checkOwner();
        if (owner() != seasonManager.owner()) revert AdminOwnerMismatch();
        _;
    }

    event LiquidityTreasuryConfigured(address indexed treasury);
    event LiquidityBatchForwarded(uint256 parcelCount, uint256 wldAmount, address indexed treasury, bool presaleRemainder);

    event LandPurchased(
        address indexed buyer,
        uint256 indexed landId,
        uint256 indexed prizeSeasonId,
        uint256 totalPaid,
        uint256 prizeAmount,
        uint256 developmentAmount,
        uint256 liquidityAmount,
        uint256 creatorAmount
    );

    event LandsPurchased(address indexed buyer, uint256 indexed prizeSeasonId, uint256 quantity, uint256 totalPaid, uint256 firstLandId, uint256 lastLandId);

    constructor(
        address initialOwner,
        address wld_,
        address landNFT_,
        address seasonManager_,
        address prizeVault_,
        address developmentTreasury_,
        address creatorTreasury_,
        uint256 landPrice_
    ) Ownable(initialOwner) {
        if (
            initialOwner == address(0) ||
            wld_ == address(0) ||
            landNFT_ == address(0) ||
            seasonManager_ == address(0) ||
            prizeVault_ == address(0) ||
            developmentTreasury_ == address(0) ||
            creatorTreasury_ == address(0)
        ) revert ZeroAddress();
        if (landPrice_ == 0) revert InvalidPrice();

        wld = IERC20(wld_);
        landNFT = ISeasonalLandNFT(landNFT_);
        seasonManager = ISaleSeasonRouter(seasonManager_);
        if (seasonManager.owner() != initialOwner) revert AdminOwnerMismatch();
        prizeVault = prizeVault_;
        developmentTreasury = developmentTreasury_;
        creatorTreasury = creatorTreasury_;
        liquidityTreasury = address(this);
        initialLandPrice = landPrice_;
    }

    /// @notice Starts the sale once. Price and destinations are immutable.
    function startSale() external onlySeasonAdmin {
        if (saleStarted) revert SaleAlreadyStarted();
        saleStarted = true;
        emit SaleStarted(seasonManager.landPriceOf(landNFT.seasonId()));
    }

    /// @notice Sets the dedicated liquidity manager once; accrued 5% reserves are forwarded atomically.
    function setLiquidityTreasury(address treasury) external onlySeasonAdmin {
        if (liquidityTreasuryConfigured) revert LiquidityTreasuryAlreadyConfigured();
        if (treasury == address(0) || treasury == address(this) || treasury.code.length == 0) revert InvalidLiquidityTreasury();
        liquidityTreasuryConfigured = true;
        liquidityTreasury = treasury;
        emit LiquidityTreasuryConfigured(treasury);
        // Existing partial reserves remain here until a complete 10-parcel batch or presale flush.
        if (parcelSalesSinceLiquidityBatch >= LIQUIDITY_BATCH_LANDS && liquidityReserveAccrued != 0) {
            uint256 accrued = liquidityReserveAccrued;
            uint256 parcelCount = parcelSalesSinceLiquidityBatch;
            liquidityReserveAccrued = 0;
            parcelSalesSinceLiquidityBatch %= LIQUIDITY_BATCH_LANDS;
            wld.safeTransfer(treasury, accrued);
            _recordParcelLiquidity(accrued);
            emit LiquidityBatchForwarded(parcelCount, accrued, treasury, false);
        }
    }

    /// @notice Forwards the partial parcel-liquidity remainder after the configured presale closes (or after season end).
    /// @dev Anyone may trigger it; funds and destination are fixed by the sale contract.
    function flushLiquidityReserve() external nonReentrant {
        uint256 seasonId = landNFT.seasonId();
        (, uint64 startTime, uint64 endTime) = seasonManager.seasons(seasonId);
        bool firstFlush = !presaleRemainderFlushed;
        // The first remainder flush closes the presale at season start, not when presale opens.
        if (firstFlush && block.timestamp < startTime) revert LiquidityBatchNotReady();
        if (!firstFlush && block.timestamp < endTime) revert LiquidityBatchNotReady();
        if (!liquidityTreasuryConfigured || liquidityTreasury == address(this)) revert InvalidLiquidityTreasury();
        bool presaleRemainder = firstFlush && block.timestamp < endTime;
        if (firstFlush) presaleRemainderFlushed = true;
        uint256 accrued = liquidityReserveAccrued;
        uint256 parcelCount = parcelSalesSinceLiquidityBatch;
        if (accrued == 0 || parcelCount == 0) return;
        liquidityReserveAccrued = 0;
        parcelSalesSinceLiquidityBatch = 0;
        wld.safeTransfer(liquidityTreasury, accrued);
        _recordParcelLiquidity(accrued);
        emit LiquidityBatchForwarded(parcelCount, accrued, liquidityTreasury, presaleRemainder);
    }

    function landPrice() public view returns (uint256) { return seasonManager.landPriceOf(landNFT.seasonId()); }

    /// @notice Emergency pause; cannot change destinations or collected funds.
    function pauseSale() external onlySeasonAdmin {
        _pause();
    }

    function resumeSale() external onlySeasonAdmin {
        _unpause();
    }

    /// @notice Buys exactly one parcel selected by the player on the map.
    /// @dev The map purchase is always unitary; multi-parcel purchases use buyAvailableLands.
    function buyLand(uint256 landId) external nonReentrant whenNotPaused returns (uint256 mintedLandId) {
        uint256[] memory ids = new uint256[](1);
        ids[0] = landId;
        _executePurchase(ids);
        return landId;
    }

    /// @notice Buys the next available parcels without requiring the player to select IDs.
    /// @dev Used by the Parcels section for quick batch purchases; map purchases use only buyLand.
    function buyAvailableLands(uint256 quantity)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 firstLandId)
    {
        if (quantity == 0 || quantity > MAX_LAND_BATCH) revert InvalidBatchSize();
        uint256[] memory ids = new uint256[](quantity);
        uint256 candidate = nextAvailableLandId;
        uint256 found;
        while (candidate <= MAX_SALE_LAND_ID && found < quantity) {
            if (!_isLandSold(candidate)) {
                ids[found] = candidate;
                ++found;
            }
            ++candidate;
        }
        if (found != quantity) revert SoldOut();
        return _executePurchase(ids);
    }

    function _isLandSold(uint256 landId) internal view returns (bool) {
        uint256 wordIndex = landId >> 8;
        uint256 bit = uint256(1) << (landId & 255);
        return (_soldLandBitmap[wordIndex] & bit) != 0 || landNFT.exists(landId);
    }

    function _recordParcelLiquidity(uint256 amount) internal {
        (bool ok, bytes memory data) = liquidityTreasury.staticcall(
            abi.encodeWithSelector(IParcelLiquidityAccounting.supportsParcelLiquidityAccounting.selector)
        );
        if (ok && data.length >= 32 && abi.decode(data, (bool))) {
            IParcelLiquidityAccounting(liquidityTreasury).recordParcelLiquidity(amount);
        }
    }

    function _executePurchase(uint256[] memory landIds) internal returns (uint256 firstLandId) {
        if (!saleStarted) revert SaleNotStarted();
        uint256 quantity = landIds.length;
        if (quantity == 0 || quantity > MAX_LAND_BATCH) revert InvalidBatchSize();
        if (landNFT.totalMinted() + quantity > landNFT.MAX_LANDS()) revert SoldOut();

        for (uint256 i; i < quantity; ++i) {
            uint256 landId = landIds[i];
            if (landId == 0 || landId > MAX_SALE_LAND_ID) revert InvalidLandId();
            uint256 wordIndex = landId >> 8;
            uint256 bit = uint256(1) << (landId & 255);
            if ((_soldLandBitmap[wordIndex] & bit) != 0 || landNFT.exists(landId)) revert ParcelAlreadySold();
            // Mark during validation: duplicate IDs in this same batch are rejected in O(1).
            // Any later revert rolls the bitmap update back atomically.
            _soldLandBitmap[wordIndex] |= bit;
            saleParcelsRemaining -= 1;
        }

        uint256 prizeSeasonId = seasonManager.activeLandSalesSeason();
        if (prizeSeasonId == 0 || seasonManager.seasonLandNFT(prizeSeasonId) != address(landNFT) || !landNFT.seasonIdentityConfigured() || landNFT.seasonId() != prizeSeasonId) revert InvalidPrizeSeason();
        if (!seasonManager.isModuleOperational(prizeSeasonId, 0) || !seasonManager.isLandSalesWindowOpen(prizeSeasonId)) revert SaleWindowClosed();
        if (!IPrizeVaultRecorder(prizeVault).isSeasonReady(prizeSeasonId)) revert InvalidPrizeSeason();

        uint256 unitPrice = seasonManager.landPriceOf(prizeSeasonId);
        if (unitPrice == 0) revert InvalidPrice();
        uint256 amount = unitPrice * quantity;
        uint256 prizeAmount = Math.mulDiv(amount, PRIZE_BPS, BPS_DENOMINATOR);
        uint256 developmentAmount = Math.mulDiv(amount, DEVELOPMENT_BPS, BPS_DENOMINATOR);
        uint256 liquidityAmount = Math.mulDiv(amount, LIQUIDITY_BPS, BPS_DENOMINATOR);
        uint256 creatorAmount = amount - prizeAmount - developmentAmount - liquidityAmount;

        wld.safeTransferFrom(msg.sender, address(this), amount);
        wld.safeTransfer(prizeVault, prizeAmount);
        IPrizeVaultRecorder(prizeVault).recordDeposit(prizeSeasonId, prizeAmount);
        wld.safeTransfer(developmentTreasury, developmentAmount);
        liquidityReserveAccrued += liquidityAmount;
        uint256 totalParcelCount = parcelSalesSinceLiquidityBatch + quantity;
        if (totalParcelCount >= LIQUIDITY_BATCH_LANDS && liquidityTreasuryConfigured) {
            uint256 batchAmount = liquidityReserveAccrued;
            liquidityReserveAccrued = 0;
            parcelSalesSinceLiquidityBatch = totalParcelCount % LIQUIDITY_BATCH_LANDS;
            wld.safeTransfer(liquidityTreasury, batchAmount);
            _recordParcelLiquidity(batchAmount);
            emit LiquidityBatchForwarded(totalParcelCount, batchAmount, liquidityTreasury, false);
        } else {
            parcelSalesSinceLiquidityBatch = totalParcelCount;
        }
        wld.safeTransfer(creatorTreasury, creatorAmount);

        firstLandId = landIds[0];
        uint256 lastLandId;
        for (uint256 i; i < quantity; ++i) {
            uint256 landId = landIds[i];
            landNFT.mintTo(msg.sender, landId);
            lastLandId = landId;
            if (landId == nextAvailableLandId) {
                while (nextAvailableLandId <= MAX_SALE_LAND_ID && _isLandSold(nextAvailableLandId)) {
                    ++nextAvailableLandId;
                }
            }
            emit LandPurchased(
                msg.sender,
                landId,
                prizeSeasonId,
                unitPrice,
                Math.mulDiv(unitPrice, PRIZE_BPS, BPS_DENOMINATOR),
                Math.mulDiv(unitPrice, DEVELOPMENT_BPS, BPS_DENOMINATOR),
                Math.mulDiv(unitPrice, LIQUIDITY_BPS, BPS_DENOMINATOR),
                unitPrice - Math.mulDiv(unitPrice, PRIZE_BPS, BPS_DENOMINATOR) - Math.mulDiv(unitPrice, DEVELOPMENT_BPS, BPS_DENOMINATOR) - Math.mulDiv(unitPrice, LIQUIDITY_BPS, BPS_DENOMINATOR)
            );
        }

        (address seasonToken,,) = seasonManager.seasons(prizeSeasonId);
        address rankingAddress = ISeasonTokenRankingView(seasonToken).rankingEngine();
        if (rankingAddress != address(0)) ISeasonRankingRefresh(rankingAddress).refreshAccount(msg.sender);

        if (quantity > 1) {
            emit LandsPurchased(msg.sender, prizeSeasonId, quantity, amount, firstLandId, lastLandId);
        }
    }
}
