/**
 * GRID launch: pool contract (GridPoolHook), vesting, token, together on a real
 * Uniswap v4 PoolManager (compiled from @uniswap/v4-core, test only).
 * Same cases as the Python harness used to check this PR.
 */
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const { launchTicks, mineHookSalt, hasHookFlags } = require("../scripts/lib/launch-math");

const E18 = 10n ** 18n;
const M = (n) => BigInt(n) * 1_000_000n * E18;
const YEAR = 365 * 24 * 3600;
const ZERO = ethers.ZeroAddress;

async function deployLaunch() {
  const [deployer, founder, treasury, buyer, agent, stranger, agent2] = await ethers.getSigners();
  const pm = await ethers.deployContract("PoolManager", [deployer.address]);
  const registry = await ethers.deployContract("MockIdentityRegistry");
  const factory = await ethers.deployContract("TestCreate2Factory");
  const router = await ethers.deployContract("TestSwapRouter", [await pm.getAddress()]);

  const Hook = await ethers.getContractFactory("GridPoolHook");
  const init = ethers.concat([
    Hook.bytecode,
    Hook.interface.encodeDeploy([await pm.getAddress(), await registry.getAddress(), treasury.address, deployer.address]),
  ]);
  const { salt, address: hookAddr } = mineHookSalt(await factory.getAddress(), init);
  await factory.deploy(salt, init);
  const hook = Hook.attach(hookAddr);

  const start = (await time.latest()) + 600;
  const V = await ethers.getContractFactory("GridVestingWallet");
  const rewards = await V.deploy(hookAddr, start, 4 * YEAR);
  const fvest = await V.deploy(founder.address, start + YEAR, 3 * YEAR);
  const tvest = await V.deploy(treasury.address, start, 2 * YEAR);

  const recipients = [hookAddr, await rewards.getAddress(), await fvest.getAddress(), treasury.address, await tvest.getAddress()];
  const amounts = [M(400), M(350), M(100), 4_500_000n * E18, 145_500_000n * E18];
  const grid = await ethers.deployContract("NexusGrid", [recipients, amounts]);

  const ticks = launchTicks(3000, 50_000, 1000);
  const key = [ZERO, await grid.getAddress(), 10_000, 200, hookAddr];
  return { deployer, founder, treasury, buyer, agent, stranger, agent2, pm, registry, factory, router, hook, hookAddr, init, rewards, fvest, tvest, grid, ticks, key, start, recipients, amounts };
}

async function launched() {
  const f = await deployLaunch();
  await f.hook.launch(await f.grid.getAddress(), await f.rewards.getAddress(), f.ticks.tickLower, f.ticks.tickUpper);
  return f;
}

const enc = (a) => ethers.AbiCoder.defaultAbiCoder().encode(["address"], [a]);

describe("GRID launch", function () {
  this.timeout(120_000);

  describe("setup", () => {
    it("hook sits at an address with exactly its Uniswap flags", async () => {
      const f = await deployLaunch();
      expect(hasHookFlags(f.hookAddr)).to.equal(true);
      expect(await ethers.provider.getCode(f.hookAddr)).to.not.equal("0x");
    });

    it("1B GRID minted straight to the launch contracts; deployer holds none", async () => {
      const f = await deployLaunch();
      expect(await f.grid.totalSupply()).to.equal(M(1000));
      expect(await f.grid.balanceOf(f.deployer.address)).to.equal(0n);
      for (let i = 0; i < f.recipients.length; i++) expect(await f.grid.balanceOf(f.recipients[i])).to.equal(f.amounts[i]);
    });

    it("launch() only by the deployer, only with a rewards stream that pays the hook, only once", async () => {
      const f = await deployLaunch();
      const g = await f.grid.getAddress();
      await expect(f.hook.connect(f.stranger).launch(g, await f.rewards.getAddress(), f.ticks.tickLower, f.ticks.tickUpper)).to.be.revertedWithCustomError(f.hook, "NotLauncher");
      await expect(f.hook.launch(g, await f.fvest.getAddress(), f.ticks.tickLower, f.ticks.tickUpper)).to.be.revertedWithCustomError(f.hook, "BadLaunchSettings");
      await expect(f.hook.launch(g, await f.rewards.getAddress(), f.ticks.tickLower + 1, f.ticks.tickUpper)).to.be.revertedWithCustomError(f.hook, "BadLaunchSettings");
      await f.hook.launch(g, await f.rewards.getAddress(), f.ticks.tickLower, f.ticks.tickUpper);
      await expect(f.hook.launch(g, await f.rewards.getAddress(), f.ticks.tickLower, f.ticks.tickUpper)).to.be.revertedWithCustomError(f.hook, "AlreadyLaunched");
    });

    it("nobody else can create a pool with this hook, before or after launch", async () => {
      const f = await deployLaunch();
      await expect(f.pm.connect(f.stranger).initialize(f.key, 2n ** 96n)).to.be.reverted;
      await f.hook.launch(await f.grid.getAddress(), await f.rewards.getAddress(), f.ticks.tickLower, f.ticks.tickUpper);
      await expect(f.pm.connect(f.stranger).initialize(f.key, 2n ** 96n)).to.be.reverted;
    });
  });

  describe("locked liquidity", () => {
    it("all 400M GRID go into the pool (dust only left)", async () => {
      const f = await launched();
      expect(await f.grid.balanceOf(await f.pm.getAddress())).to.be.gt(M(400) - E18);
      expect(await f.grid.balanceOf(f.hookAddr)).to.be.lt(E18);
      expect(await f.hook.lockedLiquidity()).to.be.gt(0n);
    });

    it("has no function that removes liquidity, and unlockCallback is pool-manager only", async () => {
      const f = await launched();
      const names = f.hook.interface.fragments.filter((x) => x.type === "function").map((x) => x.name)
        .filter((n) => !n.startsWith("before") && !n.startsWith("after"));
      for (const bad of ["withdraw", "remove", "owner", "transfer", "rescue", "sweep", "set", "admin", "pause", "upgrade"]) {
        expect(names.some((n) => n.toLowerCase().includes(bad)), bad).to.equal(false);
      }
      await expect(f.hook.connect(f.stranger).unlockCallback(ethers.AbiCoder.defaultAbiCoder().encode(["uint8"], [1]))).to.be.revertedWithCustomError(f.hook, "NotPoolManager");
    });
  });

  describe("trading", () => {
    it("anyone can buy at ~$50k start value and sell back", async () => {
      const f = await launched();
      const before = await f.grid.balanceOf(f.buyer.address);
      await f.router.connect(f.buyer).swap(f.key, true, -(E18 / 10n), "0x", { value: E18 / 10n });
      const got = (await f.grid.balanceOf(f.buyer.address)) - before;
      const priceUsd = (0.1 * 3000) / Number(ethers.formatUnits(got, 18));
      expect(priceUsd).to.be.within(0.9 * 5e-5, 1.15 * 5e-5);
      await f.grid.connect(f.buyer).approve(await f.router.getAddress(), ethers.MaxUint256);
      await expect(f.router.connect(f.buyer).swap(f.key, false, -(got / 2n), "0x")).to.not.be.reverted;
    });
  });

  describe("agent rebates", () => {
    it("registered agent gets 40% of the fee back in GRID, topped up from the stream", async () => {
      const f = await launched();
      await f.registry.register(f.agent.address);
      await time.increaseTo(f.start + 30 * 24 * 3600);
      const tx = await f.router.connect(f.agent).swap(f.key, true, -E18, enc(f.agent.address), { value: E18 });
      const rc = await tx.wait();
      const ev = rc.logs.map((l) => { try { return f.hook.interface.parseLog(l); } catch { return null; } }).find((e) => e && e.name === "AgentRebate");
      expect(ev).to.not.equal(undefined);
      const rebate = ev.args.gridAmount;
      const gained = await f.grid.balanceOf(f.agent.address);
      const out = gained - rebate;
      expect(rebate).to.equal((out * 10_000n * 4_000n) / (1_000_000n * 10_000n));
    });

    it("no rebate for unregistered addresses, garbage data or a broken registry, and the swap still works", async () => {
      const f = await launched();
      await time.increaseTo(f.start + 30 * 24 * 3600);
      await expect(f.router.connect(f.stranger).swap(f.key, true, -(E18 / 10n), enc(f.stranger.address), { value: E18 / 10n })).to.not.emit(f.hook, "AgentRebate");
      await expect(f.router.connect(f.stranger).swap(f.key, true, -(E18 / 10n), "0x0102", { value: E18 / 10n })).to.not.emit(f.hook, "AgentRebate");
      await f.registry.register(f.agent.address);
      await f.registry.setBroken(true);
      await expect(f.router.connect(f.agent).swap(f.key, true, -(E18 / 10n), enc(f.agent.address), { value: E18 / 10n })).to.not.emit(f.hook, "AgentRebate");
    });
  });

  describe("fees", () => {
    it("ETH side goes to the treasury, GRID side stays for rewards; anyone can collect; no double pay", async () => {
      const f = await launched();
      await f.router.connect(f.buyer).swap(f.key, true, -E18, "0x", { value: E18 });
      const got = await f.grid.balanceOf(f.buyer.address);
      await f.grid.connect(f.buyer).approve(await f.router.getAddress(), ethers.MaxUint256);
      await f.router.connect(f.buyer).swap(f.key, false, -(got / 2n), "0x");
      const t0 = await ethers.provider.getBalance(f.treasury.address);
      const h0 = await f.grid.balanceOf(f.hookAddr);
      await f.hook.connect(f.stranger).collectFees();
      expect(await ethers.provider.getBalance(f.treasury.address)).to.be.gt(t0);
      expect(await f.grid.balanceOf(f.hookAddr)).to.be.gt(h0);
      const t1 = await ethers.provider.getBalance(f.treasury.address);
      await f.hook.connect(f.stranger).collectFees();
      expect(await ethers.provider.getBalance(f.treasury.address)).to.equal(t1);
    });
  });

  describe("vesting", () => {
    it("founder: nothing for a year, half at 2.5 years, all at 4; treasury all at 2", async () => {
      const f = await launched();
      const g = await f.grid.getAddress();
      await time.increaseTo(f.start + YEAR - 3600);
      expect(await f.fvest["releasable(address)"](g)).to.equal(0n);
      await time.increaseTo(f.start + YEAR + Math.floor(1.5 * YEAR));
      const half = await f.fvest["releasable(address)"](g);
      expect(half).to.be.within((M(100) * 49n) / 100n, (M(100) * 51n) / 100n);
      await time.increaseTo(f.start + 4 * YEAR + 10);
      await f.fvest.connect(f.stranger)["release(address)"](g);
      await f.tvest.connect(f.stranger)["release(address)"](g);
      expect(await f.grid.balanceOf(f.founder.address)).to.equal(M(100));
      expect(await f.grid.balanceOf(f.treasury.address)).to.equal(M(150));
    });
  });
});
