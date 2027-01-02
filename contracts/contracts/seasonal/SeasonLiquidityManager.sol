// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {SeasonLiquidityFeeSettler} from "./SeasonLiquidityFeeSettler.sol";
import {PoolId} from "@uniswap/v4-core/src/types/PoolId.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";

interface ISeasonLiquidityClock {
    function owner() external view returns (address);
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function landPresaleDurationConfigured(uint256 seasonId) external view returns (bool);
    function emergencyPaused() external view returns (bool);
}

interface ISeasonLiquidityPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

interface ISeasonLiquidityReserve {
    function availableLiquidityReserve() external view returns (uint256);
    function releaseLiquidityReserve(uint256 amount) external;
}

interface ISeasonLiquidityHookConfig {
    function poolManager() external view returns (address);
    function wld() external view returns (address);
    function seasonToken() external view returns (address);
    function poolCreator() external view returns (address);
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

/// @notice Holds the season's WLD liquidity allocation and treasury-supplied season token, then seeds a Hook-regulated dual-asset Uniswap v4 position.
/// @dev No token is minted here. SEASON_TOKEN must be transferred in from the project's existing season-token treasury balance.
contract SeasonLiquidityManager is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint24 public constant UNISWAP_FEE = 3000;
    int24 public constant UNISWAP_TICK_SPACING = 60;
    int24 public constant ACTIVE_TICK_LOWER = -887220;
    int24 public constant ACTIVE_TICK_UPPER = 887220;
    uint160 private constant SQRT_AT_ACTIVE_LOWER = 4306310044;
    uint160 private constant SQRT_AT_ACTIVE_UPPER = 1457652066949847389969617340386294118487833376468;
    uint256 private constant Q96 = 0x1000000000000000000000000;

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
    address public immutable liquidityHook;
    int24 public immutable initialTickLower;
    int24 public immutable initialTickUpper;
    uint256 public immutable seasonId;
    address public immutable feeSettler;

    address public creatorTreasury;
    address public feeAutomationKeeper;
    uint64 public lastFeeCollectionAt;
    uint64 public constant FEE_COLLECTION_INTERVAL = 1 days;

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
    address public seedAutomationKeeper;
    bool public seedCancelled;
    uint256 public positionTokenId;
    uint256 public activePositionTokenId;
    uint256 public totalWldDeployedToLiquidity;
    uint256 public totalSeasonTokenDeployedToLiquidity;
    bytes32 public poolId;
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
    error ProtectedLiquidityFunds();
    error UnauthorizedSaleModule();
    error UnauthorizedSeasonFinalizer();
    error SalesAlreadyFinalized();
    error SeasonSalesNotEnded();
    error InvalidSaleAccounting();
    error ActivePositionNotReady();
    error InvalidActivePosition();
    error CreatorTreasuryNotConfigured();
    error CreatorTreasuryAlreadyConfigured();
    error FeeAutomationKeeperNotConfigured();
    error UnauthorizedFeeAutomationKeeper();
    error FeeCollectionTooEarly(uint256 nextAvailableAt);


    event SeedAutomationKeeperConfigured(address indexed keeper);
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
    event CreatorTreasuryConfigured(address indexed creatorTreasury);
    event FeeAutomationKeeperConfigured(address indexed keeper);
    event DailyLiquidityFeesSettled(uint256 indexed seasonId, uint256 indexed timestamp, uint256 wldFeesCollected, uint256 seasonTokenFeesCollected, uint256 wldFromSwap, uint256 wldTransferred);

    constructor(
        address initialOwner,
        address wld_,
        address seasonManager_,
        uint256 seasonId_,
        address poolManager_,
        address positionManager_,
        address permit2_,
        address liquidityHook_,
        int24 initialTickLower_,
        int24 initialTickUpper_
    ) Ownable(initialOwner) {
        if (
            initialOwner == address(0) || wld_ == address(0) ||
            seasonManager_ == address(0) || poolManager_ == address(0) ||
            positionManager_ == address(0) || permit2_ == address(0) || liquidityHook_ == address(0)
        ) revert ZeroAddress();
        if (
            seasonId_ == 0 ||
            wld_.code.length == 0 ||
            seasonManager_.code.length == 0 || poolManager_.code.length == 0 ||
            positionManager_.code.length == 0 || permit2_.code.length == 0 || liquidityHook_.code.length == 0 ||
            initialTickLower_ < TickMath.MIN_TICK || initialTickUpper_ > TickMath.MAX_TICK ||
            initialTickLower_ >= initialTickUpper_ ||
            initialTickLower_ % UNISWAP_TICK_SPACING != 0 || initialTickUpper_ % UNISWAP_TICK_SPACING != 0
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
        liquidityHook = liquidityHook_;
        initialTickLower = initialTickLower_;
        initialTickUpper = initialTickUpper_;
        feeSettler = address(new SeasonLiquidityFeeSettler(poolManager_, wld_, seasonTokenAddress, liquidityHook_, address(this)));
        ISeasonLiquidityHookConfig hookConfig = ISeasonLiquidityHookConfig(liquidityHook_);
        if (
            hookConfig.poolManager() != poolManager_ ||
            hookConfig.wld() != wld_ ||
            hookConfig.seasonToken() != seasonTokenAddress
        ) revert InvalidSeason();
    }

    /// @notice Fixes the creator treasury used by the automatic daily LP-fee settlement.
    /// @dev It can be configured only once so fee proceeds cannot be redirected later.
    function setCreatorTreasury(address creatorTreasury_) external onlyOwner {
        if (creatorTreasury != address(0)) revert CreatorTreasuryAlreadyConfigured();
        if (creatorTreasury_ == address(0) || creatorTreasury_ == address(this)) revert ZeroAddress();
        creatorTreasury = creatorTreasury_;
        emit CreatorTreasuryConfigured(creatorTreasury_);
    }

    /// @notice Sets or rotates the limited automation EOA that may trigger the daily fee cycle.
    function setFeeAutomationKeeper(address keeper_) external onlyOwner {
        if (keeper_ == address(0) || keeper_ == address(this) || keeper_.code.length != 0) {
            revert InvalidPoolConfiguration();
        }
        feeAutomationKeeper = keeper_;
        emit FeeAutomationKeeperConfigured(keeper_);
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
    /// @dev Anyone may retry a deferred contribution. The initial seed NFT remains separate from this position.
    function processPendingLiquidity(uint256 deadline) external nonReentrant returns (uint256 wldSpent, uint256 seasonTokenSpent) {
        if (!poolSeeded) revert PoolNotSeeded();
        if (pendingBatchWld == 0 || deadline < block.timestamp) revert ActivePositionNotReady();
        uint256 availableWld = Math.min(pendingBatchWld, wld.balanceOf(address(this)));
        if (availableWld == 0) revert InsufficientLiquidityFunds();

        uint160 currentSqrtPriceX96 = _currentSqrtPriceX96();
        uint256 reserveMax0 = currency0 == address(wld) ? availableWld : type(uint128).max;
        uint256 reserveMax1 = currency1 == address(wld) ? availableWld : type(uint128).max;
        (, uint256 reserveAmount0, uint256 reserveAmount1) =
            _liquidityAndAmounts(reserveMax0, reserveMax1, currentSqrtPriceX96, SQRT_AT_ACTIVE_LOWER, SQRT_AT_ACTIVE_UPPER);
        uint256 requiredSeasonToken = currency0 == address(seasonToken) ? reserveAmount0 : reserveAmount1;
        uint256 currentSeasonToken = seasonToken.balanceOf(address(this));
        if (currentSeasonToken < requiredSeasonToken) {
            ISeasonLiquidityReserve reserve = ISeasonLiquidityReserve(address(seasonToken));
            uint256 reserveAvailable;
            try reserve.availableLiquidityReserve() returns (uint256 available) {
                reserveAvailable = available;
            } catch {
                // Legacy/mock ERC-20s may not expose the reserve extension; use manager inventory only.
            }
            uint256 drawAmount = Math.min(requiredSeasonToken - currentSeasonToken, reserveAvailable);
            if (drawAmount != 0) reserve.releaseLiquidityReserve(drawAmount);
        }

        uint256 availableSeasonToken = seasonToken.balanceOf(address(this));
        if (availableSeasonToken == 0) revert InsufficientLiquidityFunds();
        uint256 maxAmount0 = currency0 == address(wld) ? availableWld : availableSeasonToken;
        uint256 maxAmount1 = currency1 == address(wld) ? availableWld : availableSeasonToken;
        (uint256 liquidity, uint256 amount0, uint256 amount1) =
            _liquidityAndAmounts(maxAmount0, maxAmount1, currentSqrtPriceX96, SQRT_AT_ACTIVE_LOWER, SQRT_AT_ACTIVE_UPPER);
        if (liquidity == 0 || liquidity > type(uint128).max ||
            amount0 == 0 || amount1 == 0 || amount0 > type(uint128).max || amount1 > type(uint128).max) {
            revert InsufficientLiquidityFunds();
        }

        IERC20 asset0 = IERC20(currency0);
        IERC20 asset1 = IERC20(currency1);
        uint256 beforeWld = wld.balanceOf(address(this));
        uint256 beforeSeasonToken = seasonToken.balanceOf(address(this));
        _approveForPositionManager(asset0, uint128(amount0));
        _approveForPositionManager(asset1, uint128(amount1));

        bytes memory actions;
        bytes[] memory params = new bytes[](2);
        bool created = activePositionTokenId == 0;
        uint256 tokenId = activePositionTokenId;
        if (created) {
            actions = abi.encodePacked(ACTION_MINT_POSITION, ACTION_SETTLE_PAIR);
            params[0] = abi.encode(
                SeasonV4PoolKey({currency0: currency0, currency1: currency1, fee: UNISWAP_FEE, tickSpacing: UNISWAP_TICK_SPACING, hooks: liquidityHook}),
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
        seasonTokenSpent = beforeSeasonToken - seasonToken.balanceOf(address(this));
        if (wldSpent == 0 || seasonTokenSpent == 0 || wldSpent > pendingBatchWld || seasonTokenSpent > availableSeasonToken) {
            revert InsufficientLiquidityFunds();
        }
        pendingBatchWld -= wldSpent;
        totalWldDeployedToLiquidity += wldSpent;
        totalSeasonTokenDeployedToLiquidity += seasonTokenSpent;
        emit ActiveLiquidityContribution(tokenId, wldSpent, seasonTokenSpent, liquidity, created);
    }

    function _currentSqrtPriceX96() internal view returns (uint160 sqrtPriceX96) {
        (sqrtPriceX96,,,) = StateLibrary.getSlot0(IPoolManager(address(poolManager)), PoolId.wrap(poolId));
        if (sqrtPriceX96 == 0) revert InvalidActivePosition();
    }

    /// @dev Calculates the maximum matched liquidity at the pool's live price and returns
    /// the exact token amounts required for that liquidity. No historical price ratio is used.
    function _liquidityAndAmounts(
        uint256 maxAmount0,
        uint256 maxAmount1,
        uint160 sqrtPriceX96,
        uint160 sqrtLowerX96,
        uint160 sqrtUpperX96
    ) internal pure returns (uint256 liquidity, uint256 amount0, uint256 amount1) {
        uint256 sqrtPrice = uint256(sqrtPriceX96);
        uint256 sqrtLower = uint256(sqrtLowerX96);
        uint256 sqrtUpper = uint256(sqrtUpperX96);
        if (sqrtPrice <= sqrtLower || sqrtPrice >= sqrtUpper) revert InvalidActivePosition();
        uint256 intermediate = Math.mulDiv(sqrtPrice, sqrtUpper, Q96);
        uint256 liquidity0 = Math.mulDiv(maxAmount0, intermediate, sqrtUpper - sqrtPrice);
        uint256 liquidity1 = Math.mulDiv(maxAmount1, Q96, sqrtPrice - sqrtLower);
        liquidity = Math.min(liquidity0, liquidity1);
        if (liquidity == 0) return (0, 0, 0);
        amount0 = Math.mulDiv(liquidity, sqrtUpper - sqrtPrice, intermediate, Math.Rounding.Ceil);
        amount1 = Math.mulDiv(liquidity, sqrtPrice - sqrtLower, Q96, Math.Rounding.Ceil);
    }

    /// @notice Sets the restricted lifecycle EOA allowed to perform the one-time initial pool seed.
    /// @dev The Safe remains owner; the keeper can only execute the fixed 1 WLD + 20,000 token seed.
    function setSeedAutomationKeeper(address keeper) external onlyOwner {
        if (keeper == address(this) || (keeper != address(0) && keeper.code.length != 0)) revert InvalidPoolConfiguration();
        seedAutomationKeeper = keeper;
        emit SeedAutomationKeeperConfigured(keeper);
    }

    modifier onlyOwnerOrSeedAutomationKeeper() {
        if (msg.sender != owner() && msg.sender != seedAutomationKeeper) revert OwnableUnauthorizedAccount(msg.sender);
        _;
    }

    /// @notice Initializes the WLD/season-token pool and seeds a dual-asset position atomically.
    /// @dev The opening price is derived only from the jointly supplied 1 WLD + 20,000 seasonal tokens.
    /// @dev The configured lifecycle keeper can execute only this fixed, one-time seed operation.
    function seedPool(uint256 deadline) external onlyOwnerOrSeedAutomationKeeper nonReentrant returns (uint256 tokenId) {
        if (poolSeeded) revert PoolAlreadySeeded();
        if (seedCancelled) revert SeedAlreadyCancelled();
        (, , uint64 endTime) = seasonManager.seasons(seasonId);
        if (
            !seasonManager.landPresaleDurationConfigured(seasonId) ||
            seasonManager.emergencyPaused() ||
            seasonManager.isSeasonActive(seasonId) ||
            block.timestamp >= endTime
        ) revert SeasonNotActive();
        if (deadline < block.timestamp) revert InvalidPoolConfiguration();
        if (ISeasonLiquidityHookConfig(liquidityHook).poolCreator() != address(this)) {
            revert InvalidPoolConfiguration();
        }

        uint256 wldSeed = 1 ether;
        uint256 seasonTokenSeed = 20_000 ether;
        uint256 protectedSalesWld = liquidityWldAccrued + pendingBatchWld;
        if (wld.balanceOf(address(this)) < wldSeed + protectedSalesWld) revert InsufficientLiquidityFunds();
        uint256 currentSeasonToken = seasonToken.balanceOf(address(this));
        if (currentSeasonToken < seasonTokenSeed) {
            ISeasonLiquidityReserve(address(seasonToken)).releaseLiquidityReserve(seasonTokenSeed - currentSeasonToken);
        }
        if (seasonToken.balanceOf(address(this)) < seasonTokenSeed) revert InsufficientLiquidityFunds();

        address token0 = address(wld) < address(seasonToken) ? address(wld) : address(seasonToken);
        address token1 = address(wld) < address(seasonToken) ? address(seasonToken) : address(wld);
        uint256 amount0 = token0 == address(wld) ? wldSeed : seasonTokenSeed;
        uint256 amount1 = token1 == address(wld) ? wldSeed : seasonTokenSeed;

        // sqrtPriceX96 = sqrt(amount1 / amount0) * 2^96. The seed ratio, not a hardcoded quote, sets launch price.
        uint256 ratioX192 = Math.mulDiv(amount1, uint256(1) << 192, amount0);
        uint160 sqrtPriceX96 = uint160(Math.sqrt(ratioX192));
        if (sqrtPriceX96 == 0) revert InvalidPoolConfiguration();

        SeasonV4PoolKey memory key = SeasonV4PoolKey({
            currency0: token0,
            currency1: token1,
            fee: UNISWAP_FEE,
            tickSpacing: UNISWAP_TICK_SPACING,
            hooks: liquidityHook
        });

        currency0 = token0;
        currency1 = token1;
        initialSqrtPriceX96 = sqrtPriceX96;
        tickLower = initialTickLower;
        tickUpper = initialTickUpper;

        (uint256 liquidity,,) = _liquidityAndAmounts(
            amount0,
            amount1,
            sqrtPriceX96,
            TickMath.getSqrtPriceAtTick(initialTickLower),
            TickMath.getSqrtPriceAtTick(initialTickUpper)
        );
        if (liquidity == 0 || liquidity > type(uint128).max) revert InsufficientLiquidityFunds();

        IERC20 asset0 = IERC20(token0);
        IERC20 asset1 = IERC20(token1);
        uint256 before0 = asset0.balanceOf(address(this));
        uint256 before1 = asset1.balanceOf(address(this));
        uint128 amount0Max = uint128(amount0);
        uint128 amount1Max = uint128(amount1);

        int24 initializedTick = poolManager.initialize(key, sqrtPriceX96);
        poolId = keccak256(abi.encode(key));
        if (initializedTick <= initialTickLower || initializedTick >= initialTickUpper) {
            revert InvalidPoolConfiguration();
        }

        _approveForPositionManager(asset0, amount0Max);
        _approveForPositionManager(asset1, amount1Max);

        bytes memory actions = abi.encodePacked(ACTION_MINT_POSITION, ACTION_SETTLE_PAIR);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(
            key,
            initialTickLower,
            initialTickUpper,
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
        if (amount0Spent == 0 || amount1Spent == 0 ||
            amount0Spent > amount0 || amount1Spent > amount1) {
            revert InsufficientLiquidityFunds();
        }

        poolSeeded = true;
        positionTokenId = tokenId;
        poolFee = UNISWAP_FEE;
        poolTickSpacing = UNISWAP_TICK_SPACING;
        totalWldDeployedToLiquidity = address(token0) == address(wld) ? amount0Spent : amount1Spent;
        totalSeasonTokenDeployedToLiquidity = address(token0) == address(seasonToken) ? amount0Spent : amount1Spent;

        emit LiquidityPositionSeeded(
            seasonId, tokenId, address(this), token0, token1, UNISWAP_FEE,
            UNISWAP_TICK_SPACING, initialTickLower, initialTickUpper,
            sqrtPriceX96, amount0Spent, amount1Spent
        );
    }

    /// @notice Adds both pool assets to the original seed position when explicitly authorized.
    /// @dev Automatic sales-driven contributions always use the separate secondary position.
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
        emit LiquidityPositionIncreased(positionTokenId, liquidity, amount0Spent, amount1Spent);
    }

    /// @notice Removes liquidity from the initial LP NFT, subject to the Hook's seasonal-token reserve.
    function decreaseLiquidity(
        uint256 liquidity,
        uint128 amount0Min,
        uint128 amount1Min,
        address recipient,
        uint256 deadline
    ) external onlyOwner nonReentrant {
        _decreasePosition(positionTokenId, liquidity, amount0Min, amount1Min, recipient, deadline);
    }

    /// @notice Removes liquidity from the separate sales-funded secondary LP NFT.
    function decreaseActiveLiquidity(
        uint256 liquidity,
        uint128 amount0Min,
        uint128 amount1Min,
        address recipient,
        uint256 deadline
    ) external onlyOwner nonReentrant {
        if (activePositionTokenId == 0) revert ActivePositionNotReady();
        _decreasePosition(activePositionTokenId, liquidity, amount0Min, amount1Min, recipient, deadline);
    }

    function _decreasePosition(
        uint256 tokenId,
        uint256 liquidity,
        uint128 amount0Min,
        uint128 amount1Min,
        address recipient,
        uint256 deadline
    ) internal {
        if (!poolSeeded) revert PoolNotSeeded();
        uint128 currentLiquidity = positionManager.getPositionLiquidity(tokenId);
        if (
            positionManager.ownerOf(tokenId) != address(this) ||
            liquidity == 0 || liquidity > currentLiquidity || recipient == address(0) ||
            deadline < block.timestamp
        ) revert InvalidPoolConfiguration();

        IERC20 asset0 = IERC20(currency0);
        IERC20 asset1 = IERC20(currency1);
        uint256 before0 = asset0.balanceOf(recipient);
        uint256 before1 = asset1.balanceOf(recipient);

        bytes memory actions = abi.encodePacked(ACTION_DECREASE_LIQUIDITY, ACTION_TAKE_PAIR);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(tokenId, liquidity, amount0Min, amount1Min, bytes(""));
        params[1] = abi.encode(currency0, currency1, recipient);
        positionManager.modifyLiquidities(abi.encode(actions, params), deadline);

        emit LiquidityPositionDecreased(
            tokenId,
            recipient,
            liquidity,
            asset0.balanceOf(recipient) - before0,
            asset1.balanceOf(recipient) - before1
        );
    }

    /// @notice Collects both protocol LP positions once per 24 hours, swaps seasonal-token fees in this pool,
    /// and transfers all resulting WLD to the fixed creator treasury.
    /// @dev Anyone may trigger the daily operation; the interval and destination are enforced on-chain.
    function collectDailyFees(uint256 minWldOut, uint256 deadline)
        external
        nonReentrant
        returns (uint256 wldFeesCollected, uint256 seasonTokenFeesCollected, uint256 wldFromSwap)
    {
        if (!poolSeeded) revert PoolNotSeeded();
        if (creatorTreasury == address(0)) revert CreatorTreasuryNotConfigured();
        if (feeAutomationKeeper == address(0)) revert FeeAutomationKeeperNotConfigured();
        if (msg.sender != feeAutomationKeeper) revert UnauthorizedFeeAutomationKeeper();
        if (deadline < block.timestamp) revert InvalidPoolConfiguration();
        uint256 nextAvailableAt = uint256(lastFeeCollectionAt) + FEE_COLLECTION_INTERVAL;
        if (lastFeeCollectionAt != 0 && block.timestamp < nextAvailableAt) {
            revert FeeCollectionTooEarly(nextAvailableAt);
        }

        IERC20 seasonAsset = IERC20(address(seasonToken));
        uint256 beforeWld = wld.balanceOf(address(this));
        uint256 beforeSeasonToken = seasonAsset.balanceOf(address(this));
        lastFeeCollectionAt = uint64(block.timestamp);

        _collectPositionFees(positionTokenId, address(this), deadline);
        if (activePositionTokenId != 0) {
            _collectPositionFees(activePositionTokenId, address(this), deadline);
        }

        wldFeesCollected = wld.balanceOf(address(this)) - beforeWld;
        seasonTokenFeesCollected = seasonAsset.balanceOf(address(this)) - beforeSeasonToken;
        if (seasonTokenFeesCollected != 0) {
            seasonAsset.safeTransfer(feeSettler, seasonTokenFeesCollected);
            wldFromSwap = SeasonLiquidityFeeSettler(feeSettler).swapSeasonTokenForWld(seasonTokenFeesCollected, minWldOut, deadline);
        }

        uint256 totalWld = wldFeesCollected + wldFromSwap;
        if (totalWld != 0) wld.safeTransfer(creatorTreasury, totalWld);

        emit DailyLiquidityFeesSettled(
            seasonId,
            block.timestamp,
            wldFeesCollected,
            seasonTokenFeesCollected,
            wldFromSwap,
            totalWld
        );
    }

    function _collectPositionFees(uint256 tokenId, address recipient, uint256 deadline) internal {
        if (!poolSeeded) revert PoolNotSeeded();
        if (
            positionManager.ownerOf(tokenId) != address(this) ||
            recipient == address(0) || deadline < block.timestamp
        ) revert InvalidPoolConfiguration();

        IERC20 asset0 = IERC20(currency0);
        IERC20 asset1 = IERC20(currency1);
        uint256 before0 = asset0.balanceOf(recipient);
        uint256 before1 = asset1.balanceOf(recipient);

        bytes memory actions = abi.encodePacked(ACTION_DECREASE_LIQUIDITY, ACTION_TAKE_PAIR);
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(tokenId, uint256(0), uint128(0), uint128(0), bytes(""));
        params[1] = abi.encode(currency0, currency1, recipient);
        positionManager.modifyLiquidities(abi.encode(actions, params), deadline);

        emit LiquidityFeesCollected(
            tokenId,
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
        if (token == address(wld)) {
            uint256 protectedWld = liquidityWldAccrued + pendingBatchWld;
            uint256 balance = wld.balanceOf(address(this));
            if (amount > balance || balance - amount < protectedWld) revert ProtectedLiquidityFunds();
        } else if (liquidityWldAccrued != 0 || pendingBatchWld != 0) {
            // Do not let an administrative withdrawal starve a deferred WLD-funded LP contribution.
            revert ProtectedLiquidityFunds();
        }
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
