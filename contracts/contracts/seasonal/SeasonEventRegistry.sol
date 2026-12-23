// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";

interface ISeasonEventClock {
    function gameTimestamp() external view returns (uint64);
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
}

/// @notice Hidden seasonal event registry. It stores dates, participation limits and metadata only;
/// it never changes production, combat, token supply, inventory, ranking or prize rules.
contract SeasonEventRegistry is Ownable {
    struct EventConfig {
        uint64 startTime;
        uint64 endTime;
        uint32 maxParticipants;
        uint32 registeredCount;
        uint16 declaredBonusBps;
        bytes32 contentHash;
        bytes32 rewardConfigHash;
        bool active;
        bool exists;
    }

    ISeasonEventClock public immutable seasonManager;
    uint256 public immutable seasonId;
    uint256 public nextEventId = 1;
    bool public eventsEnabled;

    mapping(uint256 => EventConfig) public events;
    mapping(uint256 => mapping(address => bool)) public registered;

    error ZeroAddress();
    error InvalidSeason();
    error InvalidEvent();
    error EventsDisabled();
    error EventInactive();
    error RegistrationClosed();
    error AlreadyRegistered();
    error EventFull();
    error UnknownEvent();

    event EventsEnabledUpdated(bool enabled);
    event EventCreated(
        uint256 indexed eventId,
        uint64 startTime,
        uint64 endTime,
        uint32 maxParticipants,
        uint16 declaredBonusBps,
        bytes32 contentHash,
        bytes32 rewardConfigHash
    );
    event EventStatusUpdated(uint256 indexed eventId, bool active);
    event EventRegistered(uint256 indexed eventId, address indexed player, uint32 registeredCount);

    constructor(address initialOwner, address seasonManager_, uint256 seasonId_) Ownable(initialOwner) {
        if (initialOwner == address(0) || seasonManager_ == address(0)) revert ZeroAddress();
        (address tokenAddress, uint64 startTime, uint64 endTime) =
            ISeasonEventClock(seasonManager_).seasons(seasonId_);
        if (tokenAddress == address(0) || endTime <= startTime) revert InvalidSeason();
        seasonManager = ISeasonEventClock(seasonManager_);
        seasonId = seasonId_;
    }

    function setEventsEnabled(bool enabled) external onlyOwner {
        eventsEnabled = enabled;
        emit EventsEnabledUpdated(enabled);
    }

    function createEvent(
        uint64 startTime,
        uint64 endTime,
        uint32 maxParticipants,
        uint16 declaredBonusBps,
        bytes32 contentHash,
        bytes32 rewardConfigHash
    ) external onlyOwner returns (uint256 eventId) {
        (, uint64 seasonStart, uint64 seasonEnd) = seasonManager.seasons(seasonId);
        if (
            startTime < seasonStart ||
            startTime <= seasonManager.gameTimestamp() ||
            endTime > seasonEnd ||
            endTime <= startTime ||
            maxParticipants == 0 ||
            contentHash == bytes32(0)
        ) revert InvalidEvent();

        eventId = nextEventId++;
        events[eventId] = EventConfig({
            startTime: startTime,
            endTime: endTime,
            maxParticipants: maxParticipants,
            registeredCount: 0,
            declaredBonusBps: declaredBonusBps,
            contentHash: contentHash,
            rewardConfigHash: rewardConfigHash,
            active: false,
            exists: true
        });
        emit EventCreated(
            eventId, startTime, endTime, maxParticipants,
            declaredBonusBps, contentHash, rewardConfigHash
        );
    }

    function setEventActive(uint256 eventId, bool active) external onlyOwner {
        EventConfig storage item = events[eventId];
        if (!item.exists) revert UnknownEvent();
        if (active && seasonManager.gameTimestamp() >= item.startTime) revert RegistrationClosed();
        item.active = active;
        emit EventStatusUpdated(eventId, active);
    }

    function register(uint256 eventId) external {
        if (!eventsEnabled) revert EventsDisabled();
        if (!seasonManager.isSeasonActive(seasonId)) revert RegistrationClosed();
        EventConfig storage item = events[eventId];
        if (!item.exists) revert UnknownEvent();
        if (!item.active) revert EventInactive();
        uint64 nowGame = seasonManager.gameTimestamp();
        if (nowGame < item.startTime || nowGame >= item.endTime) revert RegistrationClosed();
        if (registered[eventId][msg.sender]) revert AlreadyRegistered();
        if (item.registeredCount >= item.maxParticipants) revert EventFull();

        registered[eventId][msg.sender] = true;
        item.registeredCount += 1;
        emit EventRegistered(eventId, msg.sender, item.registeredCount);
    }
}
