// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev Test double proving the authoritative SeasonToken score ledger never depends on the auxiliary ranking module.
contract MockFailingRankingEngine {
    address public immutable seasonManager;
    address public immutable seasonToken;
    uint256 public immutable seasonId;

    error DeliberateRankingSyncFailure();

    constructor(address manager_, uint256 seasonId_, address token_) {
        seasonManager = manager_;
        seasonId = seasonId_;
        seasonToken = token_;
    }

    function updateScore(address, uint256) external pure {
        revert DeliberateRankingSyncFailure();
    }

    function finalized() external pure returns (bool) {
        return false;
    }
}
