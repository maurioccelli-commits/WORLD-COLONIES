// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

interface IShieldLand {
    function ownerOf(uint256 tokenId) external view returns (address);
    function seasonOfLand(uint256 tokenId) external view returns (uint256);
}

interface IShieldSeasonManager {
    function isSeasonActive(uint256 seasonId) external view returns (bool);
    function gameTimestamp() external view returns (uint64);
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
}

interface IShieldSeasonToken {
    function burnForUpgrade(address account, uint256 amount) external;
}

/// @notice Three-hour parcel shields with rolling 24-hour limits and reward-credit support.
contract ShieldEngine is Ownable, ReentrancyGuard {
    uint64 public constant SHIELD_DURATION = 3 hours;
    uint64 public constant COOLDOWN_AFTER_END = 6 hours;
    uint64 public constant ROLLING_WINDOW = 24 hours;
    uint8 public constant MAX_ACTIVATIONS_PER_WINDOW = 2;
    uint256 public constant TOKEN_COST = 10 ether;

    IShieldLand public immutable landNFT;
    IShieldSeasonManager public immutable seasonManager;
    IShieldSeasonToken public immutable seasonToken;
    uint256 public immutable seasonId;

    mapping(uint256 => uint64) public shieldActiveUntil;
    mapping(uint256 => uint64) public lastShieldEnd;
    mapping(uint256 => uint64[2]) private _activationTimes;
    mapping(address => uint256) public shieldCredits;
    mapping(address => bool) public rewardModules;

    error ZeroAddress();
    error InvalidSeason();
    error SeasonNotActive();
    error WrongSeasonLand();
    error OnlyLandOwner();
    error ShieldAlreadyActive();
    error ShieldCooldown();
    error ShieldLimitReached();
    error InvalidAmount();
    error OnlyRewardModule();

    event ShieldActivated(address indexed player, uint256 indexed landId, uint64 activeUntil, bool usedRewardCredit);
    event ShieldCreditGranted(address indexed player, uint256 amount);
    event RewardModuleConfigured(address indexed module, bool enabled);

    constructor(address initialOwner, address landNFT_, address seasonManager_, uint256 seasonId_)
        Ownable(initialOwner)
    {
        if (initialOwner == address(0) || landNFT_ == address(0) || seasonManager_ == address(0)) revert ZeroAddress();
        (address tokenAddress, uint64 startTime, uint64 endTime) =
            IShieldSeasonManager(seasonManager_).seasons(seasonId_);
        if (tokenAddress == address(0) || endTime <= startTime) revert InvalidSeason();

        landNFT = IShieldLand(landNFT_);
        seasonManager = IShieldSeasonManager(seasonManager_);
        seasonToken = IShieldSeasonToken(tokenAddress);
        seasonId = seasonId_;
    }

    function setRewardModule(address module, bool enabled) external onlyOwner {
        if (module == address(0)) revert ZeroAddress();
        rewardModules[module] = enabled;
        emit RewardModuleConfigured(module, enabled);
    }

    function grantShieldCredits(address player, uint256 amount) external {
        if (msg.sender != owner() && !rewardModules[msg.sender]) revert OnlyRewardModule();
        if (player == address(0)) revert ZeroAddress();
        if (amount == 0) revert InvalidAmount();
        shieldCredits[player] += amount;
        emit ShieldCreditGranted(player, amount);
    }

    function activateShield(uint256 landId) external nonReentrant {
        if (!seasonManager.isSeasonActive(seasonId)) revert SeasonNotActive();
        if (landNFT.ownerOf(landId) != msg.sender) revert OnlyLandOwner();
        if (landNFT.seasonOfLand(landId) != seasonId) revert WrongSeasonLand();

        uint64 activeUntil = shieldActiveUntil[landId];
        uint64 nowGame = seasonManager.gameTimestamp();
        if (activeUntil != 0 && nowGame < activeUntil) revert ShieldAlreadyActive();
        if (activeUntil != 0 && nowGame >= activeUntil) lastShieldEnd[landId] = activeUntil;
        if (lastShieldEnd[landId] != 0 && nowGame < uint256(lastShieldEnd[landId]) + COOLDOWN_AFTER_END) {
            revert ShieldCooldown();
        }

        uint64 nowGame = seasonManager.gameTimestamp();
        uint64 cutoff = nowGame > ROLLING_WINDOW ? uint64(nowGame - ROLLING_WINDOW) : 0;
        uint64[2] storage times = _activationTimes[landId];
        uint8 recent;
        if (times[0] > cutoff) recent++;
        if (times[1] > cutoff) recent++;
        if (recent >= MAX_ACTIVATIONS_PER_WINDOW) revert ShieldLimitReached();

        bool usedRewardCredit = shieldCredits[msg.sender] != 0;
        if (usedRewardCredit) {
            shieldCredits[msg.sender] -= 1;
        } else {
            seasonToken.burnForUpgrade(msg.sender, TOKEN_COST);
        }

        if (times[0] <= cutoff) {
            times[0] = nowGame;
        } else if (times[1] <= cutoff) {
            times[1] = nowGame;
        } else {
            times[0] = times[1];
            times[1] = uint64(block.timestamp);
        }

        uint64 endsAt = uint64(nowGame + SHIELD_DURATION);
        shieldActiveUntil[landId] = endsAt;
        emit ShieldActivated(msg.sender, landId, endsAt, usedRewardCredit);
    }

    function isShieldActive(uint256 landId) external view returns (bool) {
        return seasonManager.gameTimestamp() < shieldActiveUntil[landId];
    }

    function activationsInLast24Hours(uint256 landId) external view returns (uint256 count) {
        uint64 nowGame = seasonManager.gameTimestamp();
        uint64 cutoff = nowGame > ROLLING_WINDOW ? uint64(nowGame - ROLLING_WINDOW) : 0;
        uint64[2] storage times = _activationTimes[landId];
        if (times[0] > cutoff) count++;
        if (times[1] > cutoff) count++;
    }
}
