// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/math/Math.sol";

/// @notice Exact deterministic loot calculation for WORLD COLONIES combat.
/// @dev Attack and defense forces must use the same positive fixed-point unit.
///      The caller is responsible for deriving those forces from approved game rules.
library CombatMath {
    error ZeroAttackForce();
    error ZeroForceUnits();

    /// @notice Converts an explicitly assigned combat reserve into force per avatar or parcel.
    /// @dev Token amounts use 18 decimals. One whole token contributes one percentage point;
    ///      the returned value is percentage points scaled by 1e18. Dividing by unitCount
    ///      distributes the wallet's total force evenly across avatars or parcels without
    ///      reducing precision to whole percentages.
    function forcePerUnit(uint256 assignedReserve, uint256 unitCount)
        internal
        pure
        returns (uint256)
    {
        if (unitCount == 0) revert ZeroForceUnits();
        return assignedReserve / unitCount;
    }

    /// @notice Maps each avatar's current wallet allocation to the approved attack threshold table.
    function attackPercentageForTokens(uint256 tokensPerAvatar) internal pure returns (uint256) {
        if (tokensPerAvatar >= 6_400 ether) return 100 ether;
        if (tokensPerAvatar >= 3_200 ether) return 90 ether;
        if (tokensPerAvatar >= 1_600 ether) return 80 ether;
        if (tokensPerAvatar >= 800 ether) return 70 ether;
        if (tokensPerAvatar >= 400 ether) return 60 ether;
        if (tokensPerAvatar >= 200 ether) return 50 ether;
        if (tokensPerAvatar >= 100 ether) return 40 ether;
        if (tokensPerAvatar >= 50 ether) return 30 ether;
        if (tokensPerAvatar >= 25 ether) return 20 ether;
        if (tokensPerAvatar >= 12.5 ether) return 10 ether;
        return 0;
    }

    /// @notice Calculates loot from the production still available at attack time.
    /// @param availableProduction P: currently available, robbable production.
    /// @param attackForce FA: attack force in the agreed common fixed-point unit.
    /// @param defenseForce FD: defense force in the same unit.
    /// @return loot R, rounded down to the token's smallest unit.
    function calculateLoot(
        uint256 availableProduction,
        uint256 attackForce,
        uint256 defenseForce
    ) internal pure returns (uint256 loot) {
        if (attackForce == 0) revert ZeroAttackForce();
        if (attackForce <= defenseForce || availableProduction == 0) return 0;

        // floor(P * 0.5 * (FA - FD) / FA), without an overflowing triple product.
        // Math.mulDiv performs full-precision 512-bit intermediate multiplication.
        uint256 proportionalAmount = Math.mulDiv(
            availableProduction,
            attackForce - defenseForce,
            attackForce
        );
        return proportionalAmount / 2;
    }
}
