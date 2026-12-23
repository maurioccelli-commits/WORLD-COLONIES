// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";

interface IBoostGameClock {
    function gameTimestamp() external view returns (uint64);
}

/// @notice Two-charge +25 percentage-point attack boosters; each charge boosts at most five attacks.
contract AttackBoostEngine is Ownable {
    uint64 public constant ATTACK_WINDOW = 6 hours;
    uint64 public constant COOLDOWN_AFTER_SECOND_WINDOW = 12 hours;
    uint8 public constant BOOSTED_ATTACKS_PER_CHARGE = 5;
    uint256 public constant BOOST_BPS = 2_500;

    address public combatEngine;
    IBoostGameClock public immutable seasonManager;
    mapping(address => uint256) public boosterItems;
    mapping(address => uint8) public chargesUsedOnCurrentItem;
    mapping(address => uint64) public nextChargeAvailableAt;
    mapping(address => uint64) public cooldownUntil;
    mapping(address => uint64) public lastBoostWindow;
    mapping(address => uint8) public boostedAttacksRemaining;
    mapping(address => bool) public rewardModules;

    error ZeroAddress();
    error InvalidAmount();
    error OnlyCombatEngine();
    error OnlyRewardModule();
    error CombatEngineAlreadyConfigured();
    error NoBoosterAvailable();
    error BoosterAlreadyActivatedThisWindow();
    error BoosterCooldown();
    error NextChargeNotReady();

    event BoosterGranted(address indexed player, uint256 quantity);
    event RewardModuleConfigured(address indexed module, bool enabled);
    event BoosterActivated(address indexed player, uint64 windowStart, uint8 remainingCharges, uint8 boostedAttacks);
    event BoostedAttackConsumed(address indexed player, uint64 windowStart, uint8 remainingAttacks);

    constructor(address initialOwner, address seasonManager_) Ownable(initialOwner) {
        if (initialOwner == address(0) || seasonManager_ == address(0)) revert ZeroAddress();
        seasonManager = IBoostGameClock(seasonManager_);
    }

    function setCombatEngine(address engine) external onlyOwner {
        if (combatEngine != address(0)) revert CombatEngineAlreadyConfigured();
        if (engine == address(0)) revert ZeroAddress();
        combatEngine = engine;
    }

    function setRewardModule(address module, bool enabled) external onlyOwner {
        if (module == address(0)) revert ZeroAddress();
        rewardModules[module] = enabled;
        emit RewardModuleConfigured(module, enabled);
    }

    function grantBoosters(address player, uint256 quantity) external {
        if (msg.sender != owner() && !rewardModules[msg.sender]) revert OnlyRewardModule();
        if (player == address(0)) revert ZeroAddress();
        if (quantity == 0) revert InvalidAmount();
        boosterItems[player] += quantity;
        emit BoosterGranted(player, quantity);
    }

    /// @notice Activates one charge for this six-hour attack window.
    /// @dev The first charge arms the next one for the following window; the second starts a 12-hour cooldown
    ///      after that second six-hour window ends.
    function activateForWindow(address player, uint64 windowStart) external {
        if (msg.sender != combatEngine || combatEngine == address(0)) revert OnlyCombatEngine();
        if (windowStart == 0) revert InvalidAmount();
        if (lastBoostWindow[player] == windowStart) revert BoosterAlreadyActivatedThisWindow();
        if (boosterItems[player] == 0) revert NoBoosterAvailable();

        if (chargesUsedOnCurrentItem[player] == 0) {
            if (seasonManager.gameTimestamp() < cooldownUntil[player]) revert BoosterCooldown();
            chargesUsedOnCurrentItem[player] = 1;
            nextChargeAvailableAt[player] = windowStart + ATTACK_WINDOW;
        } else {
            if (windowStart < nextChargeAvailableAt[player]) revert NextChargeNotReady();
            chargesUsedOnCurrentItem[player] = 0;
            boosterItems[player] -= 1;
            delete nextChargeAvailableAt[player];
            cooldownUntil[player] = windowStart + ATTACK_WINDOW + COOLDOWN_AFTER_SECOND_WINDOW;
        }

        lastBoostWindow[player] = windowStart;
        boostedAttacksRemaining[player] = BOOSTED_ATTACKS_PER_CHARGE;
        emit BoosterActivated(
            player,
            windowStart,
            chargesUsedOnCurrentItem[player] == 1 ? 1 : 0,
            BOOSTED_ATTACKS_PER_CHARGE
        );
    }

    /// @notice Consumes one of the maximum five boosted attacks in the active window.
    function consumeBoostForAttack(address player, uint64 windowStart) external returns (uint256 boostBps) {
        if (msg.sender != combatEngine || combatEngine == address(0)) revert OnlyCombatEngine();
        if (lastBoostWindow[player] != windowStart || boostedAttacksRemaining[player] == 0) return 0;
        boostedAttacksRemaining[player] -= 1;
        emit BoostedAttackConsumed(player, windowStart, boostedAttacksRemaining[player]);
        return BOOST_BPS;
    }
}
