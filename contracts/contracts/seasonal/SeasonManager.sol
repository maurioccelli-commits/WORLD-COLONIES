// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "./SeasonToken.sol";

interface ISeasonCloseProduction {
    function allProductionFinalized() external view returns (bool);
}
interface ISeasonCloseRanking {
    function finalized() external view returns (bool);
}
interface ISeasonClosePrizeVault {
    function seasonFinalized(uint256 seasonId) external view returns (bool);
    function isSeasonReady(uint256 seasonId) external view returns (bool);
}

/// @notice Creates sequential seasons with a 3-day presale and 15-day productive period.
contract SeasonManager is Ownable {
    uint64 public constant PRESALE_DURATION = 3 days;
    uint64 public constant PREPARATION_DURATION = 5 days;
    uint64 public constant CONFLICT_DURATION = 5 days;
    uint64 public constant TOTAL_WAR_DURATION = 5 days;
    uint64 public constant SEASON_DURATION = 15 days;
    uint64 public constant COMBAT_DURATION = CONFLICT_DURATION + TOTAL_WAR_DURATION;

    enum SeasonState {
        None,
        Scheduled,
        Presale,
        Preparation,
        Conflict,
        TotalWar,
        Ended,
        Paused
    }

    struct Season {
        address token;
        uint64 startTime;
        uint64 endTime;
    }

    struct ClosureModules {
        address productionEngine;
        address rankingEngine;
        address prizeVault;
    }

    uint256 public seasonCount;
    mapping(uint256 => Season) public seasons;
    mapping(uint256 => uint64) public seasonEndRealTimestamp;
    mapping(uint256 => ClosureModules) public closureModules;
    mapping(uint256 => bool) public seasonCloseVerified;
    bool public gamePaused;
    uint64 public pausedAt;
    uint64 public totalPausedSeconds;

    error ZeroAddress();
    error InvalidStartTime();
    error InsufficientPresaleNotice();
    error SeasonOverlap();
    error UnknownSeason();
    error SeasonNotEnded();
    error PreviousSeasonNotClosed();
    error ClosureModulesNotConfigured();
    error ProductionNotFinalized();
    error RankingNotFinalized();
    error PrizesNotFinalized();
    error SeasonNotReady();
    error ConfigurationLocked();
    error RankingEngineAlreadyConfigured();
    error GameAlreadyPaused();
    error GameNotPaused();
    error EmptyPauseReason();

    event SeasonCreated(
        uint256 indexed seasonId,
        address indexed token,
        uint64 presaleStartTime,
        uint64 startTime,
        uint64 combatStartTime,
        uint64 endTime
    );
    event SeasonRankingEngineConfigured(uint256 indexed seasonId, address indexed rankingEngine);
    event SeasonClosureModulesConfigured(uint256 indexed seasonId, address productionEngine, address rankingEngine, address prizeVault);
    event SeasonCloseVerified(uint256 indexed seasonId, uint64 gameTimestamp, uint64 realTimestamp);
    event GamePaused(address indexed admin, uint64 realTimestamp, uint64 gameTimestamp, string reason);
    event GameResumed(address indexed admin, uint64 realTimestamp, uint64 gameTimestamp, uint64 pausedDuration, string reason);
    event SeasonModuleConfigured(
        uint256 indexed seasonId,
        address indexed module,
        bool canMint,
        bool canManageForce
    );

    constructor(address initialOwner) Ownable(initialOwner) {
        if (initialOwner == address(0)) revert ZeroAddress();
    }

    function isGamePaused() external view returns (bool) {
        return gamePaused;
    }

    /// @notice Virtual game clock. All game timers stop while the emergency pause is active.
    function gameTimestamp() public view returns (uint64) {
        uint256 elapsedPause = totalPausedSeconds;
        if (gamePaused) elapsedPause += block.timestamp - pausedAt;
        return uint64(block.timestamp - elapsedPause);
    }

    function pauseGame(string calldata reason) external onlyOwner {
        if (gamePaused) revert GameAlreadyPaused();
        if (bytes(reason).length == 0) revert EmptyPauseReason();
        _recordLatestEndedSeasonRealTimestamp();
        pausedAt = uint64(block.timestamp);
        gamePaused = true;
        emit GamePaused(msg.sender, uint64(block.timestamp), gameTimestamp(), reason);
    }

    function resumeGame(string calldata reason) external onlyOwner {
        if (!gamePaused) revert GameNotPaused();
        if (bytes(reason).length == 0) revert EmptyPauseReason();
        uint64 duration = uint64(block.timestamp) - pausedAt;
        totalPausedSeconds += duration;
        gamePaused = false;
        emit GameResumed(msg.sender, uint64(block.timestamp), gameTimestamp(), duration, reason);
        delete pausedAt;
    }

    /// @notice Returns the real-world timestamp at which the season's virtual clock reached its end.
    /// @dev If a pause occurs after season end, pauseGame snapshots this value before freezing the clock.
    function realSeasonEndTimestamp(uint256 seasonId) external view returns (uint64) {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        uint64 recorded = seasonEndRealTimestamp[seasonId];
        if (recorded != 0) return recorded;
        uint64 nowGame = gameTimestamp();
        if (nowGame < season.endTime) revert SeasonNotEnded();
        return uint64(block.timestamp - (nowGame - season.endTime));
    }

    /// @dev Only the newest season can still need its real end timestamp: a later season
    ///      cannot be created until this one is finalized and its timestamp has been recorded.
    ///      Keeping this O(1) avoids an ever-growing loop in the emergency pause path.
    function _recordLatestEndedSeasonRealTimestamp() internal {
        uint256 id = seasonCount;
        if (id == 0 || seasonEndRealTimestamp[id] != 0) return;
        Season storage season = seasons[id];
        uint64 nowGame = gameTimestamp();
        if (nowGame >= season.endTime) {
            seasonEndRealTimestamp[id] = uint64(block.timestamp - (nowGame - season.endTime));
        }
    }

    /// @notice Creates a season and its unique ERC-20 token.
    /// @dev A full 72-hour presale must be schedulable before startTime.
    function createSeason(
        string calldata tokenName,
        string calldata tokenSymbol,
        uint64 startTime
    ) external onlyOwner returns (uint256 seasonId, address tokenAddress) {
        if (gamePaused) revert ConfigurationLocked();
        uint64 nowGame = gameTimestamp();
        if (startTime <= nowGame) revert InvalidStartTime();
        if (startTime < nowGame + PRESALE_DURATION) revert InsufficientPresaleNotice();

        if (seasonCount != 0) {
            Season storage previous = seasons[seasonCount];
            if (!seasonCloseVerified[seasonCount]) revert PreviousSeasonNotClosed();
            if (startTime < nowGame + 2 * PRESALE_DURATION) revert InsufficientPresaleNotice();
            if (startTime < previous.endTime + 2 * PRESALE_DURATION) revert SeasonOverlap();
        }

        seasonId = ++seasonCount;
        uint64 endTime = startTime + SEASON_DURATION;

        SeasonToken token = new SeasonToken(address(this), seasonId, tokenName, tokenSymbol);
        tokenAddress = address(token);

        seasons[seasonId] = Season({token: tokenAddress, startTime: startTime, endTime: endTime});

        emit SeasonCreated(
            seasonId,
            tokenAddress,
            startTime - PRESALE_DURATION,
            startTime,
            startTime + PREPARATION_DURATION,
            endTime
        );
    }

    /// @notice Registers the modules required to prove a season is fully closed and its next sale is safe.
    function setSeasonClosureModules(
        uint256 seasonId,
        address productionEngine,
        address rankingEngine,
        address prizeVault
    ) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (gameTimestamp() >= season.startTime) revert ConfigurationLocked();
        if (productionEngine == address(0) || rankingEngine == address(0) || prizeVault == address(0)) revert ZeroAddress();
        if (!ISeasonClosePrizeVault(prizeVault).isSeasonReady(seasonId)) revert SeasonNotReady();
        closureModules[seasonId] = ClosureModules(productionEngine, rankingEngine, prizeVault);
        emit SeasonClosureModulesConfigured(seasonId, productionEngine, rankingEngine, prizeVault);
    }

    /// @notice Anyone may verify that every parcel, the ranking and the prize vault are fully finalized.
    function verifySeasonClose(uint256 seasonId) external {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        // Close verification is settlement-only; gameplay remains paused and the next sale stays closed.
        if (gameTimestamp() < season.endTime) revert SeasonNotEnded();
        if (seasonCloseVerified[seasonId]) revert PreviousSeasonNotClosed();

        ClosureModules storage modules = closureModules[seasonId];
        if (modules.productionEngine == address(0) || modules.rankingEngine == address(0) || modules.prizeVault == address(0)) {
            revert ClosureModulesNotConfigured();
        }
        if (!ISeasonCloseProduction(modules.productionEngine).allProductionFinalized()) revert ProductionNotFinalized();
        if (!ISeasonCloseRanking(modules.rankingEngine).finalized()) revert RankingNotFinalized();
        if (!ISeasonClosePrizeVault(modules.prizeVault).seasonFinalized(seasonId)) revert PrizesNotFinalized();

        seasonCloseVerified[seasonId] = true;
        emit SeasonCloseVerified(seasonId, gameTimestamp(), uint64(block.timestamp));
    }

    /// @notice Configures production/combat modules before the season starts.
    function setSeasonModule(
        uint256 seasonId,
        address module,
        bool canMint,
        bool canManageForce
    ) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (gameTimestamp() >= season.startTime) revert ConfigurationLocked();

        SeasonToken(season.token).setModule(module, canMint, canManageForce);
        emit SeasonModuleConfigured(seasonId, module, canMint, canManageForce);
    }

    /// @notice Configures the ranking observer before the season starts.
    function setSeasonRankingEngine(uint256 seasonId, address rankingEngine) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (gameTimestamp() >= season.startTime) revert ConfigurationLocked();
        if (rankingEngine == address(0)) revert ZeroAddress();
        if (SeasonToken(season.token).rankingEngine() != address(0)) revert RankingEngineAlreadyConfigured();
        SeasonToken(season.token).setRankingEngine(rankingEngine);
        emit SeasonRankingEngineConfigured(seasonId, rankingEngine);
    }

    /// @notice Returns a season only while its exact 72-hour presale window is open.
    /// @dev The next presale starts only after the previous season closes and a three-day inter-season pause ends.
    function nextSeasonForSale() external view returns (uint256) {
        if (gamePaused) return 0;
        uint256 nowGame = gameTimestamp();
        uint256 low = 1;
        uint256 high = seasonCount + 1;
        while (low < high) {
            uint256 mid = (low + high) / 2;
            if (seasons[mid].startTime <= nowGame) low = mid + 1;
            else high = mid;
        }

        // The most recently started season remains purchasable throughout Preparation,
        // even when a later season has already been scheduled.
        if (low > 1) {
            uint256 currentId = low - 1;
            Season storage current = seasons[currentId];
            if (
                nowGame >= current.startTime &&
                nowGame < uint256(current.startTime) + PREPARATION_DURATION
            ) {
                ClosureModules storage currentModules = closureModules[currentId];
                if (currentModules.prizeVault == address(0) || !ISeasonClosePrizeVault(currentModules.prizeVault).isSeasonReady(currentId)) return 0;
                return currentId;
            }
        }

        if (low > seasonCount) return 0;
        if (low > 1 && !seasonCloseVerified[low - 1]) return 0;
        Season storage candidate = seasons[low];
        uint256 presaleStart = uint256(candidate.startTime) - PRESALE_DURATION;
        if (nowGame < presaleStart || nowGame >= candidate.startTime) return 0;
        ClosureModules storage candidateModules = closureModules[low];
        if (candidateModules.prizeVault == address(0) || !ISeasonClosePrizeVault(candidateModules.prizeVault).isSeasonReady(low)) return 0;
        return low;
    }

    /// @notice Authorizes the per-season level-up module to burn upgrade payments.
    function setSeasonBurner(uint256 seasonId, address burner, bool enabled) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (gameTimestamp() >= season.startTime) revert ConfigurationLocked();
        SeasonToken(season.token).setBurner(burner, enabled);
    }

    function isPresaleOpen(uint256 seasonId) public view returns (bool) {
        if (gamePaused || this.nextSeasonForSale() != seasonId) return false;
        Season storage season = seasons[seasonId];
        return gameTimestamp() < season.startTime;
    }

    function isSeasonActive(uint256 seasonId) external view returns (bool) {
        if (gamePaused) return false;
        uint256 nowGame = gameTimestamp();
        Season storage season = seasons[seasonId];
        return season.token != address(0)
            && nowGame >= season.startTime
            && nowGame < season.endTime;
    }

    function isCombatActive(uint256 seasonId) external view returns (bool) {
        if (gamePaused) return false;
        uint256 nowGame = gameTimestamp();
        Season storage season = seasons[seasonId];
        return season.token != address(0)
            && nowGame >= uint256(season.startTime) + PREPARATION_DURATION
            && nowGame < season.endTime;
    }

    /// @notice Claims are open during Preparation and Conflict, and closed during Total War.
    function isClaimActive(uint256 seasonId) external view returns (bool) {
        if (gamePaused) return false;
        uint256 nowGame = gameTimestamp();
        Season storage season = seasons[seasonId];
        return season.token != address(0)
            && nowGame >= season.startTime
            && nowGame < uint256(season.startTime) + PREPARATION_DURATION + CONFLICT_DURATION;
    }

    function seasonState(uint256 seasonId) external view returns (SeasonState) {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) return SeasonState.None;
        if (gamePaused) return SeasonState.Paused;
        uint256 nowGame = gameTimestamp();
        if (nowGame < uint256(season.startTime) - PRESALE_DURATION) return SeasonState.Scheduled;
        if (nowGame < season.startTime) return SeasonState.Presale;
        if (nowGame < uint256(season.startTime) + PREPARATION_DURATION) {
            return SeasonState.Preparation;
        }
        if (nowGame < uint256(season.startTime) + PREPARATION_DURATION + CONFLICT_DURATION) {
            return SeasonState.Conflict;
        }
        if (nowGame < season.endTime) return SeasonState.TotalWar;
        return SeasonState.Ended;
    }
}
