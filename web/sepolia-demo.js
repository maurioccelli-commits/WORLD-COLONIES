/* WORLD COLONIES — isolated MetaMask demo for World Chain Sepolia.
 * This file never imports or modifies the production World App configuration.
 * All write actions are deliberately absent while both sale contracts are stopped.
 */
(() => {
  "use strict";
  const CHAIN_ID = 4801;
  const CHAIN_HEX = "0x12c1";
  const CHAIN = {
    chainId: CHAIN_HEX,
    chainName: "World Chain Sepolia",
    nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
    rpcUrls: ["https://worldchain-sepolia.g.alchemy.com/public"],
    blockExplorerUrls: ["https://sepolia.worldscan.org"]
  };
  const ADDRESSES = {
    wld: "0x40EAbFb5f1a04A810AaBe995C3F70a153AD6aAA7",
    seasonToken: "0x8DeAE7270200e6DF9DfECfAeD7C3407f4b2eBD38",
    manager: "0x7D0D5bDe2A073b4A77407563c9702092d4E56255",
    ranking: "0xdfb2D521d8806D9D04f8f02aE739AEAFf17ca328",
    vault: "0xF9738De0B1D2DbcEa61Be0d440544F10f28871a9",
    registry: "0x0cc99d09F5a4a1d44A8B5CAFc776b5273AB90872",
    land: "0x33F52525C6F42a9de3892289593b3cEf335A3525",
    landSale: "0x25065122724b148DE2D1C5fD9CdE552DF9ea9199",
    avatar: "0x0A6D01d540A51FDc2193487E629902fCee43273C",
    avatarSale: "0x9f0740A6001A1473f9A92a2F9ec14E51aA275852",
    production: "0xBb8AD1106C32B3cBb9F29fFF329daea1F5c7CB1E",
    eventEngine: "0x941af339A24C2f02764B38Cd5B13683f6CEDf02f",
    progression: "0x81482bF3aD18688Cb6Efb8f693aeA78d5fbDC7C6",
    adminAssets: "0x17883eDD5eCa01dD25Db3c98995d04c68c7F3eb2",
    combat: "0xc7Fa6e1c6dB3c29E5af479Ac87d30Dd0f9fc3a19"
  };
  const ABI = {
    erc20: ["function balanceOf(address) view returns (uint256)", "function totalSupply() view returns (uint256)", "function decimals() view returns (uint8)", "function symbol() view returns (string)"],
    land: ["function balanceOf(address) view returns (uint256)", "function landCountOf(address) view returns (uint256)", "function totalMinted() view returns (uint256)", "function name() view returns (string)", "function seasonId() view returns (uint256)"],
    avatar: ["function balanceOf(address) view returns (uint256)", "function avatarCountOf(address) view returns (uint256)", "function totalMinted() view returns (uint256)", "function name() view returns (string)", "function seasonId() view returns (uint256)"],
    sale: ["function saleStarted() view returns (bool)", "function paused() view returns (bool)"],
    manager: ["function seasonCount() view returns (uint256)", "function seasons(uint256) view returns (address token,uint64 startTime,uint64 endTime)", "function currentSeasonPhase(uint256) view returns (uint8)", "function isSeasonActive(uint256) view returns (bool)"]
  };
  const $ = id => document.getElementById(id);
  let provider, signer, account;
  const setStatus = (message, kind = "") => {
    $("status").textContent = message;
    $("status").className = "status " + kind;
  };
  const short = value => value ? value.slice(0, 6) + "…" + value.slice(-4) : "—";
  const fmt = value => Number(value).toLocaleString("es-AR");
  const contract = (address, abi, runner = provider) => new ethers.Contract(address, abi, runner);
  async function ensureSepolia() {
    if (!window.ethereum) throw new Error("No se encontró MetaMask. Abrí esta página en el navegador donde está instalada.");
    let net = await window.ethereum.request({ method: "eth_chainId" });
    if (Number.parseInt(net, 16) !== CHAIN_ID) {
      $("networkWarning").hidden = false;
      $("switchNetwork").hidden = false;
      try {
        await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
      } catch (error) {
        if (error.code === 4902) {
          await window.ethereum.request({ method: "wallet_addEthereumChain", params: [CHAIN] });
          net = await window.ethereum.request({ method: "eth_chainId" });
          if (Number.parseInt(net, 16) !== CHAIN_ID) {
            await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
          }
        } else {
          throw error;
        }
      }
      net = await window.ethereum.request({ method: "eth_chainId" });
      if (Number.parseInt(net, 16) !== CHAIN_ID) {
        throw new Error("MetaMask no confirmó el cambio a World Chain Sepolia. No hace falta establecerla como red predeterminada: aceptá el cambio de red cuando MetaMask lo solicite.");
      }
    }
    $("networkWarning").hidden = true;
    $("switchNetwork").hidden = true;
  }
  async function connect() {
    try {
      if (!window.ethereum) throw new Error("Instalá MetaMask en este navegador para conectar la billetera.");
      await window.ethereum.request({ method: "eth_requestAccounts" });
      await ensureSepolia();
      provider = new ethers.BrowserProvider(window.ethereum);
      signer = await provider.getSigner();
      account = await signer.getAddress();
      $("walletAddress").textContent = short(account);
      $("connect").textContent = "Billetera conectada";
      $("connect").disabled = true;
      $("walletPanel").hidden = false;
      setStatus("Billetera conectada en World Chain Sepolia.", "ok");
      await refresh();
    } catch (error) {
      setStatus(error.message || "No se pudo conectar la billetera.", "error");
    }
  }
  async function switchNetwork() {
    try {
      await ensureSepolia();
      if (account) {
        provider = new ethers.BrowserProvider(window.ethereum);
        await refresh();
      }
      setStatus("MetaMask está conectada a World Chain Sepolia. No es necesario cambiar la red predeterminada.", "ok");
    } catch (error) {
      setStatus(error.code === 4001 ? "Cancelaste el cambio de red en MetaMask. Podés volver a intentarlo cuando quieras." : (error.message || "No se pudo cambiar la red."), "error");
    }
  }
  async function refresh() {
    if (!account || !provider) return;
    try {
      await ensureSepolia();
      const [
        nativeBalance, wldBalance, clyBalance, landCount, avatarCount,
        totalLand, totalAvatar, landSaleStarted, landSalePaused,
        avatarSaleStarted, avatarSalePaused, season, phase, active
      ] = await Promise.all([
        provider.getBalance(account),
        contract(ADDRESSES.wld, ABI.erc20).balanceOf(account),
        contract(ADDRESSES.seasonToken, ABI.erc20).balanceOf(account),
        contract(ADDRESSES.land, ABI.land).landCountOf(account),
        contract(ADDRESSES.avatar, ABI.avatar).avatarCountOf(account),
        contract(ADDRESSES.land, ABI.land).totalMinted(),
        contract(ADDRESSES.avatar, ABI.avatar).totalMinted(),
        contract(ADDRESSES.landSale, ABI.sale).saleStarted(),
        contract(ADDRESSES.landSale, ABI.sale).paused(),
        contract(ADDRESSES.avatarSale, ABI.sale).saleStarted(),
        contract(ADDRESSES.avatarSale, ABI.sale).paused(),
        contract(ADDRESSES.manager, ABI.manager).seasons(1),
        contract(ADDRESSES.manager, ABI.manager).currentSeasonPhase(1),
        contract(ADDRESSES.manager, ABI.manager).isSeasonActive(1)
      ]);
      $("nativeBalance").textContent = Number(ethers.formatEther(nativeBalance)).toFixed(5) + " ETH";
      $("wldBalance").textContent = Number(ethers.formatUnits(wldBalance, 18)).toLocaleString("es-AR", { maximumFractionDigits: 4 }) + " MockWLD";
      $("clyBalance").textContent = Number(ethers.formatUnits(clyBalance, 18)).toLocaleString("es-AR", { maximumFractionDigits: 4 }) + " CLY";
      $("landCount").textContent = fmt(landCount);
      $("avatarCount").textContent = fmt(avatarCount);
      $("totalLand").textContent = fmt(totalLand);
      $("totalAvatar").textContent = fmt(totalAvatar);
      $("landSale").textContent = landSaleStarted && !landSalePaused ? "Habilitada" : "Detenida";
      $("avatarSale").textContent = avatarSaleStarted && !avatarSalePaused ? "Habilitada" : "Detenida";
      $("landSale").className = "value " + (landSaleStarted && !landSalePaused ? "warn" : "ok");
      $("avatarSale").className = "value " + (avatarSaleStarted && !avatarSalePaused ? "warn" : "ok");
      const phaseNames = ["No iniciada", "Producción", "Producción y ataques", "Guerra total"];
      $("seasonPhase").textContent = phaseNames[Number(phase)] || "Fase " + phase;
      $("seasonDates").textContent = new Date(Number(season.startTime) * 1000).toLocaleString("es-AR") + " — " + new Date(Number(season.endTime) * 1000).toLocaleString("es-AR");
      $("seasonActive").textContent = active ? "Activa" : "No activa";
      $("lastRefresh").textContent = "Actualizado: " + new Date().toLocaleTimeString("es-AR");
      setStatus("Datos leídos directamente de World Chain Sepolia. No se enviaron transacciones.", "ok");
    } catch (error) {
      setStatus(error.shortMessage || error.message || "No se pudieron leer los contratos.", "error");
    }
  }
  $("connect").addEventListener("click", connect);
  $("switchNetwork").addEventListener("click", switchNetwork);
  $("refresh").addEventListener("click", refresh);
  if (window.ethereum) {
    window.ethereum.on("chainChanged", () => location.reload());
    window.ethereum.on("accountsChanged", () => location.reload());
  }
})();
