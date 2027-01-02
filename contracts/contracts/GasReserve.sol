// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @dev Adapter swaps exactly the requested WLD and returns native ETH.
interface IWorldChainWldToNativeEthAdapter {
    function swapWldForNativeEth(uint256 amountIn, uint256 minEthOut, uint256 deadline)
        external returns (uint256 ethOut);
}

/// @title GasReserve
/// @notice Holds a separately-budgeted WLD reserve and replenishes one fixed EOA with native ETH.
/// @dev The ETH minimum and target are fixed wei values. No runtime price oracle is used.
contract GasReserve is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error InvalidConfiguration();
    error NotKeeper();
    error Paused();
    error BelowThresholdNotMet();
    error CooldownActive();
    error DailyLimitExceeded();
    error RefillLimitExceeded();
    error InsufficientWldBudget();
    error AdapterReturnedWrongAmount();
    error AdapterDidNotSpendExactWld();
    error NativeTransferFailed();
    error DeadlineExpired();
    error NotPaused();

    IERC20 public immutable wld;
    address public immutable developmentTreasury;
    address public immutable operator;
    IWorldChainWldToNativeEthAdapter public adapter;
    address public keeper;

    uint256 public minimumOperatorEth;
    uint256 public targetOperatorEth;
    uint256 public maxWldPerRefill;
    uint256 public maxWldPerDay;
    uint256 public cooldownSeconds;
    uint256 public lastRefillAt;
    uint256 public spentToday;
    uint256 public spendingDay;
    bool public paused;

    event DevelopmentFundsPulled(address indexed treasury, uint256 amount);
    event Refilled(uint256 wldSpent, uint256 ethReceived, uint256 operatorBalance);
    event ConfigurationChanged();
    event PauseChanged(bool paused);
    event RecoveredToDevelopment(uint256 amount);
    event NativeSweptToOperator(uint256 amount);

    modifier onlyKeeper() {
        if (msg.sender != keeper && msg.sender != owner()) revert NotKeeper();
        _;
    }
    modifier whenNotPaused() {
        if (paused) revert Paused();
        _;
    }
    modifier whenPaused() {
        if (!paused) revert NotPaused();
        _;
    }

    constructor(
        address safeOwner,
        address wldToken,
        address devTreasury,
        address operatorEoa,
        address keeperAddress,
        address swapAdapter,
        uint256 minOperatorEth,
        uint256 targetOperatorEth_,
        uint256 maxWldRefill,
        uint256 maxWldDaily,
        uint256 cooldown
    ) Ownable(safeOwner) {
        if (safeOwner == address(0) || wldToken == address(0) || devTreasury == address(0) ||
            operatorEoa == address(0) || keeperAddress == address(0) || swapAdapter == address(0)) {
            revert ZeroAddress();
        }
        if (minOperatorEth == 0 || targetOperatorEth_ <= minOperatorEth ||
            maxWldRefill == 0 || maxWldDaily < maxWldRefill || cooldown == 0) {
            revert InvalidConfiguration();
        }
        wld = IERC20(wldToken);
        developmentTreasury = devTreasury;
        operator = operatorEoa;
        keeper = keeperAddress;
        adapter = IWorldChainWldToNativeEthAdapter(swapAdapter);
        minimumOperatorEth = minOperatorEth;
        targetOperatorEth = targetOperatorEth_;
        maxWldPerRefill = maxWldRefill;
        maxWldPerDay = maxWldDaily;
        cooldownSeconds = cooldown;
    }

    receive() external payable {}

    function refill(uint256 amountWldIn, uint256 minEthOut, uint256 deadline)
        external onlyKeeper whenNotPaused nonReentrant returns (uint256 ethOut)
    {
        if (deadline < block.timestamp) revert DeadlineExpired();
        if (amountWldIn == 0 || amountWldIn > maxWldPerRefill) revert RefillLimitExceeded();
        if (block.timestamp < lastRefillAt + cooldownSeconds) revert CooldownActive();

        uint256 operatorBalance = operator.balance;
        if (operatorBalance >= minimumOperatorEth) revert BelowThresholdNotMet();

        uint256 day = block.timestamp / 1 days;
        if (day != spendingDay) {
            spendingDay = day;
            spentToday = 0;
        }
        if (spentToday + amountWldIn > maxWldPerDay) revert DailyLimitExceeded();

        uint256 reserveWld = wld.balanceOf(address(this));
        if (reserveWld < amountWldIn) {
            uint256 shortfall = amountWldIn - reserveWld;
            if (wld.balanceOf(developmentTreasury) < shortfall ||
                wld.allowance(developmentTreasury, address(this)) < shortfall) {
                revert InsufficientWldBudget();
            }
            wld.safeTransferFrom(developmentTreasury, address(this), shortfall);
            emit DevelopmentFundsPulled(developmentTreasury, shortfall);
        }

        uint256 desiredEth = targetOperatorEth > operatorBalance
            ? targetOperatorEth - operatorBalance : 0;
        if (desiredEth == 0 || minEthOut < desiredEth) revert InvalidConfiguration();

        wld.forceApprove(address(adapter), amountWldIn);
        uint256 beforeEth = address(this).balance;
        uint256 beforeWld = wld.balanceOf(address(this));
        ethOut = adapter.swapWldForNativeEth(amountWldIn, minEthOut, deadline);
        wld.forceApprove(address(adapter), 0);

        uint256 received = address(this).balance - beforeEth;
        uint256 spentWld = beforeWld - wld.balanceOf(address(this));
        if (spentWld != amountWldIn) revert AdapterDidNotSpendExactWld();
        if (received != ethOut || received < minEthOut || received < desiredEth) {
            revert AdapterReturnedWrongAmount();
        }

        // Forward only the ETH received from this exact WLD swap. Any ETH already
        // held by the reserve (for example, an unsolicited donation) remains protected
        // for the owner-only, paused recovery path below.
        uint256 forwardAmount = received;
        if (forwardAmount < desiredEth) revert AdapterReturnedWrongAmount();
        (bool ok,) = payable(operator).call{value: forwardAmount}("");
        if (!ok) revert NativeTransferFailed();

        lastRefillAt = block.timestamp;
        spentToday += amountWldIn;
        emit Refilled(amountWldIn, forwardAmount, operator.balance);
        return forwardAmount;
    }

    function setConfiguration(
        address newKeeper,
        address newAdapter,
        uint256 minOperatorEth,
        uint256 targetOperatorEth_,
        uint256 maxWldRefill,
        uint256 maxWldDaily,
        uint256 cooldown
    ) external onlyOwner {
        if (newKeeper == address(0) || newAdapter == address(0)) revert ZeroAddress();
        if (minOperatorEth == 0 || targetOperatorEth_ <= minOperatorEth ||
            maxWldRefill == 0 || maxWldDaily < maxWldRefill || cooldown == 0) {
            revert InvalidConfiguration();
        }
        keeper = newKeeper;
        adapter = IWorldChainWldToNativeEthAdapter(newAdapter);
        minimumOperatorEth = minOperatorEth;
        targetOperatorEth = targetOperatorEth_;
        maxWldPerRefill = maxWldRefill;
        maxWldPerDay = maxWldDaily;
        cooldownSeconds = cooldown;
        emit ConfigurationChanged();
    }

    function setPaused(bool value) external onlyOwner {
        paused = value;
        emit PauseChanged(value);
    }

    function recoverWldToDevelopment(uint256 amount) external onlyOwner whenPaused {
        if (amount == 0 || amount > wld.balanceOf(address(this))) revert InsufficientWldBudget();
        wld.safeTransfer(developmentTreasury, amount);
        emit RecoveredToDevelopment(amount);
    }

    function sweepNativeEthToOperator() external onlyOwner whenPaused nonReentrant {
        uint256 amount = address(this).balance;
        if (amount == 0) revert InvalidConfiguration();
        (bool ok,) = payable(operator).call{value: amount}("");
        if (!ok) revert NativeTransferFailed();
        emit NativeSweptToOperator(amount);
    }
}
