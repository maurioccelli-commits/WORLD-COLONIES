// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";

interface IGrantRegistry {
    function isRegistered(address player) external view returns (bool);
}
interface IGrantLandNFT {
    function adminMintTo(address recipient, uint256 landId) external;
    function seasonId() external view returns (uint256);
    function seasonIdentityConfigured() external view returns (bool);
}
interface IGrantAvatarNFT {
    function adminMintTo(address recipient, uint256 quantity) external returns (uint256);
    function seasonId() external view returns (uint256);
    function seasonIdentityConfigured() external view returns (bool);
}
interface IGrantSeasonManager {
    function owner() external view returns (address);
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool);
}
interface IGrantProgression {
    enum Specialization { None, Mining, Defensive }
    function adminSetParcel(uint256 landId, uint8 level, Specialization specialization) external;
    function owner() external view returns (address);
    function seasonId() external view returns (uint256);
    function seasonManager() external view returns (address);
    function landNFT() external view returns (address);
    function adminController() external view returns (address);
}

/// @notice Multisig-owned, atomic administrative grants for registered players.
contract AdminAssetController is Ownable {
    IGrantRegistry public immutable registry;
    IGrantLandNFT public immutable landNFT;
    IGrantAvatarNFT public immutable avatarNFT;
    IGrantSeasonManager public immutable seasonManager;
    uint256 public immutable seasonId;
    mapping(uint256 => address) public progressionForSeason;

    error ZeroAddress();
    error PlayerNotRegistered();
    error InvalidQuantity();
    error InvalidLevel();
    error InvalidSpecialization();
    error ProgressionAlreadyConfigured();
    error InvalidProgression();
    error InvalidSeason();
    error SeasonAlreadyEnded();
    error ConfigurationLocked();
    error AdminOwnerMismatch();
    error ModulePaused();
    error AvatarGrantTooEarly();

    event LandGranted(address indexed administrator, address indexed recipient, uint256 indexed landId, uint8 level, uint8 specialization);
    event AvatarsGranted(uint256 indexed seasonId, address indexed administrator, address indexed recipient, uint256 quantity, uint256 firstTokenId);
    event SeasonProgressionConfigured(uint256 indexed seasonId, address indexed progression);

    modifier onlySeasonAdmin() {
        _checkOwner();
        if (owner() != seasonManager.owner()) revert AdminOwnerMismatch();
        _;
    }

    constructor(address initialOwner, address registry_, address landNFT_, address avatarNFT_, uint256 initialSeasonId, address initialProgression)
        Ownable(initialOwner)
    {
        if (initialOwner == address(0) || registry_ == address(0) || landNFT_ == address(0) || avatarNFT_ == address(0) || initialProgression == address(0) || initialSeasonId == 0) {
            revert ZeroAddress();
        }
        registry = IGrantRegistry(registry_);
        landNFT = IGrantLandNFT(landNFT_);
        avatarNFT = IGrantAvatarNFT(avatarNFT_);
        if (!landNFT.seasonIdentityConfigured() || landNFT.seasonId() != initialSeasonId || !avatarNFT.seasonIdentityConfigured() || avatarNFT.seasonId() != initialSeasonId) revert InvalidSeason();
        seasonId = initialSeasonId;
        IGrantProgression initial = IGrantProgression(initialProgression);
        if (initial.seasonId() != initialSeasonId || initial.landNFT() != landNFT_ || initial.owner() != initialOwner || initial.seasonManager() == address(0)) revert InvalidProgression();
        seasonManager = IGrantSeasonManager(initial.seasonManager());
        if (seasonManager.owner() != initialOwner) revert AdminOwnerMismatch();
        (address seasonToken,,) = seasonManager.seasons(initialSeasonId);
        if (seasonToken == address(0)) revert InvalidSeason();
        progressionForSeason[initialSeasonId] = initialProgression;
        emit SeasonProgressionConfigured(initialSeasonId, initialProgression);
    }

    function setSeasonProgression(uint256 seasonId_, address progression_) external onlySeasonAdmin {
        _setSeasonProgression(seasonId_, progression_);
    }

    function _setSeasonProgression(uint256 seasonId_, address progression_) internal {
        if (seasonId_ != seasonId || progression_ == address(0)) revert InvalidSeason();
        if (progressionForSeason[seasonId_] != address(0)) revert ProgressionAlreadyConfigured();
        (address seasonToken, uint64 startTime,) = seasonManager.seasons(seasonId_);
        if (seasonToken == address(0)) revert InvalidSeason();
        if (block.timestamp >= startTime) revert ConfigurationLocked();
        IGrantProgression candidate = IGrantProgression(progression_);
        if (candidate.seasonId() != seasonId_ || candidate.seasonManager() != address(seasonManager) || candidate.owner() != owner() || candidate.landNFT() != address(landNFT) || candidate.adminController() != address(this)) revert InvalidProgression();
        progressionForSeason[seasonId_] = progression_;
        emit SeasonProgressionConfigured(seasonId_, progression_);
    }

    function grantLand(uint256 seasonId_, address recipient, uint256 landId, uint8 level, uint8 specialization) external onlySeasonAdmin {
        if (seasonId_ != seasonId) revert InvalidSeason();
        if (!seasonManager.isModuleOperational(seasonId_, 8)) revert ModulePaused();
        if (recipient == address(0)) revert ZeroAddress();
        if (!registry.isRegistered(recipient)) revert PlayerNotRegistered();
        if (level == 0 || level > 5) revert InvalidLevel();
        if (specialization > 2) revert InvalidSpecialization();
        (address seasonToken,, uint64 endTime) = seasonManager.seasons(seasonId_);
        if (seasonToken == address(0)) revert InvalidSeason();
        if (block.timestamp >= endTime) revert SeasonAlreadyEnded();
        address progressionAddress = progressionForSeason[seasonId_];
        if (progressionAddress == address(0)) revert InvalidProgression();
        IGrantProgression progression = IGrantProgression(progressionAddress);
        if (
            progression.owner() != owner() ||
            progression.adminController() != address(this) ||
            progression.seasonId() != seasonId_ ||
            progression.seasonManager() != address(seasonManager) ||
            progression.landNFT() != address(landNFT)
        ) revert InvalidProgression();
        landNFT.adminMintTo(recipient, landId);
        progression.adminSetParcel(landId, level, IGrantProgression.Specialization(specialization));
        emit LandGranted(msg.sender, recipient, landId, level, specialization);
    }

    function grantAvatars(uint256 seasonId_, address recipient, uint256 quantity) external onlySeasonAdmin returns (uint256 firstTokenId) {
        if (seasonId_ != seasonId) revert InvalidSeason();
        if (!seasonManager.isModuleOperational(seasonId_, 8)) revert ModulePaused();
        if (recipient == address(0)) revert ZeroAddress();
        if (!registry.isRegistered(recipient)) revert PlayerNotRegistered();
        if (quantity == 0 || quantity > 100) revert InvalidQuantity();
        (address seasonToken, uint64 startTime, uint64 endTime) = seasonManager.seasons(seasonId_);
        if (seasonToken == address(0)) revert InvalidSeason();
        if (block.timestamp >= endTime) revert SeasonAlreadyEnded();
        if (block.timestamp < uint256(startTime) + 7 days) revert AvatarGrantTooEarly();
        firstTokenId = avatarNFT.adminMintTo(recipient, quantity);
        emit AvatarsGranted(seasonId_, msg.sender, recipient, quantity, firstTokenId);
    }
}
