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
  tokenSymbol: "testGUPI", // becomes "GUPI" at real issuance
  contracts: {
    token: "0xeAC96f5af0176461100f2894861b6bC286f62c04", // testGuppy (testGUPI) — TEST token, no value
    registry: "0xda52DAc2bE9db5E6BE656944A2ffe73f360C46C4", // VideoRegistry
    rewardPool: "",   // RewardPool
    subscriptions: "",// Subscriptions
    gupiName: "",     // GupiName registry
  },
  // Reward signer service base URL (server/reward-signer.mjs).
  // Empty = watch rewards cannot be claimed yet.
  rewardSignerUrl: "",
  // Upload relay (server/upload-relay.mjs). Empty = creators paste a
  // URI or use their own Pinata JWT instead.
  uploadRelayUrl: "https://guide-node.tail303bfa.ts.net:10000/gupitube-upload",
  ipfsGateway: "https://guide-node.tail303bfa.ts.net:10000/gupitube-ipfs/",
  // Fallback gateways: if one gateway blocks or dies, playback retries
  // the next. The CID is the address; any gateway can serve it.
  ipfsGateways: [
    "https://guide-node.tail303bfa.ts.net:10000/gupitube-ipfs/",
    "https://ipfs.io/ipfs/",
    "https://dweb.link/ipfs/",
    "https://gateway.pinata.cloud/ipfs/",
    "https://w3s.link/ipfs/",
  ],
};
