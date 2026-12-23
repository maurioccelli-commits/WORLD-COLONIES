// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface IRankingScoreSink {
    function updateScore(address account, uint256 newScore) external;
}

interface ISeasonClock {
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function gameTimestamp() external view returns (uint64);
    function isGamePaused() external view returns (bool);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

/// @notice Tradable season ERC-20 with a separate, non-transferable eligibility ledger.
/// @dev Transfers and definitive costs consume non-eligible balance first; force locks are ranking-neutral.
contract SeasonToken is ERC20 {
    uint256 public immutable seasonId;
    address public immutable seasonManager;
    address public rankingEngine;

    mapping(address => bool) public minters;
    mapping(address => bool) public combatControllers;
    mapping(address => bool) public burners;
    mapping(address => uint256) public eligibleBalanceOf;
    mapping(address => uint256) public lockedEligibleOf;
    mapping(address => uint256) public lockedNonEligibleOf;
    mapping(address => uint256) public finalizedProductionAdded;

    struct Checkpoint {
        uint64 timestamp;
        uint192 balance;
    }

    mapping(address => Checkpoint[]) private _eligibleCheckpoints;
    bool private _movingEligible;

    error ZeroAddress();
    error OnlySeasonManager();
    error OnlyMinter();
    error OnlyCombatController();
    error OnlyBurner();
    error SeasonNotActive();
    error SeasonNotStarted();
    error InvalidAmount();
    error InsufficientEligibleBalance();
    error InsufficientUnlockedEligibleBalance();
    error LockedTokens();
    error RankingEngineAlreadyConfigured();
    error GamePaused();

    event ModuleConfigured(address indexed module, bool canMint, bool canMoveEligible);
    event BurnControllerConfigured(address indexed burner, bool enabled);
    event UpgradeTokensBurned(address indexed account, uint256 amount, uint256 eligibleAmountBurned);
    event EligibleMint(address indexed account, uint256 amount);
    event EligibleMoved(address indexed from, address indexed to, uint256 amount);
    event EligibilityConsumed(address indexed account, uint256 amount, uint256 remaining);
    event EligibleLocked(address indexed account, uint256 amount, uint256 totalLocked);
    event EligibleUnlocked(address indexed account, uint256 amount, uint256 remainingLocked);
    event ForceTokensLocked(address indexed account, uint256 amount, uint256 nonEligibleLocked, uint256 eligibleLocked);
    event ForceTokensUnlocked(address indexed account, uint256 amount, uint256 nonEligibleReleased, uint256 eligibleReleased);
    event RankingEngineConfigured(address indexed rankingEngine);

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
        minters[module] = canMint;
        combatControllers[module] = canMoveEligible;
        emit ModuleConfigured(module, canMint, canMoveEligible);
    }

    function setBurner(address burner, bool enabled) external onlySeasonManager {
        if (burner == address(0)) revert ZeroAddress();
        burners[burner] = enabled;
        emit BurnControllerConfigured(burner, enabled);
    }

    /// @notice Burns upgrade costs, consuming non-eligible tokens before eligible tokens.
    /// @dev Locked eligible tokens cannot be burned. Non-eligible tokens may also pay the same token-denominated cost.
    function burnForUpgrade(address account, uint256 amount) external {
        if (!burners[msg.sender]) revert OnlyBurner();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        if (account == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();

        uint256 eligible = eligibleBalanceOf[account];
        uint256 unlockedEligible = eligible - lockedEligibleOf[account];
        uint256 nonEligibleAvailable = balanceOf(account) - eligible - lockedNonEligibleOf[account];
        if (amount > unlockedEligible + nonEligibleAvailable) revert InsufficientUnlockedEligibleBalance();

        // Definitive costs consume market/ordinary tokens first, preserving earned ranking score.
        uint256 eligibleBurned = amount > nonEligibleAvailable ? amount - nonEligibleAvailable : 0;
        _burn(account, amount);
        if (eligibleBurned != 0) _decreaseEligible(account, eligibleBurned);
        emit UpgradeTokensBurned(account, amount, eligibleBurned);
    }

    function setRankingEngine(address rankingEngine_) external onlySeasonManager {
        if (rankingEngine != address(0)) revert RankingEngineAlreadyConfigured();
        if (rankingEngine_ == address(0)) revert ZeroAddress();
        rankingEngine = rankingEngine_;
        emit RankingEngineConfigured(rankingEngine_);
    }

    /// @notice Mints tokens during the active season.
    function mintEligible(address account, uint256 amount) external {
        if (!minters[msg.sender]) revert OnlyMinter();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        _mintEligible(account, amount);
    }

    /// @notice Settles production accrued before season end, even if claimed after end.
    /// @dev Only the authorized production module can call this. The module must cap accrual at endTime.
    function mintEligibleForProduction(address account, uint256 amount) external {
        if (!minters[msg.sender]) revert OnlyMinter();
        (, uint64 startTime, uint64 endTime) = ISeasonClock(seasonManager).seasons(seasonId);
        uint64 nowGame = ISeasonClock(seasonManager).gameTimestamp();
        if (nowGame < startTime) revert SeasonNotStarted();
        // During an emergency pause, only the immutable end-of-season settlement may mint.
        if (ISeasonClock(seasonManager).isGamePaused() && nowGame < endTime) revert GamePaused();
        _mintEligible(account, amount);
        if (nowGame >= endTime && rankingEngine != address(0)) {
            finalizedProductionAdded[account] += amount;
            uint256 closeBalance = _eligibleBalanceAtTime(account, endTime) + finalizedProductionAdded[account];
            IRankingScoreSink(rankingEngine).updateScore(account, closeBalance);
        }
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
        lockedEligibleOf[account] += amount;
        emit EligibleLocked(account, amount, lockedEligibleOf[account]);
    }

    /// @notice Locks fungible force tokens without changing ranking eligibility.
    /// @dev Both attack and defense use this same path. Non-eligible balance is locked first,
    ///      then eligible balance; neither category is consumed or removed from ranking.
    function lockBalance(address account, uint256 amount) external {
        if (!combatControllers[msg.sender]) revert OnlyCombatController();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        if (account == address(0) || amount == 0) revert InvalidAmount();

        uint256 eligible = eligibleBalanceOf[account];
        uint256 nonEligibleAvailable = balanceOf(account) - eligible - lockedNonEligibleOf[account];
        uint256 eligibleAvailable = eligible - lockedEligibleOf[account];
        if (amount > nonEligibleAvailable + eligibleAvailable) revert InsufficientUnlockedEligibleBalance();

        uint256 nonEligibleLocked = amount < nonEligibleAvailable ? amount : nonEligibleAvailable;
        uint256 eligibleLocked = amount - nonEligibleLocked;
        lockedNonEligibleOf[account] += nonEligibleLocked;
        lockedEligibleOf[account] += eligibleLocked;
        emit ForceTokensLocked(account, amount, nonEligibleLocked, eligibleLocked);
    }

    /// @notice Releases force-token locks without changing balances or ranking scores.
    function unlockBalance(address account, uint256 amount) external {
        if (!combatControllers[msg.sender]) revert OnlyCombatController();
        if (account == address(0) || amount == 0) revert InvalidAmount();
        uint256 lockedNonEligible = lockedNonEligibleOf[account];
        uint256 lockedTotal = lockedNonEligible + lockedEligibleOf[account];
        if (amount > lockedTotal) revert InsufficientEligibleBalance();

        uint256 nonEligibleReleased = amount < lockedNonEligible ? amount : lockedNonEligible;
        lockedNonEligibleOf[account] -= nonEligibleReleased;
        uint256 eligibleReleased = amount - nonEligibleReleased;
        if (eligibleReleased != 0) lockedEligibleOf[account] -= eligibleReleased;
        emit ForceTokensUnlocked(account, amount, nonEligibleReleased, eligibleReleased);
    }

    /// @notice Releases an eligible-only escrow without changing the account's eligible balance.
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
    /// @notice Returns the last eligible balance checkpoint strictly before timestamp_.
    function eligibleBalanceAtTime(address account, uint256 timestamp_)
        external
        view
        returns (uint256)
    {
        return _eligibleBalanceAtTime(account, timestamp_);
    }

    function _eligibleBalanceAtTime(address account, uint256 timestamp_) internal view returns (uint256) {
        Checkpoint[] storage checkpoints = _eligibleCheckpoints[account];
        uint256 low;
        uint256 high = checkpoints.length;
        while (low < high) {
            uint256 mid = (low + high) / 2;
            if (checkpoints[mid].timestamp < timestamp_) low = mid + 1;
            else high = mid;
        }
        if (low == 0) return 0;
        return checkpoints[low - 1].balance;
    }

    function eligibleCheckpointCount(address account) external view returns (uint256) {
        return _eligibleCheckpoints[account].length;
    }

    function _update(address from, address to, uint256 value) internal override {
        bool ordinaryTransfer = from != address(0) && to != address(0) && from != to && !_movingEligible;
        uint256 eligibleConsumed;
        if (ordinaryTransfer) {
            if (ISeasonClock(seasonManager).isGamePaused()) revert GamePaused();
            uint256 unlockedBalance = balanceOf(from) - lockedEligibleOf[from] - lockedNonEligibleOf[from];
            if (value > unlockedBalance) revert LockedTokens();

            uint256 nonEligibleAvailable = balanceOf(from) - eligibleBalanceOf[from] - lockedNonEligibleOf[from];
            eligibleConsumed = value > nonEligibleAvailable ? value - nonEligibleAvailable : 0;
            if (eligibleConsumed > eligibleBalanceOf[from] - lockedEligibleOf[from]) {
                revert InsufficientUnlockedEligibleBalance();
            }
        }
        super._update(from, to, value);
        if (eligibleConsumed != 0) {
            _decreaseEligible(from, eligibleConsumed);
            emit EligibilityConsumed(from, eligibleConsumed, eligibleBalanceOf[from]);
        }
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
        if (rankingEngine != address(0)) {
            (,, uint64 seasonEnd) = ISeasonClock(seasonManager).seasons(seasonId);
            uint64 nowGame = ISeasonClock(seasonManager).gameTimestamp();
            // Post-close ordinary transfers must not rewrite the season's ranking snapshot.
            if (nowGame < seasonEnd) IRankingScoreSink(rankingEngine).updateScore(account, nextBalance);
        }
        Checkpoint[] storage checkpoints = _eligibleCheckpoints[account];
        uint64 now_ = ISeasonClock(seasonManager).gameTimestamp();
        uint192 value_ = uint192(nextBalance);
        if (checkpoints.length != 0 && checkpoints[checkpoints.length - 1].timestamp == now_) {
            checkpoints[checkpoints.length - 1].balance = value_;
        } else {
            checkpoints.push(Checkpoint({timestamp: now_, balance: value_}));
        }
    }
}
