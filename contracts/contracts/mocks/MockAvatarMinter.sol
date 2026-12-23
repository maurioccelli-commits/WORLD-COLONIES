// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IMockAvatarNFT {
    function mintTo(address recipient, uint256 quantity) external;
}

/// @notice Test-only authorized minter for soulbound combat avatars.
contract MockAvatarMinter {
    IMockAvatarNFT public immutable avatarNFT;

    constructor(address avatarNFT_) {
        avatarNFT = IMockAvatarNFT(avatarNFT_);
    }

    function mint(address recipient, uint256 quantity) external {
        avatarNFT.mintTo(recipient, quantity);
    }
}
