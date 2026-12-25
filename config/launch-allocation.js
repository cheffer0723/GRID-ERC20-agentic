/**
 * GRID launch allocation — where the 1,000,000,000 GRID go at deploy.
 *
 * ⚠️  PLACEHOLDERS. The split is being decided in the tokenomics review.
 *     Every `address` and `amount` below is intentionally left empty.
 *     scripts/deploy.js refuses to deploy to any real network until all of
 *     them are filled in and the amounts add up to exactly 1,000,000,000.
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
      name: "Locked liquidity",
      // Contract that seeds the GRID pool and locks the LP position
      // (pool design is part of the tokenomics review).
      address: "", // PLACEHOLDER
      amount: null, // PLACEHOLDER — whole GRID, e.g. "300000000"
    },
    {
      name: "Vesting (team and contributors)",
      // Slow-release contract(s), e.g. OpenZeppelin VestingWallet.
      address: "", // PLACEHOLDER
      amount: null, // PLACEHOLDER
    },
    {
      name: "Agent rewards pool",
      // Contract that pays agents over time (ownerless rules, TBD).
      address: "", // PLACEHOLDER
      amount: null, // PLACEHOLDER
    },
    {
      name: "Multisig treasury",
      // Safe multisig (several signers needed to move anything).
      address: "", // PLACEHOLDER
      amount: null, // PLACEHOLDER
    },
  ],
};
