// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MockWitnetRandomness {
    mapping(uint256 => bool) public randomized;
    mapping(uint256 => bool) public failed;
    uint256 public fee = 1;
    uint256 public lastRequestBlock;

    function setFee(uint256 fee_) external {
        fee = fee_;
    }

    function estimateRandomizeFee(uint256) external view returns (uint256) {
        return fee;
    }

    function randomize() external payable returns (uint256) {
        require(msg.value >= fee, "INSUFFICIENT_FEE");
        lastRequestBlock = block.number;
        return fee;
    }

    function setRandomized(uint256 blockNumber, bool ready) external {
        randomized[blockNumber] = ready;
    }

    function setFailed(uint256 blockNumber, bool failed_) external {
        failed[blockNumber] = failed_;
    }

    function isRandomized(uint256 blockNumber) external view returns (bool) {
        return randomized[blockNumber];
    }

    function random(uint32 range, uint256 nonce, uint256 blockNumber) external view returns (uint32) {
        require(randomized[blockNumber], "NOT_RANDOMIZED");
        require(!failed[blockNumber], "RANDOMNESS_FAILED");
        require(range > 0, "ZERO_RANGE");
        return uint32(uint256(keccak256(abi.encode(nonce, blockNumber))) % range);
    }
}

interface ITestWitnetProvider {
    function requestRandomness(uint256 userRequestId) external returns (uint256);
    function fulfillRandomness(uint256 requestId) external;
}

contract MockRandomnessConsumer {
    uint256 public lastRequestId;
    uint256 public lastRandomWord;

    function request(address provider, uint256 userRequestId) external returns (uint256 requestId) {
        requestId = ITestWitnetProvider(provider).requestRandomness(userRequestId);
        lastRequestId = requestId;
    }

    function fulfillRandomness(uint256 requestId, uint256 randomWord) external {
        require(requestId == lastRequestId, "WRONG_REQUEST");
        lastRandomWord = randomWord;
    }
}

contract MockBatchRandomnessConsumer {
    uint256 public firstRequestId;
    uint256 public secondRequestId;

    function requestTwice(address provider) external {
        firstRequestId = ITestWitnetProvider(provider).requestRandomness(201);
        secondRequestId = ITestWitnetProvider(provider).requestRandomness(202);
    }

    function fulfillRandomness(uint256, uint256) external {}
}
