// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface IGlobalLiquidityRecorder {
    function recordSaleUnits(uint256 units, uint256 liquidityWldAmount) external;
}

/// @dev Test-only adapter that mirrors the atomic transfer + callback made by each sale module.
contract MockLiquiditySaleModule {
    IERC20 public immutable wld;
    IGlobalLiquidityRecorder public immutable manager;

    constructor(address wld_, address manager_) {
        wld = IERC20(wld_);
        manager = IGlobalLiquidityRecorder(manager_);
    }

    function report(uint256 units, uint256 liquidityAmount) external {
        require(wld.transfer(address(manager), liquidityAmount), "WLD transfer failed");
        manager.recordSaleUnits(units, liquidityAmount);
    }
}
