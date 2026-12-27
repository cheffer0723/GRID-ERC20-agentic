/**
 * GRID full launch: every contract, in order, with checks between steps.
 * ======================================================================
 *   npx hardhat run scripts/launch.js                          (local test run, fake Uniswap)
 *   npx hardhat run scripts/launch.js --network base-sepolia   (practice launch)
 *   npx hardhat run scripts/launch.js --network base           (mainnet, needs typed confirmation)
 *
 * What it deploys (deployer gets 0 GRID; it only pays gas):
 *   1. GridPoolHook        locked liquidity + fee router + agent rebates (CREATE2, mined address)
 *   2. GridVestingWallet   agent rewards stream: 350M to the hook over 4 years
 *   3. GridVestingWallet   founder: 100M, nothing for 1 year, then linear over 3 years
 *   4. GridVestingWallet   treasury: 145.5M to the Safe over 2 years
 *   5. NexusGrid           1B GRID minted straight to: hook 400M, rewards 350M, founder 100M,
 *                          Safe 4.5M (3% day one), treasury vesting 145.5M
 *   6. hook.launch()       opens the ETH/GRID Uniswap v4 pool and locks the 400M forever
 *
 * Needed in .env for real networks:
 *   DEPLOYER_PRIVATE_KEY   a NEW wallet that only holds gas money (never the old one)
 *   TREASURY_SAFE          the treasury Safe multisig (must already exist on this network)
 *   FOUNDER_WALLET         wallet that receives founder vesting (hardware wallet or Safe)
 *   ETH_USD                ETH price in dollars at launch time (sets the GRID start price)
 * Optional: START_VALUE_USD (default 50000), PRICE_RANGE_X (default 1000),
 *           LAUNCH_DELAY_SECONDS (default 900: vesting clocks start this long after the run begins)
 */
const hre = require("hardhat");
const { ethers } = hre;
const fs = require("fs");
const path = require("path");
const settings = require("../config/launch-settings");
const { launchTicks, mineHookSalt, hasHookFlags } = require("./lib/launch-math");

const MAINNET_CONFIRMATION = "launch GRID on Base mainnet";
const E18 = 10n ** 18n;
const M = (n) => BigInt(n) * 1_000_000n * E18;
const SPLIT = {
  hook: M(400),
  rewards: M(350),
  founder: M(100),
  safeDayOne: 4_500_000n * E18,
  treasuryVest: 145_500_000n * E18,
};

function die(msg) {
  throw new Error(msg + "\nStopped. Check deployments/<network>-launch.json for anything already deployed.");
}

async function mustHaveCode(addr, label) {
  if (!ethers.isAddress(addr) || (await ethers.provider.getCode(addr)) === "0x") die(`${label}: ${addr} has no contract on this network.`);
}

async function main() {
  const [deployer] = await ethers.getSigners();
  const { chainId } = await ethers.provider.getNetwork();
  const isLocal = chainId === 31337n;
  const net = settings.networks[Number(chainId)];
  if (!isLocal && !net) die(`No launch settings for chain ${chainId}.`);
  const netName = isLocal ? "localhost" : net.name;

  console.log("=".repeat(64));
  console.log(`GRID launch on ${netName} (chain ${chainId})`);
  console.log(`Deployer ${deployer.address}  balance ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))} ETH`);
  console.log("=".repeat(64));

  // ── Inputs ────────────────────────────────────────────────────────
  const record = { network: netName, chainId: chainId.toString(), deployer: deployer.address, startedAt: new Date().toISOString(), steps: {} };
  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${netName}-launch.json`);
  const save = () => fs.writeFileSync(outPath, JSON.stringify(record, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2));

  let poolManager, identityRegistry, create2, treasury, founder;
  const signers = await ethers.getSigners();
  if (isLocal) {
    // Local only: real Uniswap PoolManager code compiled from @uniswap/v4-core, fake agent registry.
    poolManager = await (await ethers.deployContract("PoolManager", [deployer.address])).getAddress();
    identityRegistry = await (await ethers.deployContract("MockIdentityRegistry")).getAddress();
    create2 = await ethers.deployContract("TestCreate2Factory");
    treasury = process.env.TREASURY_SAFE || signers[1].address;
    founder = process.env.FOUNDER_WALLET || signers[2].address;
    console.log("LOCAL TEST: fake agent registry and local PoolManager; treasury/founder are test accounts.");
  } else {
    poolManager = net.poolManager;
    identityRegistry = net.identityRegistry;
    treasury = process.env.TREASURY_SAFE;
    founder = process.env.FOUNDER_WALLET;
    if (!ethers.isAddress(treasury || "")) die("Set TREASURY_SAFE in .env (the treasury Safe address).");
    if (!ethers.isAddress(founder || "")) die("Set FOUNDER_WALLET in .env.");
    await mustHaveCode(treasury, "TREASURY_SAFE (must be a deployed Safe)");
    await mustHaveCode(poolManager, "Uniswap v4 PoolManager");
    await mustHaveCode(identityRegistry, "ERC-8004 identity registry");
    await mustHaveCode(settings.create2Deployer, "CREATE2 deployer");
  }
  for (const [label, a] of [["treasury", treasury], ["founder", founder]]) {
    if (a.toLowerCase() === deployer.address.toLowerCase()) die(`The deployer wallet can't be the ${label}.`);
  }

  const ethUsd = Number(process.env.ETH_USD || (isLocal ? 3000 : NaN));
  if (!(ethUsd > 0)) die("Set ETH_USD in .env to today's ETH price in dollars (sets the GRID start price).");
  const startValueUsd = Number(process.env.START_VALUE_USD || settings.startValueUsd);
  const rangeX = Number(process.env.PRICE_RANGE_X || settings.priceRangeMultiple);
  const ticks = launchTicks(ethUsd, startValueUsd, rangeX);

  const latest = await ethers.provider.getBlock("latest");
  const start = BigInt(latest.timestamp + Number(process.env.LAUNCH_DELAY_SECONDS || 900));

  console.log(`Treasury Safe:   ${treasury}`);
  console.log(`Founder wallet:  ${founder}`);
  console.log(`Start price:     $${ticks.startPriceUsd.toPrecision(4)} per GRID  (value ~$${Math.round(ticks.startValueUsd).toLocaleString()} at ETH $${ethUsd})`);
  console.log(`Price range:     up to ${rangeX}x  (ticks ${ticks.tickLower} .. ${ticks.tickUpper})`);
  console.log(`Vesting starts:  ${new Date(Number(start) * 1000).toISOString()}`);
  Object.assign(record, { treasury, founder, poolManager, identityRegistry, ethUsd, startValueUsd, rangeX, ticks, vestingStart: start.toString() });

  if (chainId === 8453n) {
    console.log("\n⚠️  MAINNET LAUNCH: irreversible. The split, price and pool are final once step 6 runs.");
    if (process.env.CONFIRM_MAINNET_DEPLOY !== MAINNET_CONFIRMATION) {
      console.log(`Stopped. Nothing was deployed. To launch, run:\n  CONFIRM_MAINNET_DEPLOY="${MAINNET_CONFIRMATION}" npx hardhat run scripts/launch.js --network base`);
      process.exitCode = 1;
      return;
    }
  }
  save();

  // ── 1. Pool contract at a mined address ───────────────────────────
  const Hook = await ethers.getContractFactory("GridPoolHook");
  const hookInit = ethers.concat([
    Hook.bytecode,
    Hook.interface.encodeDeploy([poolManager, identityRegistry, treasury, deployer.address]),
  ]);
  const factoryAddr = isLocal ? await create2.getAddress() : settings.create2Deployer;
  const { salt, address: hookAddr, tries } = mineHookSalt(factoryAddr, hookInit);
  console.log(`\n[1/6] Pool contract (hook) -> ${hookAddr}  (address found after ${tries} tries)`);
  if (isLocal) {
    await (await create2.deploy(salt, hookInit)).wait();
  } else {
    // The standard CREATE2 deployer takes salt ++ init code as plain calldata.
    await (await deployer.sendTransaction({ to: factoryAddr, data: ethers.concat([salt, hookInit]) })).wait();
  }
  await mustHaveCode(hookAddr, "GridPoolHook");
  if (!hasHookFlags(hookAddr)) die("Hook address lacks its flags.");
  const hook = Hook.attach(hookAddr);
  record.steps.hook = { address: hookAddr, salt, constructorArgs: [poolManager, identityRegistry, treasury, deployer.address] };
  save();

  // ── 2-4. Vesting contracts (OpenZeppelin VestingWallet) ───────────
  const V = await ethers.getContractFactory("GridVestingWallet");
  const vest = async (label, key, args) => {
    const c = await V.deploy(...args);
    await c.waitForDeployment();
    const a = await c.getAddress();
    console.log(`${label} -> ${a}`);
    record.steps[key] = { address: a, constructorArgs: args.map(String) };
    save();
    return c;
  };
  const rewards = await vest("[2/6] Agent rewards stream (4 years, pays the hook)", "rewardsStream", [hookAddr, start, settings.rewardsStreamSeconds]);
  const fvest = await vest("[3/6] Founder vesting (1-year wait, then 3 years)", "founderVesting", [founder, start + BigInt(settings.founderCliffSeconds), settings.founderVestSeconds]);
  const tvest = await vest("[4/6] Treasury vesting (2 years, pays the Safe)", "treasuryVesting", [treasury, start, settings.treasuryVestSeconds]);

  // ── 5. GRID token ─────────────────────────────────────────────────
  const recipients = [hookAddr, await rewards.getAddress(), await fvest.getAddress(), treasury, await tvest.getAddress()];
  const amounts = [SPLIT.hook, SPLIT.rewards, SPLIT.founder, SPLIT.safeDayOne, SPLIT.treasuryVest];
  if (amounts.reduce((a, b) => a + b, 0n) !== 1_000_000_000n * E18) die("Split doesn't add up to 1B.");
  const grid = await ethers.deployContract("NexusGrid", [recipients, amounts]);
  await grid.waitForDeployment();
  const gridAddr = await grid.getAddress();
  console.log(`[5/6] GRID token -> ${gridAddr}`);
  record.steps.grid = { address: gridAddr, constructorArgs: [recipients, amounts.map(String)] };
  save();
  for (let i = 0; i < recipients.length; i++) {
    if ((await grid.balanceOf(recipients[i])) !== amounts[i]) die(`Recipient ${recipients[i]} balance mismatch.`);
  }
  if ((await grid.balanceOf(deployer.address)) !== 0n) die("Deployer holds GRID; it should hold none.");

  // ── 6. Open the pool and lock the 400M ────────────────────────────
  const tx = await hook.launch(gridAddr, await rewards.getAddress(), ticks.tickLower, ticks.tickUpper);
  const rc = await tx.wait();
  console.log(`[6/6] Pool opened and 400M GRID locked  (tx ${rc.hash})`);
  record.steps.launch = { tx: rc.hash, block: rc.blockNumber };

  // ── Final checks ──────────────────────────────────────────────────
  if (!(await hook.launched())) die("Hook not launched.");
  const left = await grid.balanceOf(hookAddr);
  if (left > E18) die(`Hook still holds ${ethers.formatUnits(left, 18)} GRID; expected only dust.`);
  record.finishedAt = new Date().toISOString();
  save();

  console.log("\n✅ Launch complete. Record: " + path.relative(process.cwd(), outPath));
  if (!isLocal) {
    console.log("\nVerify every contract on Basescan (needs ETHERSCAN_API_KEY):");
    console.log(`  npx hardhat run scripts/verify-launch.js --network ${netName}`);
    console.log(`\nPool contract: ${net.explorer}/address/${hookAddr}\nGRID token:    ${net.explorer}/address/${gridAddr}`);
  }
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
