// GupiTube configuration.
// After deployment, paste the contract addresses here (the deploy page
// prints a ready-made snippet). Empty address = feature not yet live;
// the site shows that honestly instead of pretending.
window.GUPPYTUBE_CONFIG = {
  chainId: 766,
  chainName: "QL1",
  rpcUrl: "https://evm-rpc-ql1.mschihuahua.org",
  explorerUrl: "https://scan.qom.network",
  nativeSymbol: "QOM",
  contracts: {
    token: "",        // GUPPY token
    registry: "",     // VideoRegistry
    rewardPool: "",   // RewardPool
    subscriptions: "",// Subscriptions
    gupiName: "",     // GupiName registry
  },
  // Reward signer service base URL (server/reward-signer.mjs).
  // Empty = watch rewards cannot be claimed yet.
  rewardSignerUrl: "",
  // Upload relay (server/upload-relay.mjs). Empty = creators paste a
  // URI or use their own Pinata JWT instead.
  uploadRelayUrl: "",
  ipfsGateway: "https://ipfs.io/ipfs/",
};
