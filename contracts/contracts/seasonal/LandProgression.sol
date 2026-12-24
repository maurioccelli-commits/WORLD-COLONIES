// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IProgressionLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function landCountOf(address account) external view returns (uint256);
}

interface IProgressionSeasonManager {
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

interface IProgressionSeasonToken {
    function seasonId() external view returns (uint256);
    function burnFree(address account, uint256 amount) external;
}

/// @notice Per-season parcel upgrades and specializations. A fresh instance resets every parcel to level 1.
contract LandProgression {
    uint256 public constant TOKEN = 1e18;
    uint8 public constant MAX_LEVEL = 5;

    enum Specialization {
        None,
        Mining,
        Defensive
    }

    IProgressionLand public immutable landNFT;
    IProgressionSeasonManager public immutable seasonManager;
    IProgressionSeasonToken public immutable seasonToken;
    uint256 public immutable seasonId;

    mapping(uint256 => uint8) private _levelOf;
    mapping(uint256 => Specialization) public specializationOf;
    mapping(address => uint256) public defensiveParcelCountOf;
    mapping(address => uint256) public maximumDefenseReservePerParcelOf;

    error ZeroAddress();
    error InvalidSeason();
    error SeasonNotActive();
    error NotLandOwner();
    error MaxLevelReached();
    error InvalidSpecialization();
    error SpecializationLocked();

    event LandUpgraded(
        address indexed owner,
        uint256 indexed landId,
        uint8 previousLevel,
        uint8 newLevel,
        Specialization specialization,
        uint256 tokenCost
    );

    constructor(address landNFT_, address seasonManager_, address seasonToken_, uint256 seasonId_) {
        if (landNFT_ == address(0) || seasonManager_ == address(0) || seasonToken_ == address(0)) {
            revert ZeroAddress();
        }
        (address tokenAddress, uint64 startTime, uint64 endTime) =
            IProgressionSeasonManager(seasonManager_).seasons(seasonId_);
        if (
            tokenAddress != seasonToken_ ||
            IProgressionSeasonToken(seasonToken_).seasonId() != seasonId_ ||
            endTime <= startTime
        ) revert InvalidSeason();

        landNFT = IProgressionLand(landNFT_);
        seasonManager = IProgressionSeasonManager(seasonManager_);
        seasonToken = IProgressionSeasonToken(seasonToken_);
        seasonId = seasonId_;
    }

    /// @notice Upgrades one parcel. The player chooses specialization only on level 1 -> 2.
    /// @dev Base costs are 10, 20, 40 and 80 CLY. Either specialization adds 25% to each upgrade; the payment is burned atomically.
    function upgradeLand(uint256 landId, Specialization specialization) external {
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
        if (landNFT.ownerOf(landId) != msg.sender) revert NotLandOwner();

        uint8 currentLevel = _levelOf[landId];
        if (currentLevel == 0) currentLevel = 1;
        if (currentLevel >= MAX_LEVEL) revert MaxLevelReached();
        if (uint8(specialization) > uint8(Specialization.Defensive)) revert InvalidSpecialization();

        if (currentLevel == 1) {
            if (specialization == Specialization.Defensive) {
                defensiveParcelCountOf[msg.sender] += 1;
            }
            specializationOf[landId] = specialization;
        } else if (specialization != specializationOf[landId]) {
            revert SpecializationLocked();
        }

        uint256 cost = (uint256(10) << (currentLevel - 1)) * TOKEN;
        if (specializationOf[landId] != Specialization.None) {
            cost = cost * 125 / 100;
        }
        seasonToken.burnFree(msg.sender, cost);
        uint8 newLevel = currentLevel + 1;
        _levelOf[landId] = newLevel;
        uint256 requiredDefense = _defenseTokensForLevel(newLevel, specializationOf[landId]);
        uint256 parcelCap = specializationOf[landId] == Specialization.Defensive ? 110 : 100;
        uint256 maximumPerParcel = requiredDefense * parcelCap / 100;
        if (maximumPerParcel > maximumDefenseReservePerParcelOf[msg.sender]) {
            maximumDefenseReservePerParcelOf[msg.sender] = maximumPerParcel;
        }

        emit LandUpgraded(msg.sender, landId, currentLevel, newLevel, specializationOf[landId], cost);
    }

    /// @notice Newly acquired parcels start at level 1 in every season.
    function levelOf(uint256 landId) public view returns (uint8) {
        landNFT.ownerOf(landId);
        uint8 level = _levelOf[landId];
        return level == 0 ? 1 : level;
    }

    /// @notice Tokens required for 100% protection of a parcel at its current level and specialization.
    function defenseTokensFor100PercentOf(uint256 landId) external view returns (uint256) {
        return _defenseTokensForLevel(levelOf(landId), specializationOf[landId]);
    }

    function _defenseTokensForLevel(uint8 level, Specialization specialization) internal pure returns (uint256) {
        if (level <= 1) return 100 * TOKEN;
        if (specialization == Specialization.None) return (uint256(100) + uint256(level - 1) * 100) * TOKEN;
        return (uint256(100) << (level - 1)) * TOKEN;
    }

    /// @notice Defense cap for the selected parcel, expressed in 18-decimal percentage points.
    function defenseCapOf(uint256 landId) external view returns (uint256) {
        if (levelOf(landId) >= 2 && specializationOf[landId] == Specialization.Defensive) {
            return 110 * TOKEN;
        }
        return 100 * TOKEN;
    }

    /// @notice Maximum general defense reserve that can produce force for this player's parcels.
    /// @dev A single reserve is divided equally; per-parcel caps are applied by CombatEngine.
    function maximumDefenseReserveOf(address player) external view returns (uint256) {
        uint256 count = landNFT.landCountOf(player);
        if (count == 0) return 0;
        uint256 perParcelMaximum = maximumDefenseReservePerParcelOf[player];
        if (perParcelMaximum < 100 * TOKEN) perParcelMaximum = 100 * TOKEN;
        return perParcelMaximum * count;
    }
}
