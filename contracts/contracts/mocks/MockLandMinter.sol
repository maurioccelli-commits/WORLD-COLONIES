// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../seasonal/SeasonalLandNFT.sol";

contract MockLandMinter {
    SeasonalLandNFT public immutable land;

    constructor(address land_) {
        land = SeasonalLandNFT(land_);
    }

    function mint(address recipient, uint256 landId) external {
        land.mintTo(recipient, 1, landId);
    }

    function mintForSeason(address recipient, uint256 seasonId, uint256 landId) external {
        land.mintTo(recipient, seasonId, landId);
    }
}
