/* Sepolia-only wallet bridge. It never touches the World App client. */
window.WC_WORLD_PROVIDER = window.ethereum || null;
window.WC_WORLD_APP_BATCH_READY = false;
window.WCWorldAppReady = Promise.resolve({available: !!window.ethereum, chainId: 4801});