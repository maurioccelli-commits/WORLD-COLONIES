// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
contract MockWLD is ERC20 {
    bool public transfersDisabled;
    error TransfersDisabled();

    constructor() ERC20("Mock WLD", "mWLD") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
    function setTransfersDisabled(bool disabled) external { transfersDisabled = disabled; }

    function _update(address from, address to, uint256 amount) internal override {
        if (transfersDisabled && from != address(0) && to != address(0)) revert TransfersDisabled();
        super._update(from, to, amount);
    }
}
