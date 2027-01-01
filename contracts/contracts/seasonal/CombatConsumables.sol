// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

interface ISeasonGlobalLiquidityRecorder {
    function recordSaleUnits(uint256 units, uint256 liquidityWldAmount) external;
}

interface IConsumableSeasonManager {
    function owner() external view returns (address);
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function currentSeasonPhase(uint256 seasonId) external view returns (uint8);
    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool);
    function shieldPriceOf(uint256 seasonId) external view returns (uint256);
    function attackBoostPriceOf(uint256 seasonId) external view returns (uint256);
}

interface IConsumableLand {
    function ownerOf(uint256 landId) external view returns (address);
    function seasonId() external view returns (uint256);
    function seasonIdentityConfigured() external view returns (bool);
}

interface IConsumablePrizeVault {
    function isSeasonReady(uint256 seasonId) external view returns (bool);
    function recordDeposit(uint256 seasonId, uint256 amount) external;
}

interface IConsumableCombatIdentity {
    function seasonId() external view returns (uint256);
    function landNFT() external view returns (address);
    function seasonManager() external view returns (address);
}

/// @notice WLD shop and activation ledger for the season's shield and one-attack boost.
contract CombatConsumables is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public immutable initialShieldPrice;
    uint256 public immutable initialAttackBoostPrice;
    uint256 public constant SHIELD_DURATION = 3 hours;
    uint256 public constant MAX_SHIELD_USES_PER_LOCAL_DAY = 2;
    uint256 public constant ARGENTINA_UTC_OFFSET = 3 hours;
    uint256 public immutable PRIZE_BPS;
    uint256 public immutable DEVELOPMENT_BPS;
    uint256 public immutable CREATOR_BPS;
    uint256 public immutable LIQUIDITY_BPS;
    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint8 public constant CONSUMABLES_MODULE = 9;

    IERC20 public immutable wld;
    IConsumableLand public immutable landNFT;
    IConsumableSeasonManager public immutable seasonManager;
    IConsumablePrizeVault public immutable prizeVault;
    uint256 public immutable seasonId;
    address public immutable developmentTreasury;
    address public immutable creatorTreasury;

    address public combatEngine;
    address public liquidityTreasury;
    uint256 public liquidityReserveAccrued;
    uint256 public pendingLiquiditySalesUnits;
    bool public liquidityTreasuryConfigured;
    mapping(address => uint256) public shieldBalanceOf;
    mapping(address => uint256) public attackBoostBalanceOf;
    mapping(uint256 => mapping(uint256 => uint8)) public shieldUsesByLocalDay;
    mapping(uint256 => uint64) public shieldActiveUntil;

    error ZeroAddress();
    error InvalidSeason();
    error InvalidPrice();
    error InvalidRevenueSplit();
    error InvalidQuantity();
    error SaleUnavailable();
    error SeasonAdminMismatch();
    error CombatEngineAlreadyConfigured();
    error InvalidCombatEngine();
    error OnlyCombatEngine();
    error NoShieldInventory();
    error ShieldAlreadyActive();
    error DailyShieldLimitReached();
    error NotLandOwner();
    error ShieldPhaseNotStarted();
    error NoAttackBoostInventory();
    error InvalidLiquidityTreasury();
    error LiquidityTreasuryAlreadyConfigured();

    event ShieldsPurchased(address indexed buyer, uint256 quantity, uint256 totalPaid, uint256 prizeAmount, uint256 developmentAmount, uint256 liquidityAmount, uint256 creatorAmount);
    event AttackBoostsPurchased(address indexed buyer, uint256 quantity, uint256 totalPaid, uint256 prizeAmount, uint256 developmentAmount, uint256 liquidityAmount, uint256 creatorAmount);
    event ShieldActivated(address indexed owner, uint256 indexed landId, uint256 localDay, uint8 dailyUse, uint64 activeUntil);
    event AttackBoostConsumed(address indexed attacker, uint256 remainingInventory);
    event CombatEngineConfigured(address indexed combatEngine);
    event LiquidityTreasuryConfigured(address indexed treasury);

    constructor(
        address initialOwner,
        address wld_,
        address landNFT_,
        address seasonManager_,
        address prizeVault_,
        address developmentTreasury_,
        address creatorTreasury_,
        uint256 seasonId_,
        uint256 shieldPrice_,
        uint256 attackBoostPrice_,
        uint256 prizeBps_,
        uint256 developmentBps_,
        uint256 creatorBps_,
        uint256 liquidityBps_
    ) Ownable(initialOwner) {
        if (shieldPrice_ == 0 || attackBoostPrice_ == 0) revert InvalidPrice();
        if (prizeBps_ != 7250 || developmentBps_ != 1250 || creatorBps_ != 1000 || liquidityBps_ != 500) revert InvalidRevenueSplit();
        if (seasonId_ == 0) revert InvalidSeason();
        if (initialOwner == address(0) || wld_ == address(0) || landNFT_ == address(0) ||
            seasonManager_ == address(0) || prizeVault_ == address(0) ||
            developmentTreasury_ == address(0) || creatorTreasury_ == address(0)) revert ZeroAddress();
        if (wld_.code.length == 0 || landNFT_.code.length == 0 || seasonManager_.code.length == 0 || prizeVault_.code.length == 0) revert InvalidSeason();
        if (IConsumableSeasonManager(seasonManager_).owner() != initialOwner) revert SeasonAdminMismatch();
        if (!IConsumableLand(landNFT_).seasonIdentityConfigured() || IConsumableLand(landNFT_).seasonId() != seasonId_) revert InvalidSeason();
        wld = IERC20(wld_);
        landNFT = IConsumableLand(landNFT_);
        seasonManager = IConsumableSeasonManager(seasonManager_);
        prizeVault = IConsumablePrizeVault(prizeVault_);
        developmentTreasury = developmentTreasury_;
        creatorTreasury = creatorTreasury_;
        seasonId = seasonId_;
        initialShieldPrice = shieldPrice_;
        initialAttackBoostPrice = attackBoostPrice_;
        PRIZE_BPS = prizeBps_;
        DEVELOPMENT_BPS = developmentBps_;
        CREATOR_BPS = creatorBps_;
        LIQUIDITY_BPS = liquidityBps_;
        liquidityTreasury = address(this);
    }

    modifier onlySeasonAdmin() {
        _checkOwner();
        if (owner() != seasonManager.owner()) revert SeasonAdminMismatch();
        _;
    }

    function setCombatEngine(address engine) external onlySeasonAdmin {
        if (combatEngine != address(0)) revert CombatEngineAlreadyConfigured();
        if (block.timestamp >= _seasonStart()) revert InvalidCombatEngine();
        if (engine == address(0) || engine.code.length == 0) revert InvalidCombatEngine();
        IConsumableCombatIdentity candidate = IConsumableCombatIdentity(engine);
        if (candidate.seasonId() != seasonId || candidate.landNFT() != address(landNFT) || candidate.seasonManager() != address(seasonManager)) revert InvalidCombatEngine();
        combatEngine = engine;
        emit CombatEngineConfigured(engine);
    }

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

    function SHIELD_PRICE() public view returns (uint256) { return seasonManager.shieldPriceOf(seasonId); }
    function ATTACK_BOOST_PRICE() public view returns (uint256) { return seasonManager.attackBoostPriceOf(seasonId); }

    function buyShields(uint256 quantity) external nonReentrant {
        if (quantity == 0) revert InvalidQuantity();
        _requireSaleOpen();
        uint256 unitPrice = seasonManager.shieldPriceOf(seasonId);
        if (unitPrice == 0) revert InvalidPrice();
        uint256 total = unitPrice * quantity;
        (uint256 prize, uint256 development, uint256 liquidity, uint256 creator) = _collect(total, quantity);
        shieldBalanceOf[msg.sender] += quantity;
        emit ShieldsPurchased(msg.sender, quantity, total, prize, development, liquidity, creator);
    }

    function buyAttackBoosts(uint256 quantity) external nonReentrant {
        if (quantity == 0) revert InvalidQuantity();
        _requireSaleOpen();
        uint256 unitPrice = seasonManager.attackBoostPriceOf(seasonId);
        if (unitPrice == 0) revert InvalidPrice();
        uint256 total = unitPrice * quantity;
        (uint256 prize, uint256 development, uint256 liquidity, uint256 creator) = _collect(total, quantity);
        attackBoostBalanceOf[msg.sender] += quantity;
        emit AttackBoostsPurchased(msg.sender, quantity, total, prize, development, liquidity, creator);
    }

    function activateShield(uint256 landId) external {
        _requireSaleOpen();
        if (landNFT.ownerOf(landId) != msg.sender) revert NotLandOwner();
        // SeasonPhase: 0=NotStarted, 1=Production, 2=ProductionAndAttacks, 3=TotalWar.
        if (seasonManager.currentSeasonPhase(seasonId) < 2) revert ShieldPhaseNotStarted();
        if (shieldBalanceOf[msg.sender] == 0) revert NoShieldInventory();
        if (shieldActiveUntil[landId] > block.timestamp) revert ShieldAlreadyActive();

        uint256 localDay = (block.timestamp - ARGENTINA_UTC_OFFSET) / 1 days;
        uint8 used = shieldUsesByLocalDay[landId][localDay];
        if (used >= MAX_SHIELD_USES_PER_LOCAL_DAY) revert DailyShieldLimitReached();

        shieldBalanceOf[msg.sender] -= 1;
        shieldUsesByLocalDay[landId][localDay] = used + 1;
        uint64 until = uint64(block.timestamp + SHIELD_DURATION);
        shieldActiveUntil[landId] = until;
        emit ShieldActivated(msg.sender, landId, localDay, used + 1, until);
    }

    function isShieldActive(uint256 landId) external view returns (bool) {
        return shieldActiveUntil[landId] > block.timestamp;
    }

    function consumeAttackBoost(address attacker) external {
        if (msg.sender != combatEngine || combatEngine == address(0)) revert OnlyCombatEngine();
        uint256 inventory = attackBoostBalanceOf[attacker];
        if (inventory == 0) revert NoAttackBoostInventory();
        attackBoostBalanceOf[attacker] = inventory - 1;
        emit AttackBoostConsumed(attacker, inventory - 1);
    }

    function _requireSaleOpen() internal view {
        if (!seasonManager.isSeasonActive(seasonId) ||
            !seasonManager.isModuleOperational(seasonId, CONSUMABLES_MODULE)) revert SaleUnavailable();
    }

    function _collect(uint256 total, uint256 units)
        internal
        returns (uint256 prize, uint256 development, uint256 liquidity, uint256 creator)
    {
        if (!prizeVault.isSeasonReady(seasonId)) revert SaleUnavailable();
        prize = Math.mulDiv(total, PRIZE_BPS, BPS_DENOMINATOR);
        development = Math.mulDiv(total, DEVELOPMENT_BPS, BPS_DENOMINATOR);
        creator = Math.mulDiv(total, CREATOR_BPS, BPS_DENOMINATOR);
        liquidity = Math.mulDiv(total, LIQUIDITY_BPS, BPS_DENOMINATOR);
        creator += total - prize - development - creator - liquidity;

        wld.safeTransferFrom(msg.sender, address(this), total);
        wld.safeTransfer(address(prizeVault), prize);
        prizeVault.recordDeposit(seasonId, prize);
        wld.safeTransfer(developmentTreasury, development);
        if (liquidityTreasury == address(this)) {
            liquidityReserveAccrued += liquidity;
            pendingLiquiditySalesUnits += units;
        } else {
            wld.safeTransfer(liquidityTreasury, liquidity);
            ISeasonGlobalLiquidityRecorder(liquidityTreasury).recordSaleUnits(units, liquidity);
        }
        wld.safeTransfer(creatorTreasury, creator);
    }

    function _seasonStart() internal view returns (uint64 startTime) {
        (, startTime,) = IConsumableSeasonClock(address(seasonManager)).seasons(seasonId);
    }
}

interface IConsumableSeasonClock {
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
}
