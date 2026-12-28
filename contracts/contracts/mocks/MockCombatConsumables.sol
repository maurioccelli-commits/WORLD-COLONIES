// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev Test double for CombatEngine's season-bound consumable interface.
contract MockCombatConsumables {
    uint256 public immutable seasonId;
    address public immutable landNFT;
    address public immutable combatEngine;
    address public immutable seasonManager;
    mapping(uint256 => bool) private _shieldActive;
    mapping(address => uint256) public attackBoostBalanceOf;

    constructor(uint256 seasonId_, address landNFT_, address combatEngine_, address seasonManager_) {
        seasonId = seasonId_;
        landNFT = landNFT_;
        combatEngine = combatEngine_;
        seasonManager = seasonManager_;
    }

    function setShieldActive(uint256 landId, bool active) external {
        _shieldActive[landId] = active;
    }

    function mintAttackBoost(address account, uint256 quantity) external {
        attackBoostBalanceOf[account] += quantity;
    }

    function isShieldActive(uint256 landId) external view returns (bool) {
        return _shieldActive[landId];
    }

    function consumeAttackBoost(address attacker) external {
        require(attackBoostBalanceOf[attacker] != 0, "NO_BOOST");
        attackBoostBalanceOf[attacker] -= 1;
    }
}
