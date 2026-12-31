// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IWorldChainWeth is IERC20 {
    function withdraw(uint256 amount) external;
}

interface IWorldChainSwapRouter02 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }
    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}

/// @title WorldChainWldToNativeEthAdapter
/// @notice Swaps WLD to WETH through the official World Chain Uniswap V3 SwapRouter02,
///         unwraps WETH to native ETH, and returns that ETH to the calling GasReserve.
/// @dev Safe sets the GasReserve exactly once after both contracts are deployed.
contract WorldChainWldToNativeEthAdapter is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error ReserveAlreadyConfigured();
    error OnlyGasReserve();
    error DeadlineExpired();
    error IncorrectWldSpend();
    error IncorrectWethReceipt();
    error NativeTransferFailed();
    error OnlyWethMaySendNative();

    IERC20 public immutable wld;
    IWorldChainWeth public immutable weth;
    IWorldChainSwapRouter02 public immutable router;
    uint24 public immutable poolFee;
    address public gasReserve;

    event GasReserveConfigured(address indexed reserve);
    event NativeEthReturned(uint256 wldSpent, uint256 wethUnwrapped, uint256 ethReturned);

    constructor(
        address safeOwner,
        address wldToken,
        address wethToken,
        address swapRouter02,
        uint24 fee
    ) Ownable(safeOwner) {
        if (safeOwner == address(0) || wldToken == address(0) ||
            wethToken == address(0) || swapRouter02 == address(0)) revert ZeroAddress();
        if (fee == 0) revert ZeroAddress();
        wld = IERC20(wldToken);
        weth = IWorldChainWeth(wethToken);
        router = IWorldChainSwapRouter02(swapRouter02);
        poolFee = fee;
    }

    function configureGasReserve(address reserve) external onlyOwner {
        if (reserve == address(0)) revert ZeroAddress();
        if (gasReserve != address(0)) revert ReserveAlreadyConfigured();
        gasReserve = reserve;
        emit GasReserveConfigured(reserve);
    }

    function swapWldForNativeEth(uint256 amountIn, uint256 minEthOut, uint256 deadline)
        external nonReentrant returns (uint256 ethOut)
    {
        if (msg.sender != gasReserve || gasReserve == address(0)) revert OnlyGasReserve();
        if (deadline < block.timestamp) revert DeadlineExpired();
        if (amountIn == 0 || minEthOut == 0) revert IncorrectWldSpend();

        uint256 wldBefore = wld.balanceOf(address(this));
        wld.safeTransferFrom(msg.sender, address(this), amountIn);
        uint256 wldReceived = wld.balanceOf(address(this)) - wldBefore;
        if (wldReceived != amountIn) revert IncorrectWldSpend();

        wld.forceApprove(address(router), amountIn);
        uint256 wethBefore = weth.balanceOf(address(this));
        uint256 amountOut = router.exactInputSingle(
            IWorldChainSwapRouter02.ExactInputSingleParams({
                tokenIn: address(wld),
                tokenOut: address(weth),
                fee: poolFee,
                recipient: address(this),
                amountIn: amountIn,
                amountOutMinimum: minEthOut,
                sqrtPriceLimitX96: 0
            })
        );
        wld.forceApprove(address(router), 0);

        uint256 wethReceived = weth.balanceOf(address(this)) - wethBefore;
        if (wethReceived != amountOut || amountOut < minEthOut) revert IncorrectWethReceipt();
        if (wld.balanceOf(address(this)) != wldBefore) revert IncorrectWldSpend();
        weth.withdraw(wethReceived);

        ethOut = wethReceived;
        (bool ok,) = payable(msg.sender).call{value: ethOut}("");
        if (!ok) revert NativeTransferFailed();
        emit NativeEthReturned(amountIn, wethReceived, ethOut);
    }

    receive() external payable {
        if (msg.sender != address(weth)) revert OnlyWethMaySendNative();
    }
}
