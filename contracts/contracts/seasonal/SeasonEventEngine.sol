// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IEventSeasonManager {
    function owner() external view returns (address);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

/// @notice Extensible, on-chain schedule of time-bounded events for individual seasons.
/// @dev ProductionEngine applies these multipliers only to production seconds inside each event window.
contract SeasonEventEngine {
    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_EVENTS_PER_SEASON = 32;
    uint32 public constant MIN_PRODUCTION_MULTIPLIER_BPS = 10_000;
    uint32 public constant MAX_PRODUCTION_MULTIPLIER_BPS = 100_000;

    enum EventType {
        ProductionMultiplier
    }

    struct SeasonEvent {
        EventType eventType;
        uint64 startTime;
        uint64 endTime;
        uint32 valueBps;
        bool enabled;
    }

    IEventSeasonManager public immutable seasonManager;
    mapping(uint256 => SeasonEvent[]) private _events;

    error ZeroAddress();
    error InvalidAdminOwner();
    error Unauthorized();
    error UnknownSeason();
    error InvalidEventWindow();
    error InvalidEventValue();
    error TooManyEvents();
    error OverlappingEvent();
    error UnknownEvent();

    event SeasonEventCreated(
        uint256 indexed seasonId,
        uint256 indexed eventId,
        EventType eventType,
        uint64 startTime,
        uint64 endTime,
        uint32 valueBps
    );
    event SeasonEventStatusChanged(uint256 indexed seasonId, uint256 indexed eventId, bool enabled);

    constructor(address initialOwner, address seasonManager_) {
        if (initialOwner == address(0) || seasonManager_ == address(0)) revert ZeroAddress();
        IEventSeasonManager manager = IEventSeasonManager(seasonManager_);
        if (manager.owner() != initialOwner) revert InvalidAdminOwner();
        seasonManager = manager;
    }

    /// @notice The season manager is the single source of administrative authority.
    /// @dev Ownership changes on SeasonManager take effect here immediately.
    function owner() public view returns (address) {
        return seasonManager.owner();
    }

    modifier onlyOwner() {
        if (msg.sender != owner()) revert Unauthorized();
        _;
    }

    /// @notice Schedules a production multiplier event inside an existing season.
    /// @param multiplierBps 20_000 means X2 production; 10_000 means normal production.
    function scheduleProductionMultiplier(
        uint256 seasonId,
        uint64 startTime,
        uint64 endTime,
        uint32 multiplierBps
    ) external onlyOwner returns (uint256 eventId) {
        (address token, uint64 seasonStart, uint64 seasonEnd) = seasonManager.seasons(seasonId);
        if (token == address(0)) revert UnknownSeason();
        if (block.timestamp >= seasonStart) revert InvalidEventWindow();
        if (
            startTime < seasonStart ||
            endTime > seasonEnd ||
            startTime >= endTime ||
            startTime <= block.timestamp
        ) revert InvalidEventWindow();
        if (
            multiplierBps < MIN_PRODUCTION_MULTIPLIER_BPS ||
            multiplierBps > MAX_PRODUCTION_MULTIPLIER_BPS
        ) revert InvalidEventValue();

        SeasonEvent[] storage list = _events[seasonId];
        if (list.length >= MAX_EVENTS_PER_SEASON) revert TooManyEvents();
        for (uint256 i; i < list.length; ++i) {
            SeasonEvent storage existing = list[i];
            if (
                existing.enabled &&
                existing.eventType == EventType.ProductionMultiplier &&
                startTime < existing.endTime &&
                existing.startTime < endTime
            ) revert OverlappingEvent();
        }

        eventId = list.length;
        list.push(SeasonEvent({
            eventType: EventType.ProductionMultiplier,
            startTime: startTime,
            endTime: endTime,
            valueBps: multiplierBps,
            enabled: true
        }));
        emit SeasonEventCreated(
            seasonId, eventId, EventType.ProductionMultiplier, startTime, endTime, multiplierBps
        );
    }

    /// @notice Allows an administrator to disable a scheduled event, never to rewrite its terms.
    function setEventEnabled(uint256 seasonId, uint256 eventId, bool enabled) external onlyOwner {
        (, uint64 seasonStart,) = seasonManager.seasons(seasonId);
        if (seasonStart == 0) revert UnknownSeason();
        if (block.timestamp >= seasonStart) revert InvalidEventWindow();
        SeasonEvent[] storage list = _events[seasonId];
        if (eventId >= list.length) revert UnknownEvent();
        SeasonEvent storage item = list[eventId];
        if (block.timestamp >= item.startTime) revert InvalidEventWindow();
        if (enabled && !item.enabled) {
            for (uint256 i; i < list.length; ++i) {
                if (i == eventId) continue;
                SeasonEvent storage other = list[i];
                if (
                    other.enabled &&
                    other.eventType == item.eventType &&
                    item.startTime < other.endTime &&
                    other.startTime < item.endTime
                ) revert OverlappingEvent();
            }
        }
        item.enabled = enabled;
        emit SeasonEventStatusChanged(seasonId, eventId, enabled);
    }

    function eventCount(uint256 seasonId) external view returns (uint256) {
        return _events[seasonId].length;
    }

    function getEvent(uint256 seasonId, uint256 eventId) external view returns (SeasonEvent memory) {
        if (eventId >= _events[seasonId].length) revert UnknownEvent();
        return _events[seasonId][eventId];
    }

    /// @notice Integrates the production multiplier over [from, to), weighted in basis-point-seconds.
    /// @dev Overlapping enabled events are forbidden, so each second receives exactly one multiplier.
    function weightedProductionSeconds(uint256 seasonId, uint64 from, uint64 to)
        external view returns (uint256 weightedSeconds)
    {
        if (to <= from) return 0;
        uint256 duration = uint256(to) - from;
        weightedSeconds = duration * BPS;
        SeasonEvent[] storage list = _events[seasonId];
        for (uint256 i; i < list.length; ++i) {
            SeasonEvent storage item = list[i];
            if (!item.enabled || item.eventType != EventType.ProductionMultiplier) continue;
            uint256 overlapStart = from > item.startTime ? from : item.startTime;
            uint256 overlapEnd = to < item.endTime ? to : item.endTime;
            if (overlapEnd <= overlapStart) continue;
            weightedSeconds += (overlapEnd - overlapStart) * (uint256(item.valueBps) - BPS);
        }
    }

    /// @notice Returns the active production multiplier, or 1x when no event is active.
    function productionMultiplierBps(uint256 seasonId) external view returns (uint32) {
        SeasonEvent[] storage list = _events[seasonId];
        for (uint256 i; i < list.length; ++i) {
            SeasonEvent storage item = list[i];
            if (
                item.enabled &&
                item.eventType == EventType.ProductionMultiplier &&
                block.timestamp >= item.startTime &&
                block.timestamp < item.endTime
            ) return item.valueBps;
        }
        return uint32(BPS);
    }
}
