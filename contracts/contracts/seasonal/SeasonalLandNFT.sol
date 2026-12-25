// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

interface IPlayerRegistryView { function isRegistered(address account) external view returns (bool); }

/// @notice Soulbound land ownership for the seasonal WORLD COLONIES game.
contract SeasonalLandNFT is ERC721, Ownable {
    uint256 public constant MAX_LANDS = 18_000;
    uint256 public constant FIRST_REWARD_LAND_ID = 16_501;

    address public sale;
    address public playerRegistry;
    address public adminController;
    uint256 public totalMinted;
    uint256 public highestMintedLandId;
    mapping(uint256 => uint64) public mintedAt;
    mapping(address => uint256) public landCountOf;

    error ZeroAddress();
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
        // SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

interface IPlayerRegistryView { function isRegistered(address account) external view returns (bool); }

/// @notice Soulbound land ownership for the seasonal WORLD COLONIES game.
contract SeasonalLandNFT is ERC721, Ownable {
    uint256 public constant MAX_LANDS = 18_000;
    uint256 public constant FIRST_REWARD_LAND_ID = 16_501;

    address public sale;
    address public playerRegistry;
    address public adminController;
    uint256 public totalMinted;
    uint256 public highestMintedLandId;
    mapping(uint256 => uint64) public mintedAt;
    mapping(address => uint256) public landCountOf;

    error ZeroAddress();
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
        mintedAt[landId] = uint64(block.timestamp);
        landCountOf[recipient] += 1;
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
        if (landId == 0 || landId > MAX_LANDS) revert InvalidLandId();
        if (_ownerOf(landId) != address(0)) revert ParcelAlreadyMinted();

        totalMinted += 1;
        if (landId > highestMintedLandId) highestMintedLandId = landId;
        mintedAt[landId] = uint64(block.timestamp);
        landCountOf[recipient] += 1;
        _safeMint(recipient, landId);
        emit LandMinted(landId, recipient, uint64(block.timestamp));
    }
}
