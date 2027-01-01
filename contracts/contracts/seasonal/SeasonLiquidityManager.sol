// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

interface ISeasonLiquidityClock {
    function owner() external view returns (address);
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function isLandSalesWindowOpen(uint256 seasonId) external view returns (bool);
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

/// @notice Holds the season's WLD liquidity allocation and treasury-supplied SEASON_TOKEN, then seeds one hookless Uniswap v4 position.
/// @dev No token is minted here. SEASON_TOKEN must be transferred in from the project's existing season-token treasury balance.
contract SeasonLiquidityManager is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint24 public constant UNISWAP_FEE = 3000;
    int24 public constant UNISWAP_TICK_SPACING = 60;
    int24 public constant MAX_TICK = 887272;
    int24 public constant LIQUIDITY_TICK_WIDTH = 6000;
    int24 public constant ACTIVE_TICK_LOWER = -887220;
    int24 public constant ACTIVE_TICK_UPPER = 887220;
    uint256 public constant SEASON_TOKEN_PER_WLD = 20_000;
    uint160 private constant SQRT_AT_ACTIVE_LOWER = 4306310044;
    uint160 private constant SQRT_AT_ACTIVE_UPPER = 1457652066949847389969617340386294118487833376468;
    uint256 private constant Q96 = 0x1000000000000000000000000;
    uint160 private constant SQRT_AT_NEG_99000 = 561344380069296307733145030;
    uint160 private constant SQRT_AT_NEG_93000 = 757724290327910499339534843;
    uint160 private constant SQRT_AT_93000 = 8284150073465667804633817457384;
    uint160 private constant SQRT_AT_99000 = 11182265215894369642182094599515;
    // Q64.96 encodings (rounded down to the nearest integer) of 0.00005 WLD per SEASON_TOKEN; both tokens use 18 decimals.
    uint160 public constant EXPECTED_SQRT_PRICE_WLD_TOKEN0 = 11204554194957227983746387645491;
    uint160 public constant EXPECTED_SQRT_PRICE_SEASON_TOKEN_TOKEN0 = 560227709747861399187319382;

    uint8 private constant ACTION_INCREASE_LIQUIDITY = 0x00;
    uint8 private constant ACTION_DECREASE_LIQUIDITY = 0x01;
    uint8 private constant ACTION_MINT_POSITION = 0x02;
    uint8 private constant ACTION_SETTLE_PAIR = 0x0d;
    uint8 private constant ACTION_TAKE_PAIR = 0x11;

    IERC20 public immutable wld;
    IERC20 public immutable seasonToken;
    ISeasonLiquidityClock public immutable seasonManager;
    ISeasonV4PoolManager public immutable poolManager;
    ISeasonV4PositionManager public immutable positionManager;
    ISeasonLiquidityPermit2 public immutable permit2;
    uint256 public immutable seasonId;

    // Global commercial sales accounting shared by every sale module in this season.
    uint256 public totalSalesUnits;
    uint256 public completedSalesBatches;
    uint256 public liquidityWldAccrued;
    uint256 public pendingBatchWld;
    uint256 public finalRemainderUnits;
    bool public salesFinalized;
    address public authorizedSeasonFinalizer;
    mapping(address => bool) public authorizedSaleModule;

    bool public poolSeeded;
    bool public seedCancelled;
    uint256 public positionTokenId;
    uint256 public activePositionTokenId;
    uint256 public totalWldDeployedToLiquidity;
    uint256 public totalClyDeployedToLiquidity;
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
    error UnauthorizedSaleModule();
    error UnauthorizedSeasonFinalizer();
    error SalesAlreadyFinalized();
    error SeasonSalesNotEnded();
    error InvalidSaleAccounting();
    error InitialPositionCannotUseWld();
    error ActivePositionNotReady();
    error InvalidActivePosition();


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
    event SaleModuleAuthorizationChanged(address indexed module, bool authorized);
    event SeasonFinalizerConfigured(address indexed finalizer);
    event SaleUnitsRegistered(address indexed module, uint256 units, uint256 totalUnits, uint256 liquidityWldReceived);
    event LiquidityBatchReady(uint256 indexed batchNumber, uint256 cumulativeUnits, uint256 wldAmount);
    event SeasonSalesFinalized(uint256 totalUnits, uint256 remainderUnits, uint256 wldAmount);
    event ActiveLiquidityContribution(uint256 indexed positionTokenId, uint256 wldSpent, uint256 seasonTokenSpent, uint256 liquidityAdded, bool positionCreated);
    event LiquidityContributionDeferred(uint256 pendingWld, uint256 availableSeasonToken);

    event LiquidityPositionIncreased(uint256 indexed positionTokenId, uint256 liquidityAdded, uint256 amount0Spent, uint256 amount1Spent);
    event LiquidityPositionDecreased(uint256 indexed positionTokenId, address indexed recipient, uint256 liquidityRemoved, uint256 amount0Received, uint256 amount1Received);
    event LiquidityFeesCollected(uint256 indexed positionTokenId, address indexed recipient, uint256 amount0Received, uint256 amount1Received);

    constructor(
        address initialOwner,
        address wld_,
        address seasonManager_,
        uint256 seasonId_,
        address poolManager_,
        address positionManager_,
        address permit2_
    ) Ownable(initialOwner) {
        if (
            initialOwner == address(0) || wld_ == address(0) ||
            seasonManager_ == address(0) || poolManager_ == address(0) ||
            positionManager_ == address(0) || permit2_ == address(0)
        ) revert ZeroAddress();
        if (
            seasonId_ == 0 ||
            wld_.code.length == 0 ||
            seasonManager_.code.length == 0 || poolManager_.code.length == 0 ||
            positionManager_.code.length == 0 || permit2_.code.length == 0
        ) revert InvalidSeason();

        ISeasonLiquidityClock manager = ISeasonLiquidityClock(seasonManager_);
        (address seasonTokenAddress,,) = manager.seasons(seasonId_);
        if (seasonTokenAddress == address(0) || seasonTokenAddress.code.length == 0 ||
            seasonTokenAddress == wld_ || manager.owner() != initialOwner) revert InvalidSeason();

        wld = IERC20(wld_);
        seasonToken = IERC20(seasonTokenAddress);
        seasonManager = manager;
        seasonId = seasonId_;
        poolManager = ISeasonV4PoolManager(poolManager_);
        positionManager = ISeasonV4PositionManager(positionManager_);
        permit2 = ISeasonLiquidityPermit2(permit2_);
    }

    /// @notice Authorizes one season-bound sales contract to report completed unit sales.
    function setSaleModule(address module, bool authorized) external onlyOwner {
        if (module == address(0) || module.code.length == 0) revert InvalidPoolConfiguration();
        authorizedSaleModule[module] = authorized;
        emit SaleModuleAuthorizationChanged(module, authorized);
    }

    /// @notice Binds the production snapshot contract as the sole non-owner season finalizer.
    function setSeasonFinalizer(address finalizer) external onlyOwner {
        if (authorizedSeasonFinalizer != address(0) || finalizer == address(0) || finalizer.code.length == 0) {
            revert InvalidPoolConfiguration();
        }
        authorizedSeasonFinalizer = finalizer;
        emit SeasonFinalizerConfigured(finalizer);
    }

    /// @notice Records units sold across parcels, avatars, shields and attack boosts.
    /// @dev The sale module must transfer the corresponding 5% WLD to this contract first, in the same transaction.
    function recordSaleUnits(uint256 units, uint256 liquidityWldAmount) external {
        if (!authorizedSaleModule[msg.sender]) revert UnauthorizedSaleModule();
        if (salesFinalized) revert SalesAlreadyFinalized();
        (, , uint64 endTime) = seasonManager.seasons(seasonId);
        if (units == 0 || block.timestamp >= endTime) revert InvalidSaleAccounting();
        if (wld.balanceOf(address(this)) < liquidityWldAccrued + pendingBatchWld + liquidityWldAmount) {
            revert InsufficientLiquidityFunds();
        }

        uint256 startingRemainder = totalSalesUnits % 10;
        uint256 nextTotalUnits = totalSalesUnits + units;
        uint256 newBatches = nextTotalUnits / 10 - totalSalesUnits / 10;
        uint256 unitsConsumedByCompleteBatches = newBatches == 0
            ? 0
            : newBatches * 10 - startingRemainder;
        uint256 wldForCompleteBatches = unitsConsumedByCompleteBatches == 0
            ? 0
            : unitsConsumedByCompleteBatches == units
                ? liquidityWldAmount
                : Math.mulDiv(liquidityWldAmount, unitsConsumedByCompleteBatches, units);

        totalSalesUnits = nextTotalUnits;
        if (newBatches != 0) {
            uint256 batchWld = liquidityWldAccrued + wldForCompleteBatches;
            liquidityWldAccrued = liquidityWldAmount - wldForCompleteBatches;
            pendingBatchWld += batchWld;
            completedSalesBatches += newBatches;
            emit LiquidityBatchReady(completedSalesBatches, totalSalesUnits, batchWld);
            // A failed LP operation is isolated from the purchase; funds remain pending for retry.
            try this.processPendingLiquidity(block.timestamp + 60) {} catch {
                emit LiquidityContributionDeferred(pendingBatchWld, seasonToken.balanceOf(address(this)));
            }
        } else {
            liquidityWldAccrued += liquidityWldAmount;
        }
        emit SaleUnitsRegistered(msg.sender, units, totalSalesUnits, liquidityWldAmount);
    }

    /// @notice Closes the global sales counter at the season's exact end timestamp and records the final partial batch.
    /// @dev Called at/after the snapshot boundary; idempotence is enforced by salesFinalized.
    function finalizeSeasonSales() external {
        if (msg.sender != owner() && msg.sender != authorizedSeasonFinalizer) revert UnauthorizedSeasonFinalizer();
        if (salesFinalized) revert SalesAlreadyFinalized();
        (, , uint64 endTime) = seasonManager.seasons(seasonId);
        if (endTime == 0 || block.timestamp < endTime) revert SeasonSalesNotEnded();
        salesFinalized = true;
        finalRemainderUnits = totalSalesUnits % 10;
        uint256 remainderWld = liquidityWldAccrued;
        liquidityWldAccrued = 0;
        pendingBatchWld += remainderWld;
        emit SeasonSalesFinalized(totalSalesUnits, finalRemainderUnits, remainderWld);
        if (pendingBatchWld != 0) {
            try this.processPendingLiquidity(block.timestamp + 60) {} catch {
                emit LiquidityContributionDeferred(pendingBatchWld, seasonToken.balanceOf(address(this)));
            }
        }
    }

    /// @notice Processes accumulated WLD into a separate, full-range active v4 position.
    /// @dev Anyone may retry a deferred contribution. The initial unilateral NFT is never modified here.
    function processPendingLiquidity(uint256 deadline) external nonReentrant returns (uint256 wldSpent, uint256 seasonTokenSpent) {
        if (!poolSeeded) revert PoolNotSeeded();
        if (pendingBatchWld == 0 || deadline < block.timestamp) revert ActivePositionNotReady();
        uint256 availableSeasonToken = seasonToken.balanceOf(address(this));
        uint256 pairedWld = Math.min(pendingBatchWld, availableSeasonToken / SEASON_TOKEN_PER_WLD);
        if (pairedWld == 0) revert InsufficientLiquidityFunds();
        uint256 pairedCly = pairedWld * SEASON_TOKEN_PER_WLD;
        if (pairedWld > type(uint128).max || pairedCly > type(uint128).max) revert InsufficientLiquidityFunds();

        uint256 amount0 = currency0 == address(wld) ? pairedWld : pairedCly;
        uint256 amount1 = currency1 == address(wld) ? pairedWld : pairedCly;
        uint256 liquidity = _liquidityForAmounts(amount0, amount1);
        if (liquidity == 0 || liquidity > type(uint128).max) revert InsufficientLiquidityFunds();

        IERC20 asset0 = IERC20(currency0);
        IERC20 asset1 = IERC20(currency1);
        uint256 beforeWld = wld.balanceOf(address(this));
        uint256 beforeCly = seasonToken.balanceOf(address(this));
        _approveForPositionManager(asset0, uint128(amount0));
        _approveForPositionManager(asset1, uint128(amount1));

        bytes memory actions;
        bytes[] memory params = new bytes[](2);
        bool created = activePositionTokenId == 0;
        uint256 tokenId = activePositionTokenId;
        if (created) {
            actions = abi.encodePacked(ACTION_MINT_POSITION, ACTION_SETTLE_PAIR);
            params[0] = abi.encode(
                SeasonV4PoolKey({currency0: currency0, currency1: currency1, fee: UNISWAP_FEE, tickSpacing: UNISWAP_TICK_SPACING, hooks: address(0)}),
                ACTIVE_TICK_LOWER,
                ACTIVE_TICK_UPPER,
                liquidity,
                uint128(amount0),
                uint128(amount1),
                address(this),
                bytes("")
            );
            params[1] = abi.encode(currency0, currency1);
            tokenId = positionManager.nextTokenId();
        } else {
            actions = abi.encodePacked(ACTION_INCREASE_LIQUIDITY, ACTION_SETTLE_PAIR);
            params[0] = abi.encode(tokenId, liquidity, uint128(amount0), uint128(amount1), bytes(""));
            params[1] = abi.encode(currency0, currency1);
        }

        positionManager.modifyLiquidities(abi.encode(actions, params), deadline);
        _revokePositionManagerApproval(asset0);
        _revokePositionManagerApproval(asset1);
        if (created) {
            if (positionManager.nextTokenId() != tokenId + 1 || positionManager.ownerOf(tokenId) != address(this)) {
                revert PositionMintFailed();
            }
            activePositionTokenId = tokenId;
        } else if (positionManager.ownerOf(tokenId) != address(this)) {
            revert InvalidActivePosition();
        }

        wldSpent = beforeWld - wld.balanceOf(address(this));
        seasonTokenSpent = beforeCly - seasonToken.balanceOf(address(this));
        if (wldSpent == 0 || seasonTokenSpent == 0 || wldSpent > pendingBatchWld || seasonTokenSpent > pairedCly) {
            revert InsufficientLiquidityFunds();
        }
        pendingBatchWld -= wldSpent;
        totalWldDeployedToLiquidity += wldSpent;
        totalClyDeployedToLiquidity += seasonTokenSpent;
        emit ActiveLiquidityContribution(tokenId, wldSpent, seasonTokenSpent, liquidity, created);
    }

    function _liquidityForAmounts(uint256 amount0, uint256 amount1) internal view returns (uint256) {
        uint256 sqrtPrice = uint256(initialSqrtPriceX96);
        uint256 sqrtLower = uint256(SQRT_AT_ACTIVE_LOWER);
        uint256 sqrtUpper = uint256(SQRT_AT_ACTIVE_UPPER);
        if (sqrtPrice <= sqrtLower || sqrtPrice >= sqrtUpper) revert InvalidActivePosition();
        uint256 intermediate = Math.mulDiv(sqrtPrice, sqrtUpper, Q96);
        uint256 liquidity0 = Math.mulDiv(amount0, intermediate, sqrtUpper - sqrtPrice);
        uint256 liquidity1 = Math.mulDiv(amount1, Q96, sqrtPrice - sqrtLower);
        return Math.min(liquidity0, liquidity1);
    }

    /// @notice Initializes the WLD/season-token pool and seeds a one-sided position atomically.
    /// @dev The contract fixes the reference price, fee tier and 6,000-tick range. Only the season token is supplied.
    function seedPool(uint256 deadline) external onlyOwner nonReentrant returns (uint256 tokenId) {
        if (poolSeeded) revert PoolAlreadySeeded();
        if (seedCancelled) revert SeedAlreadyCancelled();
        if (!seasonManager.isLandSalesWindowOpen(seasonId)) revert SeasonNotActive();
        if (deadline < block.timestamp) revert InvalidPoolConfiguration();

        // The initial unilateral seed is fixed at exactly 20,000 seasonal tokens.
        uint256 seasonTokenBalance = 20_000 ether;
        if (seasonToken.balanceOf(address(this)) < seasonTokenBalance) revert InsufficientLiquidityFunds();
        if (seasonTokenBalance == 0 || seasonTokenBalance > type(uint128).max) {
            revert InsufficientLiquidityFunds();
        }

        address token0 = address(wld) < address(seasonToken) ? address(wld) : address(seasonToken);
        address token1 = address(wld) < address(seasonToken) ? address(seasonToken) : address(wld);
        bool seasonTokenIsCurrency0 = token0 == address(seasonToken);
        uint160 sqrtPriceX96 = seasonTokenIsCurrency0
            ? EXPECTED_SQRT_PRICE_SEASON_TOKEN_TOKEN0
            : EXPECTED_SQRT_PRICE_WLD_TOKEN0;

        int24 lowerTick;
        int24 upperTick;
        uint160 sqrtLower;
        uint160 sqrtUpper;
        if (seasonTokenIsCurrency0) {
            // Price is below the range: the entire position is deposited in currency0 (season token).
            lowerTick = -99000;
            upperTick = lowerTick + LIQUIDITY_TICK_WIDTH;
            sqrtLower = SQRT_AT_NEG_99000;
            sqrtUpper = SQRT_AT_NEG_93000;
        } else {
            // Price is above the range: the entire position is deposited in currency1 (season token).
            upperTick = 99000;
            lowerTick = upperTick - LIQUIDITY_TICK_WIDTH;
            sqrtLower = SQRT_AT_93000;
            sqrtUpper = SQRT_AT_99000;
        }

        uint256 liquidity = seasonTokenIsCurrency0
            ? Math.mulDiv(
                seasonTokenBalance,
                Math.mulDiv(uint256(sqrtLower), uint256(sqrtUpper), Q96),
                uint256(sqrtUpper) - uint256(sqrtLower)
            )
            : Math.mulDiv(
                seasonTokenBalance,
                Q96,
                uint256(sqrtUpper) - uint256(sqrtLower)
            );
        if (liquidity == 0 || liquidity > type(uint128).max) revert InsufficientLiquidityFunds();

        SeasonV4PoolKey memory key = SeasonV4PoolKey({
            currency0: token0,
            currency1: token1,
            fee: UNISWAP_FEE,
            tickSpacing: UNISWAP_TICK_SPACING,
            hooks: address(0)
        });

        IERC20 asset0 = IERC20(token0);
        IERC20 asset1 = IERC20(token1);
        uint128 amount0Max = seasonTokenIsCurrency0 ? uint128(seasonTokenBalance) : 0;
        uint128 amount1Max = seasonTokenIsCurrency0 ? 0 : uint128(seasonTokenBalance);
        uint256 before0 = asset0.balanceOf(address(this));
        uint256 before1 = asset1.balanceOf(address(this));

        int24 initializedTick = poolManager.initialize(key, sqrtPriceX96);
        if (
            (seasonTokenIsCurrency0 && initializedTick >= lowerTick) ||
            (!seasonTokenIsCurrency0 && initializedTick <= upperTick)
        ) revert InvalidPoolConfiguration();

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
        if (
            (seasonTokenIsCurrency0 && (amount0Spent == 0 || amount1Spent != 0)) ||
            (!seasonTokenIsCurrency0 && (amount1Spent == 0 || amount0Spent != 0))
        ) revert InsufficientLiquidityFunds();

        poolSeeded = true;
        positionTokenId = tokenId;
        currency0 = token0;
        currency1 = token1;
        poolFee = UNISWAP_FEE;
        poolTickSpacing = UNISWAP_TICK_SPACING;
        tickLower = lowerTick;
        tickUpper = upperTick;
        initialSqrtPriceX96 = sqrtPriceX96;

        emit LiquidityPositionSeeded(
            seasonId, tokenId, address(this), token0, token1, UNISWAP_FEE,
            UNISWAP_TICK_SPACING, lowerTick, upperTick, sqrtPriceX96, amount0Spent, amount1Spent
        );
    }

    /// @notice Adds seasonal tokens only to the original unilateral seed position.
    /// @dev WLD-funded batch contributions must use a separate active position, never this out-of-range seed NFT.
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

        if (
            (currency0 == address(wld) && amount0Max != 0) ||
            (currency1 == address(wld) && amount1Max != 0)
        ) revert InitialPositionCannotUseWld();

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

    /// @notice Permanently cancels an unseeded pool after its configured presale window has ended.
    /// @dev Cancellation makes any unused WLD and seasonal tokens recoverable without waiting for season end.
    function cancelUnseededPool() external onlyOwner {
        if (poolSeeded) revert PoolAlreadySeeded();
        if (seedCancelled) revert SeedAlreadyCancelled();
        (, uint64 startTime, ) = seasonManager.seasons(seasonId);
        if (startTime == 0 || block.timestamp < startTime) revert SeedCancellationNotAvailable();
        seedCancelled = true;
    }

    /// @notice Recovers WLD/season tokens after explicit post-presale cancellation or season end, if never seeded.
    function recoverUnseededFunds(address token, address recipient, uint256 amount) external onlyOwner nonReentrant {
        if (poolSeeded) revert PoolAlreadySeeded();
        if (recipient == address(0) || (token != address(wld) && token != address(seasonToken))) revert InvalidResidualToken();
        (, , uint64 endTime) = seasonManager.seasons(seasonId);
        if (!seedCancelled && block.timestamp < endTime) revert SeasonNotEnded();
        IERC20(token).safeTransfer(recipient, amount);
        emit ResidualWithdrawn(token, recipient, amount);
    }

    /// @notice Transfers only unspent WLD/SEASON_TOKEN remaining in this manager after the initial position is seeded.
    /// @dev The LP position NFT stays in this contract; only the owner can add/remove liquidity or collect fees.
    function withdrawResidual(address token, address recipient, uint256 amount) external onlyOwner nonReentrant {
        if (!poolSeeded) revert PoolNotSeeded();
        if (recipient == address(0) || (token != address(wld) && token != address(seasonToken))) revert InvalidResidualToken();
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
