// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IRankingSeasonManager {
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool);
    function seasonLandNFT(uint256 seasonId) external view returns (address);
}

interface IRankingSeasonToken {
    function productionFinalized() external view returns (bool);
    function rankingScoreOf(address account) external view returns (uint256);
}

interface IRankingSeasonLandNFT {
    function purchasedLandCountOf(address account) external view returns (uint256);
}

/// @notice On-chain indexed max-heap of earned ranking points; finalizes only the configured top N.
/// @dev Points are earned from claimed production and valid non-zero thefts. Parcel ownership is a separate game requirement.
contract RankingEngine {
    uint256 public constant MAX_WINNERS = 100;
    uint256 public constant MAX_FINALIZE_BATCH = 250;

    struct Entry {
        address account;
        uint256 score;
    }

    address public immutable seasonManager;
    address public immutable seasonToken;
    uint256 public immutable seasonId;
    uint8 public immutable maxWinners;
    uint64 public immutable seasonEnd;
    bool public finalized;
    bool public finalizationStarted;
    uint256 public finalizationTargetCount;
    uint256 public finalizationCutoffScore;

    Entry[] private _heap;
    mapping(address => uint256) public heapIndexPlusOne;
    mapping(address => uint256) public scores;

    address[] private _winners;
    uint256[] private _winnerScores;

    error ZeroAddress();
    error InvalidSeason();
    error InvalidWinnerCount();
    error OnlySeasonToken();
    error SeasonNotEnded();
    error ProductionNotFinalized();
    error AlreadyFinalized();
    error InvalidBatchSize();
    error ModulePaused();

    event ScoreUpdated(address indexed account, uint256 oldScore, uint256 newScore);
    event RankingFinalized(uint256 winnerCount, uint256 seasonId);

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

    /// @notice Called by SeasonToken only when verified production or stolen production adds ranking score.
    function updateScore(address account, uint256 newScore) external {
        if (msg.sender != seasonToken) revert OnlySeasonToken();
        // Final production credits are minted after seasonEnd. Freeze only once the
        // production engine has completed every parcel and ranking finalization starts.
        if (finalizationStarted || finalized) return;
        if (account == address(0)) revert ZeroAddress();

        _setScore(account, _rankableScore(account, newScore));
    }

    /// @notice Reconciles already-earned score immediately after the first parcel purchase.
    /// @dev Permissionless; called atomically by the land-sale contract after minting the parcel.
    function refreshAccount(address account) external {
        if (finalizationStarted || finalized) return;
        if (account == address(0)) revert ZeroAddress();
        _setScore(account, _rankableScore(account, IRankingSeasonToken(seasonToken).rankingScoreOf(account)));
    }

    function _rankableScore(address account, uint256 proposedScore) internal view returns (uint256) {
        address landAddress = IRankingSeasonManager(seasonManager).seasonLandNFT(seasonId);
        if (landAddress == address(0)) return 0;
        if (IRankingSeasonLandNFT(landAddress).purchasedLandCountOf(account) == 0) return 0;
        return proposedScore;
    }

    function _setScore(address account, uint256 newScore) internal {
        uint256 oldScore = scores[account];
        if (oldScore == newScore) return;
        scores[account] = newScore;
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

    /// @notice Processes one bounded batch of the final ranking after the season closes.
    /// @dev Every wallet tied at the last paid position is included across as many calls as needed.
    function finalize() external {
        if (block.timestamp < seasonEnd) revert SeasonNotEnded();
        if (!IRankingSeasonToken(seasonToken).productionFinalized()) revert ProductionNotFinalized();
        _continueFinalization(MAX_FINALIZE_BATCH);
    }

    function continueFinalization(uint256 maxEntries) external {
        _continueFinalization(maxEntries);
    }

    function _continueFinalization(uint256 maxEntries) internal {
        if (!IRankingSeasonManager(seasonManager).isModuleOperational(seasonId, 5)) revert ModulePaused();
        if (block.timestamp < seasonEnd) revert SeasonNotEnded();
        if (!IRankingSeasonToken(seasonToken).productionFinalized()) revert ProductionNotFinalized();
        if (finalized) revert AlreadyFinalized();
        if (maxEntries == 0 || maxEntries > MAX_FINALIZE_BATCH) revert InvalidBatchSize();

        if (!finalizationStarted) {
            finalizationStarted = true;
            finalizationTargetCount = _heap.length < maxWinners ? _heap.length : maxWinners;
        }

        uint256 processed;
        while (processed < maxEntries) {
            if (_winners.length < finalizationTargetCount) {
                if (_heap.length == 0) break;
                Entry memory best = _popBest();
                _winners.push(best.account);
                _winnerScores.push(best.score);
                if (_winners.length == finalizationTargetCount) {
                    finalizationCutoffScore = best.score;
                }
            } else {
                // The final paid score may have an arbitrarily large tie group.
                // Drain only this call's bounded number of entries.
                if (_heap.length == 0 || _heap[0].score != finalizationCutoffScore) break;
                Entry memory tied = _popBest();
                _winners.push(tied.account);
                _winnerScores.push(tied.score);
            }
            ++processed;
        }

        if (
            finalizationTargetCount == 0 ||
            (
                _winners.length >= finalizationTargetCount &&
                (_heap.length == 0 || _heap[0].score != finalizationCutoffScore)
            )
        ) {
            finalized = true;
            emit RankingFinalized(_winners.length, seasonId);
        }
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

    /// @notice Returns the current live top entries without mutating the heap.
    /// @dev Uses a bounded frontier over heap nodes: O(limit log limit), independent of wallet count.
    function topEntries(uint256 limit)
        external
        view
        returns (address[] memory accounts, uint256[] memory entryScores)
    {
        if (limit > maxWinners) revert InvalidWinnerCount();
        uint256 count = limit < _heap.length ? limit : _heap.length;
        accounts = new address[](count);
        entryScores = new uint256[](count);
        if (count == 0) return (accounts, entryScores);

        uint256[] memory frontier = new uint256[](count + 1);
        uint256 frontierLength = 1;
        frontier[0] = 0;

        for (uint256 resultIndex; resultIndex < count; ++resultIndex) {
            uint256 bestIndex = frontier[0];
            Entry storage best = _heap[bestIndex];
            accounts[resultIndex] = best.account;
            entryScores[resultIndex] = best.score;

            --frontierLength;
            if (frontierLength != 0) {
                frontier[0] = frontier[frontierLength];
                uint256 cursor;
                while (true) {
                    uint256 left = cursor * 2 + 1;
                    if (left >= frontierLength) break;
                    uint256 right = left + 1;
                    uint256 child = left;
                    if (
                        right < frontierLength &&
                        _higherPriority(_heap[frontier[right]], _heap[frontier[left]])
                    ) child = right;
                    if (!_higherPriority(_heap[frontier[child]], _heap[frontier[cursor]])) break;
                    (frontier[cursor], frontier[child]) = (frontier[child], frontier[cursor]);
                    cursor = child;
                }
            }

            uint256 leftChild = bestIndex * 2 + 1;
            uint256 rightChild = leftChild + 1;
            if (leftChild < _heap.length) {
                frontier[frontierLength] = leftChild;
                _siftFrontierUp(frontier, frontierLength);
                ++frontierLength;
            }
            if (rightChild < _heap.length) {
                frontier[frontierLength] = rightChild;
                _siftFrontierUp(frontier, frontierLength);
                ++frontierLength;
            }
        }
    }

    function _siftFrontierUp(uint256[] memory frontier, uint256 index) private view {
        while (index != 0) {
            uint256 parent = (index - 1) / 2;
            if (!_higherPriority(_heap[frontier[index]], _heap[frontier[parent]])) break;
            (frontier[index], frontier[parent]) = (frontier[parent], frontier[index]);
            index = parent;
        }
    }

    function _higherPriority(Entry storage a, Entry storage b) internal view returns (bool) {
        if (a.score != b.score) return a.score > b.score;
        return uint160(a.account) < uint160(b.account); // stable display order only; no prize advantage.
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
