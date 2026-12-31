// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Strings.sol";
import "@openzeppelin/contracts/utils/Base64.sol";

interface IPlayerRegistryView { function isRegistered(address account) external view returns (bool); }

/// @notice Soulbound land ownership for the seasonal WORLD COLONIES game.
contract SeasonalLandNFT is ERC721, Ownable {
    using Strings for uint256;
    uint256 public constant MAX_LANDS = 18_000;
    uint256 public constant MAX_SALE_LAND_ID = 16_500;
    uint256 public constant FIRST_REWARD_LAND_ID = MAX_SALE_LAND_ID + 1;

    /// @notice Season identity is configured once before the season is opened.
    uint256 public seasonId;
    bool public seasonIdentityConfigured;
    uint16[] private _existingLandIds;
    mapping(address => uint16[]) private _ownedLandIds;

    address public sale;
    address public playerRegistry;
    address public adminController;
    uint256 public totalMinted;
    uint256 public highestMintedLandId;
    mapping(uint256 => uint64) public mintedAt;
    mapping(address => uint256) public landCountOf;
    mapping(address => uint256) public purchasedLandCountOf;

    error ZeroAddress();
    error InvalidSeasonIdentity();
    error SeasonIdentityAlreadyConfigured();
    error SaleAlreadyConfigured();
    error PlayerRegistryAlreadyConfigured();
    error AdminControllerAlreadyConfigured();
    error OnlyAdminController();
    error PlayerNotRegistered();
    error OnlySale();
    error SoldOut();
    error InvalidLandId();
    error ParcelAlreadyMinted();
    error SoulboundNonTransferable();
    error SoulboundApprovalsDisabled();

    event SeasonIdentityConfigured(uint256 indexed seasonId);
    event SaleConfigured(address indexed saleAddress);
    event PlayerRegistryConfigured(address indexed registry);
    event AdminControllerConfigured(address indexed controller);
    event AdminLandGranted(address indexed controller, address indexed recipient, uint256 indexed landId);
    event LandMinted(uint256 indexed landId, address indexed owner, uint64 mintedTimestamp);

    constructor(address initialOwner)
        ERC721("WORLD COLONIES Land", "WCLAND")
        Ownable(initialOwner)
    {
        if (initialOwner == address(0)) revert ZeroAddress();
    }

    /// @notice Binds this NFT collection to exactly one season. Its local parcel IDs restart at 1.
    function configureSeasonIdentity(uint256 seasonId_) external onlyOwner {
        if (seasonIdentityConfigured) revert SeasonIdentityAlreadyConfigured();
        if (seasonId_ == 0) revert InvalidSeasonIdentity();
        seasonId = seasonId_;
        seasonIdentityConfigured = true;
        emit SeasonIdentityConfigured(seasonId_);
    }

    function name() public view override returns (string memory) {
        if (!seasonIdentityConfigured) return "WORLD COLONIES PLOT";
        return string.concat("WORLD COLONIES PLOT S", seasonId.toString());
    }

    function symbol() public view override returns (string memory) {
        if (!seasonIdentityConfigured) return "PLOT";
        return string.concat("PLOT-S", seasonId.toString());
    }

    function existingLandIdsLength() external view returns (uint256) {
        return _existingLandIds.length;
    }

    function existingLandIdAt(uint256 index) external view returns (uint16) {
        return _existingLandIds[index];
    }

    function landIdOfOwnerAt(address account, uint256 index) external view returns (uint16) {
        return _ownedLandIds[account][index];
    }

    function tokenURI(uint256 landId) public view override returns (string memory) {
        if (_ownerOf(landId) == address(0)) revert ERC721NonexistentToken(landId);
        if (!seasonIdentityConfigured) revert InvalidSeasonIdentity();
        string memory displayId = string.concat("PLOT S", seasonId.toString(), " ", _padFiveDigits(landId));
        bytes memory metadata = abi.encodePacked(
            '{"name":"', displayId, '","description":"WORLD COLONIES seasonal land parcel","attributes":[{"trait_type":"Season","value":', seasonId.toString(), '},{"trait_type":"Land ID","value":', landId.toString(), '},{"trait_type":"Collection","value":"PLOT"}]}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(metadata));
    }

    function _padFiveDigits(uint256 value) internal pure returns (string memory) {
        string memory digits = value.toString();
        if (value < 10) return string.concat("0000", digits);
        if (value < 100) return string.concat("000", digits);
        if (value < 1_000) return string.concat("00", digits);
        if (value < 10_000) return string.concat("0", digits);
        return digits;
    }

    function _registerLandId(uint256 landId) internal {
        // Both mint paths reject an already-owned tokenId before reaching here, so a bitmap would add a redundant storage write.
        _existingLandIds.push(uint16(landId));
    }

    function setSale(address sale_) external onlyOwner {
        if (sale != address(0)) revert SaleAlreadyConfigured();
        if (sale_ == address(0)) revert ZeroAddress();
        sale = sale_;
        emit SaleConfigured(sale_);
    }

    function setPlayerRegistry(address registry_) external onlyOwner {
        if (playerRegistry != address(0)) revert PlayerRegistryAlreadyConfigured();
        if (registry_ == address(0)) revert ZeroAddress();
        playerRegistry = registry_;
        emit PlayerRegistryConfigured(registry_);
    }

    function setAdminController(address controller_) external onlyOwner {
        if (adminController != address(0)) revert AdminControllerAlreadyConfigured();
        if (controller_ == address(0)) revert ZeroAddress();
        adminController = controller_;
        emit AdminControllerConfigured(controller_);
    }

    function adminMintTo(address recipient, uint256 landId) external {
        if (msg.sender != adminController) revert OnlyAdminController();
        if (playerRegistry == address(0) || !IPlayerRegistryView(playerRegistry).isRegistered(recipient)) {
            revert PlayerNotRegistered();
        }
        if (recipient == address(0)) revert ZeroAddress();
        if (totalMinted >= MAX_LANDS) revert SoldOut();
        if (landId < FIRST_REWARD_LAND_ID || landId > MAX_LANDS) revert InvalidLandId();
        if (_ownerOf(landId) != address(0)) revert ParcelAlreadyMinted();
        totalMinted += 1;
        if (landId > highestMintedLandId) highestMintedLandId = landId;
        _registerLandId(landId);
        mintedAt[landId] = uint64(block.timestamp);
        landCountOf[recipient] += 1;
        _ownedLandIds[recipient].push(uint16(landId));
        _safeMint(recipient, landId);
        emit LandMinted(landId, recipient, uint64(block.timestamp));
        emit AdminLandGranted(msg.sender, recipient, landId);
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

    function exists(uint256 landId) external view returns (bool) {
        return _ownerOf(landId) != address(0);
    }

    function mintTo(address recipient, uint256 landId) external {
        if (msg.sender != sale) revert OnlySale();
        if (recipient == address(0)) revert ZeroAddress();
        if (totalMinted >= MAX_LANDS) revert SoldOut();
        if (landId == 0 || landId > MAX_SALE_LAND_ID) revert InvalidLandId();
        if (_ownerOf(landId) != address(0)) revert ParcelAlreadyMinted();

        totalMinted += 1;
        if (landId > highestMintedLandId) highestMintedLandId = landId;
        _registerLandId(landId);
        mintedAt[landId] = uint64(block.timestamp);
        landCountOf[recipient] += 1;
        _ownedLandIds[recipient].push(uint16(landId));
        purchasedLandCountOf[recipient] += 1;
        _safeMint(recipient, landId);
        emit LandMinted(landId, recipient, uint64(block.timestamp));
    }
}
