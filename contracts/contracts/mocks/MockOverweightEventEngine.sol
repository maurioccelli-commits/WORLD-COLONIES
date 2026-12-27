// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IMockEventManager {
    function owner() external view returns (address);
}

contract MockOverweightEventEngine {
    address public immutable seasonManager;

    constructor(address manager_) {
        seasonManager = manager_;
    }

    function owner() external view returns (address) {
        return IMockEventManager(seasonManager).owner();
    }

    function weightedProductionSeconds(uint256, uint64 from, uint64 to) external pure returns (uint256) {
        return uint256(to - from) * 100_001;
    }
}
