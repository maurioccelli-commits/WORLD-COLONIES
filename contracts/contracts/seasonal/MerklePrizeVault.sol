// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

interface IMerkleSeasonManager {
    function owner() external view returns (address);
    function seasons(uint256 seasonId) external view returns (address token, uint64 startTime, uint64 endTime);
    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool);
    function seasonLandNFT(uint256 seasonId) external view returns (address);
}

interface IMerkleSeasonToken {
    function productionFinalized() external view returns (bool);
    function productionFinalizedBlock() external view returns (uint256);
    function rankingScoreOf(address account) external view returns (uint256);
    function burnForPrize(address account, uint256 amount) external;
}

interface IMerkleSeasonLandNFT {
    function purchasedLandCountOf(address account) external view returns (uint256);
}

/// @notice Holds season prize pools and verifies individually claimed off-chain ranking allocations.
contract MerklePrizeVault is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint64 public constant PRIZE_CLAIM_WINDOW = 30 days;
    uint64 public constant MERKLE_REVIEW_PERIOD = 24 hours;
    uint256 public constant MAX_WINNERS = 100;

    IERC20 public immutable wld;
    IMerkleSeasonManager public immutable seasonManager;

    mapping(address => bool) public authorizedSales;
    mapping(uint256 => mapping(address => bool)) public authorizedFinalizers;
    mapping(uint256 => mapping(address => bool)) public authorizedAuditors;
    mapping(uint256 => uint256) public prizePool;
    mapping(uint256 => uint256) public claimedAmount;
    mapping(uint256 => uint256) public winnerCount;
    mapping(uint256 => uint256) public snapshotBlock;
    mapping(uint256 => uint256) public publishedAt;
    mapping(uint256 => uint256) public totalAllocated;
    mapping(uint256 => bytes32) public merkleRoot;
    mapping(uint256 => bool) public rootPublished;
    mapping(uint256 => bool) public seasonFinalized;
    // Internal administrator attestations: ranking, wallets/eligibility, and prize calculations.
    mapping(uint256 => mapping(uint8 => bool)) public auditCheckPassed;
    mapping(uint256 => uint64) public finalizedAt;
    mapping(uint256 => bool) public expiredPrizesSwept;
    mapping(uint256 => mapping(address => bool)) public prizeClaimed;
    uint256 public totalAccounted;

    error ZeroAddress();
    error InvalidSeason();
    error InvalidAmount();
    error OnlyAuthorizedSale();
    error OnlyAuthorizedFinalizer();
    error OnlyAuthorizedAuditor();
    error AuditorCannotBeFinalizer();
    error FinalizerCannotBeAuditor();
    error MerkleReviewPeriodActive(uint256 availableAt);
    error InsufficientUnaccountedBalance();
    error AdminOwnerMismatch();
    error SeasonNotEnded();
    error ProductionNotFinalized();
    error ModulePaused();
    error RootAlreadyPublished();
    error InvalidRoot();
    error RootNotPublished();
    error AlreadyFinalized();
    error AlreadyClaimed();
    error NoPrize();
    error InvalidProof();
    error WinnerMustOwnParcel();
    error RankingScoreMismatch();
    error InvalidSnapshot();
    error InvalidWinnerCount();
    error ClaimWindowExpired();
    error PrizesAlreadySwept();
    error InvalidAuditCheck();
    error AuditChecksIncomplete();

    event SaleAuthorizationChanged(address indexed sale, bool authorized);
    event FinalizerAuthorizationChanged(uint256 indexed seasonId, address indexed finalizer, bool authorized);
    event AuditorAuthorizationChanged(uint256 indexed seasonId, address indexed auditor, bool authorized);
    event MerkleRootCancelled(uint256 indexed seasonId, bytes32 indexed previousRoot);
    event PrizeDepositRecorded(uint256 indexed seasonId, address indexed sale, uint256 amount);
    event MerkleRootPublished(uint256 indexed seasonId, bytes32 indexed root, uint256 snapshotBlock, uint256 winnerCount, uint256 totalAllocated);
    event SeasonPrizesFinalized(uint256 indexed seasonId, bytes32 indexed root, uint256 winnerCount, uint256 totalAllocated);
    event PrizeAuditCheckUpdated(uint256 indexed seasonId, uint8 indexed checkId, bool passed);
    event PrizeClaimed(uint256 indexed seasonId, address indexed winner, uint256 amount, uint256 rank);
    event ExpiredPrizesAssignedToAdmin(uint256 indexed seasonId, address indexed administrator, uint256 amount);

    modifier onlySeasonAdmin() {
        _checkOwner();
        if (owner() != seasonManager.owner()) revert AdminOwnerMismatch();
        _;
    }

    modifier onlySeasonAdminOrFinalizer(uint256 seasonId) {
        if (owner() != seasonManager.owner()) revert AdminOwnerMismatch();
        if (msg.sender != owner() && !authorizedFinalizers[seasonId][msg.sender]) revert OnlyAuthorizedFinalizer();
        _;
    }

    modifier onlySeasonAdminOrAuditor(uint256 seasonId) {
        if (owner() != seasonManager.owner()) revert AdminOwnerMismatch();
        if (msg.sender != owner() && !authorizedAuditors[seasonId][msg.sender]) revert OnlyAuthorizedAuditor();
        _;
    }

    constructor(address initialOwner, address wld_, address seasonManager_) Ownable(initialOwner) {
        if (initialOwner == address(0) || wld_ == address(0) || seasonManager_ == address(0)) revert ZeroAddress();
        wld = IERC20(wld_);
        seasonManager = IMerkleSeasonManager(seasonManager_);
        if (seasonManager.owner() != initialOwner) revert AdminOwnerMismatch();
    }

    function isSeasonConfigured(uint256 seasonId) external view returns (bool) {
        (address tokenAddress,,) = seasonManager.seasons(seasonId);
        return tokenAddress != address(0);
    }

    function isSeasonReady(uint256 seasonId) external view returns (bool) {
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        return tokenAddress != address(0) && block.timestamp < endTime && !rootPublished[seasonId] && !seasonFinalized[seasonId];
    }

    function setSaleAuthorization(address sale, bool authorized) external onlySeasonAdmin {
        if (sale == address(0)) revert ZeroAddress();
        authorizedSales[sale] = authorized;
        emit SaleAuthorizationChanged(sale, authorized);
    }

    function setAuthorizedFinalizer(uint256 seasonId, address finalizer, bool authorized) external onlySeasonAdmin {
        if (finalizer == address(0)) revert ZeroAddress();
        (address tokenAddress,,) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        if (authorized && authorizedAuditors[seasonId][finalizer]) revert FinalizerCannotBeAuditor();
        authorizedFinalizers[seasonId][finalizer] = authorized;
        emit FinalizerAuthorizationChanged(seasonId, finalizer, authorized);
    }

    /// @notice Grants a separate, revocable role to verify the published ranking snapshot.
    /// @dev Auditors can only attest the three audit checks; they cannot publish, cancel or finalize roots.
    function setAuthorizedAuditor(uint256 seasonId, address auditor, bool authorized) external onlySeasonAdmin {
        if (auditor == address(0)) revert ZeroAddress();
        (address tokenAddress,,) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        if (seasonFinalized[seasonId]) revert AlreadyFinalized();
        if (authorized && authorizedFinalizers[seasonId][auditor]) revert AuditorCannotBeFinalizer();
        bool wasAuthorized = authorizedAuditors[seasonId][auditor];
        authorizedAuditors[seasonId][auditor] = authorized;
        if (!authorized && wasAuthorized) {
            for (uint8 checkId = 0; checkId < 3; checkId++) {
                if (auditCheckPassed[seasonId][checkId]) {
                    auditCheckPassed[seasonId][checkId] = false;
                    emit PrizeAuditCheckUpdated(seasonId, checkId, false);
                }
            }
        }
        emit AuditorAuthorizationChanged(seasonId, auditor, authorized);
    }

    function recordDeposit(uint256 seasonId, uint256 amount) external {
        if (!authorizedSales[msg.sender]) revert OnlyAuthorizedSale();
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0) || block.timestamp >= endTime || rootPublished[seasonId]) revert InvalidSeason();
        if (amount == 0) revert InvalidAmount();
        if (wld.balanceOf(address(this)) < totalAccounted + amount) revert InsufficientUnaccountedBalance();
        totalAccounted += amount;
        prizePool[seasonId] += amount;
        emit PrizeDepositRecorded(seasonId, msg.sender, amount);
    }

    /// @notice Commits the indexer's deterministic allocation; claims remain locked during independent audit and the 24-hour review.
    function publishMerkleRoot(
        uint256 seasonId,
        bytes32 root,
        uint256 snapshotBlock_,
        uint256 winners,
        uint256 allocated
    ) external onlySeasonAdminOrFinalizer(seasonId) {
        if (!seasonManager.isModuleOperational(seasonId, 5) || !seasonManager.isModuleOperational(seasonId, 6)) revert ModulePaused();
        (address tokenAddress,, uint64 endTime) = seasonManager.seasons(seasonId);
        if (tokenAddress == address(0)) revert InvalidSeason();
        if (block.timestamp < endTime) revert SeasonNotEnded();
        IMerkleSeasonToken seasonToken = IMerkleSeasonToken(tokenAddress);
        if (!seasonToken.productionFinalized()) revert ProductionNotFinalized();
        if (rootPublished[seasonId]) revert RootAlreadyPublished();
        uint256 finalizedBlock = seasonToken.productionFinalizedBlock();
        if (snapshotBlock_ == 0 || snapshotBlock_ > block.number || snapshotBlock_ < finalizedBlock) revert InvalidSnapshot();
        if (winners > MAX_WINNERS) revert InvalidWinnerCount();
        if (winners == 0) {
            if (root != bytes32(0) || allocated != 0) revert InvalidRoot();
        } else {
            // When winners exist, the indexer must redistribute the complete pool among occupied ranks.
            if (root == bytes32(0) || allocated != prizePool[seasonId]) revert InvalidRoot();
        }
        merkleRoot[seasonId] = root;
        snapshotBlock[seasonId] = snapshotBlock_;
        winnerCount[seasonId] = winners;
        totalAllocated[seasonId] = allocated;
        publishedAt[seasonId] = block.timestamp;
        rootPublished[seasonId] = true;
        emit MerkleRootPublished(seasonId, root, snapshotBlock_, winners, allocated);
    }

    /// @notice Lets the administrator cancel an unfinalized root so a corrected root can be published.
    function cancelMerkleRoot(uint256 seasonId) external onlySeasonAdmin {
        if (!rootPublished[seasonId]) revert RootNotPublished();
        if (seasonFinalized[seasonId]) revert AlreadyFinalized();
        bytes32 previousRoot = merkleRoot[seasonId];
        rootPublished[seasonId] = false;
        merkleRoot[seasonId] = bytes32(0);
        snapshotBlock[seasonId] = 0;
        winnerCount[seasonId] = 0;
        publishedAt[seasonId] = 0;
        totalAllocated[seasonId] = 0;
        for (uint8 checkId = 0; checkId < 3; checkId++) {
            auditCheckPassed[seasonId][checkId] = false;
            emit PrizeAuditCheckUpdated(seasonId, checkId, false);
        }
        emit MerkleRootCancelled(seasonId, previousRoot);
    }

    /// @notice Records one auditor verification; the owner retains an emergency override.
    /// @dev checkId: 0=ranking, 1=wallets/eligibility, 2=prize calculations. False revokes a prior approval.
    function setAuditCheck(uint256 seasonId, uint8 checkId, bool passed) external onlySeasonAdminOrAuditor(seasonId) {
        if (checkId > 2) revert InvalidAuditCheck();
        if (!rootPublished[seasonId]) revert RootNotPublished();
        if (seasonFinalized[seasonId]) revert AlreadyFinalized();
        auditCheckPassed[seasonId][checkId] = passed;
        emit PrizeAuditCheckUpdated(seasonId, checkId, passed);
    }

    /// @notice Enables individual claims only after all three checks pass and the 24-hour review expires.
    function finalizeSeason(uint256 seasonId) external onlySeasonAdminOrFinalizer(seasonId) {
        if (!seasonManager.isModuleOperational(seasonId, 5) || !seasonManager.isModuleOperational(seasonId, 6)) revert ModulePaused();
        if (!rootPublished[seasonId]) revert RootNotPublished();
        if (seasonFinalized[seasonId]) revert AlreadyFinalized();
        if (!auditCheckPassed[seasonId][0] || !auditCheckPassed[seasonId][1] || !auditCheckPassed[seasonId][2]) revert AuditChecksIncomplete();
        uint256 availableAt = publishedAt[seasonId] + MERKLE_REVIEW_PERIOD;
        if (block.timestamp < availableAt) revert MerkleReviewPeriodActive(availableAt);
        (, , uint64 endTime) = seasonManager.seasons(seasonId);
        finalizedAt[seasonId] = endTime;
        seasonFinalized[seasonId] = true;
        emit SeasonPrizesFinalized(seasonId, merkleRoot[seasonId], winnerCount[seasonId], totalAllocated[seasonId]);
    }

    /// @notice Claims a single Merkle allocation. The proof binds season, wallet, earned ranking points, rank and amount.
    function claimPrize(
        uint256 seasonId,
        uint256 rankingScore,
        uint256 rank,
        uint256 amount,
        bytes32[] calldata proof
    ) external nonReentrant {
        if (!seasonManager.isModuleOperational(seasonId, 7)) revert ModulePaused();
        if (!seasonFinalized[seasonId]) revert RootNotPublished();
        if (expiredPrizesSwept[seasonId] || block.timestamp > uint256(finalizedAt[seasonId]) + PRIZE_CLAIM_WINDOW) revert ClaimWindowExpired();
        if (prizeClaimed[seasonId][msg.sender]) revert AlreadyClaimed();
        if (amount == 0 || rank == 0 || rank > winnerCount[seasonId]) revert NoPrize();

        (address tokenAddress,,) = seasonManager.seasons(seasonId);
        address landAddress = seasonManager.seasonLandNFT(seasonId);
        if (
            tokenAddress == address(0) || landAddress == address(0) ||
            IMerkleSeasonLandNFT(landAddress).purchasedLandCountOf(msg.sender) == 0
        ) revert WinnerMustOwnParcel();

        // Score is earned through effective production claims and valid thefts. The
        // winner must burn exactly that many season tokens to receive the WLD allocation.
        bytes32 leaf = keccak256(abi.encode(seasonId, snapshotBlock[seasonId], msg.sender, rankingScore, rank, amount));
        if (!MerkleProof.verify(proof, merkleRoot[seasonId], leaf)) revert InvalidProof();
        if (IMerkleSeasonToken(tokenAddress).rankingScoreOf(msg.sender) != rankingScore) revert RankingScoreMismatch();
        if (claimedAmount[seasonId] + amount > totalAllocated[seasonId] || amount > totalAccounted) revert InvalidAmount();

        // Both operations are atomic: a failed burn or WLD transfer reverts the whole claim.
        prizeClaimed[seasonId][msg.sender] = true;
        claimedAmount[seasonId] += amount;
        totalAccounted -= amount;
        IMerkleSeasonToken(tokenAddress).burnForPrize(msg.sender, rankingScore);
        wld.safeTransfer(msg.sender, amount);
        emit PrizeClaimed(seasonId, msg.sender, amount, rank);
    }

    /// @notice Assigns all unclaimed prize allocations to the administrator 30 days after season close.
    function sweepExpiredPrizes(uint256 seasonId) external nonReentrant {
        if (!seasonFinalized[seasonId]) revert RootNotPublished();
        if (expiredPrizesSwept[seasonId]) revert PrizesAlreadySwept();
        if (block.timestamp <= uint256(finalizedAt[seasonId]) + PRIZE_CLAIM_WINDOW) revert ClaimWindowExpired();
        expiredPrizesSwept[seasonId] = true;
        // Includes both unpaid winner allocations and vacant/unallocated prize shares.
        uint256 unclaimed = prizePool[seasonId] - claimedAmount[seasonId];
        if (unclaimed != 0) {
            totalAccounted -= unclaimed;
            address administrator = seasonManager.owner();
            wld.safeTransfer(administrator, unclaimed);
            emit ExpiredPrizesAssignedToAdmin(seasonId, administrator, unclaimed);
        }
    }

    function verifyPrize(
        uint256 seasonId,
        address account,
        uint256 rankingScore,
        uint256 rank,
        uint256 amount,
        bytes32[] calldata proof
    ) external view returns (bool) {
        bytes32 leaf = keccak256(abi.encode(seasonId, snapshotBlock[seasonId], account, rankingScore, rank, amount));
        return rootPublished[seasonId] && MerkleProof.verify(proof, merkleRoot[seasonId], leaf);
    }
}
