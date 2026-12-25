/**
 * GRID launch allocation — where the 1,000,000,000 GRID go at deploy.
 *
 * Split A ("agent economy"), picked Dec 25 2026:
 *   40% locked liquidity · 35% agent rewards · 10% founder vesting · 15% treasury
 *
 * ⚠️  The ADDRESSES are still placeholders: each one is a contract that has to
 *     be deployed first (LP locker / seeder, rewards stream, vesting, Safe).
 *     scripts/deploy.js refuses to deploy to any real network until every
 *     address is filled in.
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
