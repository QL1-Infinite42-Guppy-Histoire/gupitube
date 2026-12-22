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
    rewardPool: "0x35885491C812779a1b0b2Ae376a3AFEF117A0546", // RewardPool (test)
    subscriptions: "0x1b8a680A08A85a20E9a8EDF23eC80C5A3dbE936C", // Subscriptions (test)
    gupiName: "0xB2984D1d13eC91339d7999189F317d219Fc80d38", // testGupiName NFT
    monetization: "0x0Fdf5Ad397Fc0E0E1634BD9B2E0280f081f49238", // MonetizationRegistry (収益オフ設定)
    videoName: "0xaaFF40Df03F5f4299D26E717B0625561A0316Acf", // VideoNameRegistry (動画-NFT紐付け)
    subscriptionsV2: "0xfa400F4BC56C70D0BC79Eb1993BD813b50D33479", // SubscriptionsV2 (NFT単位の購読)
    marketplace: "0x86bC784dBF679Cb94d3eA517dd89c89147937BfC", // ChannelMarketplace β (testGUPI・手数料無料)
  },
  // Reward signer service base URL (server/reward-signer.mjs).
  // Empty = watch rewards cannot be claimed yet.
  rewardSignerUrl: "https://guide-node.tail303bfa.ts.net:10000/gupitube-reward",
  // Upload relay (server/upload-relay.mjs). Empty = creators paste a
  // URI or use their own Pinata JWT instead.
  uploadRelayUrl: "https://guide-node.tail303bfa.ts.net:10000/gupitube-upload",
  ipfsGateway: "https://gupitube-gateway.nepicobsv.workers.dev/",
  // Fallback gateways: if one gateway blocks or dies, playback retries
  // the next. The CID is the address; any gateway can serve it.
  ipfsGateways: [
    "https://gupitube-gateway.nepicobsv.workers.dev/",
    "https://guide-node.tail303bfa.ts.net:10000/gupitube-ipfs/",
  ],
};
