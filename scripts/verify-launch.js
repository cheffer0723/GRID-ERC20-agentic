/**
 * Verifies every launch contract on Basescan using deployments/<network>-launch.json.
 *   npx hardhat run scripts/verify-launch.js --network base-sepolia
 * Needs ETHERSCAN_API_KEY (one etherscan.io key works for Base through Etherscan's V2 API).
 */
const hre = require("hardhat");
const path = require("path");

async function main() {
  const name = hre.network.name;
  const rec = require(path.join(__dirname, "..", "deployments", `${name}-launch.json`));
  const jobs = [
    ["GridPoolHook", "contracts/launch/GridPoolHook.sol:GridPoolHook", rec.steps.hook],
    ["Agent rewards stream", "contracts/launch/GridVestingWallet.sol:GridVestingWallet", rec.steps.rewardsStream],
    ["Founder vesting", "contracts/launch/GridVestingWallet.sol:GridVestingWallet", rec.steps.founderVesting],
    ["Treasury vesting", "contracts/launch/GridVestingWallet.sol:GridVestingWallet", rec.steps.treasuryVesting],
    ["GRID token", "contracts/NexusGrid.sol:NexusGrid", rec.steps.grid],
  ];
  for (const [label, contract, step] of jobs) {
    if (!step) { console.log(`skip ${label}: not deployed`); continue; }
    console.log(`Verifying ${label} at ${step.address}...`);
    try {
      await hre.run("verify:verify", { address: step.address, contract, constructorArguments: step.constructorArgs });
    } catch (e) {
      console.log(`  ${/already verified/i.test(e.message) ? "already verified" : "FAILED: " + e.message}`);
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
