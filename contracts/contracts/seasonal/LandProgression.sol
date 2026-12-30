// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";

interface IProgressionSeasonCollection {
    function seasonId() external view returns (uint256);
    function seasonIdentityConfigured() external view returns (bool);
}

interface IProgressionLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function landCountOf(address account) external view returns (uint256);
    function mintedAt(uint256 tokenId) external view returns (uint64);
}

interface IProgressionSeasonManager {
    function owner() external view returns (address);
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool);
    function seasons(uint256 seasonId)
        external
        view
        returns (address token, uint64 startTime, uint64 endTime);
}

interface IProgressionSeasonToken {
    function seasonId() external view returns (uint256);
    function burnFree(address account, uint256 amount) external;
}

interface IProgressionProductionEngine {
    function landNFT() external view returns (address);
    function seasonId() external view returns (uint256);
    function checkpointLand(uint256 landId) external;
}

/// @notice Per-season parcel upgrades and specializations. A fresh instance resets every parcel to level 1.
contract LandProgression is Ownable {
    uint256 public constant TOKEN = 1e18;
    uint8 public constant MAX_LEVEL = 10;
    uint256 public constant UPGRADE_COOLDOWN = 6 hours;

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
    /// @notice Timestamp of the most recent successful upgrade for each parcel.
    mapping(uint256 => uint64) public lastUpgradeAt;
    mapping(uint256 => Specialization) public specializationOf;
    mapping(address => uint256) public defensiveParcelCountOf;
    address public adminController;
    address public productionEngine;

    error ZeroAddress();
    error AdminControllerAlreadyConfigured();
    error ProductionEngineAlreadyConfigured();
    error InvalidProductionEngine();
    error OnlyAdminController();
    error InvalidAdminAssignment();
    error InvalidSeason();
    error SeasonNotActive();
    error NotLandOwner();
    error MaxLevelReached();
    error UpgradeCooldown(uint256 availableAt);
    error InvalidSpecialization();
    error SpecializationLocked();
    error AdminOwnerMismatch();
    error ModulePaused();

    event AdminControllerConfigured(address indexed controller);
    event ProductionEngineConfigured(address indexed productionEngine);
    event AdminParcelAssigned(address indexed controller, address indexed owner, uint256 indexed landId, uint8 level, Specialization specialization);

    event LandUpgraded(
        address indexed owner,
        uint256 indexed landId,
        uint8 previousLevel,
        uint8 newLevel,
        Specialization specialization,
        uint256 tokenCost
    );

    modifier onlySeasonAdmin() {
        _checkOwner();
        if (owner() != seasonManager.owner()) revert AdminOwnerMismatch();
        _;
    }

    constructor(address landNFT_, address seasonManager_, address seasonToken_, uint256 seasonId_, address initialOwner, address adminController_) Ownable(initialOwner) {
        if (landNFT_ == address(0) || seasonManager_ == address(0) || seasonToken_ == address(0) || initialOwner == address(0)) {
            revert ZeroAddress();
        }
        if (IProgressionSeasonManager(seasonManager_).owner() != initialOwner) revert AdminOwnerMismatch();
        (address tokenAddress, uint64 startTime, uint64 endTime) =
            IProgressionSeasonManager(seasonManager_).seasons(seasonId_);
        if (!IProgressionSeasonCollection(landNFT_).seasonIdentityConfigured() || IProgressionSeasonCollection(landNFT_).seasonId() != seasonId_) revert InvalidSeason();
        if (
            tokenAddress != seasonToken_ ||
            IProgressionSeasonToken(seasonToken_).seasonId() != seasonId_ ||
            endTime <= startTime
        ) revert InvalidSeason();

        landNFT = IProgressionLand(landNFT_);
        seasonManager = IProgressionSeasonManager(seasonManager_);
        seasonToken = IProgressionSeasonToken(seasonToken_);
        seasonId = seasonId_;
        if (adminController_ != address(0)) adminController = adminController_;
    }

    function setAdminController(address controller_) external onlySeasonAdmin {
        if (adminController != address(0)) revert AdminControllerAlreadyConfigured();
        if (controller_ == address(0)) revert ZeroAddress();
        adminController = controller_;
        emit AdminControllerConfigured(controller_);
    }

    /// @notice Binds the season production engine so upgrades checkpoint the previous production rate.
    function setProductionEngine(address engine) external onlySeasonAdmin {
        if (productionEngine != address(0)) revert ProductionEngineAlreadyConfigured();
        if (engine == address(0) || engine.code.length == 0) revert InvalidProductionEngine();
        IProgressionProductionEngine candidate = IProgressionProductionEngine(engine);
        if (candidate.landNFT() != address(landNFT) || candidate.seasonId() != seasonId) revert InvalidProductionEngine();
        productionEngine = engine;
        emit ProductionEngineConfigured(engine);
    }

    function _checkpointBeforeChange(uint256 landId) internal {
        if (productionEngine == address(0)) {
            if (seasonManager.isSeasonActive(seasonId)) revert InvalidProductionEngine();
            return;
        }
        IProgressionProductionEngine(productionEngine).checkpointLand(landId);
    }

    /// @notice Sets the initial level and specialization atomically with an administrative NFT grant.
    function adminSetParcel(uint256 landId, uint8 level, Specialization specialization) external {
        if (msg.sender != adminController) revert OnlyAdminController();
        if (level == 0 || level > MAX_LEVEL || uint8(specialization) > uint8(Specialization.Defensive)) {
            revert InvalidAdminAssignment();
        }
        address parcelOwner = landNFT.ownerOf(landId);
        _checkpointBeforeChange(landId);
        Specialization previous = specializationOf[landId];
        if (previous == Specialization.Defensive && specialization != Specialization.Defensive) {
            defensiveParcelCountOf[parcelOwner] -= 1;
        } else if (previous != Specialization.Defensive && specialization == Specialization.Defensive) {
            defensiveParcelCountOf[parcelOwner] += 1;
        }
        _levelOf[landId] = level;
        specializationOf[landId] = specialization;
        // Administrative level assignments start a fresh six-hour wait before another upgrade.
        lastUpgradeAt[landId] = level > 1 ? uint64(block.timestamp) : 0;
        emit AdminParcelAssigned(msg.sender, parcelOwner, landId, level, specialization);
    }

    /// @notice Upgrades one parcel. The player chooses specialization only on level 1 -> 2.
    /// @dev The first L1→L2 upgrade is available at the official season start. Each of the eight subsequent upgrades has a six-hour per-parcel cooldown, so L1→L10 takes a minimum of 48 hours from season start. Presale time never counts. Costs double from 10 to 2,560 CLY; specialized parcels pay a 25% surcharge.
    function upgradeLand(uint256 landId, Specialization specialization) external {
        if (!seasonManager.isModuleOperational(seasonId, 4)) revert ModulePaused();
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
        if (landNFT.ownerOf(landId) != msg.sender) revert NotLandOwner();

        uint8 currentLevel = _levelOf[landId];
        if (currentLevel == 0) currentLevel = 1;
        if (currentLevel >= MAX_LEVEL) revert MaxLevelReached();
        if (uint8(specialization) > uint8(Specialization.Defensive)) revert InvalidSpecialization();

        uint256 previousUpgradeAt = lastUpgradeAt[landId];
        uint256 availableAt;
        if (previousUpgradeAt == 0 && currentLevel == 1) {
            // The first upgrade is available at the official season start, never during presale.
            (, uint64 seasonStartTime,) = seasonManager.seasons(seasonId);
            availableAt = seasonStartTime;
        } else {
            availableAt = previousUpgradeAt + UPGRADE_COOLDOWN;
        }
        if (block.timestamp < availableAt) revert UpgradeCooldown(availableAt);

        _checkpointBeforeChange(landId);

        if (currentLevel == 1) {
            Specialization existing = specializationOf[landId];
            if (existing == Specialization.None) {
                if (specialization == Specialization.Defensive) {
                    defensiveParcelCountOf[msg.sender] += 1;
                }
                specializationOf[landId] = specialization;
            } else if (specialization != existing) {
                revert SpecializationLocked();
            }
        } else if (specialization != specializationOf[landId]) {
            revert SpecializationLocked();
        }

        uint256 baseCost = (uint256(10) << (currentLevel - 1)) * TOKEN;
        bool isSpecialized = specializationOf[landId] != Specialization.None;
        uint256 cost = isSpecialized ? (baseCost * 12_500) / 10_000 : baseCost;
        seasonToken.burnFree(msg.sender, cost);
        uint8 newLevel = currentLevel + 1;
        _levelOf[landId] = newLevel;
        lastUpgradeAt[landId] = uint64(block.timestamp);

        emit LandUpgraded(msg.sender, landId, currentLevel, newLevel, specializationOf[landId], cost);
    }

    /// @notice Newly acquired parcels start at level 1 in every season.
    function levelOf(uint256 landId) public view returns (uint8) {
        landNFT.ownerOf(landId);
        uint8 level = _levelOf[landId];
        return level == 0 ? 1 : level;
    }

    /// @notice Earliest timestamp at which this parcel may be upgraded again.
    /// @dev For a fresh level-1 parcel, this is the official season start; presale time is excluded.
    function nextUpgradeAt(uint256 landId) external view returns (uint256) {
        levelOf(landId);
        if (_levelOf[landId] >= MAX_LEVEL) return 0;
        uint256 referenceTime = lastUpgradeAt[landId];
        if (referenceTime == 0) {
            (, uint64 seasonStartTime,) = seasonManager.seasons(seasonId);
            return seasonStartTime;
        }
        return referenceTime + UPGRADE_COOLDOWN;
    }

    /// @notice Mining parcels gain 2.5 percentage points per level, reaching +25% at level 10.
    function productionMultiplierBpsOf(uint256 landId) external view returns (uint256) {
        uint8 level = levelOf(landId);
        if (specializationOf[landId] == Specialization.Mining) return 10_000 + uint256(level) * 250;
        return 10_000;
    }

    /// @notice Base defense is 10 percentage points per level; defensive parcels add one point per level.
    function defensePercentageOf(uint256 landId) external view returns (uint256) {
        uint8 level = levelOf(landId);
        uint256 percentage = uint256(level) * 10;
        if (specializationOf[landId] == Specialization.Defensive) percentage += level;
        return percentage * TOKEN;
    }

    /// @notice Defense cap for the selected parcel, expressed in 18-decimal percentage points.
    function defenseCapOf(uint256 landId) external view returns (uint256) {
        if (levelOf(landId) >= 2 && specializationOf[landId] == Specialization.Defensive) {
            return 110 * TOKEN;
        }
        return 100 * TOKEN;
    }

}
