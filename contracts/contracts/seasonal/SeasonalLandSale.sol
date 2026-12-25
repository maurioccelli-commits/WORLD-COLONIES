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
    function seasonLandNFT(uint256 seasonId) external view returns (address);
}

interface ISeasonTokenRankingView { function rankingEngine() external view returns (address); }
interface ISeasonRankingRefresh { function refreshAccount(address account) external; }

interface IPrizeVaultRecorder {
    function isSeasonReady(uint256 seasonId) external view returns (bool);
    function recordDeposit(uint256 seasonId, uint256 amount) external;
}

interface ISeasonalLandNFT {
    function mintTo(address recipient, uint256 landId) external;
    function totalMinted() external view returns (uint256);
    function MAX_LANDS() external view returns (uint256);
    function exists(uint256 landId) external view returns (bool);
}

/// @notice Primary land sale. Splits every WLD payment atomically: 70/20/10.
contract SeasonalLandSale is Ownable, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    uint256 public constant PRIZE_BPS = 7_000;
    uint256 public constant DEVELOPMENT_BPS = 2_000;
    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant MAX_SALE_LAND_ID = 16_500;

    IERC20 public immutable wld;
    ISeasonalLandNFT public immutable landNFT;
    ISaleSeasonRouter public immutable seasonManager;
    address public immutable prizeVault;
    address public immutable developmentTreasury;
    address public immutable creatorTreasury;
    uint256 public immutable landPrice;

    bool public saleStarted;

    error ZeroAddress();
    error InvalidPrice();
    error SaleAlreadyStarted();
    error SaleNotStarted();
    error SoldOut();
    error InvalidLandId();
    error ParcelAlreadySold();
    error InvalidPrizeSeason();
    error SaleWindowClosed();
    error AdminOwnerMismatch();

    event SaleStarted(uint256 indexed landPrice);
    modifier onlySeasonAdmin() {
        _checkOwner();
        if (owner() != seasonManager.owner()) revert AdminOwnerMismatch();
        _;
    }

    event LandPurchased(
        address indexed buyer,
        uint256 indexed landId,
        uint256 indexed prizeSeasonId,
        uint256 totalPaid,
        uint256 prizeAmount,
        uint256 developmentAmount,
        uint256 creatorAmount
    );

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
        landPrice = landPrice_;
    }

    /// @notice Starts the sale once. Price and destinations are immutable.
    function startSale() external onlySeasonAdmin {
        if (saleStarted) revert SaleAlreadyStarted();
        saleStarted = true;
        emit SaleStarted(landPrice);
    }

    /// @notice Emergency pause; cannot change price, destinations, or collected funds.
    function pauseSale() external onlySeasonAdmin {
        _pause();
    }

    function resumeSale() external onlySeasonAdmin {
        _unpause();
    }

    /// @notice Buys the exact parcel selected by the player and routes the prize share to the current/next season.
    function buyLand(uint256 landId) external nonReentrant whenNotPaused returns (uint256 mintedLandId) {
        if (!saleStarted) revert SaleNotStarted();
        if (landNFT.totalMinted() >= landNFT.MAX_LANDS()) revert SoldOut();
        if (landId == 0 || landId > MAX_SALE_LAND_ID) revert InvalidLandId();
        if (landNFT.exists(landId)) revert ParcelAlreadySold();

        uint256 prizeSeasonId = seasonManager.activeLandSalesSeason();
        if (prizeSeasonId == 0 || seasonManager.seasonLandNFT(prizeSeasonId) != address(landNFT)) revert InvalidPrizeSeason();
        if (!seasonManager.isModuleOperational(prizeSeasonId, 0) || !seasonManager.isLandSalesWindowOpen(prizeSeasonId)) revert SaleWindowClosed();
        if (!IPrizeVaultRecorder(prizeVault).isSeasonReady(prizeSeasonId)) revert InvalidPrizeSeason();

        uint256 amount = landPrice;
        uint256 prizeAmount = Math.mulDiv(amount, PRIZE_BPS, BPS_DENOMINATOR);
        uint256 developmentAmount = Math.mulDiv(amount, DEVELOPMENT_BPS, BPS_DENOMINATOR);
        // Creator receives the remainder so the split always equals the exact payment.
        uint256 creatorAmount = amount - prizeAmount - developmentAmount;

        wld.safeTransferFrom(msg.sender, address(this), amount);
        wld.safeTransfer(prizeVault, prizeAmount);
        IPrizeVaultRecorder(prizeVault).recordDeposit(prizeSeasonId, prizeAmount);
        wld.safeTransfer(developmentTreasury, developmentAmount);
        wld.safeTransfer(creatorTreasury, creatorAmount);

        landNFT.mintTo(msg.sender, landId);
        (address seasonToken,,) = seasonManager.seasons(prizeSeasonId);
        address rankingAddress = ISeasonTokenRankingView(seasonToken).rankingEngine();
        if (rankingAddress != address(0)) ISeasonRankingRefresh(rankingAddress).refreshAccount(msg.sender);
        mintedLandId = landId;

        emit LandPurchased(
            msg.sender,
            landId,
            prizeSeasonId,
            amount,
            prizeAmount,
            developmentAmount,
            creatorAmount
        );
    }
}
