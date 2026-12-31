// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockWLD is ERC20 {
    constructor() ERC20("Mock WLD", "mWLD") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

contract MockEthUsdFeed {
    uint8 public immutable decimals;
    int256 public answer;
    uint256 public updatedAt;
    constructor(int256 initialAnswer, uint8 feedDecimals) {
        answer = initialAnswer;
        decimals = feedDecimals;
        updatedAt = block.timestamp;
    }
    function setUpdatedAt(uint256 value) external { updatedAt = value; }
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, updatedAt, updatedAt, 1);
    }
}

contract MockWldNativeEthAdapter {
    address public immutable token;
    address public lastRecipient;
    constructor(address tokenAddress) { token = tokenAddress; }
    receive() external payable {}
    function fund() external payable {}
    function swapWldForNativeEth(uint256 amountIn, uint256 minEthOut, uint256)
        external returns (uint256 ethOut)
    {
        (bool ok,) = payable(msg.sender).call{value: minEthOut}("");
        require(ok, "native transfer failed");
        lastRecipient = msg.sender;
        return minEthOut;
    }
}
