/**
 * GRID launch settings: fixed outside contracts the launch plugs into, and the
 * start-price choices. Read by scripts/launch.js.
 *
 * Addresses were taken from Uniswap's SDK source (sdk-core addresses.ts) and the
 * official ERC-8004 contracts README on Dec 26 2026. scripts/launch.js checks
 * that each one has code on the network before using it.
 */
module.exports = {
  networks: {
    // Base mainnet
    8453: {
      name: "base",
      poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b", // Uniswap v4 PoolManager
      identityRegistry: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432", // ERC-8004 IdentityRegistry
      explorer: "https://basescan.org",
    },
    // Base Sepolia (practice launch)
    84532: {
      name: "base-sepolia",
      poolManager: "0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408",
      identityRegistry: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
      explorer: "https://sepolia.basescan.org",
    },
  },

  // Standard CREATE2 deployer, same address on Base and Base Sepolia. Used to put the
  // pool contract at an address that carries its Uniswap hook flags.
  create2Deployer: "0x4e59b44847b379578588920cA78FbF26c0B4956C",

  // Pool + price (open choices for Chris; defaults are the tokenomics review's picks)
  startValueUsd: 50_000, // fully diluted value at the first trade
  priceRangeMultiple: 1000, // GRID in the pool covers the price from start up to 1000x
  // Uniswap fee is fixed in GridPoolHook: 1%, of which 40% goes back to verified agents.

  // Vesting (seconds)
  rewardsStreamSeconds: 4 * 365 * 24 * 3600, // 350M to agent rewards over 4 years
  founderCliffSeconds: 365 * 24 * 3600, // founder: nothing for 1 year...
  founderVestSeconds: 3 * 365 * 24 * 3600, // ...then linear over the next 3 years
  treasuryVestSeconds: 2 * 365 * 24 * 3600, // treasury: 145.5M linear over 2 years
};
