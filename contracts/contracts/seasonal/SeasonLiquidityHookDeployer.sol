// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal CREATE2 deployer used to mine the required Uniswap v4 hook address.
contract SeasonLiquidityHookDeployer {
    error Create2DeploymentFailed();

    event HookDeployed(address indexed hook, bytes32 indexed salt);

    function deploy(bytes32 salt, bytes calldata initCode) external returns (address deployed) {
        bytes memory code = initCode;
        assembly ("memory-safe") {
            deployed := create2(0, add(code, 0x20), mload(code), salt)
        }
        if (deployed == address(0) || deployed.code.length == 0) revert Create2DeploymentFailed();
        emit HookDeployed(deployed, salt);
    }
}
