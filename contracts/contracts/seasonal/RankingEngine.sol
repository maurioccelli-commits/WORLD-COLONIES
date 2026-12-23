// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IRankingSeasonManager {
    function owner() external view returns (address);
    function gameTimestamp() external view returns (uint64);
    function isGamePaused() external view returns (bool);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

interface IRankingProductionFinalizer {
    function seasonId() external view returns (uint256);
    function allProductionFinalized() external view returns (bool);
}

/// @notice On-chain indexed max-heap of eligible balances; finalizes only the configured top N.
/// @dev Score changes are supplied exclusively by the season's immutable ranking observer.
contract RankingEngine {
    uint256 public constant MAX_WINNERS = 30;

    struct Entry {
        address account;
        uint256 score;
    }

    address public immutable seasonManager;
    address public immutable seasonToken;
    address public productionEngine;
    uint256 public immutable seasonId;
    uint8 public immutable maxWinners;
    uint64 public immutable seasonEnd;
    bool public finalized;

    Entry[] private _heap;
    mapping(address => uint256) public heapIndexPlusOne;
    mapping(address => uint256) public scores;
    mapping(uint256 => uint256) public scoreCounts;
    uint256 public cutoffTieScore;
    uint256 public cutoffTieStartRank;
    uint256 public cutoffTieCount;

    address[] private _winners;
    uint256[] private _winnerScores;

    error ZeroAddress();
    error InvalidSeason();
    error InvalidWinnerCount();
    error OnlySeasonToken();
    error SeasonNotEnded();
    error AlreadyFinalized();
    error OnlySeasonOwner();
    error ProductionEngineAlreadyConfigured();
    error ProductionNotFinalized();

    event ScoreUpdated(address indexed account, uint256 oldScore, uint256 newScore);
    event RankingFinalized(uint256 winnerCount, uint256 seasonId);
    event ProductionEngineConfigured(address indexed productionEngine);

    constructor(address manager_, uint256 seasonId_, uint8 maxWinners_) {
        if (manager_ == address(0)) revert ZeroAddress();
        if (maxWinners_ == 0 || maxWinners_ > MAX_WINNERS) revert InvalidWinnerCount();
        (address tokenAddress, uint64 startTime, uint64 endTime) =
            IRankingSeasonManager(manager_).seasons(seasonId_);
        if (tokenAddress == address(0) || endTime <= startTime) revert InvalidSeason();

        seasonManager = manager_;
        seasonToken = tokenAddress;
        seasonId = seasonId_;
        maxWinners = maxWinners_;
        seasonEnd = endTime;
    }

    /// @notice The season owner wires the finalizer before the season starts.
    function setProductionEngine(address productionEngine_) external {
        if (msg.sender != IRankingSeasonManager(seasonManager).owner()) revert OnlySeasonOwner();
        if (productionEngine != address(0)) revert ProductionEngineAlreadyConfigured();
        if (productionEngine_ == address(0)) revert ZeroAddress();
        (, uint64 startTime,) = IRankingSeasonManager(seasonManager).seasons(seasonId);
        if (IRankingSeasonManager(seasonManager).gameTimestamp() >= startTime) revert SeasonNotEnded();
        if (IRankingProductionFinalizer(productionEngine_).seasonId() != seasonId) revert InvalidSeason();
        productionEngine = productionEngine_;
        emit ProductionEngineConfigured(productionEngine_);
    }

    /// @notice Called by SeasonToken whenever an eligible balance changes, including final settlement.
    function updateScore(address account, uint256 newScore) external {
        if (msg.sender != seasonToken) revert OnlySeasonToken();
        if (finalized) return;
        if (account == address(0)) revert ZeroAddress();

        uint256 oldScore = scores[account];
        if (oldScore == newScore) return;

        scores[account] = newScore;
        if (oldScore != 0) scoreCounts[oldScore] -= 1;
        if (newScore != 0) scoreCounts[newScore] += 1;
        uint256 indexPlusOne = heapIndexPlusOne[account];

        if (newScore == 0) {
            if (indexPlusOne != 0) _removeAt(indexPlusOne - 1);
        } else if (indexPlusOne == 0) {
            _heap.push(Entry({account: account, score: newScore}));
            uint256 newIndex = _heap.length - 1;
            heapIndexPlusOne[account] = newIndex + 1;
            _siftUp(newIndex);
        } else {
            uint256 index = indexPlusOne - 1;
            _heap[index].score = newScore;
            if (newScore > oldScore) _siftUp(index);
            else _siftDown(index);
        }

        emit ScoreUpdated(account, oldScore, newScore);
    }

    /// @notice Materializes the top N once the immutable season end has passed.
    /// @dev Equal scores are ordered by ascending wallet address for deterministic display.
    function finalize() external {
        // Final ranking is a close-out operation and may proceed during a pause after season end.
        if (IRankingSeasonManager(seasonManager).gameTimestamp() < seasonEnd) revert SeasonNotEnded();
        if (finalized) revert AlreadyFinalized();
        if (
            productionEngine == address(0) ||
            !IRankingProductionFinalizer(productionEngine).allProductionFinalized()
        ) revert ProductionNotFinalized();
        finalized = true;

        uint256 count = _heap.length < maxWinners ? _heap.length : maxWinners;
        for (uint256 i; i < count; ++i) {
            Entry memory best = _popBest();
            _winners.push(best.account);
            _winnerScores.push(best.score);
        }
        if (count != 0) {
            cutoffTieScore = _winnerScores[count - 1];
            uint256 firstTieRank = count - 1;
            while (firstTieRank != 0 && _winnerScores[firstTieRank - 1] == cutoffTieScore) {
                firstTieRank -= 1;
            }
            cutoffTieStartRank = firstTieRank;
            cutoffTieCount = scoreCounts[cutoffTieScore];
        }

        emit RankingFinalized(count, seasonId);
    }

    /// @notice True for every wallet tied at the prize cutoff, including tied wallets beyond the top-N preview.
    function isCutoffTieMember(address account) external view returns (bool) {
        return finalized && cutoffTieCount != 0 && scores[account] == cutoffTieScore;
    }

    function heapLength() external view returns (uint256) {
        return _heap.length;
    }

    function winnerCount() external view returns (uint256) {
        return _winners.length;
    }

    function winnerAt(uint256 rank) external view returns (address account, uint256 score) {
        return (_winners[rank], _winnerScores[rank]);
    }

    function heapEntryAt(uint256 index) external view returns (address account, uint256 score) {
        Entry storage entry = _heap[index];
        return (entry.account, entry.score);
    }

    function _higherPriority(Entry storage a, Entry storage b) internal view returns (bool) {
        if (a.score != b.score) return a.score > b.score;
        return uint160(a.account) < uint160(b.account);
    }

    function _swap(uint256 a, uint256 b) internal {
        Entry memory temp = _heap[a];
        _heap[a] = _heap[b];
        _heap[b] = temp;
        heapIndexPlusOne[_heap[a].account] = a + 1;
        heapIndexPlusOne[_heap[b].account] = b + 1;
    }

    function _siftUp(uint256 index) internal {
        while (index != 0) {
            uint256 parent = (index - 1) / 2;
            if (!_higherPriority(_heap[index], _heap[parent])) break;
            _swap(index, parent);
            index = parent;
        }
    }

    function _siftDown(uint256 index) internal {
        uint256 length = _heap.length;
        while (true) {
            uint256 left = index * 2 + 1;
            uint256 right = left + 1;
            uint256 best = index;
            if (left < length && _higherPriority(_heap[left], _heap[best])) best = left;
            if (right < length && _higherPriority(_heap[right], _heap[best])) best = right;
            if (best == index) break;
            _swap(index, best);
            index = best;
        }
    }

    function _removeAt(uint256 index) internal {
        address removed = _heap[index].account;
        uint256 lastIndex = _heap.length - 1;
        delete heapIndexPlusOne[removed];

        if (index == lastIndex) {
            _heap.pop();
            return;
        }

        Entry memory last = _heap[lastIndex];
        _heap.pop();
        _heap[index] = last;
        heapIndexPlusOne[last.account] = index + 1;

        if (index != 0 && _higherPriority(_heap[index], _heap[(index - 1) / 2])) {
            _siftUp(index);
        } else {
            _siftDown(index);
        }
    }

    function _popBest() internal returns (Entry memory best) {
        best = _heap[0];
        _removeAt(0);
    }
}
