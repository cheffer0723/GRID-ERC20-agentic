/**
 * Price and address math for the GRID launch. Plain JavaScript (no Hardhat) so it can
 * be unit-tested and checked by hand.
 */
const { ethers } = require("ethers");

const TICK_SPACING = 200;
// Hook flags GridPoolHook needs in the low 14 bits of its address: beforeInitialize + afterSwap.
const HOOK_FLAGS = (1n << 13n) | (1n << 6n);
const ALL_HOOK_MASK = (1n << 14n) - 1n;

/**
 * Ticks for a GRID-only position.
 * Pool price is GRID per ETH (ETH is currency0). Start = top of the range (cheapest GRID).
 *   ethUsd: ETH price in dollars at launch time
 *   startValueUsd: fully diluted value of all 1B GRID at the first trade
 *   rangeMultiple: how far up the GRID price the position reaches (e.g. 1000x)
 */
function launchTicks(ethUsd, startValueUsd, rangeMultiple, totalSupply = 1_000_000_000) {
  if (!(ethUsd > 0 && startValueUsd > 0 && rangeMultiple > 1)) throw new Error("bad price inputs");
  const gridPerEth = (ethUsd * totalSupply) / startValueUsd;
  const tickUpper = Math.floor(Math.log(gridPerEth) / Math.log(1.0001) / TICK_SPACING) * TICK_SPACING;
  const width = Math.ceil(Math.log(rangeMultiple) / Math.log(1.0001) / TICK_SPACING) * TICK_SPACING;
  const tickLower = tickUpper - width;
  // Price actually used (tickUpper is rounded down to the 200-tick grid, so a hair above the target value)
  const startGridPerEth = Math.pow(1.0001, tickUpper);
  return {
    tickLower,
    tickUpper,
    startGridPerEth,
    startPriceUsd: ethUsd / startGridPerEth,
    startValueUsd: (ethUsd / startGridPerEth) * totalSupply,
  };
}

function hasHookFlags(address) {
  return (BigInt(address) & ALL_HOOK_MASK) === HOOK_FLAGS;
}

/** Finds a CREATE2 salt that puts the hook at an address with exactly its flags. */
function mineHookSalt(deployerAddress, initCode, maxTries = 5_000_000) {
  const initCodeHash = ethers.keccak256(initCode);
  for (let i = 0; i < maxTries; i++) {
    const salt = ethers.zeroPadValue(ethers.toBeHex(i), 32);
    const address = ethers.getCreate2Address(deployerAddress, salt, initCodeHash);
    if (hasHookFlags(address)) return { salt, address, tries: i + 1 };
  }
  throw new Error("No hook salt found");
}

module.exports = { TICK_SPACING, HOOK_FLAGS, launchTicks, hasHookFlags, mineHookSalt };
