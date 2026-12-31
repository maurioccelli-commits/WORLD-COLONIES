// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockAdapterToken is ERC20 {
    constructor() ERC20("Mock WLD", "WLD") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

contract MockAdapterWeth is ERC20 {
    constructor() ERC20("Mock WETH", "WETH") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
    function withdraw(uint256 amount) external {
        _burn(msg.sender, amount);
        (bool ok,) = payable(msg.sender).call{value: amount}("");
        require(ok, "ETH transfer failed");
    }
    receive() external payable {}
}

contract MockSwapRouter02 {
    MockAdapterToken public immutable wld;
    MockAdapterWeth public immutable weth;
    uint256 public output;
    constructor(address wldToken, address wethToken) {
        wld = MockAdapterToken(wldToken);
        weth = MockAdapterWeth(payable(wethToken));
    }
    function setOutput(uint256 value) external { output = value; }
    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut) {
        require(params.tokenIn == address(wld) && params.tokenOut == address(weth), "wrong pair");
        require(params.fee == 3000, "wrong fee");
        require(wld.transferFrom(msg.sender, address(this), params.amountIn), "WLD transfer failed");
        amountOut = output;
        require(amountOut >= params.amountOutMinimum, "too little output");
        weth.mint(params.recipient, amountOut);
    }
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }
}
