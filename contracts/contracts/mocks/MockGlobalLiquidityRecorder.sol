// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract MockGlobalLiquidityRecorder {
    IERC20 public immutable wld;
    uint256 public totalSalesUnits;
    uint256 public totalWldReceived;

    constructor(address wld_) { wld = IERC20(wld_); }

    function recordSaleUnits(uint256 units, uint256 liquidityWldAmount) external {
        require(units != 0, "zero units");
        require(wld.balanceOf(address(this)) >= totalWldReceived + liquidityWldAmount, "WLD not received");
        totalSalesUnits += units;
        totalWldReceived += liquidityWldAmount;
    }
}
