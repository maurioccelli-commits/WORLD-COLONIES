// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Land ownership for the seasonal WORLD COLONIES game.
contract SeasonalLandNFT is ERC721, Ownable {
    uint256 public constant MAX_LANDS = 18_000;

    address public sale;
    uint256 public totalMinted;

    error ZeroAddress();
    error SaleAlreadyConfigured();
    error OnlySale();
    error SoldOut();

    event SaleConfigured(address indexed saleAddress);
    event LandMinted(uint256 indexed landId, address indexed owner);

    constructor(address initialOwner)
        ERC721("WORLD COLONIES Land", "WCLAND")
        Ownable(initialOwner)
    {
        if (initialOwner == address(0)) revert ZeroAddress();
    }

    /// @dev Can be configured exactly once, before the sale is opened.
    function setSale(address sale_) external onlyOwner {
        if (sale != address(0)) revert SaleAlreadyConfigured();
        if (sale_ == address(0)) revert ZeroAddress();
        sale = sale_;
        emit SaleConfigured(sale_);
    }

    function mintTo(address recipient, uint256 landId) external {
        if (msg.sender != sale) revert OnlySale();
        if (recipient == address(0)) revert ZeroAddress();
        if (totalMinted >= MAX_LANDS) revert SoldOut();
        if (landId != totalMinted + 1) revert SoldOut();

        totalMinted = landId;
        _safeMint(recipient, landId);
        emit LandMinted(landId, recipient);
    }
}
