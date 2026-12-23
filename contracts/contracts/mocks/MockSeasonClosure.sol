// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Test-only closure/readiness adapter for SeasonManager lifecycle tests.
contract MockSeasonClosure {
    function seasonId() external pure returns (uint256) { return 1; }
    function allProductionFinalized() external pure returns (bool) { return true; }
    function finalized() external pure returns (bool) { return true; }
    function seasonFinalized(uint256) external pure returns (bool) { return true; }
    function isSeasonReady(uint256) external pure returns (bool) { return true; }
}
