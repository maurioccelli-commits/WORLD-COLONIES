// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";

interface IGrantRegistry {
    function isRegistered(address player) external view returns (bool);
}
interface IGrantLandNFT {
    function adminMintTo(address recipient, uint256 landId) external;
}
interface IGrantAvatarNFT {
    function adminMintTo(address recipient, uint256 quantity) external returns (uint256);
}
interface IGrantProgression {
    enum Specialization { None, Mining, Defensive }
    function adminSetParcel(uint256 landId, uint8 level, Specialization specialization) external;
    function owner() external view returns (address);
    function seasonId() external view returns (uint256);
    function landNFT() external view returns (address);
    function adminController() external view returns (address);
}

/// @notice Multisig-owned, atomic administrative grants for registered players.
contract AdminAssetController is Ownable {
    IGrantRegistry public immutable registry;
    IGrantLandNFT public immutable landNFT;
    IGrantAvatarNFT public immutable avatarNFT;
    mapping(uint256 => address) public progressionForSeason;

    error ZeroAddress();
    error PlayerNotRegistered();
    error InvalidQuantity();
    error InvalidLevel();
    error InvalidSpecialization();
    error ProgressionAlreadyConfigured();
    error InvalidProgression();

    event LandGranted(address indexed administrator, address indexed recipient, uint256 indexed landId, uint8 level, uint8 specialization);
    event AvatarsGranted(address indexed administrator, address indexed recipient, uint256 quantity, uint256 firstTokenId);
    event SeasonProgressionConfigured(uint256 indexed seasonId, address indexed progression);

    constructor(address initialOwner, address registry_, address landNFT_, address avatarNFT_, uint256 initialSeasonId, address initialProgression)
        Ownable(initialOwner)
    {
        if (initialOwner == address(0) || registry_ == address(0) || landNFT_ == address(0) || avatarNFT_ == address(0) || initialProgression == address(0) || initialSeasonId == 0) {
            revert ZeroAddress();
        }
        registry = IGrantRegistry(registry_);
        landNFT = IGrantLandNFT(landNFT_);
        avatarNFT = IGrantAvatarNFT(avatarNFT_);
        IGrantProgression initial = IGrantProgression(initialProgression);
        if (initial.seasonId() != initialSeasonId || initial.landNFT() != landNFT_ || initial.owner() != initialOwner) revert InvalidProgression();
        progressionForSeason[initialSeasonId] = initialProgression;
        emit SeasonProgressionConfigured(initialSeasonId, initialProgression);
    }

    function setSeasonProgression(uint256 seasonId_, address progression_) external onlyOwner {
        _setSeasonProgression(seasonId_, progression_);
    }

    function _setSeasonProgression(uint256 seasonId_, address progression_) internal {
        if (seasonId_ == 0 || progression_ == address(0)) revert InvalidProgression();
        if (progressionForSeason[seasonId_] != address(0)) revert ProgressionAlreadyConfigured();
        IGrantProgression candidate = IGrantProgression(progression_);
        if (candidate.seasonId() != seasonId_ || candidate.owner() != owner() || candidate.landNFT() != address(landNFT) || candidate.adminController() != address(this)) revert InvalidProgression();
        progressionForSeason[seasonId_] = progression_;
        emit SeasonProgressionConfigured(seasonId_, progression_);
    }

    function grantLand(uint256 seasonId_, address recipient, uint256 landId, uint8 level, uint8 specialization) external onlyOwner {
        if (recipient == address(0)) revert ZeroAddress();
        if (!registry.isRegistered(recipient)) revert PlayerNotRegistered();
        if (level == 0 || level > 5) revert InvalidLevel();
        if (specialization > 2) revert InvalidSpecialization();
        address progressionAddress = progressionForSeason[seasonId_];
        if (progressionAddress == address(0)) revert InvalidProgression();
        IGrantProgression progression = IGrantProgression(progressionAddress);
        if (
            progression.owner() != owner() ||
            progression.adminController() != address(this) ||
            progression.seasonId() != seasonId_ ||
            progression.landNFT() != address(landNFT)
        ) revert InvalidProgression();
        landNFT.adminMintTo(recipient, landId);
        progression.adminSetParcel(landId, level, IGrantProgression.Specialization(specialization));
        emit LandGranted(msg.sender, recipient, landId, level, specialization);
    }

    function grantAvatars(address recipient, uint256 quantity) external onlyOwner returns (uint256 firstTokenId) {
        if (recipient == address(0)) revert ZeroAddress();
        if (!registry.isRegistered(recipient)) revert PlayerNotRegistered();
        if (quantity == 0 || quantity > 100) revert InvalidQuantity();
        firstTokenId = avatarNFT.adminMintTo(recipient, quantity);
        emit AvatarsGranted(msg.sender, recipient, quantity, firstTokenId);
    }
}
