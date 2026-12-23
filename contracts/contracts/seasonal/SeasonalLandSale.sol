// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface ISaleSeasonRouter {
    function nextSeasonForSale() external view returns (uint256);
    function isGamePaused() external view returns (bool);
}

interface IPrizeVaultRecorder {
    function isSeasonReady(uint256 seasonId) external view returns (bool);
    function recordDeposit(uint256 seasonId, uint256 amount) external;
}

interface ISeasonalLandNFT {
    function mintTo(address recipient, uint256 seasonId, uint256 landId) external;
    function totalMintedForSeason(uint256 seasonId) external view returns (uint256);
    function saleMintedForSeason(uint256 seasonId) external view returns (uint256);
    function saleLandsForSeason(uint256 seasonId) external view returns (uint256);
    function maxLandsForSeason(uint256 seasonId) external view returns (uint256);
    function tokenIdForSeason(uint256 seasonId, uint256 landId) external pure returns (uint256);
}

/// @notice Primary land sale. Splits every WLD payment atomically: 70/20/10.
contract SeasonalLandSale is Ownable, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    uint256 public constant PRIZE_BPS = 7_000;
    uint256 public constant DEVELOPMENT_BPS = 2_000;
    uint256 public constant BPS_DENOMINATOR = 10_000;

    IERC20 public immutable wld;
    ISeasonalLandNFT public immutable landNFT;
    ISaleSeasonRouter public immutable seasonManager;
    address public immutable prizeVault;
    address public immutable developmentTreasury;
    address public immutable creatorTreasury;
    uint256 public immutable landPrice;

    bool public saleStarted;

    error ZeroAddress();
    error InvalidPrice();
    error SaleAlreadyStarted();
    error SaleNotStarted();
    error SoldOut();
    error InvalidPrizeSeason();
    error GamePaused();

    event SaleStarted(uint256 indexed landPrice);
    event LandPurchased(
        address indexed buyer,
        uint256 indexed landId,
        uint256 indexed prizeSeasonId,
        uint256 totalPaid,
        uint256 prizeAmount,
        uint256 developmentAmount,
        uint256 creatorAmount
    );

    constructor(
        address initialOwner,
        address wld_,
        address landNFT_,
        address seasonManager_,
        address prizeVault_,
        address developmentTreasury_,
        address creatorTreasury_,
        uint256 landPrice_
    ) Ownable(initialOwner) {
        if (
            initialOwner == address(0) ||
            wld_ == address(0) ||
            landNFT_ == address(0) ||
            seasonManager_ == address(0) ||
            prizeVault_ == address(0) ||
            developmentTreasury_ == address(0) ||
            creatorTreasury_ == address(0)
        ) revert ZeroAddress();
        if (landPrice_ != 1 ether) revert InvalidPrice();

        wld = IERC20(wld_);
        landNFT = ISeasonalLandNFT(landNFT_);
        seasonManager = ISaleSeasonRouter(seasonManager_);
        prizeVault = prizeVault_;
        developmentTreasury = developmentTreasury_;
        creatorTreasury = creatorTreasury_;
        landPrice = landPrice_;
    }

    /// @notice Starts the sale once. Price and destinations are immutable.
    function startSale() external onlyOwner {
        if (saleStarted) revert SaleAlreadyStarted();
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

    /// @notice Buys the next available parcel and routes the prize share to the current/next season.
    function buyLand() external nonReentrant whenNotPaused returns (uint256 landId) {
        if (!saleStarted) revert SaleNotStarted();
        if (seasonManager.isGamePaused()) revert GamePaused();

        uint256 prizeSeasonId = seasonManager.nextSeasonForSale();
        if (prizeSeasonId == 0 || !IPrizeVaultRecorder(prizeVault).isSeasonReady(prizeSeasonId)) {
            revert InvalidPrizeSeason();
        }
        uint256 minted = landNFT.totalMintedForSeason(prizeSeasonId);
        if (minted >= landNFT.maxLandsForSeason(prizeSeasonId) || landNFT.saleMintedForSeason(prizeSeasonId) >= landNFT.saleLandsForSeason(prizeSeasonId)) {
            revert SoldOut();
        }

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

        uint256 seasonLocalLandId = minted + 1;
        landId = landNFT.tokenIdForSeason(prizeSeasonId, seasonLocalLandId);
        landNFT.mintTo(msg.sender, prizeSeasonId, seasonLocalLandId);

        emit LandPurchased(
            msg.sender,
            landId,
            prizeSeasonId,
            amount,
            prizeAmount,
            developmentAmount,
            creatorAmount
        );
    }
}
