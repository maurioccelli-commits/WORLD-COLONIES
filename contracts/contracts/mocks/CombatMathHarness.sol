// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../seasonal/CombatMath.sol";

/// @dev Test-only harness exposing the internal CombatMath library function.
contract CombatMathHarness {
    function forcePerUnit(uint256 totalTokenBalance, uint256 unitCount) external pure returns (uint256) {
        return CombatMath.forcePerUnit(totalTokenBalance, unitCount);
    }

    function attackPercentageForTokens(uint256 tokensPerAvatar) external pure returns (uint256) { return CombatMath.attackPercentageForTokens(tokensPerAvatar); }

    function calculateLoot(uint256 production, uint256 attackForce, uint256 defenseForce)
        external
        pure
        returns (uint256)
    {
        return CombatMath.calculateLoot(production, attackForce, defenseForce);
    }
}
