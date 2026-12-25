// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IRandomnessConsumer {
    function fulfillRandomness(uint256 requestId, uint256 randomWord) external;
}

/// @notice Local-test-only provider. Never use this contract as a production randomness source.
contract MockRandomnessProvider {
    address public immutable owner;
    uint256 public nextRequestId = 1;
    mapping(uint256 => address) public consumers;

    error OnlyOwner();
    error ZeroAddress();

    constructor(address owner_) {
        if (owner_ == address(0)) revert ZeroAddress();
        owner = owner_;
    }

    function requestRandomness(uint256) external returns (uint256 requestId) {
        requestId = nextRequestId++;
        consumers[requestId] = msg.sender;
    }

    function fulfill(uint256 requestId, uint256 randomWord) external {
        if (msg.sender != owner) revert OnlyOwner();
        address consumer = consumers[requestId];
        if (consumer == address(0)) revert ZeroAddress();
        delete consumers[requestId];
        IRandomnessConsumer(consumer).fulfillRandomness(requestId, randomWord);
    }
}
