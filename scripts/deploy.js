/**
 * NexusGrid (GRID) Deployment Script
 * =====================================
 * Deploys NexusGrid.sol to Base Sepolia (testnet) or Base mainnet.
 *
 * The whole 1,000,000,000 GRID supply is minted at deploy straight to the
 * launch recipients in config/launch-allocation.js (locked liquidity,
 * vesting, agent rewards pool, multisig). The deployer wallet gets nothing.
 *
 * Usage:
 *   npx hardhat run scripts/deploy.js                          (local test run)
 *   npx hardhat run scripts/deploy.js --network base-sepolia   (testnet)
 *   npx hardhat run scripts/deploy.js --network base           (mainnet)
 *
 * On the local Hardhat network, blank placeholders are filled with throwaway
 * local addresses and an even TEST split so the script can be tried safely.
 * On any real network, the script stops unless every address and amount in
 * config/launch-allocation.js is filled in and passes the checks there.
 */

const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");
const allocation = require("../config/launch-allocation");

// Exact phrase required in CONFIRM_MAINNET_DEPLOY before a Base mainnet deploy.
const MAINNET_CONFIRMATION = "deploy GRID to Base mainnet";
const LOCAL_CHAIN_ID = 31337n;
const TOTAL_GRID = 1_000_000_000n;

function isPlaceholder(r) {
  return !r.address || r.amount === null || r.amount === undefined || r.amount === "";
}

/**
 * Turns config/launch-allocation.js into constructor arguments, or throws
 * with a plain-English reason. Live networks get every check.
 */
async function buildAllocation(deployer, isLocal) {
  const list = allocation.recipients;
  if (!Array.isArray(list) || list.length === 0) throw new Error("launch-allocation.js has no recipients.");

  let rows = list.map((r) => ({ ...r }));
  if (rows.some(isPlaceholder)) {
    if (!isLocal) {
      const missing = rows.filter(isPlaceholder).map((r) => `  - ${r.name}`).join("\n");
      throw new Error(
        "Launch allocation still has placeholders, so nothing was deployed:\n" + missing +
        "\nFill in every address and amount in config/launch-allocation.js first."
      );
    }
    // LOCAL TEST ONLY: throwaway addresses; the configured amounts are kept,
    // or an even split is used if any amount is still blank.
    const signers = await ethers.getSigners();
    const keepAmounts = rows.every((r) => r.amount !== null && r.amount !== undefined && r.amount !== "");
    const share = TOTAL_GRID / BigInt(rows.length);
    rows = rows.map((r, i) => ({
      ...r,
      address: r.address || signers[i + 1].address,
      amount: keepAmounts
        ? r.amount
        : (i === rows.length - 1 ? TOTAL_GRID - share * BigInt(rows.length - 1) : share).toString(),
    }));
    console.log(
      keepAmounts
        ? "⚠️  LOCAL TEST ONLY: blank addresses filled with throwaway local addresses."
        : "⚠️  LOCAL TEST ONLY: placeholders filled with throwaway addresses and an even split."
    );
  }

  const seen = new Set();
  let total = 0n;
  for (const r of rows) {
    if (!ethers.isAddress(r.address) || r.address === ethers.ZeroAddress) {
      throw new Error(`${r.name}: "${r.address}" is not a valid address.`);
    }
    const key = r.address.toLowerCase();
    if (seen.has(key)) throw new Error(`${r.name}: address is listed twice.`);
    seen.add(key);
    if (!isLocal && key === deployer.address.toLowerCase()) {
      throw new Error(`${r.name}: the deployer wallet cannot receive launch supply.`);
    }
    if (!/^[0-9]+$/.test(String(r.amount)) || BigInt(r.amount) === 0n) {
      throw new Error(`${r.name}: amount must be a whole number of GRID above zero (got "${r.amount}").`);
    }
    if (!isLocal && (await ethers.provider.getCode(r.address)) === "0x") {
      throw new Error(`${r.name}: ${r.address} is not a deployed contract. Launch supply only goes to contracts (Safe, vesting, pools).`);
    }
    total += BigInt(r.amount);
  }
  if (total !== TOTAL_GRID) {
    throw new Error(`Amounts add up to ${total.toLocaleString()} GRID, not exactly 1,000,000,000.`);
  }

  return {
    rows,
    recipients: rows.map((r) => ethers.getAddress(r.address)),
    amounts: rows.map((r) => ethers.parseUnits(String(r.amount), 18)),
  };
}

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

  // ── Launch allocation ───────────────────────────────────────────
  const isLocal = network.chainId === LOCAL_CHAIN_ID;
  let alloc;
  try {
    alloc = await buildAllocation(deployer, isLocal);
  } catch (err) {
    console.log("Stopped. Nothing was deployed.");
    console.log(err.message);
    process.exitCode = 1;
    return;
  }
  console.log("Launch allocation (minted at deploy, deployer gets none):");
  for (const r of alloc.rows) {
    console.log(`  ${r.name.padEnd(34)} ${BigInt(r.amount).toLocaleString().padStart(15)} GRID  -> ${r.address}`);
  }
  console.log();

  // ── Safety check: confirm mainnet deploy ────────────────────────
  // Hard stop: mainnet deploys need an explicit, typed confirmation.
  if (network.chainId === 8453n) {
    console.log("⚠️  MAINNET DEPLOY — this is irreversible.");
    console.log("    The split above is final the moment this deploys.");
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
  const grid = await NexusGrid.deploy(alloc.recipients, alloc.amounts);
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

  console.log(`Token name:     ${await grid.name()}`);
  console.log(`Token symbol:   ${await grid.symbol()}`);
  console.log(`Decimals:       ${decimals}`);
  console.log(`Total supply:   ${ethers.formatUnits(supply, decimals)} GRID`);
  for (const r of alloc.rows) {
    const bal = await grid.balanceOf(r.address);
    if (bal !== ethers.parseUnits(String(r.amount), 18)) throw new Error(`${r.name} balance mismatch after deploy.`);
  }
  console.log(`Deployer holds: ${ethers.formatUnits(await grid.balanceOf(deployer.address), decimals)} GRID`);
  console.log("All launch recipients hold exactly their allocation.");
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
    allocation: alloc.rows.map((r) => ({ name: r.name, address: r.address, amount: String(r.amount) })),
  };

  const deploymentsDir = path.join(__dirname, "..", "deployments");
  if (!fs.existsSync(deploymentsDir)) {
    fs.mkdirSync(deploymentsDir, { recursive: true });
  }

  const recordPath = path.join(deploymentsDir, `${network.name}.json`);
  fs.writeFileSync(recordPath, JSON.stringify(deploymentRecord, null, 2));
  console.log(`Deployment record saved: ${recordPath}`);

  // Constructor arguments, needed to verify the contract on Basescan.
  const argsPath = path.join(deploymentsDir, `${network.name}-constructor-args.js`);
  fs.writeFileSync(
    argsPath,
    `module.exports = ${JSON.stringify([alloc.recipients, alloc.amounts.map((a) => a.toString())], null, 2)};\n`
  );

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
  console.log(`   npx hardhat verify --network ${network.name} --constructor-args ${path.relative(process.cwd(), argsPath)} ${address}`);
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
