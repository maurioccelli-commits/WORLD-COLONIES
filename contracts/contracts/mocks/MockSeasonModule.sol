// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev Test-only forwarding module used to exercise SeasonToken's module authorization
/// without granting privileged token roles to externally owned accounts.
interface IMockSeasonToken {
    function mintEligible(address account, uint256 amount) external;
    function mintEligibleForProduction(address account, uint256 amount) external;
    function markProductionFinalized() external;
    function moveEligible(address from, address to, uint256 amount) external;
    function lockEligible(address account, uint256 amount) external;
    function unlockEligible(address account, uint256 amount) external;
    function moveLockedEligible(address from, address to, uint256 amount) external;
}

interface IMockProductionSettlement {
    function settleForCombat(uint256 landId) external returns (address landOwner, uint256 amount);
}

contract MockSeasonModule {
    function mintEligible(address token, address account, uint256 amount) external {
        IMockSeasonToken(token).mintEligible(account, amount);
    }

    function mintEligibleForProduction(address token, address account, uint256 amount) external {
        IMockSeasonToken(token).mintEligibleForProduction(account, amount);
    }

    function markProductionFinalized(address token) external {
        IMockSeasonToken(token).markProductionFinalized();
    }

    function moveEligible(address token, address from, address to, uint256 amount) external {
        IMockSeasonToken(token).moveEligible(from, to, amount);
    }

    function lockEligible(address token, address account, uint256 amount) external {
        IMockSeasonToken(token).lockEligible(account, amount);
    }

    function unlockEligible(address token, address account, uint256 amount) external {
        IMockSeasonToken(token).unlockEligible(account, amount);
    }

    function moveLockedEligible(address token, address from, address to, uint256 amount) external {
        IMockSeasonToken(token).moveLockedEligible(from, to, amount);
    }

    function settleForCombat(address production, uint256 landId)
        external returns (address landOwner, uint256 amount)
    {
        return IMockProductionSettlement(production).settleForCombat(landId);
    }
}
