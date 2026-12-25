/**
 * NexusGrid (GRID) Deployment Script
 * =====================================
 * Deploys NexusGrid.sol to Base Sepolia (testnet) or Base mainnet.
 *
 * Usage:
 *   npx hardhat run scripts/deploy.js --network base-sepolia   (testnet)
 *   npx hardhat run scripts/deploy.js --network base           (mainnet)
 *
 * After deployment:
 *   1. Copy the printed GRID_TOKEN_ADDRESS into your .env
 *   2. Update coinbase/agentkit-config.js with the token address
 *   3. Update coinbase/x402-middleware.js with the token address
 *   4. Verify on Basescan:
 *      npx hardhat verify --network base-sepolia <DEPLOYED_ADDRESS>
 */

const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

// Exact phrase required in CONFIRM_MAINNET_DEPLOY before a Base mainnet deploy.
const MAINNET_CONFIRMATION = "deploy GRID to Base mainnet";

async function main() {
  console.log("=".repeat(60));
  console.log("NexusGrid (GRID) Deployment");
  console.log("=".repeat(60));

  // ── Deployer info ───────────────────────────────────────────────
  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();

  console.log(`Network:   ${network.name} (chainId: ${network.chainId})`);
  console.log(`Deployer:  ${deployer.address}`);

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Balance:   ${ethers.formatEther(balance)} ETH`);
  console.log();

  // ── Safety check: confirm mainnet deploy ────────────────────────
  // Hard stop: mainnet deploys need an explicit, typed confirmation.
  if (network.chainId === 8453n) {
    console.log("⚠️  MAINNET DEPLOY — this is irreversible.");
    console.log("    Deployer will receive 1,000,000,000 GRID.");
    console.log("    Confirm deployer is a multisig or has a transfer plan.");
    console.log();
    if (process.env.CONFIRM_MAINNET_DEPLOY !== MAINNET_CONFIRMATION) {
      console.log("Stopped. Nothing was deployed.");
      console.log("To deploy to Base mainnet, run:");
      console.log(`  CONFIRM_MAINNET_DEPLOY="${MAINNET_CONFIRMATION}" npm run deploy:mainnet`);
      process.exitCode = 1;
      return;
    }
  }

  // ── Deploy ──────────────────────────────────────────────────────
  console.log("Deploying NexusGrid...");
  const NexusGrid = await ethers.getContractFactory("NexusGrid");
  const grid = await NexusGrid.deploy();
  await grid.waitForDeployment();

  const address = await grid.getAddress();
  const deployTx = grid.deploymentTransaction();
  // Wait for the receipt so the saved record has the real block number.
  const deployReceipt = await deployTx.wait();

  console.log();
  console.log("✅ NexusGrid deployed successfully");
  console.log(`   Contract address: ${address}`);
  console.log(`   Tx hash:          ${deployTx.hash}`);
  console.log();

  // ── Verify supply ───────────────────────────────────────────────
  const supply = await grid.totalSupply();
  const decimals = await grid.decimals();
  const deployerBalance = await grid.balanceOf(deployer.address);

  console.log(`Token name:     ${await grid.name()}`);
  console.log(`Token symbol:   ${await grid.symbol()}`);
  console.log(`Decimals:       ${decimals}`);
  console.log(`Total supply:   ${ethers.formatUnits(supply, decimals)} GRID`);
  console.log(`Deployer holds: ${ethers.formatUnits(deployerBalance, decimals)} GRID`);
  console.log();

  // ── Write deployment record ─────────────────────────────────────
  const deploymentRecord = {
    network: network.name,
    chainId: network.chainId.toString(),
    contractAddress: address,
    deployer: deployer.address,
    txHash: deployTx.hash,
    blockNumber: deployReceipt ? deployReceipt.blockNumber : null,
    deployedAt: new Date().toISOString(),
    totalSupply: supply.toString(),
    decimals: Number(decimals),
  };

  const deploymentsDir = path.join(__dirname, "..", "deployments");
  if (!fs.existsSync(deploymentsDir)) {
    fs.mkdirSync(deploymentsDir, { recursive: true });
  }

  const recordPath = path.join(deploymentsDir, `${network.name}.json`);
  fs.writeFileSync(recordPath, JSON.stringify(deploymentRecord, null, 2));
  console.log(`Deployment record saved: ${recordPath}`);

  // ── Next steps ──────────────────────────────────────────────────
  console.log();
  console.log("=".repeat(60));
  console.log("NEXT STEPS:");
  console.log("=".repeat(60));
  console.log();
  console.log("1. Add to your .env:");
  console.log(`   GRID_TOKEN_ADDRESS=${address}`);
  console.log();
  console.log("2. Update coinbase/agentkit-config.js:");
  console.log(`   GRID_TOKEN_ADDRESS: "${address}"`);
  console.log();
  console.log("3. Update coinbase/x402-middleware.js:");
  console.log(`   tokenAddress: "${address}"`);
  console.log();
  console.log("4. Verify contract on Basescan:");
  console.log(`   npx hardhat verify --network ${network.name} ${address}`);
  console.log();
  console.log("5. Transfer deployer supply to treasury/multisig before going public.");
  console.log();

  // ── Basescan link ────────────────────────────────────────────────
  const explorerBase = network.chainId === 8453n
    ? "https://basescan.org"
    : "https://sepolia.basescan.org";
  console.log(`Basescan: ${explorerBase}/address/${address}`);
  console.log();
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
