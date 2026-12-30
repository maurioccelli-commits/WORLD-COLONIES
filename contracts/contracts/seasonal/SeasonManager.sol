// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "./SeasonToken.sol";

interface ISeasonRankingEngineConfig {
    function seasonId() external view returns (uint256);
    function seasonManager() external view returns (address);
    function seasonToken() external view returns (address);
}

interface ISeasonEventEngineConfig {
    function seasonManager() external view returns (address);
    function owner() external view returns (address);
}

interface ISeasonProductionClosure {
    function seasonId() external view returns (uint256);
    function landNFT() external view returns (address);
    function seasonManager() external view returns (address);
    function productionFinalized() external view returns (bool);
}

interface ISeasonCollectionIdentity {
    function seasonId() external view returns (uint256);
    function seasonIdentityConfigured() external view returns (bool);
}

interface ISeasonMerklePrizeClosure {
    function seasonManager() external view returns (address);
    function seasonFinalized(uint256 seasonId) external view returns (bool);
}

/// @notice Creates sequential, non-overlapping seasons with configurable whole-day durations.
/// @dev Each season is divided into three equal, timestamp-based gameplay phases.
contract SeasonManager is Ownable {
    uint64 public constant SECONDS_PER_DAY = 1 days;

    enum SeasonState { None, Scheduled, Active, Ended, Presale }
    enum SeasonPhase { NotStarted, Production, ProductionAndAttacks, TotalWar, Ended }

    enum Module { LandSales, AvatarSales, Production, Combat, Upgrades, Ranking, PrizeProcessing, PrizeClaims, AdminGrants, Consumables }
    enum ModuleState { Active, Paused, Disabled, Completed }
    uint8 public constant AVATAR_SALES_PHASE_INDEX = 1;

    struct Season {
        address token;
        uint64 startTime;
        uint64 endTime;
    }

    struct SeasonPrices {
        uint256 landPrice;
        uint256 avatarPrice;
        uint256 shieldPrice;
        uint256 attackBoostPrice;
    }


    uint256 public seasonCount;
    mapping(uint256 => SeasonPrices) private _seasonPrices;
    mapping(uint256 => Season) public seasons;
    mapping(uint256 => uint64) public presaleStartTimeOf;
    mapping(uint256 => address) public eventEngineForSeason;

    mapping(uint256 => mapping(Module => ModuleState)) public moduleStates;
    mapping(uint256 => mapping(Module => bool)) public moduleStateConfigured;
    bool public emergencyPaused;
    uint256 public activeLandSalesSeason;
    mapping(uint256 => bool) public avatarSalesOpened;
    mapping(uint256 => address) public productionEngineForSeason;
    mapping(uint256 => address) public seasonLandNFT;
    mapping(uint256 => address) public seasonAvatarNFT;
    mapping(uint256 => address) public prizeVaultForSeason;

    error ZeroAddress();
    error InvalidStartTime();
    error InvalidSeasonDuration();
    error InvalidSeasonPrices();
    error SeasonDurationOverflow();
    error SeasonOverlap();
    error UnknownSeason();
    error ConfigurationLocked();
    error RankingEngineAlreadyConfigured();
    error EventEngineAlreadyConfigured();
    error InvalidEventEngine();
    error InvalidModule();
    error InvalidRankingEngine();
    error InvalidModuleState();
    error UseExplicitSaleOpening();
    error SaleWindowClosed();
    error SaleWindowNotStarted();
    error PreviousSeasonNotFinalized();
    error InvalidClosureModules();
    error AnotherSaleWindowActive();

    event SeasonCreated(uint256 indexed seasonId, address indexed token, uint64 startTime, uint64 endTime);
    event SeasonPresaleConfigured(uint256 indexed seasonId, uint64 presaleStartTime, uint64 seasonStartTime, uint64 presaleDays);
    event SeasonPricesConfigured(uint256 indexed seasonId, uint256 landPrice, uint256 avatarPrice, uint256 shieldPrice, uint256 attackBoostPrice);
    event SeasonRankingEngineConfigured(uint256 indexed seasonId, address indexed rankingEngine);
    event SeasonAvatarNFTConfigured(uint256 indexed seasonId, address indexed avatarNFT);
    event SeasonEventEngineConfigured(uint256 indexed seasonId, address indexed eventEngine);
    event SeasonModuleConfigured(uint256 indexed seasonId, address indexed module, bool canMint, bool canMoveEligible);
    event ModuleStateChanged(address indexed administrator, uint256 indexed seasonId, Module indexed module, ModuleState previousState, ModuleState newState, uint64 timestamp, bytes32 reasonHash);
    event EmergencyPauseChanged(address indexed administrator, bool paused, uint64 timestamp, bytes32 reasonHash);
    event LandSalesOpened(uint256 indexed seasonId, address indexed administrator);
    event AvatarSalesOpened(uint256 indexed seasonId, address indexed administrator);
    event SeasonClosureModulesConfigured(uint256 indexed seasonId, address productionEngine, address prizeVault);

    constructor(address initialOwner) Ownable(initialOwner) {
        if (initialOwner == address(0)) revert ZeroAddress();
    }

    /// @notice Creates a season with an independent parcel presale immediately before its start.
    /// @dev The season clock and all gameplay phases begin only at startTime.
    function createSeason(
        string calldata tokenName,
        string calldata tokenSymbol,
        uint64 startTime,
        uint64 durationDays,
        uint64 presaleDays
    ) external onlyOwner returns (uint256 seasonId, address tokenAddress) {
        return _createSeason(tokenName, tokenSymbol, startTime, durationDays, presaleDays);
    }

    function _createSeason(string calldata tokenName, string calldata tokenSymbol, uint64 startTime, uint64 durationDays, uint64 presaleDays)
        internal returns (uint256 seasonId, address tokenAddress)
    {
        if (durationDays == 0 || presaleDays > 30) revert InvalidSeasonDuration();
        if (durationDays > type(uint64).max / SECONDS_PER_DAY || presaleDays > type(uint64).max / SECONDS_PER_DAY) revert SeasonDurationOverflow();
        uint64 presaleSeconds = presaleDays * SECONDS_PER_DAY;
        if (startTime <= block.timestamp || startTime < presaleSeconds) revert InvalidStartTime();
        uint64 presaleStart = startTime - presaleSeconds;
        if (presaleStart <= block.timestamp) revert InvalidStartTime();
        if (seasonCount != 0 && presaleStart < seasons[seasonCount].endTime) revert SeasonOverlap();

        uint64 durationSeconds = durationDays * SECONDS_PER_DAY;
        if (startTime > type(uint64).max - durationSeconds) revert SeasonDurationOverflow();

        seasonId = ++seasonCount;
        uint64 endTime = startTime + durationSeconds;
        SeasonToken token = new SeasonToken(address(this), seasonId, tokenName, tokenSymbol);
        tokenAddress = address(token);
        seasons[seasonId] = Season({token: tokenAddress, startTime: startTime, endTime: endTime});
        presaleStartTimeOf[seasonId] = presaleStart;
        emit SeasonPresaleConfigured(seasonId, presaleStart, startTime, presaleDays);
        emit SeasonCreated(seasonId, tokenAddress, startTime, endTime);
    }

    /// @notice Sets all WLD prices selected by the administrator. No prices are defaulted; they freeze when presale starts.
    function setSeasonPrices(uint256 seasonId, uint256 landPrice, uint256 avatarPrice, uint256 shieldPrice, uint256 attackBoostPrice) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= presaleStartTimeOf[seasonId]) revert ConfigurationLocked();
        if (landPrice == 0 || avatarPrice == 0 || shieldPrice == 0 || attackBoostPrice == 0) revert InvalidSeasonPrices();
        _seasonPrices[seasonId] = SeasonPrices(landPrice, avatarPrice, shieldPrice, attackBoostPrice);
        emit SeasonPricesConfigured(seasonId, landPrice, avatarPrice, shieldPrice, attackBoostPrice);
    }

    function landPriceOf(uint256 seasonId) external view returns (uint256) { return _seasonPrices[seasonId].landPrice; }
    function avatarPriceOf(uint256 seasonId) external view returns (uint256) { return _seasonPrices[seasonId].avatarPrice; }
    function shieldPriceOf(uint256 seasonId) external view returns (uint256) { return _seasonPrices[seasonId].shieldPrice; }
    function attackBoostPriceOf(uint256 seasonId) external view returns (uint256) { return _seasonPrices[seasonId].attackBoostPrice; }

    /// @notice Returns the phase for an arbitrary timestamp, including historical timestamps.
    function phaseAt(uint256 seasonId, uint64 timestamp) public view returns (SeasonPhase) {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (timestamp < season.startTime) return SeasonPhase.NotStarted;
        if (timestamp >= season.endTime) return SeasonPhase.Ended;
        uint64 phaseDuration = (season.endTime - season.startTime) / 3;
        if (timestamp < season.startTime + phaseDuration) return SeasonPhase.Production;
        if (timestamp < season.startTime + 2 * phaseDuration) return SeasonPhase.ProductionAndAttacks;
        return SeasonPhase.TotalWar;
    }

    /// @notice Returns both phase transition timestamps and the season end.
    function phaseBoundaries(uint256 seasonId)
        external view returns (uint64 phaseOneEnd, uint64 phaseTwoEnd, uint64 seasonEnd)
    {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        uint64 phaseDuration = (season.endTime - season.startTime) / 3;
        phaseOneEnd = season.startTime + phaseDuration;
        phaseTwoEnd = season.startTime + 2 * phaseDuration;
        seasonEnd = season.endTime;
    }

    /// @notice Returns the configured season duration in whole days.
    function durationDaysOf(uint256 seasonId) external view returns (uint64) {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        return (season.endTime - season.startTime) / SECONDS_PER_DAY;
    }

    /// @notice Returns the phase at the current block timestamp.
    function currentSeasonPhase(uint256 seasonId) external view returns (SeasonPhase) {
        if (seasons[seasonId].token == address(0)) revert UnknownSeason();
        return phaseAt(seasonId, uint64(block.timestamp));
    }

    function setSeasonModule(uint256 seasonId, address module, bool canMint, bool canMoveEligible) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= presaleStartTimeOf[seasonId]) revert ConfigurationLocked();
        if (module == address(0) || module.code.length == 0) revert InvalidModule();
        SeasonToken(season.token).setModule(module, canMint, canMoveEligible);
        emit SeasonModuleConfigured(seasonId, module, canMint, canMoveEligible);
    }

    /// @notice Binds the season's immutable event schedule before the season starts.
    function setSeasonEventEngine(uint256 seasonId, address eventEngine) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= presaleStartTimeOf[seasonId]) revert ConfigurationLocked();
        if (eventEngine == address(0) || eventEngine.code.length == 0) revert InvalidEventEngine();
        ISeasonEventEngineConfig eventConfig = ISeasonEventEngineConfig(eventEngine);
        if (eventConfig.seasonManager() != address(this) || eventConfig.owner() != owner()) revert InvalidEventEngine();
        if (eventEngineForSeason[seasonId] != address(0)) revert EventEngineAlreadyConfigured();
        eventEngineForSeason[seasonId] = eventEngine;
        emit SeasonEventEngineConfigured(seasonId, eventEngine);
    }

    function setSeasonRankingEngine(uint256 seasonId, address rankingEngine) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= presaleStartTimeOf[seasonId]) revert ConfigurationLocked();
        if (rankingEngine == address(0)) revert ZeroAddress();
        if (rankingEngine.code.length == 0) revert InvalidRankingEngine();
        ISeasonRankingEngineConfig rankingConfig = ISeasonRankingEngineConfig(rankingEngine);
        if (
            rankingConfig.seasonId() != seasonId ||
            rankingConfig.seasonManager() != address(this) ||
            rankingConfig.seasonToken() != season.token
        ) revert InvalidRankingEngine();
        if (SeasonToken(season.token).rankingEngine() != address(0)) revert RankingEngineAlreadyConfigured();
        SeasonToken(season.token).setRankingEngine(rankingEngine);
        emit SeasonRankingEngineConfigured(seasonId, rankingEngine);
    }

    /// @notice Registers the production and prize-finalization contracts used to gate the next season.
    /// @notice Binds the land NFT used to determine parcel-purchase ranking eligibility for this season.
    function setSeasonLandNFT(uint256 seasonId, address landNFT) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= presaleStartTimeOf[seasonId]) revert ConfigurationLocked();
        if (landNFT == address(0) || landNFT.code.length == 0 || seasonLandNFT[seasonId] != address(0)) {
            revert InvalidClosureModules();
        }
        ISeasonCollectionIdentity identity = ISeasonCollectionIdentity(landNFT);
        if (!identity.seasonIdentityConfigured() || identity.seasonId() != seasonId) revert InvalidClosureModules();
        seasonLandNFT[seasonId] = landNFT;
    }

    function setSeasonAvatarNFT(uint256 seasonId, address avatarNFT) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= presaleStartTimeOf[seasonId] || avatarNFT == address(0) || avatarNFT.code.length == 0 || seasonAvatarNFT[seasonId] != address(0)) revert InvalidClosureModules();
        ISeasonCollectionIdentity identity = ISeasonCollectionIdentity(avatarNFT);
        if (!identity.seasonIdentityConfigured() || identity.seasonId() != seasonId) revert InvalidClosureModules();
        seasonAvatarNFT[seasonId] = avatarNFT;
        emit SeasonAvatarNFTConfigured(seasonId, avatarNFT);
    }

    function setSeasonClosureModules(uint256 seasonId, address productionEngine, address prizeVault) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= presaleStartTimeOf[seasonId]) revert ConfigurationLocked();
        if (productionEngine == address(0) || productionEngine.code.length == 0 || prizeVault == address(0) || prizeVault.code.length == 0) {
            revert InvalidClosureModules();
        }
        ISeasonProductionClosure production = ISeasonProductionClosure(productionEngine);
        ISeasonMerklePrizeClosure vault = ISeasonMerklePrizeClosure(prizeVault);
        address landAddress = production.landNFT();
        if (production.seasonId() != seasonId || production.seasonManager() != address(this) || vault.seasonManager() != address(this) || landAddress == address(0) || landAddress.code.length == 0) {
            revert InvalidClosureModules();
        }
        ISeasonCollectionIdentity landIdentity = ISeasonCollectionIdentity(landAddress);
        if (!landIdentity.seasonIdentityConfigured() || landIdentity.seasonId() != seasonId) revert InvalidClosureModules();
        productionEngineForSeason[seasonId] = productionEngine;
        if (seasonLandNFT[seasonId] != address(0) && seasonLandNFT[seasonId] != landAddress) revert InvalidClosureModules();
        seasonLandNFT[seasonId] = landAddress;
        prizeVaultForSeason[seasonId] = prizeVault;
        emit SeasonClosureModulesConfigured(seasonId, productionEngine, prizeVault);
    }

    /// @notice Explicitly opens parcel sales from the presale start through the season end.
    /// @dev Timestamp gates switch automatically from presale to gameplay at startTime.
    function openLandSales(uint256 seasonId) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= season.endTime) revert SaleWindowClosed();
        SeasonPrices storage prices = _seasonPrices[seasonId];
        if (prices.landPrice == 0 || prices.avatarPrice == 0 || prices.shieldPrice == 0 || prices.attackBoostPrice == 0) revert InvalidSeasonPrices();
        _requirePreviousSeasonFinalized(seasonId);
        uint256 previousOpen = activeLandSalesSeason;
        if (previousOpen != 0 && previousOpen != seasonId && block.timestamp < seasons[previousOpen].endTime) {
            revert AnotherSaleWindowActive();
        }
        activeLandSalesSeason = seasonId;
        _setModuleState(seasonId, Module.LandSales, ModuleState.Active, bytes32(0));
        emit LandSalesOpened(seasonId, msg.sender);
    }

    /// @notice Explicitly opens avatar sales once phase two has begun.
    /// @dev No timestamp-only transition can open avatar sales without administrator approval.
    function openAvatarSales(uint256 seasonId) external onlyOwner {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) revert UnknownSeason();
        if (block.timestamp >= season.endTime) revert SaleWindowClosed();
        if (seasonAvatarNFT[seasonId] == address(0)) revert InvalidModule();
        SeasonPrices storage prices = _seasonPrices[seasonId];
        if (prices.landPrice == 0 || prices.avatarPrice == 0 || prices.shieldPrice == 0 || prices.attackBoostPrice == 0) revert InvalidSeasonPrices();
        uint256 phaseTwoStart = uint256(season.startTime) + (season.endTime - season.startTime) / 3;
        if (block.timestamp < phaseTwoStart) revert SaleWindowNotStarted();
        if (avatarSalesOpened[seasonId]) revert InvalidModuleState();
        _requirePreviousSeasonFinalized(seasonId);
        avatarSalesOpened[seasonId] = true;
        _setModuleState(seasonId, Module.AvatarSales, ModuleState.Active, bytes32(0));
        emit AvatarSalesOpened(seasonId, msg.sender);
    }

    /// @notice Pauses, disables, completes or resumes one module without changing other modules.
    function setModuleState(uint256 seasonId, Module module, ModuleState newState, bytes32 reasonHash) external onlyOwner {
        if (seasons[seasonId].token == address(0)) revert UnknownSeason();
        if (module == Module.LandSales && newState == ModuleState.Active) revert UseExplicitSaleOpening();
        if (module == Module.AvatarSales && newState == ModuleState.Active && (seasonAvatarNFT[seasonId] == address(0) || !avatarSalesOpened[seasonId])) revert UseExplicitSaleOpening();
        _setModuleState(seasonId, module, newState, reasonHash);
    }

    function _setModuleState(uint256 seasonId, Module module, ModuleState newState, bytes32 reasonHash) internal {
        ModuleState previous = getModuleState(seasonId, module);
        // COMPLETED is terminal: neither a direct state change nor an explicit sale-opening
        // function may silently reactivate a module after it has been completed.
        if (previous == ModuleState.Completed) revert InvalidModuleState();
        if (previous == newState && moduleStateConfigured[seasonId][module]) revert InvalidModuleState();
        moduleStates[seasonId][module] = newState;
        moduleStateConfigured[seasonId][module] = true;
        if (newState == ModuleState.Disabled || newState == ModuleState.Completed) {
            if (module == Module.LandSales && activeLandSalesSeason == seasonId) activeLandSalesSeason = 0;
        }
        emit ModuleStateChanged(msg.sender, seasonId, module, previous, newState, uint64(block.timestamp), reasonHash);
    }

    function getModuleState(uint256 seasonId, Module module) public view returns (ModuleState) {
        if (moduleStateConfigured[seasonId][module]) return moduleStates[seasonId][module];
        if (module == Module.LandSales) return ModuleState.Disabled;
        if (module == Module.AvatarSales) return ModuleState.Disabled;
        return ModuleState.Active;
    }

    function isModuleOperational(uint256 seasonId, uint8 module) external view returns (bool) {
        if (emergencyPaused || seasons[seasonId].token == address(0) || module > uint8(Module.Consumables)) return false;
        return getModuleState(seasonId, Module(module)) == ModuleState.Active;
    }

    function isLandSalesWindowOpen(uint256 seasonId) external view returns (bool) {
        Season storage season = seasons[seasonId];
        return activeLandSalesSeason == seasonId && !emergencyPaused &&
            getModuleState(seasonId, Module.LandSales) == ModuleState.Active &&
            block.timestamp >= presaleStartTimeOf[seasonId] && block.timestamp < season.endTime;
    }

    /// @notice Resolves the active avatar sale only after its explicit administrative opening.
    function activeAvatarSalesSeason() public view returns (uint256) {
        uint256 seasonId = nextSeasonForSale();
        if (seasonId == 0 || emergencyPaused || seasonAvatarNFT[seasonId] == address(0)) return 0;
        if (seasonId > 1) {
            address previousProduction = productionEngineForSeason[seasonId - 1];
            address previousVault = prizeVaultForSeason[seasonId - 1];
            if (previousProduction == address(0) || previousVault == address(0) ||
                previousProduction.code.length == 0 || previousVault.code.length == 0) return 0;
            if (!ISeasonProductionClosure(previousProduction).productionFinalized() ||
                !ISeasonMerklePrizeClosure(previousVault).seasonFinalized(seasonId - 1)) return 0;
        }
        Season storage season = seasons[seasonId];
        uint256 phaseTwoStart = uint256(season.startTime) + (season.endTime - season.startTime) / 3;
        if (block.timestamp < phaseTwoStart || block.timestamp >= season.endTime) return 0;
        if (!avatarSalesOpened[seasonId] || getModuleState(seasonId, Module.AvatarSales) != ModuleState.Active) return 0;
        return seasonId;
    }

    function isAvatarSalesWindowOpen(uint256 seasonId) external view returns (bool) {
        return activeAvatarSalesSeason() == seasonId;
    }

    function setEmergencyPause(bool paused, bytes32 reasonHash) external onlyOwner {
        if (emergencyPaused == paused) revert InvalidModuleState();
        emergencyPaused = paused;
        emit EmergencyPauseChanged(msg.sender, paused, uint64(block.timestamp), reasonHash);
    }

    function _requirePreviousSeasonFinalized(uint256 seasonId) internal view {
        if (seasonId <= 1) return;
        uint256 previousSeason = seasonId - 1;
        address productionAddress = productionEngineForSeason[previousSeason];
        address vaultAddress = prizeVaultForSeason[previousSeason];
        if (productionAddress == address(0) || vaultAddress == address(0)) revert PreviousSeasonNotFinalized();
        if (!ISeasonProductionClosure(productionAddress).productionFinalized() || !ISeasonMerklePrizeClosure(vaultAddress).seasonFinalized(previousSeason)) {
            revert PreviousSeasonNotFinalized();
        }
    }

    function nextSeasonForSale() public view returns (uint256) {
        uint256 low = 1;
        uint256 high = seasonCount + 1;
        while (low < high) {
            uint256 mid = (low + high) / 2;
            if (seasons[mid].endTime <= block.timestamp) low = mid + 1;
            else high = mid;
        }
        return low > seasonCount ? 0 : low;
    }

    function isPresaleActive(uint256 seasonId) external view returns (bool) {
        Season storage season = seasons[seasonId];
        return season.token != address(0) && block.timestamp >= presaleStartTimeOf[seasonId] &&
            block.timestamp < season.startTime;
    }

    function presaleDaysOf(uint256 seasonId) external view returns (uint64) {
        if (seasons[seasonId].token == address(0)) revert UnknownSeason();
        return (seasons[seasonId].startTime - presaleStartTimeOf[seasonId]) / SECONDS_PER_DAY;
    }

    function presaleSecondsRemaining(uint256 seasonId) external view returns (uint256) {
        if (seasons[seasonId].token == address(0)) revert UnknownSeason();
        uint64 start = seasons[seasonId].startTime;
        return block.timestamp >= start ? 0 : uint256(start) - block.timestamp;
    }

    function isSeasonActive(uint256 seasonId) external view returns (bool) {
        Season storage season = seasons[seasonId];
        return season.token != address(0) && block.timestamp >= season.startTime && block.timestamp < season.endTime;
    }

    function seasonState(uint256 seasonId) external view returns (SeasonState) {
        Season storage season = seasons[seasonId];
        if (season.token == address(0)) return SeasonState.None;
        if (block.timestamp < presaleStartTimeOf[seasonId]) return SeasonState.Scheduled;
        if (block.timestamp < season.startTime) return SeasonState.Presale;
        if (block.timestamp < season.endTime) return SeasonState.Active;
        return SeasonState.Ended;
    }
}
