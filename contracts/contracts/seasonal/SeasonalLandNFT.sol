// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Soulbound land ownership for the seasonal WORLD COLONIES game.
contract SeasonalLandNFT is ERC721, Ownable {
    uint256 public constant MAX_LANDS = 18_000;

    address public sale;
    uint256 public totalMinted;
    mapping(uint256 => uint64) public mintedAt;
    mapping(address => uint256) public landCountOf;

    error ZeroAddress();
    error SaleAlreadyConfigured();
    error OnlySale();
    error SoldOut();
    error InvalidLandId();
    error ParcelAlreadyMinted();
    error SoulboundNonTransferable();
    error SoulboundApprovalsDisabled();

    event SaleConfigured(address indexed saleAddress);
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
        mintedAt[landId] = uint64(block.timestamp);
        landCountOf[recipient] += 1;
        _safeMint(recipient, landId);
        emit LandMinted(landId, recipient, uint64(block.timestamp));
    }
}
