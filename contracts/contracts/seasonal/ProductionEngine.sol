// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IProductionLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function mintedAt(uint256 tokenId) external view returns (uint64);
}

interface IProductionSeasonManager {
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

interface IProductionSeasonToken {
    function mintEligibleForProduction(address account, uint256 amount) external;
}

/// @notice Accrues fixed hourly production per soulbound parcel and mints it to its permanent owner.
contract ProductionEngine is ReentrancyGuard {
    uint256 public constant SECONDS_PER_HOUR = 1 hours;
    uint256 public constant MAX_LANDS_PER_CLAIM = 50;

    IProductionLand public immutable landNFT;
    IProductionSeasonManager public immutable seasonManager;
    IProductionSeasonToken public immutable seasonToken;
    uint256 public immutable seasonId;
    uint256 public immutable tokensPerLandPerHour;

    mapping(uint256 => uint64) public lastClaimedAt;

    error ZeroAddress();
    error InvalidRate();
    error InvalidSeason();
    error EmptyBatch();
    error BatchTooLarge();
    error NotLandOwner();
    error NothingToClaim();

    event ProductionSettledForCombat(address indexed landOwner, uint256 indexed landId, uint256 tokensMinted);

    event ProductionClaimed(
        address indexed owner,
        uint256 indexed seasonId,
        uint256[] landIds,
        uint256 hoursProduced,
        uint256 tokensMinted
    );

    constructor(address landNFT_, address seasonManager_, uint256 seasonId_, uint256 rate_) {
        if (landNFT_ == address(0) || seasonManager_ == address(0)) revert ZeroAddress();
        if (rate_ == 0) revert InvalidRate();
        (address tokenAddress, uint64 startTime, uint64 endTime) =
            IProductionSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress == address(0) || endTime <= startTime) revert InvalidSeason();

        landNFT = IProductionLand(landNFT_);
        seasonManager = IProductionSeasonManager(seasonManager_);
        seasonToken = IProductionSeasonToken(tokenAddress);
        seasonId = seasonId_;
        tokensPerLandPerHour = rate_;
    }

    /// @notice Claims complete production hours for up to 50 parcels owned by the caller.
    /// @dev Fractional seconds remain accrued; all accrual is capped at the immutable season end.
    function claimProduction(uint256[] calldata landIds) external nonReentrant {
        uint256 length = landIds.length;
        if (length == 0) revert EmptyBatch();
        if (length > MAX_LANDS_PER_CLAIM) revert BatchTooLarge();

        uint256 totalTokens;
        uint256 totalHours;
        for (uint256 i; i < length; ++i) {
            uint256 landId = landIds[i];
            if (landNFT.ownerOf(landId) != msg.sender) revert NotLandOwner();
            (uint256 hoursProduced, uint256 amount) = _settleLand(landId, msg.sender);
            totalHours += hoursProduced;
            totalTokens += amount;
        }

        if (totalTokens == 0) revert NothingToClaim();
        seasonToken.mintEligibleForProduction(msg.sender, totalTokens);
        emit ProductionClaimed(msg.sender, seasonId, landIds, totalHours, totalTokens);
    }

    /// @notice Public settlement used by CombatEngine before locking a parcel's newly accrued production.
    /// @dev Anyone may trigger it, but the newly minted eligible tokens always go to the permanent land owner.
    function settleForCombat(uint256 landId) external nonReentrant returns (address landOwner, uint256 amount) {
        landOwner = landNFT.ownerOf(landId);
        (, amount) = _settleLand(landId, landOwner);
        if (amount != 0) {
            seasonToken.mintEligibleForProduction(landOwner, amount);
            emit ProductionSettledForCombat(landOwner, landId, amount);
        }
    }

    function _settleLand(uint256 landId, address landOwner)
        internal
        returns (uint256 completeHours, uint256 amount)
    {
        (, uint64 seasonStart, uint64 seasonEnd) = seasonManager.seasons(seasonId);
        uint256 from = landNFT.mintedAt(landId);
        if (from < seasonStart) from = seasonStart;
        if (lastClaimedAt[landId] > from) from = lastClaimedAt[landId];
        uint256 cutoff = block.timestamp < seasonEnd ? block.timestamp : seasonEnd;
        if (cutoff <= from) return (0, 0);

        completeHours = (cutoff - from) / SECONDS_PER_HOUR;
        if (completeHours == 0) return (0, 0);

        lastClaimedAt[landId] = uint64(from + completeHours * SECONDS_PER_HOUR);
        amount = completeHours * tokensPerLandPerHour;
        landOwner; // documents that settlement always credits the current soulbound owner.
    }

    function pendingProduction(uint256 landId)
        external
        view
        returns (uint256 completeHours, uint256 amount)
    {
        // ownerOf validates that the parcel exists.
        landNFT.ownerOf(landId);
        (, uint64 seasonStart, uint64 seasonEnd) = seasonManager.seasons(seasonId);
        uint256 from = landNFT.mintedAt(landId);
        if (from < seasonStart) from = seasonStart;
        if (lastClaimedAt[landId] > from) from = lastClaimedAt[landId];
        uint256 cutoff = block.timestamp < seasonEnd ? block.timestamp : seasonEnd;
        if (cutoff > from) completeHours = (cutoff - from) / SECONDS_PER_HOUR;
        amount = completeHours * tokensPerLandPerHour;
    }
}
