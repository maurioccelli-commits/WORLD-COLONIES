// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IEthUsdFeed {
    function valueFor(bytes32 currencyPairId) external view returns (
        int256 value, uint256 timestamp, uint256 status
    );
}

/// @dev Adapter must swap exactly the requested WLD and return native ETH to this contract.
interface IWorldChainWldToNativeEthAdapter {
    function swapWldForNativeEth(uint256 amountIn, uint256 minEthOut, uint256 deadline)
        external returns (uint256 ethOut);
}

/// @title GasReserve
/// @notice Holds a separately-budgeted WLD gas reserve and replenishes one EOA with native ETH.
/// @dev Keeper can trigger only. Safe owner controls funding, adapter, oracle, limits and pause.
contract GasReserve is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error ZeroAddress();
    error InvalidConfiguration();
    error NotKeeper();
    error Paused();
    error StaleOrInvalidOracle();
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

    bytes32 public constant ETH_USD_FEED_ID = 0x3d15f7018db5cc80838b684361aaa100bfadf8a11e02d5c1c92e9c6af47626c8;
    uint256 public constant MAX_ORACLE_AGE = 26 hours;

    IERC20 public immutable wld;
    address public immutable developmentTreasury;
    address public immutable operator;
    IEthUsdFeed public ethUsdFeed;
    IWorldChainWldToNativeEthAdapter public adapter;
    address public keeper;

    uint256 public minimumOperatorUsd; // 6 decimals
    uint256 public targetOperatorUsd;  // 6 decimals
    uint256 public maxWldPerRefill;
    uint256 public maxWldPerDay;
    uint256 public cooldownSeconds;
    uint256 public lastRefillAt;
    uint256 public spentToday;
    uint256 public spendingDay;
    bool public paused;

    event DevelopmentFundsPulled(address indexed treasury, uint256 amount);
    event Refilled(uint256 wldSpent, uint256 ethReceived, uint256 operatorBalance, uint256 ethUsdPrice);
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
        address ethUsdOracle,
        address swapAdapter,
        uint256 minUsd6,
        uint256 targetUsd6,
        uint256 maxWldRefill,
        uint256 maxWldDaily,
        uint256 cooldown
    ) Ownable(safeOwner) {
        if (safeOwner == address(0) || wldToken == address(0) || devTreasury == address(0) ||
            operatorEoa == address(0) || keeperAddress == address(0) || ethUsdOracle == address(0) ||
            swapAdapter == address(0)) revert ZeroAddress();
        if (minUsd6 == 0 || targetUsd6 <= minUsd6 || maxWldRefill == 0 ||
            maxWldDaily < maxWldRefill || cooldown == 0) revert InvalidConfiguration();
        wld = IERC20(wldToken);
        developmentTreasury = devTreasury;
        operator = operatorEoa;
        keeper = keeperAddress;
        ethUsdFeed = IEthUsdFeed(ethUsdOracle);
        adapter = IWorldChainWldToNativeEthAdapter(swapAdapter);
        minimumOperatorUsd = minUsd6;
        targetOperatorUsd = targetUsd6;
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

        (uint256 price, uint8 decimals_) = _readEthUsdPrice();
        uint256 operatorBalance = operator.balance;
        uint256 operatorUsd6 = _ethToUsd6(operatorBalance, price, decimals_);
        if (operatorUsd6 >= minimumOperatorUsd) revert BelowThresholdNotMet();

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

        uint256 targetWei = _usd6ToEth(targetOperatorUsd, price, decimals_);
        uint256 desiredEth = targetWei > operatorBalance ? targetWei - operatorBalance : 0;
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
        // This contract holds only the gas reserve: forward all native ETH, including
        // any surplus left by a prior exact-input quote, so funds cannot become stranded.
        uint256 forwardAmount = address(this).balance;
        if (forwardAmount < desiredEth) revert AdapterReturnedWrongAmount();
        (bool ok,) = payable(operator).call{value: forwardAmount}("");
        if (!ok) revert NativeTransferFailed();

        lastRefillAt = block.timestamp;
        spentToday += amountWldIn;
        emit Refilled(amountWldIn, forwardAmount, operator.balance, price);
        return forwardAmount;
    }

    function setConfiguration(
        address newKeeper,
        address newOracle,
        address newAdapter,
        uint256 minUsd6,
        uint256 targetUsd6,
        uint256 maxWldRefill,
        uint256 maxWldDaily,
        uint256 cooldown
    ) external onlyOwner {
        if (newKeeper == address(0) || newOracle == address(0) || newAdapter == address(0)) revert ZeroAddress();
        if (minUsd6 == 0 || targetUsd6 <= minUsd6 || maxWldRefill == 0 ||
            maxWldDaily < maxWldRefill || cooldown == 0) revert InvalidConfiguration();
        keeper = newKeeper;
        ethUsdFeed = IEthUsdFeed(newOracle);
        adapter = IWorldChainWldToNativeEthAdapter(newAdapter);
        minimumOperatorUsd = minUsd6;
        targetOperatorUsd = targetUsd6;
        maxWldPerRefill = maxWldRefill;
        maxWldPerDay = maxWldDaily;
        cooldownSeconds = cooldown;
        emit ConfigurationChanged();
    }

    function setPaused(bool value) external onlyOwner {
        paused = value;
        emit PauseChanged(value);
    }

    /// @notice Returns unused gas budget only to its original Development treasury.
    function recoverWldToDevelopment(uint256 amount) external onlyOwner whenPaused {
        if (amount == 0 || amount > wld.balanceOf(address(this))) revert InsufficientWldBudget();
        wld.safeTransfer(developmentTreasury, amount);
        emit RecoveredToDevelopment(amount);
    }

    /// @notice Sends any accidentally retained native ETH only to the fixed operator EOA.
    function sweepNativeEthToOperator() external onlyOwner whenPaused nonReentrant {
        uint256 amount = address(this).balance;
        if (amount == 0) revert InvalidConfiguration();
        (bool ok,) = payable(operator).call{value: amount}("");
        if (!ok) revert NativeTransferFailed();
        emit NativeSweptToOperator(amount);
    }

    function _readEthUsdPrice() internal view returns (uint256 price, uint8 decimals_) {
        (int256 answer, uint256 updatedAt, uint256 status) =
            ethUsdFeed.valueFor(ETH_USD_FEED_ID);
        // Witnet's World Chain Price-ETH/USD-6 feed reports a 6-decimal price
        // and has a 24-hour heartbeat (plus deviation-triggered updates).
        decimals_ = 6;
        if (answer <= 0 || updatedAt == 0 || updatedAt > block.timestamp ||
            block.timestamp - updatedAt > MAX_ORACLE_AGE || status != 200) {
            revert StaleOrInvalidOracle();
        }
        price = uint256(answer);
    }

    function _ethToUsd6(uint256 ethAmount, uint256 price, uint8 feedDecimals) internal pure returns (uint256) {
        return ethAmount * price * 1e6 / (1 ether * (10 ** feedDecimals));
    }

    function _usd6ToEth(uint256 usd6, uint256 price, uint8 feedDecimals) internal pure returns (uint256) {
        return usd6 * 1 ether * (10 ** feedDecimals) / (price * 1e6);
    }
}
