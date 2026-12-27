/**
 * PRACTICE ONLY: creates a test treasury Safe on Base Sepolia, so the practice
 * launch has a real Safe contract to pay. Refuses every other network.
 *
 *   TEST_SAFE_OWNER=0x... npx hardhat run scripts/practice-safe.js --network base-sepolia
 *
 * Uses Safe's official v1.4.1 contracts (same addresses on every chain, from
 * safe-global/safe-deployments). The mainnet treasury Safe is made by Chris in
 * the Safe app with his own signers, never by this script.
 */
const { ethers } = require("hardhat");

const SAFE = {
  proxyFactory: "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67",
  singletonL2: "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762",
  fallbackHandler: "0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99",
};

async function main() {
  const { chainId } = await ethers.provider.getNetwork();
  if (chainId !== 84532n) throw new Error("practice-safe.js only runs on Base Sepolia (84532).");
  const owner = process.env.TEST_SAFE_OWNER;
  if (!ethers.isAddress(owner || "")) throw new Error("Set TEST_SAFE_OWNER to the test Safe's owner address.");
  for (const [k, a] of Object.entries(SAFE)) {
    if ((await ethers.provider.getCode(a)) === "0x") throw new Error(`Safe ${k} ${a} not found on this network.`);
  }
  const safeIface = new ethers.Interface([
    "function setup(address[] _owners,uint256 _threshold,address to,bytes data,address fallbackHandler,address paymentToken,uint256 payment,address paymentReceiver)",
  ]);
  const factory = new ethers.Contract(
    SAFE.proxyFactory,
    [
      "function createProxyWithNonce(address _singleton, bytes initializer, uint256 saltNonce) returns (address proxy)",
      "event ProxyCreation(address indexed proxy, address singleton)",
    ],
    (await ethers.getSigners())[0]
  );
  const init = safeIface.encodeFunctionData("setup", [[owner], 1, ethers.ZeroAddress, "0x", SAFE.fallbackHandler, ethers.ZeroAddress, 0, ethers.ZeroAddress]);
  const rc = await (await factory.createProxyWithNonce(SAFE.singletonL2, init, BigInt(Date.now()))).wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "ProxyCreation");
  if (!ev) throw new Error("Safe creation event not found.");
  console.log(`Test treasury Safe (1-of-1, owner ${owner}): ${ev.args.proxy}`);
  console.log(`Use it as TREASURY_SAFE for the practice launch.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e.message || e); process.exit(1); });
