// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal interface for the official Witnet randomness appliance.
interface IWitnetRandomness {
    function estimateRandomizeFee(uint256 gasPrice) external view returns (uint256);
    function randomize() external payable returns (uint256);
    function isRandomized(uint256 blockNumber) external view returns (bool);
    function random(uint32 range, uint256 nonce, uint256 blockNumber) external view returns (uint32);
}

interface IRandomnessConsumerCallback {
    function fulfillRandomness(uint256 requestId, uint256 randomWord) external;
}

/// @notice Permissionless delivery adapter for Witnet Randomness on World Chain.
/// @dev The adapter never creates entropy. It requests Witnet entropy and only derives
///      per-request values from Witnet's on-chain random() helper.
contract WitnetRandomnessProvider {
    uint32 public constant RANDOM_RANGE = 10_000;

    struct Request {
        address consumer;
        uint256 requestBlock;
        uint256 nonce;
        bool pending;
    }

    IWitnetRandomness public immutable witnet;
    address public immutable owner;
    uint256 public nextRequestId = 1;
    uint256 public pendingRequestCount;

    mapping(address => bool) public authorizedConsumers;
    mapping(uint256 => Request) public requests;

    error ZeroAddress();
    error OnlyOwner();
    error UnauthorizedConsumer();
    error UnknownRequest();
    error RandomnessNotReady();
    error RandomnessStillAvailable();
    error NoPendingRequests();

    event ConsumerAuthorizationChanged(address indexed consumer, bool authorized);
    event RandomnessRequested(
        uint256 indexed requestId,
        uint256 indexed userRequestId,
        address indexed consumer,
        uint256 requestBlock,
        uint256 fee
    );
    event RandomnessDelivered(uint256 indexed requestId, address indexed consumer, uint256 randomWord);
    event FailedRandomnessCleared(uint256 indexed requestId, address indexed consumer);

    constructor(address owner_, address witnet_) {
        if (owner_ == address(0) || witnet_ == address(0)) revert ZeroAddress();
        owner = owner_;
        witnet = IWitnetRandomness(witnet_);
    }

    receive() external payable {}

    function setConsumer(address consumer, bool authorized) external {
        if (msg.sender != owner) revert OnlyOwner();
        if (consumer == address(0)) revert ZeroAddress();
        authorizedConsumers[consumer] = authorized;
        emit ConsumerAuthorizationChanged(consumer, authorized);
    }

    /// @notice Requests a new Witnet randomization. The provider must be pre-funded.
    /// @dev Witnet posts at most one effective request per EVM block. Multiple requests
    ///      in that block use distinct nonces over the same unpredictable seed.
    function requestRandomness(uint256 userRequestId) external returns (uint256 requestId) {
        if (!authorizedConsumers[msg.sender]) revert UnauthorizedConsumer();

        uint256 requestBlock = block.number;
        uint256 fee = witnet.estimateRandomizeFee(tx.gasprice);
        uint256 paid = witnet.randomize{value: fee}();

        requestId = nextRequestId++;
        uint256 nonce = uint256(
            keccak256(abi.encode(address(this), requestId, userRequestId, msg.sender))
        );
        requests[requestId] = Request({
            consumer: msg.sender,
            requestBlock: requestBlock,
            nonce: nonce,
            pending: true
        });
        pendingRequestCount += 1;

        emit RandomnessRequested(requestId, userRequestId, msg.sender, requestBlock, paid);
    }

    /// @notice Anyone can deliver a completed result; the caller cannot choose the value.
    function fulfillRandomness(uint256 requestId) external {
        Request memory request = requests[requestId];
        if (!request.pending) revert UnknownRequest();
        if (!witnet.isRandomized(request.requestBlock)) revert RandomnessNotReady();

        uint256 randomWord = uint256(
            witnet.random(RANDOM_RANGE, request.nonce, request.requestBlock)
        );

        delete requests[requestId];
        pendingRequestCount -= 1;

        IRandomnessConsumerCallback(request.consumer).fulfillRandomness(requestId, randomWord);
        emit RandomnessDelivered(requestId, request.consumer, randomWord);
    }


    /// @notice Clears a Witnet request that was reported but failed to produce a usable seed.
    /// @dev CombatEngine will independently expire and release the associated attack escrow.
    function clearFailedRequest(uint256 requestId) external {
        Request memory request = requests[requestId];
        if (!request.pending) revert UnknownRequest();
        if (!witnet.isRandomized(request.requestBlock)) revert RandomnessNotReady();

        try witnet.random(RANDOM_RANGE, request.nonce, request.requestBlock) returns (uint32) {
            revert RandomnessStillAvailable();
        } catch {
            delete requests[requestId];
            pendingRequestCount -= 1;
            emit FailedRandomnessCleared(requestId, request.consumer);
        }
    }

    /// @notice Recovers unused prefunded balance only when no requests are pending.
    function withdrawSurplus(address payable recipient) external {
        if (msg.sender != owner) revert OnlyOwner();
        if (recipient == address(0)) revert ZeroAddress();
        if (pendingRequestCount != 0) revert NoPendingRequests();
        (bool ok,) = recipient.call{value: address(this).balance}("");
        require(ok, "WITHDRAW_FAILED");
    }
}
