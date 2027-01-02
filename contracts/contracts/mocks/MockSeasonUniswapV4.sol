// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta, BalanceDeltaLibrary, toBalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";

interface IMockPermit2 {
    function transferFrom(address from, address to, uint160 amount, address token) external;
}

struct MockSeasonV4PoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

struct MockModifyLiquidityParams {
    int24 tickLower;
    int24 tickUpper;
    int256 liquidityDelta;
    bytes32 salt;
}

struct MockSwapParams {
    bool zeroForOne;
    int256 amountSpecified;
    uint160 sqrtPriceLimitX96;
}


contract MockSeasonLiquidityHookConfig {
    address public immutable poolManager;
    address public immutable wld;
    address public immutable seasonToken;
    address public poolCreator;

    constructor(address poolManager_, address wld_, address seasonToken_) {
        poolManager = poolManager_;
        wld = wld_;
        seasonToken = seasonToken_;
    }

    function setPoolCreator(address creator) external {
        require(poolCreator == address(0) && creator != address(0), "POOL_CREATOR");
        poolCreator = creator;
    }
}

contract MockSeasonV4PoolManager {
    bool public initialized;
    MockSeasonV4PoolKey public poolKey;
    uint160 public sqrtPriceX96;
    address public lastSwapCurrency0;
    address public lastSwapCurrency1;
    address public lastSwapHook;
    uint24 public lastSwapFee;
    int24 public lastSwapTickSpacing;
    bool public lastSwapZeroForOne;
    bytes32 private slot0StorageKey;

    function initialize(MockSeasonV4PoolKey calldata key, uint160 sqrtPrice) external returns (int24) {
        require(!initialized, "ALREADY_INITIALIZED");
        initialized = true;
        poolKey = key;
        sqrtPriceX96 = sqrtPrice;
        bytes32 poolId = keccak256(abi.encode(key));
        slot0StorageKey = keccak256(abi.encodePacked(poolId, bytes32(uint256(6))));
        return sqrtPrice > (uint160(1) << 96) ? int24(99039) : int24(-99040);
    }

    function extsload(bytes32 slot) external view returns (bytes32) {
        if (slot == slot0StorageKey) return bytes32(uint256(sqrtPriceX96));
        return bytes32(0);
    }

    function setSqrtPriceX96(uint160 value) external {
        sqrtPriceX96 = value;
    }

    function unlock(bytes calldata data) external returns (bytes memory) {
        return IUnlockCallback(msg.sender).unlockCallback(data);
    }

    function swap(PoolKey memory key, SwapParams memory params, bytes calldata) external returns (BalanceDelta) {
        lastSwapCurrency0 = Currency.unwrap(key.currency0);
        lastSwapCurrency1 = Currency.unwrap(key.currency1);
        lastSwapHook = address(key.hooks);
        lastSwapFee = key.fee;
        lastSwapTickSpacing = key.tickSpacing;
        lastSwapZeroForOne = params.zeroForOne;
        uint128 amountIn = uint128(uint256(-params.amountSpecified));
        uint128 amountOut = amountIn;
        if (params.zeroForOne) return toBalanceDelta(-int128(amountIn), int128(amountOut));
        return toBalanceDelta(int128(amountOut), -int128(amountIn));
    }

    function sync(Currency) external {}
    function settle() external payable returns (uint256) { return 0; }
    function take(Currency currency, address recipient, uint256 amount) external {
        require(IERC20(Currency.unwrap(currency)).transfer(recipient, amount), "TAKE_FAILED");
    }

    function _officialKey(MockSeasonV4PoolKey calldata key) internal pure returns (PoolKey memory) {
        return PoolKey({
            currency0: Currency.wrap(key.currency0),
            currency1: Currency.wrap(key.currency1),
            fee: key.fee,
            tickSpacing: key.tickSpacing,
            hooks: IHooks(key.hooks)
        });
    }

    function _officialLiquidityParams(MockModifyLiquidityParams calldata params) internal pure returns (ModifyLiquidityParams memory) {
        return ModifyLiquidityParams({
            tickLower: params.tickLower,
            tickUpper: params.tickUpper,
            liquidityDelta: params.liquidityDelta,
            salt: params.salt
        });
    }

    function callBeforeInitialize(address hook, address sender, MockSeasonV4PoolKey calldata key, uint160 price) external returns (bytes4) {
        return IHooks(hook).beforeInitialize(sender, _officialKey(key), price);
    }

    function callAfterInitialize(address hook, address sender, MockSeasonV4PoolKey calldata key, uint160 price, int24 tick) external returns (bytes4) {
        return IHooks(hook).afterInitialize(sender, _officialKey(key), price, tick);
    }

    function callAfterAddLiquidity(address hook, MockSeasonV4PoolKey calldata key, MockModifyLiquidityParams calldata params, int256 delta) external returns (bytes4, BalanceDelta) {
        return IHooks(hook).afterAddLiquidity(msg.sender, _officialKey(key), _officialLiquidityParams(params), BalanceDelta.wrap(delta), BalanceDelta.wrap(0), "");
    }

    function callAfterRemoveLiquidity(address hook, MockSeasonV4PoolKey calldata key, MockModifyLiquidityParams calldata params, int256 delta) external returns (bytes4, BalanceDelta) {
        return IHooks(hook).afterRemoveLiquidity(msg.sender, _officialKey(key), _officialLiquidityParams(params), BalanceDelta.wrap(delta), BalanceDelta.wrap(0), "");
    }

    function callAfterSwap(address hook, MockSeasonV4PoolKey calldata key, MockSwapParams calldata params, int256 delta) external returns (bytes4, int128) {
        SwapParams memory officialParams = SwapParams({
            zeroForOne: params.zeroForOne,
            amountSpecified: params.amountSpecified,
            sqrtPriceLimitX96: params.sqrtPriceLimitX96
        });
        return IHooks(hook).afterSwap(msg.sender, _officialKey(key), officialParams, BalanceDelta.wrap(delta), "");
    }

    function callAfterDonate(address hook, MockSeasonV4PoolKey calldata key, uint256 amount0, uint256 amount1) external returns (bytes4) {
        return IHooks(hook).afterDonate(msg.sender, _officialKey(key), amount0, amount1, "");
    }
}

contract MockSeasonLiquidityPermit2 {
    struct Allowance { uint160 amount; uint48 expiration; }
    mapping(address => mapping(address => mapping(address => Allowance))) public allowance;

    function approve(address token, address spender, uint160 amount, uint48 expiration) external {
        allowance[msg.sender][token][spender] = Allowance(amount, expiration);
    }

    function transferFrom(address from, address to, uint160 amount, address token) external {
        Allowance storage permitted = allowance[from][token][msg.sender];
        require(permitted.expiration >= block.timestamp && permitted.amount >= amount, "PERMIT2_ALLOWANCE");
        if (permitted.amount != type(uint160).max) permitted.amount -= amount;
        require(IERC20(token).transferFrom(from, to, amount), "TRANSFER_FAILED");
    }
}

contract MockSeasonV4PositionManager {
    IMockPermit2 public immutable permit2;
    uint256 public nextTokenId = 1;
    mapping(uint256 => address) private _owners;
    mapping(uint256 => uint128) private _liquidity;
    mapping(uint256 => address) private _currency0;
    mapping(uint256 => address) private _currency1;
    mapping(uint256 => uint256) private _pendingFee0;
    mapping(uint256 => uint256) private _pendingFee1;

    constructor(address permit2_) { permit2 = IMockPermit2(permit2_); }

    function accrueFees(uint256 tokenId, uint256 amount0, uint256 amount1) external {
        require(_owners[tokenId] != address(0), "NOT_MINTED");
        _pendingFee0[tokenId] += amount0;
        _pendingFee1[tokenId] += amount1;
    }

    function ownerOf(uint256 tokenId) external view returns (address) {
        address tokenOwner = _owners[tokenId];
        require(tokenOwner != address(0), "NOT_MINTED");
        return tokenOwner;
    }

    function getPositionLiquidity(uint256 tokenId) external view returns (uint128) {
        require(_owners[tokenId] != address(0), "NOT_MINTED");
        return _liquidity[tokenId];
    }

    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable {
        require(block.timestamp <= deadline, "DEADLINE");
        (bytes memory actions, bytes[] memory params) = abi.decode(unlockData, (bytes, bytes[]));
        require(actions.length == 2, "ACTIONS");

        if (uint8(actions[0]) == 0x02 && uint8(actions[1]) == 0x0d) {
            (
                MockSeasonV4PoolKey memory key,
                int24 ignoredLowerTick,
                int24 ignoredUpperTick,
                uint256 liquidity,
                uint128 amount0Max,
                uint128 amount1Max,
                address recipient,
                bytes memory ignoredHookData
            ) = abi.decode(params[0], (MockSeasonV4PoolKey, int24, int24, uint256, uint128, uint128, address, bytes));
            require(recipient != address(0), "RECIPIENT");
            permit2.transferFrom(msg.sender, address(this), amount0Max / 2, key.currency0);
            permit2.transferFrom(msg.sender, address(this), amount1Max / 2, key.currency1);
            _owners[nextTokenId] = recipient;
            _liquidity[nextTokenId] = uint128(liquidity);
            _currency0[nextTokenId] = key.currency0;
            _currency1[nextTokenId] = key.currency1;
            nextTokenId += 1;
            return;
        }

        if (uint8(actions[0]) == 0x00 && uint8(actions[1]) == 0x0d) {
            (
                uint256 tokenId,
                uint256 liquidityAdded,
                uint128 amount0Max,
                uint128 amount1Max,
                bytes memory ignoredHookData
            ) = abi.decode(params[0], (uint256, uint256, uint128, uint128, bytes));
            require(_owners[tokenId] == msg.sender, "NOT_POSITION_OWNER");
            permit2.transferFrom(msg.sender, address(this), amount0Max / 2, _currency0[tokenId]);
            permit2.transferFrom(msg.sender, address(this), amount1Max / 2, _currency1[tokenId]);
            _liquidity[tokenId] += uint128(liquidityAdded);
            return;
        }

        if (uint8(actions[0]) == 0x01 && uint8(actions[1]) == 0x11) {
            (
                uint256 tokenId,
                uint256 liquidityRemoved,
                uint128 ignoredAmount0Min,
                uint128 ignoredAmount1Min,
                bytes memory ignoredHookData
            ) = abi.decode(params[0], (uint256, uint256, uint128, uint128, bytes));
            require(_owners[tokenId] == msg.sender, "NOT_POSITION_OWNER");
            uint128 current = _liquidity[tokenId];
            require(liquidityRemoved <= current, "INSUFFICIENT_POSITION");
            (address token0, address token1, address recipient) = abi.decode(params[1], (address, address, address));
            require(token0 == _currency0[tokenId] && token1 == _currency1[tokenId], "WRONG_CURRENCIES");
            if (liquidityRemoved == 0) {
                uint256 fee0 = _pendingFee0[tokenId];
                uint256 fee1 = _pendingFee1[tokenId];
                _pendingFee0[tokenId] = 0;
                _pendingFee1[tokenId] = 0;
                if (fee0 != 0) require(IERC20(token0).transfer(recipient, fee0), "FEE0_FAILED");
                if (fee1 != 0) require(IERC20(token1).transfer(recipient, fee1), "FEE1_FAILED");
                return;
            }
            uint256 balance0 = IERC20(token0).balanceOf(address(this));
            uint256 balance1 = IERC20(token1).balanceOf(address(this));
            uint256 amount0 = current == 0 ? 0 : balance0 * liquidityRemoved / current;
            uint256 amount1 = current == 0 ? 0 : balance1 * liquidityRemoved / current;
            _liquidity[tokenId] = current - uint128(liquidityRemoved);
            if (amount0 != 0) require(IERC20(token0).transfer(recipient, amount0), "TAKE0_FAILED");
            if (amount1 != 0) require(IERC20(token1).transfer(recipient, amount1), "TAKE1_FAILED");
            return;
        }

        revert("UNSUPPORTED_ACTIONS");
    }
}

contract MockSeasonLiquiditySeedStatus {
    address public immutable seasonManager;
    uint256 public immutable seasonId;
    bool public poolSeeded;

    constructor(address seasonManager_, uint256 seasonId_) {
        seasonManager = seasonManager_;
        seasonId = seasonId_;
    }

    function setPoolSeeded(bool value) external {
        poolSeeded = value;
    }
}

contract MockSeasonLiquidityClock {
    address public owner;
    address public seasonToken;
    uint64 public startTime;
    uint64 public endTime;
    bool public active;
    bool public presaleOpen;

    constructor(address owner_, address seasonToken_) {
        owner = owner_;
        seasonToken = seasonToken_;
    }

    function seasons(uint256) external view returns (address token, uint64 start, uint64 end) {
        return (seasonToken, startTime, endTime);
    }

    function isSeasonActive(uint256) external view returns (bool) { return active || (block.timestamp >= startTime && block.timestamp < endTime); }
    function landPresaleDurationConfigured(uint256) external pure returns (bool) { return true; }
    function emergencyPaused() external pure returns (bool) { return false; }
    function isLandSalesWindowOpen(uint256) external view returns (bool) { return presaleOpen || active; }
    function isLandPresaleWindowOpen(uint256) external view returns (bool) { return presaleOpen || active; }
    function setPresaleOpen(bool value) external { presaleOpen = value; }
    function setActive(bool value) external { active = value; }
    function setStartTime(uint64 value) external { startTime = value; }
    function setEndTime(uint64 value) external { endTime = value; }
}
