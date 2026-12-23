// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

interface ILandGameClock {
    function gameTimestamp() external view returns (uint64);
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
    function PRESALE_DURATION() external view returns (uint64);
}

/// @notice Soulbound land ownership for the seasonal WORLD COLONIES game.
contract SeasonalLandNFT is ERC721, Ownable {
    uint256 public constant MAX_LANDS = 18_000;
    uint256 public constant SALE_LANDS = 16_500;
    uint256 public constant REWARD_RESERVE = 1_500;
    uint256 public constant SEASON_ID_STRIDE = 1_000_000_000;
    uint256 public constant MAX_LOCAL_LAND_ID = SEASON_ID_STRIDE - 1;

    struct Inventory {
        uint32 total;
        uint32 forSale;
        uint32 rewardReserve;
        bool configured;
    }

    address public sale;
    address public seasonClock;
    mapping(uint256 => address) public rewardEngineForSeason;
    uint256 public totalMinted;
    mapping(uint256 => uint256) public totalMintedForSeason;
    mapping(uint256 => uint256) public saleMintedForSeason;
    mapping(uint256 => uint256) public rewardMintedForSeason;
    mapping(uint256 => Inventory) private _inventoryForSeason;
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
    error InvalidInventory();
    error InventoryLocked();
    error InventoryAlreadyUsed();

    event SaleConfigured(address indexed saleAddress);
    event SeasonClockConfigured(address indexed clock);
    event RewardEngineConfigured(uint256 indexed seasonId, address indexed rewardEngine);
    event LandMinted(uint256 indexed landId, address indexed owner, uint256 indexed seasonId, uint64 mintedTimestamp);
    event SeasonInventoryConfigured(
        uint256 indexed seasonId,
        uint32 previousTotal,
        uint32 previousForSale,
        uint32 previousRewardReserve,
        uint32 newTotal,
        uint32 newForSale,
        uint32 newRewardReserve
    );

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

    /// @notice Configures a future season's total, sale allocation and reward reserve before its presale opens.
    function configureSeasonInventory(
        uint256 seasonId,
        uint32 total,
        uint32 forSale,
        uint32 rewardReserve
    ) external onlyOwner {
        if (seasonClock == address(0)) revert InvalidSeason();
        (address tokenAddress, uint64 startTime,) = ILandGameClock(seasonClock).seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        uint64 presaleStart = startTime - ILandGameClock(seasonClock).PRESALE_DURATION();
        if (ILandGameClock(seasonClock).gameTimestamp() >= presaleStart) revert InventoryLocked();
        if (total == 0 || total > MAX_LOCAL_LAND_ID || uint256(forSale) + rewardReserve != total) {
            revert InvalidInventory();
        }
        if (
            total < totalMintedForSeason[seasonId] ||
            forSale < saleMintedForSeason[seasonId] ||
            rewardReserve < rewardMintedForSeason[seasonId]
        ) revert InventoryAlreadyUsed();
        (uint32 oldTotal, uint32 oldForSale, uint32 oldReserve) = this.inventoryForSeason(seasonId);
        _inventoryForSeason[seasonId] = Inventory(total, forSale, rewardReserve, true);
        emit SeasonInventoryConfigured(seasonId, oldTotal, oldForSale, oldReserve, total, forSale, rewardReserve);
    }

    function inventoryForSeason(uint256 seasonId)
        external
        view
        returns (uint32 total, uint32 forSale, uint32 rewardReserve)
    {
        Inventory storage configured = _inventoryForSeason[seasonId];
        if (!configured.configured) return (uint32(MAX_LANDS), uint32(SALE_LANDS), uint32(REWARD_RESERVE));
        return (configured.total, configured.forSale, configured.rewardReserve);
    }

    function maxLandsForSeason(uint256 seasonId) public view returns (uint256) {
        Inventory storage configured = _inventoryForSeason[seasonId];
        return configured.configured ? configured.total : MAX_LANDS;
    }

    function saleLandsForSeason(uint256 seasonId) public view returns (uint256) {
        Inventory storage configured = _inventoryForSeason[seasonId];
        return configured.configured ? configured.forSale : SALE_LANDS;
    }

    function rewardReserveForSeason(uint256 seasonId) public view returns (uint256) {
        Inventory storage configured = _inventoryForSeason[seasonId];
        return configured.configured ? configured.rewardReserve : REWARD_RESERVE;
    }

    function rewardReserveRemaining(uint256 seasonId) external view returns (uint256) {
        return rewardReserveForSeason(seasonId) - rewardMintedForSeason[seasonId];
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
        if (landId == 0 || landId > MAX_LOCAL_LAND_ID) revert InvalidLocalLandId();
        return (seasonId - 1) * SEASON_ID_STRIDE + landId;
    }

    /// @notice Mints a season-local parcel using a globally unique composite ERC-721 token ID.
    /// @dev Token IDs use a fixed one-billion stride, so future inventory changes cannot overlap season IDs.
    function mintTo(address recipient, uint256 seasonId, uint256 landId) external {
        if (msg.sender != sale) revert OnlySale();
        if (seasonClock == address(0)) revert InvalidSeason();
        if (recipient == address(0)) revert ZeroAddress();
        if (seasonId == 0) revert InvalidSeason();
        uint256 mintedInSeason = totalMintedForSeason[seasonId];
        if (
            mintedInSeason >= maxLandsForSeason(seasonId) ||
            saleMintedForSeason[seasonId] >= saleLandsForSeason(seasonId) ||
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
        if (seasonClock == address(0)) revert InvalidSeason();
        if (recipient == address(0)) revert ZeroAddress();
        if (seasonId == 0) revert InvalidSeason();
        if (
            totalMintedForSeason[seasonId] >= maxLandsForSeason(seasonId) ||
            rewardMintedForSeason[seasonId] >= rewardReserveForSeason(seasonId)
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
