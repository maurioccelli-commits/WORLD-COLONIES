// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/// @dev Test-only baseline matching the pre-index SeasonalLandNFT mint path.
contract LegacyLandMintBaseline is ERC721, Ownable {
    uint256 public constant MAX_LANDS = 18_000;
    uint256 public constant MAX_SALE_LAND_ID = 16_500;

    address public sale;
    uint256 public totalMinted;
    uint256 public highestMintedLandId;
    mapping(uint256 => uint64) public mintedAt;
    mapping(address => uint256) public landCountOf;
    mapping(address => uint256) public purchasedLandCountOf;

    error ZeroAddress();
    error OnlySale();
    error SoldOut();
    error InvalidLandId();
    error ParcelAlreadyMinted();
    error SoulboundNonTransferable();
    error SoulboundApprovalsDisabled();

    constructor(address initialOwner)
        ERC721("WORLD COLONIES Land", "WCLAND")
        Ownable(initialOwner)
    {
        if (initialOwner == address(0)) revert ZeroAddress();
    }

    function setSale(address sale_) external onlyOwner {
        if (sale != address(0)) revert OnlySale();
        if (sale_ == address(0)) revert ZeroAddress();
        sale = sale_;
    }

    function mintTo(address recipient, uint256 landId) external {
        if (msg.sender != sale) revert OnlySale();
        if (recipient == address(0)) revert ZeroAddress();
        if (totalMinted >= MAX_LANDS) revert SoldOut();
        if (landId == 0 || landId > MAX_SALE_LAND_ID) revert InvalidLandId();
        if (_ownerOf(landId) != address(0)) revert ParcelAlreadyMinted();

        totalMinted += 1;
        if (landId > highestMintedLandId) highestMintedLandId = landId;
        mintedAt[landId] = uint64(block.timestamp);
        landCountOf[recipient] += 1;
        purchasedLandCountOf[recipient] += 1;
        _safeMint(recipient, landId);
    }

    function approve(address, uint256) public pure override {
        revert SoulboundApprovalsDisabled();
    }

    function setApprovalForAll(address, bool) public pure override {
        revert SoulboundApprovalsDisabled();
    }

    function _update(address to, uint256 tokenId, address auth)
        internal
        override
        returns (address from)
    {
        from = _ownerOf(tokenId);
        if (from != address(0)) revert SoulboundNonTransferable();
        return super._update(to, tokenId, auth);
    }
}
