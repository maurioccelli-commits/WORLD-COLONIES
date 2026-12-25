// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Strings.sol";
import "@openzeppelin/contracts/utils/Base64.sol";

interface IAvatarPlayerRegistry { function isRegistered(address account) external view returns (bool); }

/// @notice Permanently soulbound combat avatars for WORLD COLONIES.
contract CombatAvatarNFT is ERC721, Ownable {
    using Strings for uint256;

    uint256 public seasonId;
    bool public seasonIdentityConfigured;
    address public sale;
    address public playerRegistry;
    address public adminController;
    uint256 public totalMinted;
    mapping(address => uint256) public avatarCountOf;
    mapping(uint256 => uint64) public mintedAt;

    error ZeroAddress();
    error InvalidSeasonIdentity();
    error SeasonIdentityAlreadyConfigured();
    error SaleAlreadyConfigured();
    error PlayerRegistryAlreadyConfigured();
    error AdminControllerAlreadyConfigured();
    error OnlyAdminController();
    error PlayerNotRegistered();
    error OnlySale();
    error InvalidQuantity();
    error SoulboundNonTransferable();
    error SoulboundApprovalsDisabled();

    event SeasonIdentityConfigured(uint256 indexed seasonId);
    event SaleConfigured(address indexed saleAddress);
    event PlayerRegistryConfigured(address indexed registry);
    event AdminControllerConfigured(address indexed controller);
    event AdminAvatarsGranted(address indexed controller, address indexed recipient, uint256 quantity, uint256 firstTokenId);
    event AvatarMinted(uint256 indexed tokenId, address indexed owner, uint64 mintedTimestamp);

    constructor(address initialOwner)
        ERC721("WORLD COLONIES Combat Avatar", "WCAVATAR")
        Ownable(initialOwner)
    {
        if (initialOwner == address(0)) revert ZeroAddress();
    }

    function configureSeasonIdentity(uint256 seasonId_) external onlyOwner {
        if (seasonIdentityConfigured) revert SeasonIdentityAlreadyConfigured();
        if (seasonId_ == 0) revert InvalidSeasonIdentity();
        seasonId = seasonId_;
        seasonIdentityConfigured = true;
        emit SeasonIdentityConfigured(seasonId_);
    }

    function name() public view override returns (string memory) {
        if (!seasonIdentityConfigured) return "WORLD COLONIES AVATAR";
        return string.concat("WORLD COLONIES AVATAR S", seasonId.toString());
    }

    function symbol() public view override returns (string memory) {
        if (!seasonIdentityConfigured) return "AVATAR";
        return string.concat("AVATAR-S", seasonId.toString());
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        if (_ownerOf(tokenId) == address(0)) revert ERC721NonexistentToken(tokenId);
        if (!seasonIdentityConfigured) revert InvalidSeasonIdentity();
        string memory digits = tokenId.toString();
        string memory padded = tokenId < 10 ? string.concat("0000", digits)
            : tokenId < 100 ? string.concat("000", digits)
            : tokenId < 1_000 ? string.concat("00", digits)
            : tokenId < 10_000 ? string.concat("0", digits) : digits;
        string memory displayId = string.concat("AVATAR S", seasonId.toString(), " ", padded);
        bytes memory metadata = abi.encodePacked(
            '{"name":"', displayId, '","description":"WORLD COLONIES seasonal combat avatar","attributes":[{"trait_type":"Season","value":', seasonId.toString(), '},{"trait_type":"Avatar ID","value":', tokenId.toString(), '},{"trait_type":"Collection","value":"AVATAR"}]}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(metadata));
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

    function adminMintTo(address recipient, uint256 quantity) external returns (uint256 firstTokenId) {
        if (msg.sender != adminController) revert OnlyAdminController();
        if (playerRegistry == address(0) || !IAvatarPlayerRegistry(playerRegistry).isRegistered(recipient)) {
            revert PlayerNotRegistered();
        }
        if (recipient == address(0)) revert ZeroAddress();
        if (quantity == 0 || quantity > 100) revert InvalidQuantity();
        firstTokenId = totalMinted + 1;
        for (uint256 i; i < quantity; ++i) {
            uint256 tokenId = ++totalMinted;
            uint64 timestamp = uint64(block.timestamp);
            mintedAt[tokenId] = timestamp;
            avatarCountOf[recipient] += 1;
            _safeMint(recipient, tokenId);
            emit AvatarMinted(tokenId, recipient, timestamp);
        }
        emit AdminAvatarsGranted(msg.sender, recipient, quantity, firstTokenId);
    }

    function approve(address, uint256) public pure override {
        revert SoulboundApprovalsDisabled();
    }

    function setApprovalForAll(address, bool) public pure override {
        revert SoulboundApprovalsDisabled();
    }

    /// @dev Minting is the only permitted ownership update. Transfers and burns are blocked forever.
    function _update(address to, uint256 tokenId, address auth)
        internal
        override
        returns (address from)
    {
        from = _ownerOf(tokenId);
        if (from != address(0)) revert SoulboundNonTransferable();
        return super._update(to, tokenId, auth);
    }

    function mintTo(address recipient, uint256 quantity) external {
        if (msg.sender != sale) revert OnlySale();
        if (recipient == address(0)) revert ZeroAddress();
        if (quantity == 0) revert InvalidQuantity();

        for (uint256 i; i < quantity; ++i) {
            uint256 tokenId = ++totalMinted;
            uint64 timestamp = uint64(block.timestamp);
            mintedAt[tokenId] = timestamp;
            avatarCountOf[recipient] += 1;
            _safeMint(recipient, tokenId);
            emit AvatarMinted(tokenId, recipient, timestamp);
        }
    }
}
