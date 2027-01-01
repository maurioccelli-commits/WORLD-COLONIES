// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

/// @notice Test-only trader used by the World Chain fork smoke test to generate fees in both pool currencies.
contract MockSeasonV4FeeSwapTrader is IUnlockCallback {
    using SafeERC20 for IERC20;
    using BalanceDeltaLibrary for BalanceDelta;

    IPoolManager public immutable poolManager;
    IERC20 public immutable wld;
    IERC20 public immutable seasonToken;
    IHooks public immutable hook;
    Currency public immutable currency0;
    Currency public immutable currency1;

    error UnauthorizedPoolManager();
    error InvalidSwap();

    constructor(address poolManager_, address wld_, address seasonToken_, address hook_) {
        poolManager = IPoolManager(poolManager_);
        wld = IERC20(wld_);
        seasonToken = IERC20(seasonToken_);
        hook = IHooks(hook_);
        currency0 = Currency.wrap(wld_ < seasonToken_ ? wld_ : seasonToken_);
        currency1 = Currency.wrap(wld_ < seasonToken_ ? seasonToken_ : wld_);
    }

    function swapWldForSeasonToken(uint256 amountIn, uint256 minOut, uint256 deadline)
        external
        returns (uint256)
    {
        wld.safeTransferFrom(msg.sender, address(this), amountIn);
        return _swap(address(wld), amountIn, minOut, deadline, msg.sender);
    }

    function swapSeasonTokenForWld(uint256 amountIn, uint256 minOut, uint256 deadline)
        external
        returns (uint256)
    {
        seasonToken.safeTransferFrom(msg.sender, address(this), amountIn);
        return _swap(address(seasonToken), amountIn, minOut, deadline, msg.sender);
    }

    function _swap(address tokenIn, uint256 amountIn, uint256 minOut, uint256 deadline, address recipient)
        internal
        returns (uint256)
    {
        if (deadline < block.timestamp || amountIn == 0 || recipient == address(0)) revert InvalidSwap();
        return abi.decode(poolManager.unlock(abi.encode(tokenIn, amountIn, minOut, deadline, recipient)), (uint256));
    }

    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert UnauthorizedPoolManager();
        (address tokenIn, uint256 amountIn, uint256 minOut, uint256 deadline, address recipient) =
            abi.decode(data, (address, uint256, uint256, uint256, address));
        if (
            deadline < block.timestamp || recipient == address(0) || amountIn == 0 ||
            (tokenIn != address(wld) && tokenIn != address(seasonToken))
        ) revert InvalidSwap();

        bool zeroForOne = Currency.unwrap(currency0) == tokenIn;
        PoolKey memory key = PoolKey({
            currency0: currency0,
            currency1: currency1,
            fee: 3000,
            tickSpacing: 60,
            hooks: hook
        });
        SwapParams memory params = SwapParams({
            zeroForOne: zeroForOne,
            amountSpecified: -int256(amountIn),
            sqrtPriceLimitX96: zeroForOne
                ? TickMath.getSqrtPriceAtTick(TickMath.MIN_TICK + 1)
                : TickMath.getSqrtPriceAtTick(TickMath.MAX_TICK - 1)
        });
        BalanceDelta delta = poolManager.swap(key, params, bytes(""));
        int128 inputDelta = zeroForOne ? delta.amount0() : delta.amount1();
        int128 outputDelta = zeroForOne ? delta.amount1() : delta.amount0();
        if (inputDelta >= 0 || outputDelta <= 0 || uint256(uint128(-inputDelta)) != amountIn) {
            revert InvalidSwap();
        }
        uint256 amountOut = uint256(uint128(outputDelta));
        if (amountOut < minOut) revert InvalidSwap();

        Currency inputCurrency = Currency.wrap(tokenIn);
        Currency outputCurrency = tokenIn == address(wld)
            ? Currency.wrap(address(seasonToken))
            : Currency.wrap(address(wld));
        poolManager.sync(inputCurrency);
        IERC20(tokenIn).safeTransfer(address(poolManager), amountIn);
        poolManager.settle();
        poolManager.take(outputCurrency, recipient, amountOut);
        return abi.encode(amountOut);
    }
}
