// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

/// @notice Per-season v4 hook that prevents swaps and LP withdrawals from draining the
/// seasonal token inventory below an explicitly configured reserve.
contract SeasonLiquidityHook is IHooks {
    using PoolIdLibrary for PoolKey;
    using BalanceDeltaLibrary for BalanceDelta;

    uint24 public constant EXPECTED_FEE = 3000;
    int24 public constant EXPECTED_TICK_SPACING = 60;

    IPoolManager public immutable poolManager;
    address public immutable wld;
    address public immutable seasonToken;
    address public owner;
    address public poolCreator;
    bytes32 public poolId;
    uint256 public minimumSeasonTokenReserve;
    uint256 public trackedSeasonTokenInventory;
    bool public poolInitialized;

    error ZeroAddress();
    error InvalidConfiguration();
    error OnlyOwner();
    error OnlyPoolManager();
    error OnlyPoolCreator();
    error PoolAlreadyInitialized();
    error PoolNotInitialized();
    error WrongPool();
    error ReserveWouldBeBreached(uint256 resultingInventory, uint256 minimumInventory);
    error InventoryAccountingUnderflow();
    error HookCallbackDisabled();

    event PoolCreatorConfigured(address indexed creator);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event MinimumReserveUpdated(uint256 previousMinimum, uint256 newMinimum);
    event InventoryUpdated(uint256 previousInventory, uint256 newInventory, int256 delta, bytes32 indexed poolId);

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert OnlyPoolManager();
        _;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    constructor(
        address poolManager_,
        address wld_,
        address seasonToken_,
        address owner_,
        uint256 minimumSeasonTokenReserve_
    ) {
        if (poolManager_ == address(0) || wld_ == address(0) || seasonToken_ == address(0) || owner_ == address(0)) {
            revert ZeroAddress();
        }
        if (poolManager_.code.length == 0 || wld_ == seasonToken_ || wld_.code.length == 0 ||
            seasonToken_.code.length == 0 || minimumSeasonTokenReserve_ == 0) revert InvalidConfiguration();

        poolManager = IPoolManager(poolManager_);
        wld = wld_;
        seasonToken = seasonToken_;
        owner = owner_;
        minimumSeasonTokenReserve = minimumSeasonTokenReserve_;
        Hooks.validateHookPermissions(IHooks(address(this)), getHookPermissions());
    }

    function getHookPermissions() public pure returns (Hooks.Permissions memory permissions) {
        permissions.beforeInitialize = true;
        permissions.afterInitialize = true;
        permissions.afterAddLiquidity = true;
        permissions.afterRemoveLiquidity = true;
        permissions.afterSwap = true;
        permissions.afterDonate = true;
    }

    /// @notice Set once after the manager is deployed, resolving the manager/hook address dependency.
    function setPoolCreator(address creator) external onlyOwner {
        if (poolCreator != address(0) || creator == address(0) || creator.code.length == 0) revert InvalidConfiguration();
        poolCreator = creator;
        emit PoolCreatorConfigured(creator);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert ZeroAddress();
        address previous = owner;
        owner = newOwner;
        emit OwnershipTransferred(previous, newOwner);
    }

    function setMinimumSeasonTokenReserve(uint256 newMinimum) external onlyOwner {
        if (newMinimum == 0 || newMinimum > trackedSeasonTokenInventory) revert InvalidConfiguration();
        uint256 previous = minimumSeasonTokenReserve;
        minimumSeasonTokenReserve = newMinimum;
        emit MinimumReserveUpdated(previous, newMinimum);
    }

    function beforeInitialize(address sender, PoolKey calldata key, uint160)
        external
        onlyPoolManager
        returns (bytes4)
    {
        if (poolInitialized) revert PoolAlreadyInitialized();
        if (poolCreator == address(0) || sender != poolCreator) revert OnlyPoolCreator();
        _validatePair(key);
        return IHooks.beforeInitialize.selector;
    }

    function afterInitialize(address sender, PoolKey calldata key, uint160, int24)
        external
        onlyPoolManager
        returns (bytes4)
    {
        if (sender != poolCreator) revert OnlyPoolCreator();
        _validatePair(key);
        poolId = PoolId.unwrap(key.toId());
        poolInitialized = true;
        return IHooks.afterInitialize.selector;
    }

    function afterAddLiquidity(
        address,
        PoolKey calldata key,
        ModifyLiquidityParams calldata,
        BalanceDelta delta,
        BalanceDelta,
        bytes calldata
    ) external onlyPoolManager returns (bytes4, BalanceDelta) {
        _validatePool(key);
        _applyCallerDelta(_seasonTokenDelta(key, delta));
        return (IHooks.afterAddLiquidity.selector, BalanceDelta.wrap(0));
    }

    function afterRemoveLiquidity(
        address,
        PoolKey calldata key,
        ModifyLiquidityParams calldata,
        BalanceDelta delta,
        BalanceDelta,
        bytes calldata
    ) external onlyPoolManager returns (bytes4, BalanceDelta) {
        _validatePool(key);
        _applyCallerDelta(_seasonTokenDelta(key, delta));
        return (IHooks.afterRemoveLiquidity.selector, BalanceDelta.wrap(0));
    }

    function afterSwap(
        address,
        PoolKey calldata key,
        SwapParams calldata,
        BalanceDelta delta,
        bytes calldata
    ) external onlyPoolManager returns (bytes4, int128) {
        _validatePool(key);
        _applyCallerDelta(_seasonTokenDelta(key, delta));
        return (IHooks.afterSwap.selector, 0);
    }

    function afterDonate(address, PoolKey calldata key, uint256 amount0, uint256 amount1, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4)
    {
        _validatePool(key);
        uint256 donated = Currency.unwrap(key.currency0) == seasonToken ? amount0 : amount1;
        _increaseInventory(donated);
        return IHooks.afterDonate.selector;
    }

    function _validatePair(PoolKey calldata key) internal view {
        address token0 = Currency.unwrap(key.currency0);
        address token1 = Currency.unwrap(key.currency1);
        if (
            !((token0 == wld && token1 == seasonToken) || (token0 == seasonToken && token1 == wld)) ||
            key.fee != EXPECTED_FEE || key.tickSpacing != EXPECTED_TICK_SPACING ||
            address(key.hooks) != address(this)
        ) revert WrongPool();
    }

    function _validatePool(PoolKey calldata key) internal view {
        if (!poolInitialized) revert PoolNotInitialized();
        _validatePair(key);
        if (PoolId.unwrap(key.toId()) != poolId) revert WrongPool();
    }

    function _seasonTokenDelta(PoolKey calldata key, BalanceDelta delta) internal view returns (int128) {
        return Currency.unwrap(key.currency0) == seasonToken ? delta.amount0() : delta.amount1();
    }

    /// @dev BalanceDelta is the caller's delta: negative means the pool receives tokens;
    /// positive means tokens leave the pool for the caller. Reverting here reverts the
    /// PoolManager operation atomically.
    function _applyCallerDelta(int128 callerDelta) internal {
        if (callerDelta < 0) {
            _increaseInventory(uint256(uint128(-callerDelta)));
        } else if (callerDelta > 0) {
            uint256 amountOut = uint256(uint128(callerDelta));
            uint256 current = trackedSeasonTokenInventory;
            if (amountOut > current) revert InventoryAccountingUnderflow();
            uint256 resulting = current - amountOut;
            if (resulting < minimumSeasonTokenReserve) {
                revert ReserveWouldBeBreached(resulting, minimumSeasonTokenReserve);
            }
            trackedSeasonTokenInventory = resulting;
            emit InventoryUpdated(current, resulting, int256(uint256(amountOut)), poolId);
        }
    }

    function _increaseInventory(uint256 amount) internal {
        uint256 previous = trackedSeasonTokenInventory;
        uint256 next = previous + amount;
        if (next < minimumSeasonTokenReserve) revert ReserveWouldBeBreached(next, minimumSeasonTokenReserve);
        trackedSeasonTokenInventory = next;
        emit InventoryUpdated(previous, next, -int256(amount), poolId);
    }

    function beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external pure returns (bytes4) { revert HookCallbackDisabled(); }
    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external pure returns (bytes4) { revert HookCallbackDisabled(); }
    function beforeSwap(address, PoolKey calldata, SwapParams calldata, bytes calldata)
        external pure returns (bytes4, BeforeSwapDelta, uint24) { revert HookCallbackDisabled(); }
    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata)
        external pure returns (bytes4) { revert HookCallbackDisabled(); }
}
