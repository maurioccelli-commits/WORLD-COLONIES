// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IPrizeVaultRecorder {
    function isSeasonConfigured(uint256 seasonId) external view returns (bool);
    function isSeasonReady(uint256 seasonId) external view returns (bool);
    function recordDeposit(uint256 seasonId, uint256 amount) external;
}

interface ISeasonalLandNFT {
    function mintTo(address recipient, uint256 landId) external;
    function totalMinted() external view returns (uint256);
    function MAX_LANDS() external view returns (uint256);
}

/// @notice Primary land sale. Splits every WLD payment atomically: 70/20/10.
contract SeasonalLandSale is Ownable, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    uint256 public constant PRIZE_BPS = 7_000;
    uint256 public constant DEVELOPMENT_BPS = 2_000;
    uint256 public constant BPS_DENOMINATOR = 10_000;

    IERC20 public immutable wld;
    ISeasonalLandNFT public immutable landNFT;
    address public immutable prizeVault;
    address public immutable developmentTreasury;
    address public immutable creatorTreasury;
    uint256 public immutable landPrice;

    bool public saleStarted;
    uint256 public prizeSeasonId;
    bool public prizeSeasonConfigured;

    error ZeroAddress();
    error InvalidPrice();
    error SaleAlreadyStarted();
    error SaleNotStarted();
    error SoldOut();
    error PrizeSeasonNotConfigured();
    error PrizeSeasonAlreadyConfigured();
    error InvalidPrizeSeason();

    event SaleStarted(uint256 indexed landPrice);
    event PrizeSeasonConfigured(uint256 indexed seasonId);
    event LandPurchased(
        address indexed buyer,
        uint256 indexed landId,
        uint256 totalPaid,
        uint256 prizeAmount,
        uint256 developmentAmount,
        uint256 creatorAmount
    );

    constructor(
        address initialOwner,
        address wld_,
        address landNFT_,
        address prizeVault_,
        address developmentTreasury_,
        address creatorTreasury_,
        uint256 landPrice_
    ) Ownable(initialOwner) {
        if (
            initialOwner == address(0) ||
            wld_ == address(0) ||
            landNFT_ == address(0) ||
            prizeVault_ == address(0) ||
            developmentTreasury_ == address(0) ||
            creatorTreasury_ == address(0)
        ) revert ZeroAddress();
        if (landPrice_ == 0) revert InvalidPrice();

        wld = IERC20(wld_);
        landNFT = ISeasonalLandNFT(landNFT_);
        prizeVault = prizeVault_;
        developmentTreasury = developmentTreasury_;
        creatorTreasury = creatorTreasury_;
        landPrice = landPrice_;
    }

    /// @notice Assigns all primary-sale prize contributions to one season before opening the sale.
    function setPrizeSeason(uint256 seasonId) external onlyOwner {
        if (saleStarted) revert SaleAlreadyStarted();
        if (prizeSeasonConfigured) revert PrizeSeasonAlreadyConfigured();
        if (!IPrizeVaultRecorder(prizeVault).isSeasonConfigured(seasonId)) revert InvalidPrizeSeason();
        if (!IPrizeVaultRecorder(prizeVault).isSeasonReady(seasonId)) revert InvalidPrizeSeason();
        prizeSeasonId = seasonId;
        prizeSeasonConfigured = true;
        emit PrizeSeasonConfigured(seasonId);
    }

    /// @notice Starts the sale once. Price and destinations are immutable.
    function startSale() external onlyOwner {
        if (saleStarted) revert SaleAlreadyStarted();
        if (!prizeSeasonConfigured) revert PrizeSeasonNotConfigured();
        saleStarted = true;
        emit SaleStarted(landPrice);
    }

    /// @notice Emergency pause; cannot change price, destinations, or collected funds.
    function pauseSale() external onlyOwner {
        _pause();
    }

    function resumeSale() external onlyOwner {
        _unpause();
    }

    /// @notice Buys the next available parcel ID, starting at 1.
    function buyLand() external nonReentrant whenNotPaused returns (uint256 landId) {
        if (!saleStarted) revert SaleNotStarted();

        uint256 minted = landNFT.totalMinted();
        if (minted >= landNFT.MAX_LANDS()) revert SoldOut();

        uint256 amount = landPrice;
        uint256 prizeAmount = (amount * PRIZE_BPS) / BPS_DENOMINATOR;
        uint256 developmentAmount = (amount * DEVELOPMENT_BPS) / BPS_DENOMINATOR;
        // Creator receives the remainder so the split always equals the exact payment.
        uint256 creatorAmount = amount - prizeAmount - developmentAmount;

        wld.safeTransferFrom(msg.sender, address(this), amount);
        wld.safeTransfer(prizeVault, prizeAmount);
        IPrizeVaultRecorder(prizeVault).recordDeposit(prizeSeasonId, prizeAmount);
        wld.safeTransfer(developmentTreasury, developmentAmount);
        wld.safeTransfer(creatorTreasury, creatorAmount);

        landId = minted + 1;
        landNFT.mintTo(msg.sender, landId);

        emit LandPurchased(
            msg.sender,
            landId,
            amount,
            prizeAmount,
            developmentAmount,
            creatorAmount
        );
    }
}
