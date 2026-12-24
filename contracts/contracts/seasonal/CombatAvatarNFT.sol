interface IAvatarPlayerRegistry { function isRegistered(address account) external view returns (bool); }

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Permanently soulbound combat avatars for WORLD COLONIES.
contract CombatAvatarNFT is ERC721, Ownable {
    address public sale;
    address public playerRegistry;
    address public adminController;
    uint256 public totalMinted;
    mapping(address => uint256) public avatarCountOf;
    mapping(uint256 => uint64) public mintedAt;

    error ZeroAddress();
    error SaleAlreadyConfigured();
    error PlayerRegistryAlreadyConfigured();
    error AdminControllerAlreadyConfigured();
    error OnlyAdminController();
    error PlayerNotRegistered();
    error OnlySale();
    error InvalidQuantity();
    error SoulboundNonTransferable();
    error SoulboundApprovalsDisabled();

    event SaleConfigured(address indexed saleAddress);
    event PlayerRegistryConfigured(address indexed registry);
    event AdminControllerConfigured(address indexed controller);
    event AdminAvatarsGranted(address indexed administrator, address indexed recipient, uint256 quantity, uint256 firstTokenId);
    event AvatarMinted(uint256 indexed tokenId, address indexed owner, uint64 mintedTimestamp);

    constructor(address initialOwner)
        ERC721("WORLD COLONIES Combat Avatar", "WCAVATAR")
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
        emit AdminAvatarsGranted(tx.origin, recipient, quantity, firstTokenId);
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
