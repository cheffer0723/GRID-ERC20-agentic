/**
 * GRID launch allocation — where the 1,000,000,000 GRID go at deploy.
 *
 * Split A ("agent economy"), picked Dec 25 2026:
 *   40% locked liquidity · 35% agent rewards · 10% founder vesting · 15% treasury
 *
 * ➜  For the real launch use scripts/launch.js. It deploys the pool contract and
 *     vesting contracts first and mints the 1B straight to them in one go:
 *       GridPoolHook (locked liquidity)  400,000,000
 *       Agent rewards stream (4 years)   350,000,000
 *       Founder vesting (1y wait + 3y)   100,000,000
 *       Treasury Safe, day one             4,500,000   (3% of the treasury share)
 *       Treasury vesting (2 years)       145,500,000
 *     This file (and scripts/deploy.js, token only) is kept for the record and
 *     for a token-only test deploy. Its addresses stay blank on purpose, so
 *     deploy.js still refuses any real network.
 *
 * Rules the deploy script enforces on real networks:
 *   - every recipient has a real address (no blanks, no zero address, no repeats)
 *   - every recipient address is a deployed contract (Safe multisig, vesting
 *     contract, rewards pool...). No plain wallet can receive launch supply.
 *   - the deployer address is never a recipient
 *   - amounts are whole GRID and add up to exactly 1,000,000,000
 *
 * The token contract itself also rejects any split that doesn't add up to
 * exactly 1,000,000,000 GRID, so a typo cannot create or lose tokens.
 */
module.exports = {
  recipients: [
    {
      name: "Locked liquidity", // 40%
      // Contract that seeds the GRID pool and locks the LP position
      // (pool design is part of the tokenomics review).
      address: "", // PLACEHOLDER
      amount: "400000000",
    },
    {
      name: "Agent rewards pool", // 35%
      // Contract that streams a fixed amount per day to agent rewards over 4 years
      // (ownerless rules, TBD).
      address: "", // PLACEHOLDER
      amount: "350000000",
    },
    {
      name: "Founder vesting", // 10%
      // Vesting contract: 1-year cliff, then linear to year 4
      // (e.g. OpenZeppelin VestingWalletCliff).
      address: "", // PLACEHOLDER
      amount: "100000000",
    },
    {
      name: "Treasury", // 15%
      // Vesting contract paying the Safe multisig: 3% at launch, the rest
      // linear over 2 years.
      address: "", // PLACEHOLDER
      amount: "150000000",
    },
  ],
};
