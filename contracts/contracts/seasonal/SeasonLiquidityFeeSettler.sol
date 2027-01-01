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

/// @notice Isolated Uniswap v4 swap callback used only to convert collected season-token LP fees into WLD.
contract SeasonLiquidityFeeSettler is IUnlockCallback {
    using SafeERC20 for IERC20;
    using BalanceDeltaLibrary for BalanceDelta;

    IPoolManager public immutable poolManager;
    IERC20 public immutable wld;
    IERC20 public immutable seasonToken;
    address public immutable liquidityManager;
    IHooks public immutable liquidityHook;
    Currency public immutable currency0;
    Currency public immutable currency1;

    error UnauthorizedManager();
    error UnauthorizedPoolManager();
    error InvalidSwap();
    error ExpiredDeadline();

    constructor(address poolManager_, address wld_, address seasonToken_, address hook_, address manager_) {
        if (
            poolManager_ == address(0) || wld_ == address(0) || seasonToken_ == address(0) ||
            hook_ == address(0) || manager_ == address(0) || wld_ == seasonToken_ ||
            poolManager_.code.length == 0 || wld_.code.length == 0 ||
            seasonToken_.code.length == 0 || hook_.code.length == 0
        ) revert InvalidSwap();
        poolManager = IPoolManager(poolManager_);
        wld = IERC20(wld_);
        seasonToken = IERC20(seasonToken_);
        liquidityManager = manager_;
        liquidityHook = IHooks(hook_);
        currency0 = Currency.wrap(wld_ < seasonToken_ ? wld_ : seasonToken_);
        currency1 = Currency.wrap(wld_ < seasonToken_ ? seasonToken_ : wld_);
    }

    /// @notice Converts exactly the newly collected season-token fees in the configured WLD/season pool.
    /// @dev The parent manager transfers only the fee amount before calling this function.
    function swapSeasonTokenForWld(uint256 amountIn, uint256 minWldOut, uint256 deadline)
        external
        returns (uint256 amountOut)
    {
        if (msg.sender != liquidityManager) revert UnauthorizedManager();
        if (deadline < block.timestamp || amountIn == 0 || amountIn > uint256(type(int256).max)) {
            revert ExpiredDeadline();
        }
        if (seasonToken.balanceOf(address(this)) < amountIn) revert InvalidSwap();

        uint256 beforeWld = wld.balanceOf(address(this));
        bytes memory result = poolManager.unlock(abi.encode(amountIn, minWldOut, deadline));
        uint256 reportedOut = abi.decode(result, (uint256));
        amountOut = wld.balanceOf(address(this)) - beforeWld;
        if (amountOut == 0 || amountOut != reportedOut || amountOut < minWldOut) revert InvalidSwap();
        wld.safeTransfer(liquidityManager, amountOut);
    }

    /// @inheritdoc IUnlockCallback
    function unlockCallback(bytes calldata data) external override returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert UnauthorizedPoolManager();
        (uint256 amountIn, uint256 minWldOut, uint256 deadline) = abi.decode(data, (uint256, uint256, uint256));
        if (deadline < block.timestamp || amountIn == 0 || amountIn > uint256(type(int256).max)) {
            revert ExpiredDeadline();
        }

        bool zeroForOne = Currency.unwrap(currency0) == address(seasonToken);
        PoolKey memory key = PoolKey({
            currency0: currency0,
            currency1: currency1,
            fee: 3000,
            tickSpacing: 60,
            hooks: liquidityHook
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
        uint256 outputAmount = uint256(uint128(outputDelta));
        if (outputAmount == 0 || outputAmount < minWldOut) revert InvalidSwap();

        Currency inputCurrency = Currency.wrap(address(seasonToken));
        Currency outputCurrency = Currency.wrap(address(wld));
        poolManager.sync(inputCurrency);
        seasonToken.safeTransfer(address(poolManager), amountIn);
        poolManager.settle();
        poolManager.take(outputCurrency, address(this), outputAmount);
        return abi.encode(outputAmount);
    }
}
