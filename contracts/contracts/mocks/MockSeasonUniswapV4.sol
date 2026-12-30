// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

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

contract MockSeasonV4PoolManager {
    bool public initialized;
    MockSeasonV4PoolKey public poolKey;
    uint160 public sqrtPriceX96;

    function initialize(MockSeasonV4PoolKey calldata key, uint160 sqrtPrice) external returns (int24) {
        require(!initialized, "ALREADY_INITIALIZED");
        initialized = true;
        poolKey = key;
        sqrtPriceX96 = sqrtPrice;
        return 0;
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

    constructor(address permit2_) { permit2 = IMockPermit2(permit2_); }

    function ownerOf(uint256 tokenId) external view returns (address) {
        address tokenOwner = _owners[tokenId];
        require(tokenOwner != address(0), "NOT_MINTED");
        return tokenOwner;
    }

    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable {
        require(block.timestamp <= deadline, "DEADLINE");
        (bytes memory actions, bytes[] memory params) = abi.decode(unlockData, (bytes, bytes[]));
        require(actions.length == 2 && uint8(actions[0]) == 0x02 && uint8(actions[1]) == 0x0d, "ACTIONS");
        (
            MockSeasonV4PoolKey memory key,
            int24 ignoredLowerTick,
            int24 ignoredUpperTick,
            uint256 ignoredLiquidity,
            uint128 amount0Max,
            uint128 amount1Max,
            address recipient,
            bytes memory ignoredHookData
        ) = abi.decode(params[0], (MockSeasonV4PoolKey, int24, int24, uint256, uint128, uint128, address, bytes));
        require(recipient != address(0), "RECIPIENT");
        permit2.transferFrom(msg.sender, address(this), amount0Max / 2, key.currency0);
        permit2.transferFrom(msg.sender, address(this), amount1Max / 2, key.currency1);
        _owners[nextTokenId] = recipient;
        nextTokenId += 1;
    }
}

contract MockSeasonLiquidityClock {
    address public owner;
    address public seasonToken;
    uint64 public startTime;
    uint64 public endTime;
    bool public active;

    constructor(address owner_, address seasonToken_) {
        owner = owner_;
        seasonToken = seasonToken_;
    }

    function seasons(uint256) external view returns (address token, uint64 start, uint64 end) {
        return (seasonToken, startTime, endTime);
    }

    function isSeasonActive(uint256) external view returns (bool) { return active; }
    function setActive(bool value) external { active = value; }
}
