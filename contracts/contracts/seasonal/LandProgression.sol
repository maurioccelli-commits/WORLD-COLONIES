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

/// @notice Per-season parcel upgrades and specializations. A fresh instance resets every parcel to level 1.
contract LandProgression is Ownable {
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
    address public adminController;

    error ZeroAddress();
    error AdminControllerAlreadyConfigured();
    error OnlyAdminController();
    error InvalidAdminAssignment();
    error InvalidSeason();
    error SeasonNotActive();
    error NotLandOwner();
    error MaxLevelReached();
    error InvalidSpecialization();
    error SpecializationLocked();
    error AdminOwnerMismatch();
    error ModulePaused();

    event AdminControllerConfigured(address indexed controller);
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

    /// @notice Sets the initial level and specialization atomically with an administrative NFT grant.
    function adminSetParcel(uint256 landId, uint8 level, Specialization specialization) external {
        if (msg.sender != adminController) revert OnlyAdminController();
        if (level == 0 || level > MAX_LEVEL || uint8(specialization) > uint8(Specialization.Defensive)) {
            revert InvalidAdminAssignment();
        }
        address parcelOwner = landNFT.ownerOf(landId);
        Specialization previous = specializationOf[landId];
        if (previous == Specialization.Defensive && specialization != Specialization.Defensive) {
            defensiveParcelCountOf[parcelOwner] -= 1;
        } else if (previous != Specialization.Defensive && specialization == Specialization.Defensive) {
            defensiveParcelCountOf[parcelOwner] += 1;
        }
        _levelOf[landId] = level;
        specializationOf[landId] = specialization;
        emit AdminParcelAssigned(msg.sender, parcelOwner, landId, level, specialization);
    }

    /// @notice Upgrades one parcel. The player chooses specialization only on level 1 -> 2.
    /// @dev Base costs are 10, 20, 40 and 80 CLY. Mining/defensive parcels pay a 25% surcharge on each upgrade; payment is burned atomically.
    function upgradeLand(uint256 landId, Specialization specialization) external {
        if (!seasonManager.isModuleOperational(seasonId, 4)) revert ModulePaused();
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
        if (landNFT.ownerOf(landId) != msg.sender) revert NotLandOwner();

        uint8 currentLevel = _levelOf[landId];
        if (currentLevel == 0) currentLevel = 1;
        if (currentLevel >= MAX_LEVEL) revert MaxLevelReached();
        if (uint8(specialization) > uint8(Specialization.Defensive)) revert InvalidSpecialization();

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

        emit LandUpgraded(msg.sender, landId, currentLevel, newLevel, specializationOf[landId], cost);
    }

    /// @notice Newly acquired parcels start at level 1 in every season.
    function levelOf(uint256 landId) public view returns (uint8) {
        landNFT.ownerOf(landId);
        uint8 level = _levelOf[landId];
        return level == 0 ? 1 : level;
    }

    /// @notice Tokens required for 100% defense at the selected parcel level.
    /// @dev The requirement is identical for common, mining and defensive specializations.
    function defenseTokensForFullProtectionOf(uint256 landId) external view returns (uint256) {
        uint8 level = levelOf(landId);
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
        // Upper bound supports the maximum level (1,600 tokens for 100%) and
        // defensive specialization (up to 110%) on every owned parcel.
        return 1_760 * TOKEN * count;
    }
}
