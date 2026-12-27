// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IRankingBatchTarget {
    function updateScore(address account, uint256 newScore) external;
}

contract MockRankingLandNFT {
    function purchasedLandCountOf(address) external pure returns (uint256) { return 1; }
}

contract MockRankingSeasonManager {
    address public immutable token;
    uint64 public immutable startTime;
    uint64 public immutable endTime;
    address public immutable landNFT;

    constructor(address token_, uint64 start_, uint64 end_) {
        token = token_;
        startTime = start_;
        endTime = end_;
        landNFT = address(new MockRankingLandNFT());
    }

    function seasons(uint256)
        external
        view
        returns (address tokenAddress, uint64 start, uint64 end)
    {
        return (token, startTime, endTime);
    }

    function seasonLandNFT(uint256) external view returns (address) { return landNFT; }

    function isModuleOperational(uint256, uint8) external pure returns (bool) {
        return true;
    }
}

contract RankingUpdateBatcher {
    bool public productionFinalized;

    function markProductionFinalized() external {
        productionFinalized = true;
    }

    function updateMany(address ranking, address[] calldata accounts, uint256[] calldata scores) external {
        require(accounts.length == scores.length, "length mismatch");
        for (uint256 i; i < accounts.length; ++i) {
            IRankingBatchTarget(ranking).updateScore(accounts[i], scores[i]);
        }
    }
}
