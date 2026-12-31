// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract MockWldNativeEthAdapter {
    address public immutable token;
    address public lastRecipient;
    constructor(address tokenAddress) { token = tokenAddress; }
    receive() external payable {}
    function fund() external payable {}
    function swapWldForNativeEth(uint256 amountIn, uint256 minEthOut, uint256)
        external returns (uint256 ethOut)
    {
        require(IERC20(token).transferFrom(msg.sender, address(this), amountIn), "WLD transfer failed");
        (bool ok,) = payable(msg.sender).call{value: minEthOut}("");
        require(ok, "native transfer failed");
        lastRecipient = msg.sender;
        return minEthOut;
    }
}
