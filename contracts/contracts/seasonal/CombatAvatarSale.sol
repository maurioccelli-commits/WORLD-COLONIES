// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

interface ISeasonGlobalLiquidityRecorder {
    function recordSaleUnits(uint256 units, uint256 liquidityWldAmount) external;
}

interface IAvatarSaleSeasonRouter {
    function owner() external view returns (address);
    function activeAvatarSalesSeason() external view returns (uint256);
    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool);
    function isAvatarSalesWindowOpen(uint256 seasonId) external view returns (bool);
    function seasonAvatarNFT(uint256 seasonId) external view returns (address);
    function avatarPriceOf(uint256 seasonId) external view returns (uint256);
}

interface IAvatarPrizeVaultRecorder {
    function isSeasonReady(uint256 seasonId) external view returns (bool);
    function recordDeposit(uint256 seasonId, uint256 amount) external;
}

interface ICombatAvatarNFT {
    function mintTo(address recipient, uint256 quantity) external;
    function totalMinted() external view returns (uint256);
    function seasonId() external view returns (uint256);
    function seasonIdentityConfigured() external view returns (bool);
}

/// @notice Primary soulbound-avatar sale. Opens automatically in phase two and follows the pausable SeasonManager module.
contract CombatAvatarSale is Ownable, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    uint256 public immutable initialAvatarPrice;
    uint256 public constant PRIZE_BPS = 7_250;
    uint256 public constant DEVELOPMENT_BPS = 1_250;
    uint256 public constant LIQUIDITY_BPS = 500;
    uint256 public constant BPS_DENOMINATOR = 10_000;

    IERC20 public immutable wld;
    ICombatAvatarNFT public immutable avatarNFT;
    IAvatarSaleSeasonRouter public immutable seasonManager;
    address public immutable prizeVault;
    address public immutable developmentTreasury;
    address public immutable creatorTreasury;
    address public liquidityTreasury;
    uint256 public liquidityReserveAccrued;
    uint256 public pendingLiquiditySalesUnits;
    bool public liquidityTreasuryConfigured;


    error ZeroAddress();
    error InvalidQuantity();
    error InvalidPrice();
    error InvalidPrizeSeason();
    error SaleWindowClosed();
    error AdminOwnerMismatch();
    error InvalidLiquidityTreasury();
    error LiquidityTreasuryAlreadyConfigured();

    modifier onlySeasonAdmin() {
        _checkOwner();
        if (owner() != seasonManager.owner()) revert AdminOwnerMismatch();
        _;
    }

    event AvatarsPurchased(
        address indexed buyer,
        uint256 indexed prizeSeasonId,
        uint256 quantity,
        uint256 totalPaid,
        uint256 prizeAmount,
        uint256 developmentAmount,
        uint256 liquidityAmount,
        uint256 creatorAmount,
        uint256 firstTokenId
    );

    constructor(
        address initialOwner,
        address wld_,
        address avatarNFT_,
        address seasonManager_,
        address prizeVault_,
        address developmentTreasury_,
        address creatorTreasury_,
        uint256 avatarPrice_
    ) Ownable(initialOwner) {
        if (avatarPrice_ == 0) revert InvalidPrice();
        if (
            initialOwner == address(0) ||
            wld_ == address(0) ||
            avatarNFT_ == address(0) ||
            seasonManager_ == address(0) ||
            prizeVault_ == address(0) ||
            developmentTreasury_ == address(0) ||
            creatorTreasury_ == address(0)
        ) revert ZeroAddress();

        wld = IERC20(wld_);
        avatarNFT = ICombatAvatarNFT(avatarNFT_);
        seasonManager = IAvatarSaleSeasonRouter(seasonManager_);
        if (seasonManager.owner() != initialOwner) revert AdminOwnerMismatch();
        prizeVault = prizeVault_;
        developmentTreasury = developmentTreasury_;
        creatorTreasury = creatorTreasury_;
        initialAvatarPrice = avatarPrice_;
        liquidityTreasury = address(this);
    }

    event LiquidityTreasuryConfigured(address indexed treasury);

    function setLiquidityTreasury(address treasury) external onlySeasonAdmin {
        if (liquidityTreasuryConfigured) revert LiquidityTreasuryAlreadyConfigured();
        if (treasury == address(0) || treasury == address(this) || treasury.code.length == 0) revert InvalidLiquidityTreasury();
        liquidityTreasuryConfigured = true;
        liquidityTreasury = treasury;
        emit LiquidityTreasuryConfigured(treasury);
        uint256 accrued = liquidityReserveAccrued;
        uint256 units = pendingLiquiditySalesUnits;
        liquidityReserveAccrued = 0;
        pendingLiquiditySalesUnits = 0;
        if (accrued != 0) wld.safeTransfer(treasury, accrued);
        if (units != 0) ISeasonGlobalLiquidityRecorder(treasury).recordSaleUnits(units, accrued);
    }

    function pauseSale() external onlySeasonAdmin {
        _pause();
    }

    function resumeSale() external onlySeasonAdmin {
        _unpause();
    }

    /// @notice Backward-compatible status view; true only while the automatic phase-two window is open.
    function saleStarted() external view returns (bool) {
        uint256 activeSeason = seasonManager.activeAvatarSalesSeason();
        return activeSeason != 0 &&
            seasonManager.seasonAvatarNFT(activeSeason) == address(avatarNFT) &&
            seasonManager.isAvatarSalesWindowOpen(activeSeason);
    }

    function AVATAR_PRICE() public view returns (uint256) {
        uint256 activeSeason = seasonManager.activeAvatarSalesSeason();
        return activeSeason == 0 ? 0 : seasonManager.avatarPriceOf(activeSeason);
    }

    /// @notice Buys any positive quantity; there is no per-wallet avatar cap.
    /// @dev Payment split, prize accounting and soulbound mint are atomic.
    function buyAvatars(uint256 quantity)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 firstTokenId)
    {
        if (quantity == 0) revert InvalidQuantity();

        uint256 prizeSeasonId = seasonManager.activeAvatarSalesSeason();
        if (prizeSeasonId == 0) revert InvalidPrizeSeason();
        if (seasonManager.seasonAvatarNFT(prizeSeasonId) != address(avatarNFT) || !avatarNFT.seasonIdentityConfigured() || avatarNFT.seasonId() != prizeSeasonId) revert InvalidPrizeSeason();
        if (!seasonManager.isModuleOperational(prizeSeasonId, 1) || !seasonManager.isAvatarSalesWindowOpen(prizeSeasonId)) revert SaleWindowClosed();
        if (!IAvatarPrizeVaultRecorder(prizeVault).isSeasonReady(prizeSeasonId)) revert InvalidPrizeSeason();

        uint256 unitPrice = seasonManager.avatarPriceOf(prizeSeasonId);
        if (unitPrice == 0) revert InvalidPrice();
        uint256 amount = unitPrice * quantity;
        uint256 prizeAmount = Math.mulDiv(amount, PRIZE_BPS, BPS_DENOMINATOR);
        uint256 developmentAmount = Math.mulDiv(amount, DEVELOPMENT_BPS, BPS_DENOMINATOR);
        uint256 liquidityAmount = Math.mulDiv(amount, LIQUIDITY_BPS, BPS_DENOMINATOR);
        uint256 creatorAmount = amount - prizeAmount - developmentAmount - liquidityAmount;
        firstTokenId = 0;

        wld.safeTransferFrom(msg.sender, address(this), amount);
        wld.safeTransfer(prizeVault, prizeAmount);
        IAvatarPrizeVaultRecorder(prizeVault).recordDeposit(prizeSeasonId, prizeAmount);
        wld.safeTransfer(developmentTreasury, developmentAmount);
        if (liquidityTreasury == address(this)) {
            liquidityReserveAccrued += liquidityAmount;
            pendingLiquiditySalesUnits += quantity;
        } else {
            wld.safeTransfer(liquidityTreasury, liquidityAmount);
            ISeasonGlobalLiquidityRecorder(liquidityTreasury).recordSaleUnits(quantity, liquidityAmount);
        }
        wld.safeTransfer(creatorTreasury, creatorAmount);

        // The first ID is derived from the monotonic counter before minting.
        firstTokenId = _nextTokenId();
        avatarNFT.mintTo(msg.sender, quantity);

        emit AvatarsPurchased(
            msg.sender,
            prizeSeasonId,
            quantity,
            amount,
            prizeAmount,
            developmentAmount,
            liquidityAmount,
            creatorAmount,
            firstTokenId
        );
    }

    function _nextTokenId() internal view returns (uint256) {
        return avatarNFT.totalMinted() + 1;
    }
}
