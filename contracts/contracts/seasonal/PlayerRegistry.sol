// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Permanent on-chain player registration for WORLD COLONIES.
contract PlayerRegistry is Ownable {
    mapping(address => uint64) public registeredAt;
    uint256 public totalRegistered;

    error ZeroAddress();
    error AlreadyRegistered();

    event PlayerRegistered(address indexed player, uint64 registeredTimestamp);

    constructor(address initialOwner) Ownable(initialOwner) {
        if (initialOwner == address(0)) revert ZeroAddress();
    }

    function isRegistered(address player) external view returns (bool) {
        return registeredAt[player] != 0;
    }

    /// @notice A wallet registers itself. Registration is permanent and does not grant assets.
    function register() external {
        if (registeredAt[msg.sender] != 0) revert AlreadyRegistered();
        registeredAt[msg.sender] = uint64(block.timestamp);
        totalRegistered += 1;
        emit PlayerRegistered(msg.sender, uint64(block.timestamp));
    }
}
