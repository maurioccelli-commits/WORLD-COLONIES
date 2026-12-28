// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface IRankingScoreSink {
    function updateScore(address account, uint256 newScore) external;
}

interface ISeasonClock {
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

interface IRankingFinality {
    function finalized() external view returns (bool);
}

interface ISeasonPrizeVaultRegistry {
    function prizeVaultForSeason(uint256 seasonId) external view returns (address);
}

interface ISeasonPrizeFinality {
    function seasonFinalized(uint256 seasonId) external view returns (bool);
}

/// @notice Tradable season ERC-20 with a separate, non-transferable eligibility ledger.
/// @dev Ordinary outgoing transfers consume the sender's eligible balance first.
contract SeasonToken is ERC20 {
    uint256 public immutable seasonId;
    address public immutable seasonManager;
    address public rankingEngine;
    // Exactly one module may ever mint season tokens: the configured production engine.
    address public productionEngine;

    mapping(address => bool) public minters;
    mapping(address => bool) public combatControllers;
    mapping(address => uint256) public eligibleBalanceOf;
    mapping(address => uint256) public lockedEligibleOf;
    // Combat reserves are independent from the ranking-eligibility ledger.
    mapping(address => uint256) public attackReserveOf;
    mapping(address => uint64) public attackReserveUntil;
    mapping(address => uint256) public defenseReserveOf;
    bool public productionFinalized;

    bool private _movingEligible;

    error ZeroAddress();
    error OnlySeasonManager();
    error OnlyMinter();
    error InvalidModule();
    error OnlyCombatController();
    error SeasonNotActive();
    error SeasonNotStarted();
    error InvalidAmount();
    error InsufficientEligibleBalance();
    error InsufficientUnlockedEligibleBalance();
    error LockedTokens();
    error RankingEngineAlreadyConfigured();
    error InsufficientFreeBalance();
    error AttackReserveStillActive();
    error InvalidAttackExpiry();
    error ProductionAlreadyFinalized();
    error ProductionEngineAlreadyConfigured();
    error SeasonClosing();
    error OnlyPrizeVault();
    error PrizeEligibilityMismatch();

    event ModuleConfigured(address indexed module, bool canMint, bool canMoveEligible);
    event EligibleMint(address indexed account, uint256 amount);
    event EligibleMoved(address indexed from, address indexed to, uint256 amount);
    event EligibilityConsumed(address indexed account, uint256 amount, uint256 remaining);
    event EligibleLocked(address indexed account, uint256 amount, uint256 totalLocked);
    event EligibleUnlocked(address indexed account, uint256 amount, uint256 remainingLocked);
    event RankingEngineConfigured(address indexed rankingEngine);
    event AttackReserveSet(address indexed account, uint256 amount, uint64 expiresAt);
    event DefenseReserveSet(address indexed account, uint256 amount);
    event CombatCostBurned(address indexed account, uint256 amount, uint256 eligibleConsumed);
    event PrizeEligibilityBurned(address indexed account, uint256 amount);

    constructor(address manager_, uint256 seasonId_, string memory name_, string memory symbol_)
        ERC20(name_, symbol_)
    {
        if (manager_ == address(0)) revert ZeroAddress();
        seasonManager = manager_;
        seasonId = seasonId_;
    }

    modifier onlySeasonManager() {
        if (msg.sender != seasonManager) revert OnlySeasonManager();
        _;
    }

    function setModule(address module, bool canMint, bool canMoveEligible)
        external
        onlySeasonManager
    {
        if (module == address(0)) revert ZeroAddress();
        if (module.code.length == 0) revert InvalidModule();
        if (canMint) {
            if (productionEngine != address(0) && productionEngine != module) {
                revert ProductionEngineAlreadyConfigured();
            }
            productionEngine = module;
        } else if (productionEngine == module) {
            productionEngine = address(0);
        }
        minters[module] = canMint;
        combatControllers[module] = canMoveEligible;
        emit ModuleConfigured(module, canMint, canMoveEligible);
    }

    function setRankingEngine(address rankingEngine_) external onlySeasonManager {
        if (rankingEngine != address(0)) revert RankingEngineAlreadyConfigured();
        if (rankingEngine_ == address(0)) revert ZeroAddress();
        rankingEngine = rankingEngine_;
        emit RankingEngineConfigured(rankingEngine_);
    }

    /// @notice Mints tokens during the active season.
    function mintEligible(address account, uint256 amount) external {
        if (!minters[msg.sender] || msg.sender != productionEngine) revert OnlyMinter();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        _mintEligible(account, amount);
    }

    /// @notice Settles production accrued before season end, even if claimed after end.
    /// @dev Only the authorized production module can call this. The module must cap accrual at endTime.
    function mintEligibleForProduction(address account, uint256 amount) external {
        if (!minters[msg.sender] || msg.sender != productionEngine) revert OnlyMinter();
        if (productionFinalized) revert ProductionAlreadyFinalized();
        (, uint64 startTime,) = ISeasonClock(seasonManager).seasons(seasonId);
        if (block.timestamp < startTime) revert SeasonNotStarted();
        _mintEligible(account, amount);
    }

    /// @notice Permanently closes production minting after every parcel has been settled.
    function markProductionFinalized() external {
        if (!minters[msg.sender] || msg.sender != productionEngine) revert OnlyMinter();
        if (productionFinalized) revert ProductionAlreadyFinalized();
        productionFinalized = true;
    }

    /// @notice Burns the winner's complete remaining eligible balance during the atomic prize claim.
    function burnEligibleForPrize(address account, uint256 amount) external {
        address prizeVault = ISeasonPrizeVaultRegistry(seasonManager).prizeVaultForSeason(seasonId);
        if (prizeVault == address(0) || msg.sender != prizeVault) revert OnlyPrizeVault();
        if (
            account == address(0) || amount == 0 || eligibleBalanceOf[account] != amount ||
            lockedEligibleOf[account] != 0 || freeBalanceOf(account) < amount
        ) revert PrizeEligibilityMismatch();
        _burn(account, amount);
        _decreaseEligible(account, amount);
        emit PrizeEligibilityBurned(account, amount);
    }

    function _mintEligible(address account, uint256 amount) internal {
        if (account == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        _mint(account, amount);
        _increaseEligible(account, amount);
        emit EligibleMint(account, amount);
    }

    function moveEligible(address from, address to, uint256 amount) external {
        if (!combatControllers[msg.sender]) revert OnlyCombatController();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        if (from == address(0) || to == address(0) || from == to) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        if (eligibleBalanceOf[from] - lockedEligibleOf[from] < amount) revert InsufficientUnlockedEligibleBalance();
        if (amount > freeBalanceOf(from)) revert InsufficientFreeBalance();

        _movingEligible = true;
        _transfer(from, to, amount);
        _movingEligible = false;

        _decreaseEligible(from, amount);
        _increaseEligible(to, amount);
        emit EligibleMoved(from, to, amount);
    }

    /// @notice Locks eligible tokens while an asynchronous attack awaits randomness.
    function lockEligible(address account, uint256 amount) external {
        if (!combatControllers[msg.sender]) revert OnlyCombatController();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        if (account == address(0)) revert ZeroAddress();
        if (amount == 0 || eligibleBalanceOf[account] - lockedEligibleOf[account] < amount) revert InsufficientUnlockedEligibleBalance();
        if (amount > freeBalanceOf(account)) revert InsufficientFreeBalance();
        lockedEligibleOf[account] += amount;
        emit EligibleLocked(account, amount, lockedEligibleOf[account]);
    }

    /// @notice Releases a lock without changing the account's eligible balance.
    /// @dev May be called after season end to cancel an unfulfilled attack.
    function unlockEligible(address account, uint256 amount) external {
        if (!combatControllers[msg.sender]) revert OnlyCombatController();
        if (account == address(0)) revert ZeroAddress();
        if (amount == 0 || lockedEligibleOf[account] < amount) revert InsufficientEligibleBalance();
        lockedEligibleOf[account] -= amount;
        emit EligibleUnlocked(account, amount, lockedEligibleOf[account]);
    }

    /// @notice Moves locked eligible tokens after a successful attack during the active season.
    function moveLockedEligible(address from, address to, uint256 amount) external {
        if (!combatControllers[msg.sender]) revert OnlyCombatController();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        if (from == address(0) || to == address(0) || from == to) revert ZeroAddress();
        if (amount == 0 || lockedEligibleOf[from] < amount) revert InsufficientEligibleBalance();
        lockedEligibleOf[from] -= amount;
        _movingEligible = true;
        _transfer(from, to, amount);
        _movingEligible = false;
        _decreaseEligible(from, amount);
        _increaseEligible(to, amount);
        emit EligibleMoved(from, to, amount);
        emit EligibleUnlocked(from, amount, lockedEligibleOf[from]);
    }
    /// @notice Available balance after all active combat and eligibility locks.
    function freeBalanceOf(address account) public view returns (uint256) {
        uint256 locked = lockedEligibleOf[account];
        if (ISeasonClock(seasonManager).isSeasonActive(seasonId)) {
            locked += defenseReserveOf[account];
            if (block.timestamp < attackReserveUntil[account]) locked += attackReserveOf[account];
        }
        uint256 balance = balanceOf(account);
        return balance > locked ? balance - locked : 0;
    }

    /// @notice Active attack allocation. It expires after six hours or automatically at season end.
    function activeAttackReserveOf(address account) external view returns (uint256) {
        return ISeasonClock(seasonManager).isSeasonActive(seasonId) && block.timestamp < attackReserveUntil[account]
            ? attackReserveOf[account] : 0;
    }

    /// @notice Defense reserve is automatically released when its season ends.
    function activeDefenseReserveOf(address account) external view returns (uint256) {
        return ISeasonClock(seasonManager).isSeasonActive(seasonId) ? defenseReserveOf[account] : 0;
    }

    /// @notice Locks CLY for attack for a caller-selected amount and fixed expiry.
    function reserveAttack(address account, uint256 amount, uint64 expiresAt) external {
        if (!combatControllers[msg.sender]) revert OnlyCombatController();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        if (account == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        if (block.timestamp < attackReserveUntil[account]) revert AttackReserveStillActive();
        (,, uint64 seasonEnd) = ISeasonClock(seasonManager).seasons(seasonId);
        if (expiresAt != block.timestamp + 6 hours || expiresAt > seasonEnd) revert InvalidAttackExpiry();
        if (amount > freeBalanceOf(account)) revert InsufficientFreeBalance();
        attackReserveOf[account] = amount;
        attackReserveUntil[account] = expiresAt;
        emit AttackReserveSet(account, amount, expiresAt);
    }

    /// @notice Sets the player's general defense reserve; zero releases it.
    function setDefenseReserve(address account, uint256 amount) external {
        if (!combatControllers[msg.sender]) revert OnlyCombatController();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        if (account == address(0)) revert ZeroAddress();
        uint256 current = defenseReserveOf[account];
        if (amount > current && amount - current > freeBalanceOf(account)) revert InsufficientFreeBalance();
        defenseReserveOf[account] = amount;
        emit DefenseReserveSet(account, amount);
    }

    /// @notice Burns unreserved CLY for an on-chain game upgrade.
    /// @dev Eligible ranking balance is consumed first; attack/defense reserves remain protected.
    function burnFree(address account, uint256 amount) external {
        if (!combatControllers[msg.sender]) revert OnlyCombatController();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        if (account == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        if (amount > freeBalanceOf(account)) revert InsufficientFreeBalance();
        uint256 eligibleFree = eligibleBalanceOf[account] - lockedEligibleOf[account];
        uint256 eligibleConsumed = amount < eligibleFree ? amount : eligibleFree;
        _burn(account, amount);
        if (eligibleConsumed != 0) _decreaseEligible(account, eligibleConsumed);
        emit CombatCostBurned(account, amount, eligibleConsumed);
    }

    function _update(address from, address to, uint256 value) internal override {
        bool ordinaryTransfer = from != address(0) && to != address(0) && from != to && !_movingEligible;
        if (ordinaryTransfer && block.timestamp >= _seasonEnd()) {
            address prizeVault = ISeasonPrizeVaultRegistry(seasonManager).prizeVaultForSeason(seasonId);
            bool finalized = prizeVault != address(0)
                ? ISeasonPrizeFinality(prizeVault).seasonFinalized(seasonId)
                : rankingEngine != address(0) && IRankingFinality(rankingEngine).finalized();
            if (!finalized) revert SeasonClosing();
        }
        if (ordinaryTransfer && value > freeBalanceOf(from)) {
            revert LockedTokens();
        }
        super._update(from, to, value);
        if (ordinaryTransfer) {
            uint256 eligible = eligibleBalanceOf[from] - lockedEligibleOf[from];
            uint256 consumed = value < eligible ? value : eligible;
            if (consumed != 0) {
                _decreaseEligible(from, consumed);
                emit EligibilityConsumed(from, consumed, eligibleBalanceOf[from]);
            }
        }
    }

    function _seasonEnd() internal view returns (uint64 endTime) {
        (,, endTime) = ISeasonClock(seasonManager).seasons(seasonId);
    }

    function _increaseEligible(address account, uint256 amount) internal {
        uint256 nextBalance = eligibleBalanceOf[account] + amount;
        if (nextBalance > type(uint192).max) revert InvalidAmount();
        _writeEligible(account, nextBalance);
    }

    function _decreaseEligible(address account, uint256 amount) internal {
        _writeEligible(account, eligibleBalanceOf[account] - amount);
    }

    function _writeEligible(address account, uint256 nextBalance) internal {
        eligibleBalanceOf[account] = nextBalance;
        if (
            rankingEngine != address(0) &&
            !productionFinalized &&
            !IRankingFinality(rankingEngine).finalized()
        ) {
            IRankingScoreSink(rankingEngine).updateScore(account, nextBalance);
        }
    }
}
