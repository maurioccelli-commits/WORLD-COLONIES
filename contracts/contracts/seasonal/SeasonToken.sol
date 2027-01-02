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

interface ISeasonPrizeVaultRegistry {
    function prizeVaultForSeason(uint256 seasonId) external view returns (address);
}

/// @notice Tradable season ERC-20 with a separate ranking score ledger.
/// @dev Ranking score accrues only when production is actually credited or stolen; token spending never reduces it.
contract SeasonToken is ERC20 {
    uint256 public immutable seasonId;
    address public immutable seasonManager;
    address public rankingEngine;
    // Exactly one module may mint eligible production tokens: the configured production engine.
    address public productionEngine;
    // Separate, capped pre-season allocation used only to seed the market with this season's token.
    address public liquidityTreasury;
    address public liquidityManager;
    uint256 public liquidityMintCap;
    uint256 public liquidityMinted;
    uint256 public liquidityReleased;
    bool public liquidityTreasuryConfigured;

    mapping(address => bool) public minters;
    mapping(address => bool) public combatControllers;
    mapping(address => uint256) public eligibleBalanceOf;
    mapping(address => uint256) public rankingScoreOf;
    // Raw season-token amounts (18 decimals) split by the source that generated ranking score.
    mapping(address => uint256) public productionScoreOf;
    mapping(address => uint256) public theftScoreOf;
    mapping(address => uint256) public validTheftCountOf;
    mapping(address => uint64) public lastScoreAccruedAt;
    uint256 public constant RANKING_SCORE_SCALE = 1e12;
    bool public productionFinalized;
    uint256 public productionFinalizedBlock;

    bool private _movingEligible;

    error ZeroAddress();
    error OnlySeasonManager();
    error OnlyPrizeVault();
    error OnlyMinter();
    error InvalidModule();
    error OnlyCombatController();
    error SeasonNotActive();
    error SeasonNotStarted();
    error InvalidAmount();
    error RankingEngineAlreadyConfigured();
    error InsufficientFreeBalance();
    error ProductionAlreadyFinalized();
    error ProductionEngineAlreadyConfigured();
    error LiquidityTreasuryAlreadyConfigured();
    error InvalidLiquidityTreasury();
    error LiquidityMintCapExceeded();
    error LiquidityMintClosed();
    error OnlyLiquidityManager();
    error LiquidityManagerAlreadyConfigured();
    error LiquidityReserveExceeded();
    event ModuleConfigured(address indexed module, bool canMint, bool canMoveEligible);
    event EligibleMint(address indexed account, uint256 amount);
    event EligibleMoved(address indexed from, address indexed to, uint256 amount);
    event EligibilityConsumed(address indexed account, uint256 amount, uint256 remaining);
    event RankingEngineConfigured(address indexed rankingEngine);
    event LiquidityTreasuryConfigured(address indexed treasury, uint256 mintCap);
    event LiquidityTreasuryMinted(address indexed treasury, uint256 amount, uint256 cumulativeMinted);
    event LiquidityManagerConfigured(address indexed manager);
    event LiquidityReserveReleased(address indexed treasury, address indexed manager, uint256 amount, uint256 cumulativeReleased);
    event CombatCostBurned(address indexed account, uint256 amount, uint256 eligibleConsumed);
    event PrizeTokenBurned(address indexed account, uint256 amount);
    event ScoreAccrued(address indexed account, uint256 amount, uint256 totalScore);
    event RankingEngineSyncFailed(address indexed rankingEngine, address indexed account, uint256 score);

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

    /// @notice Configures the sole destination and hard cap for the administrative pre-season liquidity mint.
    /// @dev Only SeasonManager can call this; the destination is fixed and the allocation never creates ranking eligibility.
    function configureLiquidityTreasury(address treasury, uint256 mintCap) external onlySeasonManager {
        (, uint64 startTime,) = ISeasonClock(seasonManager).seasons(seasonId);
        if (block.timestamp >= startTime) revert LiquidityMintClosed();
        if (liquidityTreasuryConfigured) revert LiquidityTreasuryAlreadyConfigured();
        if (treasury == address(0) || mintCap == 0) revert InvalidLiquidityTreasury();
        liquidityTreasury = treasury;
        liquidityMintCap = mintCap;
        liquidityTreasuryConfigured = true;
        emit LiquidityTreasuryConfigured(treasury, mintCap);
    }

    /// @notice Mints a capped amount directly to the configured liquidity treasury before season start.
    /// @dev This is the only administrative mint path; it cannot mint to players or create ranking eligibility.
    function mintLiquidityTreasury(uint256 amount) external onlySeasonManager {
        (, uint64 startTime,) = ISeasonClock(seasonManager).seasons(seasonId);
        if (!liquidityTreasuryConfigured || block.timestamp >= startTime) revert LiquidityMintClosed();
        if (amount == 0 || amount > liquidityMintCap - liquidityMinted) revert LiquidityMintCapExceeded();
        liquidityMinted += amount;
        _mint(liquidityTreasury, amount);
        emit LiquidityTreasuryMinted(liquidityTreasury, amount, liquidityMinted);
    }

    /// @notice Fixes the only contract allowed to draw the capped reserve for this season's pool.
    /// @dev The manager is immutable after setup; it can only draw through its liquidity execution path.
    function configureLiquidityManager(address manager_) external onlySeasonManager {
        (, uint64 startTime,) = ISeasonClock(seasonManager).seasons(seasonId);
        if (block.timestamp >= startTime) revert LiquidityMintClosed();
        if (!liquidityTreasuryConfigured || liquidityManager != address(0)) revert LiquidityManagerAlreadyConfigured();
        if (manager_ == address(0) || manager_ == liquidityTreasury || manager_.code.length == 0) {
            revert InvalidLiquidityTreasury();
        }
        liquidityManager = manager_;
        emit LiquidityManagerConfigured(manager_);
    }

    /// @notice Releases reserve tokens only to the fixed season liquidity manager.
    /// @dev No operator or owner can select a recipient or bypass the immutable manager.
    function availableLiquidityReserve() external view returns (uint256) {
        uint256 unallocated = liquidityMinted - liquidityReleased;
        uint256 treasuryBalance = balanceOf(liquidityTreasury);
        return unallocated < treasuryBalance ? unallocated : treasuryBalance;
    }

    function releaseLiquidityReserve(uint256 amount) external {
        if (msg.sender != liquidityManager || liquidityManager == address(0)) revert OnlyLiquidityManager();
        if (amount == 0 || amount > liquidityMinted - liquidityReleased) revert LiquidityReserveExceeded();
        liquidityReleased += amount;
        _transfer(liquidityTreasury, liquidityManager, amount);
        emit LiquidityReserveReleased(liquidityTreasury, liquidityManager, amount, liquidityReleased);
    }

    /// @notice Mints tokens during the active season.
    function mintEligible(address account, uint256 amount) external {
        if (!minters[msg.sender] || msg.sender != productionEngine) revert OnlyMinter();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        _mintEligible(account, amount, false, uint64(block.timestamp));
    }

    /// @notice Settles production accrued before season end, even if claimed after end.
    /// @dev Only the authorized production module can call this. The module must cap accrual at endTime.
    function mintEligibleForProduction(address account, uint256 amount) external {
        if (!minters[msg.sender] || msg.sender != productionEngine) revert OnlyMinter();
        if (productionFinalized) revert ProductionAlreadyFinalized();
        (, uint64 startTime,) = ISeasonClock(seasonManager).seasons(seasonId);
        if (block.timestamp < startTime) revert SeasonNotStarted();
        _mintEligible(account, amount, false, uint64(block.timestamp));
    }

    /// @notice Credits production that was accrued through the season end but settled later.
    /// @dev Uses the accrual cutoff, not the later batch-finalizer transaction timestamp, for tie-break D.
    function mintEligibleForProductionAt(address account, uint256 amount, uint64 scoreTimestamp) external {
        if (!minters[msg.sender] || msg.sender != productionEngine) revert OnlyMinter();
        if (productionFinalized) revert ProductionAlreadyFinalized();
        (, uint64 startTime, uint64 endTime) = ISeasonClock(seasonManager).seasons(seasonId);
        if (scoreTimestamp < startTime || scoreTimestamp > endTime || block.timestamp < endTime) revert SeasonNotActive();
        _mintEligible(account, amount, false, scoreTimestamp);
    }

    /// @notice Credits a successful, non-zero theft as ranking score without changing the winner's claim conditions.
    /// @dev Only ProductionEngine can call this after atomically deducting the target parcel's pending balance.
    function mintEligibleForTheft(address account, uint256 amount) external {
        if (!minters[msg.sender] || msg.sender != productionEngine) revert OnlyMinter();
        if (productionFinalized) revert ProductionAlreadyFinalized();
        (, uint64 startTime, uint64 endTime) = ISeasonClock(seasonManager).seasons(seasonId);
        if (block.timestamp < startTime || block.timestamp >= endTime) revert SeasonNotActive();
        _mintEligible(account, amount, true, uint64(block.timestamp));
    }

    /// @notice Permanently closes production minting after every parcel has been settled.
    function markProductionFinalized() external {
        if (!minters[msg.sender] || msg.sender != productionEngine) revert OnlyMinter();
        if (productionFinalized) revert ProductionAlreadyFinalized();
        productionFinalized = true;
        productionFinalizedBlock = block.number;
    }

    function _mintEligible(address account, uint256 amount, bool isTheft, uint64 scoreTimestamp) internal {
        if (account == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        _mint(account, amount);
        _increaseEligible(account, amount);
        if (isTheft) {
            theftScoreOf[account] += amount;
            validTheftCountOf[account] += 1;
        } else {
            productionScoreOf[account] += amount;
        }
        _increaseRankingScore(account, amount, scoreTimestamp);
        emit EligibleMint(account, amount);
    }

    function moveEligible(address from, address to, uint256 amount) external {
        if (!combatControllers[msg.sender]) revert OnlyCombatController();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        if (from == address(0) || to == address(0) || from == to) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        if (amount > balanceOf(from)) revert InsufficientFreeBalance();

        _movingEligible = true;
        _transfer(from, to, amount);
        _movingEligible = false;

        _decreaseEligible(from, amount);
        _increaseEligible(to, amount);
        emit EligibleMoved(from, to, amount);
    }

    /// @notice The entire season-token wallet balance is available; combat never reserves tokens.
    function freeBalanceOf(address account) public view returns (uint256) {
        return balanceOf(account);
    }

    /// @notice Burns available season tokens for an on-chain game upgrade.
    /// @dev Historical score is unaffected; eligible provenance is reduced only for bookkeeping.
    function burnFree(address account, uint256 amount) external {
        if (!combatControllers[msg.sender]) revert OnlyCombatController();
        if (!ISeasonClock(seasonManager).isSeasonActive(seasonId)) revert SeasonNotActive();
        if (account == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        if (amount > freeBalanceOf(account)) revert InsufficientFreeBalance();
        uint256 eligibleBalance = eligibleBalanceOf[account];
        uint256 eligibleConsumed = amount < eligibleBalance ? amount : eligibleBalance;
        _burn(account, amount);
        if (eligibleConsumed != 0) _decreaseEligible(account, eligibleConsumed);
        emit CombatCostBurned(account, amount, eligibleConsumed);
    }

    /// @notice Burns the exact season-token contribution required by a finalized prize claim.
    /// @dev Checks the actual ERC-20 wallet balance; ranking score is never modified.
    function burnForPrize(address account, uint256 amount) external {
        address prizeVault = ISeasonPrizeVaultRegistry(seasonManager).prizeVaultForSeason(seasonId);
        if (msg.sender != prizeVault || prizeVault == address(0)) revert OnlyPrizeVault();
        if (account == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        if (amount > balanceOf(account)) revert InsufficientFreeBalance();

        uint256 eligibleBalance = eligibleBalanceOf[account];
        uint256 eligibleConsumed = amount < eligibleBalance ? amount : eligibleBalance;
        _burn(account, amount);
        if (eligibleConsumed != 0) _decreaseEligible(account, eligibleConsumed);
        emit PrizeTokenBurned(account, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        bool ordinaryTransfer = from != address(0) && to != address(0) && from != to && !_movingEligible;
        // ERC-20 transfers remain open after season end and during Merkle review.
        // Ranking is based on historical score, never on the current token balance.
        super._update(from, to, value);
        if (ordinaryTransfer) {
            (, uint64 startTime,) = ISeasonClock(seasonManager).seasons(seasonId);
            // Before the official start, only the configured liquidity treasury may move
            // tokens to/from the v4 position flow. Public DEX trading starts with the season.
            if (
                block.timestamp < startTime &&
                from != liquidityTreasury && to != liquidityTreasury &&
                from != liquidityManager && to != liquidityManager
            ) {
                revert SeasonNotStarted();
            }
            uint256 eligible = eligibleBalanceOf[from];
            uint256 consumed = value < eligible ? value : eligible;
            if (consumed != 0) {
                _decreaseEligible(from, consumed);
                emit EligibilityConsumed(from, consumed, eligibleBalanceOf[from]);
            }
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

    function _increaseRankingScore(address account, uint256 amount, uint64 scoreTimestamp) internal {
        uint256 previousScore = rankingScoreOf[account];
        uint256 nextScore = previousScore + amount;
        if (nextScore > type(uint192).max) revert InvalidAmount();
        rankingScoreOf[account] = nextScore;
        // Tie-break D records when the six-decimal ranking score actually advances,
        // not when an accrual changes only sub-micro score dust.
        if (nextScore / RANKING_SCORE_SCALE > previousScore / RANKING_SCORE_SCALE) {
            lastScoreAccruedAt[account] = scoreTimestamp;
        }
        // RankingEngine is auxiliary only. A broken, paused or finalized ranking module
        // must never block production credits, valid thefts or the authoritative score ledger.
        if (rankingEngine != address(0) && !productionFinalized) {
            try IRankingScoreSink(rankingEngine).updateScore{gas: 300_000}(account, nextScore) {
                // Best-effort compatibility sync; the external indexer reads this token's score ledger/events.
            } catch {
                emit RankingEngineSyncFailed(rankingEngine, account, nextScore);
            }
        }
        emit ScoreAccrued(account, amount, nextScore);
    }

    function _writeEligible(address account, uint256 nextBalance) internal {
        eligibleBalanceOf[account] = nextBalance;
    }
}
