// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IAvatarGameClock {
    function gameTimestamp() external view returns (uint64);
    function isGamePaused() external view returns (bool);
}

/// @notice WLD-purchased, one-use attack rights. Unused rights expire six hours after the first attack.
contract AvatarShop is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint64 public constant ATTACK_WINDOW = 6 hours;
    IERC20 public immutable wld;
    IAvatarGameClock public immutable seasonManager;
    address public combatEngine;
    address public revenueRecipient;
    uint256 public avatarPrice;
    bool public salesEnabled;
    bool public configurationLocked;

    mapping(address => uint256) public availableAvatars;
    mapping(address => uint64) public windowStartedAt;
    mapping(address => uint64) public windowEndsAt;

    error ZeroAddress();
    error InvalidPrice();
    error SalesDisabled();
    error InvalidQuantity();
    error CombatEngineAlreadyConfigured();
    error OnlyCombatEngine();
    error NoAvatarsAvailable();
    error ConfigurationLocked();
    error GamePaused();

    event AvatarPriceConfigured(uint256 price);
    event AvatarRevenueRecipientConfigured(address indexed recipient);
    event AvatarSalesEnabled(bool enabled);
    event AvatarPurchased(address indexed buyer, uint256 quantity, uint256 totalPaid);
    event AvatarConsumed(address indexed player, uint256 remaining, uint64 windowEndsAt);
    event UnusedAvatarsExpired(address indexed player, uint256 quantity);

    constructor(address initialOwner, address wld_, address seasonManager_) Ownable(initialOwner) {
        if (initialOwner == address(0) || wld_ == address(0) || seasonManager_ == address(0)) revert ZeroAddress();
        wld = IERC20(wld_);
        seasonManager = IAvatarGameClock(seasonManager_);
    }

    function setAvatarPrice(uint256 price) external onlyOwner {
        if (configurationLocked) revert ConfigurationLocked();
        if (price == 0) revert InvalidPrice();
        avatarPrice = price;
        emit AvatarPriceConfigured(price);
    }

    function setRevenueRecipient(address recipient) external onlyOwner {
        if (salesEnabled) revert ConfigurationLocked();
        if (recipient == address(0)) revert ZeroAddress();
        revenueRecipient = recipient;
        emit AvatarRevenueRecipientConfigured(recipient);
    }

    function enableSales() external onlyOwner {
        if (avatarPrice == 0 || revenueRecipient == address(0)) revert ConfigurationLocked();
        configurationLocked = true;
        salesEnabled = true;
        emit AvatarSalesEnabled(true);
    }

    function disableSales() external onlyOwner {
        salesEnabled = false;
        emit AvatarSalesEnabled(false);
    }

    function setCombatEngine(address engine) external onlyOwner {
        if (configurationLocked) revert ConfigurationLocked();
        if (combatEngine != address(0)) revert CombatEngineAlreadyConfigured();
        if (engine == address(0)) revert ZeroAddress();
        combatEngine = engine;
    }

    /// @notice Buys any positive quantity. Purchases during an active window expire with that same window.
    function buyAvatars(uint256 quantity) external nonReentrant {
        if (!salesEnabled) revert SalesDisabled();
        if (seasonManager.isGamePaused()) revert GamePaused();
        if (quantity == 0) revert InvalidQuantity();
        _syncWindow(msg.sender);
        uint256 total = quantity * avatarPrice;
        wld.safeTransferFrom(msg.sender, revenueRecipient, total);
        availableAvatars[msg.sender] += quantity;
        emit AvatarPurchased(msg.sender, quantity, total);
    }

    /// @notice Consumes exactly one avatar and starts the six-hour timer on the first attack.
    function consumeAvatar(address player) external returns (uint64 windowStart) {
        if (msg.sender != combatEngine || combatEngine == address(0)) revert OnlyCombatEngine();
        if (seasonManager.isGamePaused()) revert GamePaused();
        _syncWindow(player);
        if (windowStartedAt[player] == 0) {
            windowStartedAt[player] = seasonManager.gameTimestamp();
            windowEndsAt[player] = uint64(seasonManager.gameTimestamp() + ATTACK_WINDOW);
        }
        if (seasonManager.gameTimestamp() >= windowEndsAt[player]) revert NoAvatarsAvailable();
        if (availableAvatars[player] == 0) revert NoAvatarsAvailable();

        availableAvatars[player] -= 1;
        windowStart = windowStartedAt[player];
        emit AvatarConsumed(player, availableAvatars[player], windowEndsAt[player]);
    }

    function remainingAvatars(address player) external view returns (uint256) {
        if (windowEndsAt[player] != 0 && seasonManager.gameTimestamp() >= windowEndsAt[player]) return 0;
        return availableAvatars[player];
    }

    function _syncWindow(address player) internal {
        uint64 endsAt = windowEndsAt[player];
        if (endsAt == 0 || seasonManager.gameTimestamp() < endsAt) return;
        uint256 expired = availableAvatars[player];
        availableAvatars[player] = 0;
        delete windowStartedAt[player];
        delete windowEndsAt[player];
        if (expired != 0) emit UnusedAvatarsExpired(player, expired);
    }
}
