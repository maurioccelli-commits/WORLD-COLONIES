// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IObjectiveLandNFT {
    function saleLandCountOfSeason(address player, uint256 seasonId) external view returns (uint256);
    function rewardReserveRemaining(uint256 seasonId) external view returns (uint256);
    function mintRewardTo(address recipient, uint256 seasonId) external returns (uint256 tokenId, uint256 landId);
}

interface IObjectiveSeasonManager {
    function owner() external view returns (address);
    function gameTimestamp() external view returns (uint64);
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
}

interface IObjectiveProduction {
    function seasonId() external view returns (uint256);
    function initializeRewardParcel(uint256 landId, uint8 specialization) external;
}

interface IObjectiveShield {
    function grantShieldCredits(address player, uint256 amount) external;
}

interface IObjectiveBoost {
    function grantBoosters(address player, uint256 quantity) external;
}

/// @notice One-time per-wallet seasonal achievements and rewards.
contract ObjectiveEngine is Ownable, ReentrancyGuard {
    IObjectiveLandNFT public immutable landNFT;
    IObjectiveSeasonManager public immutable seasonManager;
    IObjectiveProduction public immutable productionEngine;
    IObjectiveShield public immutable shieldEngine;
    IObjectiveBoost public immutable attackBoostEngine;
    uint256 public immutable seasonId;
    address public combatEngine;

    mapping(address => uint8) public highestLevelReached;
    mapping(address => uint256) public successfulAttacks;
    mapping(address => uint256) public successfulDefenses;
    mapping(address => mapping(uint8 => bool)) public objectiveClaimed;

    error ZeroAddress();
    error InvalidSeason();
    error OnlyCombatEngine();
    error OnlyProductionEngine();
    error CombatEngineAlreadyConfigured();
    error ObjectiveNotMet();
    error AlreadyClaimed();
    error InvalidObjective();
    error InvalidSpecialization();
    error SeasonNotActive();

    event CombatEngineConfigured(address indexed combatEngine);
    event ObjectiveClaimed(address indexed player, uint8 indexed objectiveId, uint256 rewardAmount, uint256 rewardLandId);
    event CombatRecorded(address indexed attacker, address indexed defender, bool attackerWon);
    event UpgradeRecorded(address indexed player, uint256 indexed landId, uint8 newLevel);

    constructor(
        address initialOwner,
        address landNFT_,
        address seasonManager_,
        address productionEngine_,
        address shieldEngine_,
        address attackBoostEngine_,
        uint256 seasonId_
    ) Ownable(initialOwner) {
        if (
            initialOwner == address(0) ||
            landNFT_ == address(0) ||
            seasonManager_ == address(0) ||
            productionEngine_ == address(0) ||
            shieldEngine_ == address(0) ||
            attackBoostEngine_ == address(0)
        ) revert ZeroAddress();
        (address tokenAddress, uint64 startTime, uint64 endTime) =
            IObjectiveSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress == address(0) || endTime <= startTime) revert InvalidSeason();
        if (IObjectiveProduction(productionEngine_).seasonId() != seasonId_) revert InvalidSeason();

        landNFT = IObjectiveLandNFT(landNFT_);
        seasonManager = IObjectiveSeasonManager(seasonManager_);
        productionEngine = IObjectiveProduction(productionEngine_);
        shieldEngine = IObjectiveShield(shieldEngine_);
        attackBoostEngine = IObjectiveBoost(attackBoostEngine_);
        seasonId = seasonId_;
    }

    function setCombatEngine(address engine) external onlyOwner {
        if (combatEngine != address(0)) revert CombatEngineAlreadyConfigured();
        if (engine == address(0)) revert ZeroAddress();
        (, uint64 startTime,) = seasonManager.seasons(seasonId);
        if (seasonManager.gameTimestamp() >= startTime) revert SeasonNotActive();
        combatEngine = engine;
        emit CombatEngineConfigured(engine);
    }

    function recordCombatResult(address attacker, address defender, bool attackerWon) external {
        if (msg.sender != combatEngine || combatEngine == address(0)) revert OnlyCombatEngine();
        if (attackerWon) successfulAttacks[attacker] += 1;
        else successfulDefenses[defender] += 1;
        emit CombatRecorded(attacker, defender, attackerWon);
    }

    function recordUpgrade(address player, uint256 landId, uint8 newLevel) external {
        if (msg.sender != address(productionEngine)) revert OnlyProductionEngine();
        if (newLevel > highestLevelReached[player]) highestLevelReached[player] = newLevel;
        emit UpgradeRecorded(player, landId, newLevel);
    }

    function canClaimObjective(address player, uint8 objectiveId) public view returns (bool) {
        if (player == address(0) || objectiveClaimed[player][objectiveId]) return false;
        if (!seasonManager.isSeasonActive(seasonId)) return false;

        if (objectiveId == 1) return landNFT.saleLandCountOfSeason(player, seasonId) >= 3;
        if (objectiveId == 2) return highestLevelReached[player] >= 3;
        if (objectiveId == 3) return successfulAttacks[player] >= 5;
        if (objectiveId == 4) return successfulDefenses[player] >= 5;
        if (objectiveId == 5) return landNFT.saleLandCountOfSeason(player, seasonId) >= 10;
        if (objectiveId == 6) return highestLevelReached[player] >= 5 && landNFT.rewardReserveRemaining(seasonId) != 0;
        return false;
    }

    /// @param objectiveId 1..6 as documented in PLAYER_RULES.md.
    /// @param specialization 0=None, 1=Miner, 2=Defensive; used only for objective 6.
    function claimObjective(uint8 objectiveId, uint8 specialization) external nonReentrant returns (uint256 rewardLandTokenId) {
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
        if (objectiveId < 1 || objectiveId > 6) revert InvalidObjective();
        if (objectiveClaimed[msg.sender][objectiveId]) revert AlreadyClaimed();
        if (!canClaimObjective(msg.sender, objectiveId)) revert ObjectiveNotMet();
        objectiveClaimed[msg.sender][objectiveId] = true;

        if (objectiveId == 1) {
            shieldEngine.grantShieldCredits(msg.sender, 1);
            emit ObjectiveClaimed(msg.sender, objectiveId, 1, 0);
        } else if (objectiveId == 2) {
            shieldEngine.grantShieldCredits(msg.sender, 2);
            emit ObjectiveClaimed(msg.sender, objectiveId, 2, 0);
        } else if (objectiveId == 3) {
            attackBoostEngine.grantBoosters(msg.sender, 1);
            emit ObjectiveClaimed(msg.sender, objectiveId, 1, 0);
        } else if (objectiveId == 4) {
            shieldEngine.grantShieldCredits(msg.sender, 3);
            emit ObjectiveClaimed(msg.sender, objectiveId, 3, 0);
        } else if (objectiveId == 5) {
            shieldEngine.grantShieldCredits(msg.sender, 3);
            attackBoostEngine.grantBoosters(msg.sender, 3);
            emit ObjectiveClaimed(msg.sender, objectiveId, 6, 0);
        } else {
            if (specialization > 2) revert InvalidSpecialization();
            uint256 rewardLandId;
            (rewardLandTokenId, rewardLandId) = landNFT.mintRewardTo(msg.sender, seasonId);
            productionEngine.initializeRewardParcel(rewardLandTokenId, specialization);
            emit ObjectiveClaimed(msg.sender, objectiveId, 1, rewardLandId);
        }

    }
}
