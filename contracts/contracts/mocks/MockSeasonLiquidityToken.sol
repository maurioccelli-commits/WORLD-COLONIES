// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Test token that mirrors the treasury-allocation getters exposed by SeasonToken.
contract MockSeasonLiquidityToken is ERC20 {
    address public liquidityTreasury;
    uint256 public liquidityMinted;

    constructor() ERC20("Mock Season Token", "mCLY") {}

    function configureLiquidityTreasury(address treasury, uint256 amount) external {
        require(liquidityTreasury == address(0) && treasury != address(0), "already configured");
        liquidityTreasury = treasury;
        liquidityMinted = amount;
        _mint(treasury, amount);
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
