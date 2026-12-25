// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../seasonal/SeasonalLandNFT.sol";

contract MockLandMinter {
    SeasonalLandNFT public immutable land;

    constructor(address land_) {
        land = SeasonalLandNFT(land_);
    }

    function mint(address recipient, uint256 landId) external {
        land.mintTo(recipient, landId);
    }

    function mintMany(address[] calldata recipients, uint256[] calldata landIds) external {
        require(recipients.length == landIds.length, "length mismatch");
        for (uint256 i; i < recipients.length; ++i) {
            land.mintTo(recipients[i], landIds[i]);
        }
    }
}
