// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface ISeasonLiquidityClock {
    function owner() external view returns (address);
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function isLandSalesWindowOpen(uint256 seasonId) external view returns (bool);
}

interface ISeasonLiquidityToken {
    function liquidityTreasury() external view returns (address);
    function liquidityMinted() external view returns (uint256);
}

interface ISeasonLiquidityPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

struct SeasonV4PoolKey {
    address currency0;
    address currency1;
    uint24 fee;
    int24 tickSpacing;
    address hooks;
}

interface ISeasonV4PoolManager {
    function initialize(SeasonV4PoolKey calldata key, uint160 sqrtPriceX96) external returns (int24 tick);
}

interface ISeasonV4PositionManager {
    function nextTokenId() external view returns (uint256);
    function ownerOf(uint256 tokenId) external view returns (address);
    function getPositionLiquidity(uint256 tokenId) external view returns (uint128);
    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable;
}

/// @notice Earmarks parcel-sale WLD and treasury-supplied CLY for one hookless Uniswap v4 position.
/// @dev No token is minted here. CLY must be transferred in from the project's existing season-token treasury balance.
contract SeasonLiquidityManager is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint24 public constant UNISWAP_FEE = 3000;
    int24 public constant UNISWAP_TICK_SPACING = 60;
    int24 public constant MAX_TICK = 887272;
    // Q64.96 encodings (rounded down to the nearest integer) of 0.00005 WLD per CLY; both tokens use 18 decimals.
    uint160 public constant EXPECTED_SQRT_PRICE_WLD_TOKEN0 = 11204554194957227983746387645491;
    uint160 public constant EXPECTED_SQRT_PRICE_CLY_TOKEN0 = 560227709747861399187319382;

    uint8 private constant ACTION_INCREASE_LIQUIDITY = 0x00;
    uint8 private constant ACTION_DECREASE_LIQUIDITY = 0x01;
    uint8 private constant ACTION_MINT_POSITION = 0x02;
    uint8 private constant ACTION_SETTLE_PAIR = 0x0d;
    uint8 private constant ACTION_TAKE_PAIR = 0x11;

    IERC20 public immutable wld;
    IERC20 public immutable cly;
    ISeasonLiquidityClock public immutable seasonManager;
    ISeasonV4PoolManager public immutable poolManager;
    ISeasonV4PositionManager public immutable positionManager;
    ISeasonLiquidityPermit2 public immutable permit2;
    uint256 public immutable seasonId;
    address public parcelSale;
    uint256 public parcelWldAccrued;

    bool public poolSeeded;
    bool public seedCancelled;
    uint256 public positionTokenId;
    address public currency0;
    address public currency1;
    uint24 public poolFee;
    int24 public poolTickSpacing;
    int24 public tickLower;
    int24 public tickUpper;
    uint160 public initialSqrtPriceX96;

    error ZeroAddress();
    error InvalidSeason();
    error InvalidPoolConfiguration();
    error SeasonNotActive();
    error PoolAlreadySeeded();
    error PoolNotSeeded();
    error SeasonNotEnded();
    error SeedCancellationNotAvailable();
    error SeedAlreadyCancelled();
    error InsufficientLiquidityFunds();
    error PositionMintFailed();
    error InvalidResidualToken();
    error InvalidParcelSale();
    error ParcelSaleAlreadyConfigured();
    error OnlyParcelSale();
    error InsufficientParcelLiquidity();
    error InsufficientTreasuryCLY();

    event LiquidityPositionSeeded(
        uint256 indexed seasonId,
        uint256 indexed positionTokenId,
        address indexed recipient,
        address currency0,
        address currency1,
        uint24 fee,
        int24 tickSpacing,
        int24 tickLower,
        int24 tickUpper,
        uint160 sqrtPriceX96,
        uint256 amount0Spent,
        uint256 amount1Spent
    );
    event ResidualWithdrawn(address indexed token, address indexed recipient, uint256 amount);
    event LiquidityPositionIncreased(uint256 indexed positionTokenId, uint256 liquidityAdded, uint256 amount0Spent, uint256 amount1Spent);
    event LiquidityPositionDecreased(uint256 indexed positionTokenId, address indexed recipient, uint256 liquidityRemoved, uint256 amount0Received, uint256 amount1Received);
    event LiquidityFeesCollected(uint256 indexed positionTokenId, address indexed recipient, uint256 amount0Received, uint256 amount1Received);
    event ParcelSaleConfigured(address indexed parcelSale);
    event ParcelLiquidityRecorded(address indexed parcelSale, uint256 amount, uint256 totalAccrued);

    constructor(
        address initialOwner,
        address wld_,
        address cly_,
        address seasonManager_,
        uint256 seasonId_,
        address poolManager_,
        address positionManager_,
        address permit2_
    ) Ownable(initialOwner) {
        if (
            initialOwner == address(0) || wld_ == address(0) || cly_ == address(0) ||
            seasonManager_ == address(0) || poolManager_ == address(0) ||
            positionManager_ == address(0) || permit2_ == address(0)
        ) revert ZeroAddress();
        if (
            wld_ == cly_ || seasonId_ == 0 ||
            wld_.code.length == 0 || cly_.code.length == 0 ||
            seasonManager_.code.length == 0 || poolManager_.code.length == 0 ||
            positionManager_.code.length == 0 || permit2_.code.length == 0
        ) revert InvalidSeason();

        ISeasonLiquidityClock manager = ISeasonLiquidityClock(seasonManager_);
        (address seasonToken,,) = manager.seasons(seasonId_);
        if (seasonToken != cly_ || manager.owner() != initialOwner) revert InvalidSeason();

        wld = IERC20(wld_);
        cly = IERC20(cly_);
        seasonManager = manager;
        seasonId = seasonId_;
        poolManager = ISeasonV4PoolManager(poolManager_);
        positionManager = ISeasonV4PositionManager(positionManager_);
        permit2 = ISeasonLiquidityPermit2(permit2_);
    }

    /// @notice Configures the only contract allowed to earmark WLD generated by parcel sales.
    function setParcelSale(address sale) external onlyOwner {
        if (parcelSale != address(0)) revert ParcelSaleAlreadyConfigured();
        if (sale == address(0) || sale == address(this)) revert InvalidParcelSale();
        parcelSale = sale;
        emit ParcelSaleConfigured(sale);
    }

    function supportsParcelLiquidityAccounting() external pure returns (bool) { return true; }

    /// @notice Records parcel-sale WLD only after it has been transferred into this manager.
    function recordParcelLiquidity(uint256 amount) external {
        if (msg.sender != parcelSale || parcelSale == address(0)) revert OnlyParcelSale();
        if (amount == 0 || wld.balanceOf(address(this)) < parcelWldAccrued + amount) revert InsufficientParcelLiquidity();
        parcelWldAccrued += amount;
        emit ParcelLiquidityRecorded(msg.sender, amount, parcelWldAccrued);
    }

    /// @notice Initializes the WLD/CLY pool and mints the first position in one atomic transaction.
    /// @dev The initial WLD maximum cannot exceed the amount recorded by the parcel sale; CLY is held by the season treasury manager.
    function seedPool(
        uint24 fee,
        int24 tickSpacing,
        int24 lowerTick,
        int24 upperTick,
        uint160 sqrtPriceX96,
        uint256 liquidity,
        uint128 amount0Max,
        uint128 amount1Max,
        uint256 deadline
    ) external onlyOwner nonReentrant returns (uint256 tokenId) {
        if (poolSeeded) revert PoolAlreadySeeded();
        if (seedCancelled) revert SeedAlreadyCancelled();
        if (!seasonManager.isLandSalesWindowOpen(seasonId)) revert SeasonNotActive();
        if (
            fee != UNISWAP_FEE || tickSpacing != UNISWAP_TICK_SPACING ||
            lowerTick >= upperTick || lowerTick < -MAX_TICK || upperTick > MAX_TICK ||
            lowerTick % tickSpacing != 0 || upperTick % tickSpacing != 0 ||
            sqrtPriceX96 == 0 || liquidity == 0 || amount0Max == 0 || amount1Max == 0 ||
            deadline < block.timestamp
        ) revert InvalidPoolConfiguration();

        address token0 = address(wld) < address(cly) ? address(wld) : address(cly);
        address token1 = address(wld) < address(cly) ? address(cly) : address(wld);
        uint160 expectedSqrtPrice = token0 == address(wld)
            ? EXPECTED_SQRT_PRICE_WLD_TOKEN0
            : EXPECTED_SQRT_PRICE_CLY_TOKEN0;
        if (sqrtPriceX96 != expectedSqrtPrice) revert InvalidPoolConfiguration();

        IERC20 asset0 = IERC20(token0);
        IERC20 asset1 = IERC20(token1);
        uint256 wldAmountMax = token0 == address(wld) ? amount0Max : amount1Max;
        uint256 clyAmountMax = token0 == address(wld) ? amount1Max : amount0Max;
        if (parcelSale == address(0) || wldAmountMax > parcelWldAccrued) revert InsufficientParcelLiquidity();
        ISeasonLiquidityToken seasonToken = ISeasonLiquidityToken(address(cly));
        if (seasonToken.liquidityTreasury() != address(this) || clyAmountMax > seasonToken.liquidityMinted()) {
            revert InsufficientTreasuryCLY();
        }
        if (asset0.balanceOf(address(this)) < amount0Max || asset1.balanceOf(address(this)) < amount1Max) {
            revert InsufficientLiquidityFunds();
        }

        SeasonV4PoolKey memory key = SeasonV4PoolKey({
            currency0: token0,
            currency1: token1,
            fee: fee,
            tickSpacing: tickSpacing,
            hooks: address(0)
        });

        uint256 before0 = asset0.balanceOf(address(this));
        uint256 before1 = asset1.balanceOf(address(this));

        int24 initializedTick = poolManager.initialize(key, sqrtPriceX96);
        if (initializedTick <= lowerTick || initializedTick >= upperTick) revert InvalidPoolConfiguration();
        _approveForPositionManager(asset0, amount0Max);
        _approveForPositionManager(asset1, amount1Max);

        bytes memory actions = abi.encodePacked(ACTION_MINT_POSITION, ACTION_SETTLE_PAIR);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(
            key,
            lowerTick,
            upperTick,
            liquidity,
            amount0Max,
            amount1Max,
            address(this),
            bytes("")
        );
        params[1] = abi.encode(token0, token1);

        tokenId = positionManager.nextTokenId();
        positionManager.modifyLiquidities(abi.encode(actions, params), deadline);
        _revokePositionManagerApproval(asset0);
        _revokePositionManagerApproval(asset1);
        if (
            positionManager.nextTokenId() != tokenId + 1 ||
            positionManager.ownerOf(tokenId) != address(this)
        ) revert PositionMintFailed();

        uint256 amount0Spent = before0 - asset0.balanceOf(address(this));
        uint256 amount1Spent = before1 - asset1.balanceOf(address(this));
        if (amount0Spent == 0 || amount1Spent == 0) revert InsufficientLiquidityFunds();
        uint256 wldAmountSpent = token0 == address(wld) ? amount0Spent : amount1Spent;
        if (wldAmountSpent > parcelWldAccrued) revert InsufficientParcelLiquidity();
        parcelWldAccrued -= wldAmountSpent;

        poolSeeded = true;
        positionTokenId = tokenId;
        currency0 = token0;
        currency1 = token1;
        poolFee = fee;
        poolTickSpacing = tickSpacing;
        tickLower = lowerTick;
        tickUpper = upperTick;
        initialSqrtPriceX96 = sqrtPriceX96;

        emit LiquidityPositionSeeded(
            seasonId, tokenId, address(this), token0, token1, fee, tickSpacing,
            lowerTick, upperTick, sqrtPriceX96, amount0Spent, amount1Spent
        );
    }

    /// @notice Adds liquidity to the existing position using new WLD and CLY transferred into this manager.
    /// @dev The position NFT stays in this contract so future top-ups and controlled withdrawals remain possible.
    function increaseLiquidity(
        uint256 liquidity,
        uint128 amount0Max,
        uint128 amount1Max,
        uint256 deadline
    ) external onlyOwner nonReentrant {
        if (!poolSeeded) revert PoolNotSeeded();
        if (
            positionManager.ownerOf(positionTokenId) != address(this) ||
            liquidity == 0 || (amount0Max == 0 && amount1Max == 0) || deadline < block.timestamp
        ) revert InvalidPoolConfiguration();

        IERC20 asset0 = IERC20(currency0);
        IERC20 asset1 = IERC20(currency1);
        if (asset0.balanceOf(address(this)) < amount0Max || asset1.balanceOf(address(this)) < amount1Max) {
            revert InsufficientLiquidityFunds();
        }
        uint256 before0 = asset0.balanceOf(address(this));
        uint256 before1 = asset1.balanceOf(address(this));
        _approveForPositionManager(asset0, amount0Max);
        _approveForPositionManager(asset1, amount1Max);

        bytes memory actions = abi.encodePacked(ACTION_INCREASE_LIQUIDITY, ACTION_SETTLE_PAIR);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(positionTokenId, liquidity, amount0Max, amount1Max, bytes(""));
        params[1] = abi.encode(currency0, currency1);
        positionManager.modifyLiquidities(abi.encode(actions, params), deadline);

        _revokePositionManagerApproval(asset0);
        _revokePositionManagerApproval(asset1);
        uint256 amount0Spent = before0 - asset0.balanceOf(address(this));
        uint256 amount1Spent = before1 - asset1.balanceOf(address(this));
        if (amount0Spent == 0 && amount1Spent == 0) revert InsufficientLiquidityFunds();
        uint256 wldAmountSpent = currency0 == address(wld) ? amount0Spent : amount1Spent;
        parcelWldAccrued = wldAmountSpent >= parcelWldAccrued ? 0 : parcelWldAccrued - wldAmountSpent;
        emit LiquidityPositionIncreased(positionTokenId, liquidity, amount0Spent, amount1Spent);
    }

    /// @notice Removes part or all of the position and sends both underlying tokens to the chosen recipient.
    function decreaseLiquidity(
        uint256 liquidity,
        uint128 amount0Min,
        uint128 amount1Min,
        address recipient,
        uint256 deadline
    ) external onlyOwner nonReentrant {
        if (!poolSeeded) revert PoolNotSeeded();
        uint128 currentLiquidity = positionManager.getPositionLiquidity(positionTokenId);
        if (
            positionManager.ownerOf(positionTokenId) != address(this) ||
            liquidity == 0 || liquidity > currentLiquidity || recipient == address(0) ||
            deadline < block.timestamp
        ) revert InvalidPoolConfiguration();

        IERC20 asset0 = IERC20(currency0);
        IERC20 asset1 = IERC20(currency1);
        uint256 before0 = asset0.balanceOf(recipient);
        uint256 before1 = asset1.balanceOf(recipient);

        bytes memory actions = abi.encodePacked(ACTION_DECREASE_LIQUIDITY, ACTION_TAKE_PAIR);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(positionTokenId, liquidity, amount0Min, amount1Min, bytes(""));
        params[1] = abi.encode(currency0, currency1, recipient);
        positionManager.modifyLiquidities(abi.encode(actions, params), deadline);

        emit LiquidityPositionDecreased(
            positionTokenId,
            recipient,
            liquidity,
            asset0.balanceOf(recipient) - before0,
            asset1.balanceOf(recipient) - before1
        );
    }

    /// @notice Collects accrued fees without changing the position's liquidity.
    function collectFees(address recipient, uint256 deadline) external onlyOwner nonReentrant {
        if (!poolSeeded) revert PoolNotSeeded();
        if (
            positionManager.ownerOf(positionTokenId) != address(this) ||
            recipient == address(0) || deadline < block.timestamp
        ) revert InvalidPoolConfiguration();

        IERC20 asset0 = IERC20(currency0);
        IERC20 asset1 = IERC20(currency1);
        uint256 before0 = asset0.balanceOf(recipient);
        uint256 before1 = asset1.balanceOf(recipient);

        bytes memory actions = abi.encodePacked(ACTION_DECREASE_LIQUIDITY, ACTION_TAKE_PAIR);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(positionTokenId, uint256(0), uint128(0), uint128(0), bytes(""));
        params[1] = abi.encode(currency0, currency1, recipient);
        positionManager.modifyLiquidities(abi.encode(actions, params), deadline);

        emit LiquidityFeesCollected(
            positionTokenId,
            recipient,
            asset0.balanceOf(recipient) - before0,
            asset1.balanceOf(recipient) - before1
        );
    }

    /// @notice Permanently cancels an unseeded pool after the three-day presale has ended.
    /// @dev Cancellation makes the accumulated WLD and unused CLY recoverable without waiting for season end.
    function cancelUnseededPool() external onlyOwner {
        if (poolSeeded) revert PoolAlreadySeeded();
        if (seedCancelled) revert SeedAlreadyCancelled();
        (, uint64 startTime, ) = seasonManager.seasons(seasonId);
        if (startTime == 0 || block.timestamp < startTime) revert SeedCancellationNotAvailable();
        seedCancelled = true;
    }

    /// @notice Recovers WLD/CLY after explicit post-presale cancellation or season end, if never seeded.
    function recoverUnseededFunds(address token, address recipient, uint256 amount) external onlyOwner nonReentrant {
        if (poolSeeded) revert PoolAlreadySeeded();
        if (recipient == address(0) || (token != address(wld) && token != address(cly))) revert InvalidResidualToken();
        (, , uint64 endTime) = seasonManager.seasons(seasonId);
        if (!seedCancelled && block.timestamp < endTime) revert SeasonNotEnded();
        IERC20(token).safeTransfer(recipient, amount);
        emit ResidualWithdrawn(token, recipient, amount);
    }

    /// @notice Transfers only unspent WLD/CLY remaining in this manager after the initial position is seeded.
    /// @dev The LP position NFT stays in this contract; only the owner can add/remove liquidity or collect fees.
    function withdrawResidual(address token, address recipient, uint256 amount) external onlyOwner nonReentrant {
        if (!poolSeeded) revert PoolNotSeeded();
        if (recipient == address(0) || (token != address(wld) && token != address(cly))) revert InvalidResidualToken();
        (, , uint64 endTime) = seasonManager.seasons(seasonId);
        if (block.timestamp < endTime) revert SeasonNotEnded();
        IERC20(token).safeTransfer(recipient, amount);
        emit ResidualWithdrawn(token, recipient, amount);
    }

    function _approveForPositionManager(IERC20 token, uint128 maxAmount) internal {
        token.forceApprove(address(permit2), maxAmount);
        permit2.approve(address(token), address(positionManager), uint160(maxAmount), type(uint48).max);
    }

    function _revokePositionManagerApproval(IERC20 token) internal {
        permit2.approve(address(token), address(positionManager), 0, type(uint48).max);
        token.forceApprove(address(permit2), 0);
    }
}
