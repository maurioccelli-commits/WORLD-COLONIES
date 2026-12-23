// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

interface ILandGameClock {
    function gameTimestamp() external view returns (uint64);
}

/// @notice Soulbound land ownership for the seasonal WORLD COLONIES game.
contract SeasonalLandNFT is ERC721, Ownable {
    uint256 public constant MAX_LANDS = 18_000;
    uint256 public constant SALE_LANDS = 16_500;
    uint256 public constant REWARD_RESERVE = 1_500;

    address public sale;
    address public seasonClock;
    mapping(uint256 => address) public rewardEngineForSeason;
    uint256 public totalMinted;
    mapping(uint256 => uint256) public totalMintedForSeason;
    mapping(uint256 => uint256) public saleMintedForSeason;
    mapping(uint256 => uint256) public rewardMintedForSeason;
    mapping(uint256 => uint64) public mintedAt;
    mapping(uint256 => uint256) public seasonOfLand;
    mapping(uint256 => uint256) public localLandId;
    mapping(address => uint256) public landCountOf;
    mapping(address => mapping(uint256 => uint256)) public landCountOfSeason;
    mapping(address => mapping(uint256 => uint256)) public saleLandCountOfSeason;
    mapping(address => mapping(uint256 => uint256)) public rewardLandCountOfSeason;

    error ZeroAddress();
    error SaleAlreadyConfigured();
    error RewardEngineAlreadyConfigured();
    error SeasonClockAlreadyConfigured();
    error OnlyRewardEngine();
    error RewardReserveSoldOut();
    error OnlySale();
    error SoldOut();
    error InvalidSeason();
    error InvalidLocalLandId();
    error SoulboundNonTransferable();
    error SoulboundApprovalsDisabled();

    event SaleConfigured(address indexed saleAddress);
    event SeasonClockConfigured(address indexed clock);
    event RewardEngineConfigured(uint256 indexed seasonId, address indexed rewardEngine);
    event LandMinted(uint256 indexed landId, address indexed owner, uint256 indexed seasonId, uint64 mintedTimestamp);

    constructor(address initialOwner)
        ERC721("WORLD COLONIES Land", "WCLAND")
        Ownable(initialOwner)
    {
        if (initialOwner == address(0)) revert ZeroAddress();
    }

    function setSeasonClock(address clock) external onlyOwner {
        if (seasonClock != address(0)) revert SeasonClockAlreadyConfigured();
        if (clock == address(0)) revert ZeroAddress();
        seasonClock = clock;
        emit SeasonClockConfigured(clock);
    }

    function _gameTimestamp() internal view returns (uint64) {
        return seasonClock == address(0) ? uint64(block.timestamp) : ILandGameClock(seasonClock).gameTimestamp();
    }

    function setSale(address sale_) external onlyOwner {
        if (sale != address(0)) revert SaleAlreadyConfigured();
        if (sale_ == address(0)) revert ZeroAddress();
        sale = sale_;
        emit SaleConfigured(sale_);
    }

    function setRewardEngine(uint256 seasonId, address engine) external onlyOwner {
        if (seasonId == 0) revert InvalidSeason();
        if (rewardEngineForSeason[seasonId] != address(0)) revert RewardEngineAlreadyConfigured();
        if (engine == address(0)) revert ZeroAddress();
        rewardEngineForSeason[seasonId] = engine;
        emit RewardEngineConfigured(seasonId, engine);
    }

    function approve(address, uint256) public pure override {
        revert SoulboundApprovalsDisabled();
    }

    function setApprovalForAll(address, bool) public pure override {
        revert SoulboundApprovalsDisabled();
    }

    /// @dev Minting is allowed; every movement or burn after mint is permanently blocked.
    function _update(address to, uint256 tokenId, address auth)
        internal
        override
        returns (address from)
    {
        from = _ownerOf(tokenId);
        if (from != address(0)) revert SoulboundNonTransferable();
        return super._update(to, tokenId, auth);
    }

    /// @notice Converts a season-local parcel number into its globally unique ERC-721 token ID.
    function tokenIdForSeason(uint256 seasonId, uint256 landId) public pure returns (uint256) {
        if (seasonId == 0) revert InvalidSeason();
        if (landId == 0 || landId > MAX_LANDS) revert InvalidLocalLandId();
        return (seasonId - 1) * MAX_LANDS + landId;
    }

    /// @notice Mints a season-local parcel using a globally unique composite ERC-721 token ID.
    /// @dev Token IDs are (seasonId - 1) * MAX_LANDS + localLandId, so each season has an independent 1..18,000 range.
    function mintTo(address recipient, uint256 seasonId, uint256 landId) external {
        if (msg.sender != sale) revert OnlySale();
        if (recipient == address(0)) revert ZeroAddress();
        if (seasonId == 0) revert InvalidSeason();
        uint256 mintedInSeason = totalMintedForSeason[seasonId];
        if (
            mintedInSeason >= MAX_LANDS ||
            saleMintedForSeason[seasonId] >= SALE_LANDS ||
            landId != mintedInSeason + 1
        ) revert SoldOut();

        saleMintedForSeason[seasonId] += 1;
        saleLandCountOfSeason[recipient][seasonId] += 1;
        _mintLand(recipient, seasonId, landId);
    }

    /// @notice Mints one of the 1,500 reserved reward parcels without charging WLD.
    function mintRewardTo(address recipient, uint256 seasonId)
        external
        returns (uint256 tokenId, uint256 landId)
    {
        if (msg.sender != rewardEngineForSeason[seasonId] || rewardEngineForSeason[seasonId] == address(0)) revert OnlyRewardEngine();
        if (recipient == address(0)) revert ZeroAddress();
        if (seasonId == 0) revert InvalidSeason();
        if (
            totalMintedForSeason[seasonId] >= MAX_LANDS ||
            rewardMintedForSeason[seasonId] >= REWARD_RESERVE
        ) revert RewardReserveSoldOut();

        landId = totalMintedForSeason[seasonId] + 1;
        rewardMintedForSeason[seasonId] += 1;
        rewardLandCountOfSeason[recipient][seasonId] += 1;
        tokenId = _mintLand(recipient, seasonId, landId);
    }

    function _mintLand(address recipient, uint256 seasonId, uint256 landId)
        internal
        returns (uint256 tokenId)
    {
        tokenId = tokenIdForSeason(seasonId, landId);
        totalMintedForSeason[seasonId] = landId;
        totalMinted += 1;
        mintedAt[tokenId] = _gameTimestamp();
        seasonOfLand[tokenId] = seasonId;
        localLandId[tokenId] = landId;
        landCountOf[recipient] += 1;
        landCountOfSeason[recipient][seasonId] += 1;
        _safeMint(recipient, tokenId);
        emit LandMinted(tokenId, recipient, seasonId, _gameTimestamp());
    }
}
