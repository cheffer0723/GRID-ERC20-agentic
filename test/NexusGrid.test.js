const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

// Behavior tests for the GRID token. They run on Hardhat's local in-memory
// chain only; nothing is sent to any real network.

const E18 = 10n ** 18n;
const M = 1_000_000n * E18;
const SUPPLY = 1_000_000_000n * E18;
// TEST-ONLY split. The real amounts come from the tokenomics review.
const TEST_SPLIT = [400n * M, 200n * M, 250n * M, 150n * M];

async function deployFixture() {
  const [deployer, alice, bob, pool, spender, liquidity, vesting, rewards, multisig] = await ethers.getSigners();
  const NexusGrid = await ethers.getContractFactory("NexusGrid");
  const recipients = [liquidity.address, vesting.address, rewards.address, multisig.address];
  const grid = await NexusGrid.deploy(recipients, TEST_SPLIT);
  await grid.waitForDeployment();
  const { chainId } = await ethers.provider.getNetwork();
  return { NexusGrid, grid, deployer, alice, bob, pool, spender, liquidity, vesting, rewards, multisig, recipients, chainId };
}

async function domainOf(grid, chainId) {
  return { name: "Nexus Grid", version: "1", chainId, verifyingContract: await grid.getAddress() };
}

async function signPermit(grid, owner, spender, value, nonce, deadline, chainId) {
  const types = {
    Permit: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
      { name: "value", type: "uint256" },
      { name: "nonce", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
  };
  const message = { owner: owner.address, spender, value, nonce, deadline };
  return ethers.Signature.from(await owner.signTypedData(await domainOf(grid, chainId), types, message));
}

const AUTH_FIELDS = [
  { name: "from", type: "address" },
  { name: "to", type: "address" },
  { name: "value", type: "uint256" },
  { name: "validAfter", type: "uint256" },
  { name: "validBefore", type: "uint256" },
  { name: "nonce", type: "bytes32" },
];

async function signAuth(grid, signer, auth, chainId, primaryType = "TransferWithAuthorization") {
  const types = { [primaryType]: AUTH_FIELDS };
  return ethers.Signature.from(await signer.signTypedData(await domainOf(grid, chainId), types, auth));
}

async function signCancel(grid, signer, authorizer, nonce, chainId) {
  const types = { CancelAuthorization: [{ name: "authorizer", type: "address" }, { name: "nonce", type: "bytes32" }] };
  return ethers.Signature.from(await signer.signTypedData(await domainOf(grid, chainId), types, { authorizer, nonce }));
}

const TWA = "transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)";
const TWA_BYTES = "transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,bytes)";
const RWA = "receiveWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)";
const CANCEL = "cancelAuthorization(address,bytes32,uint8,bytes32,bytes32)";

describe("NexusGrid (GRID)", function () {
  describe("Launch supply", function () {
    it("has exactly 1,000,000,000 GRID", async function () {
      const { grid } = await loadFixture(deployFixture);
      expect(await grid.totalSupply()).to.equal(SUPPLY);
      expect(await grid.TOTAL_SUPPLY()).to.equal(SUPPLY);
    });

    it("mints straight to the launch recipients, and nothing to the deployer", async function () {
      const { grid, deployer, recipients } = await loadFixture(deployFixture);
      for (let i = 0; i < recipients.length; i++) {
        expect(await grid.balanceOf(recipients[i])).to.equal(TEST_SPLIT[i]);
      }
      expect(await grid.balanceOf(deployer.address)).to.equal(0n);
    });

    it("refuses a split that adds up to less or more than 1B", async function () {
      const { NexusGrid, recipients } = await loadFixture(deployFixture);
      await expect(NexusGrid.deploy(recipients.slice(0, 2), [400n * M, 599n * M]))
        .to.be.revertedWithCustomError(NexusGrid, "NexusGridSupplyMismatch");
      await expect(NexusGrid.deploy(recipients.slice(0, 2), [400n * M, 601n * M]))
        .to.be.revertedWithCustomError(NexusGrid, "NexusGridSupplyMismatch");
    });

    it("refuses an empty address, a zero amount, or mismatched lists", async function () {
      const { NexusGrid, recipients } = await loadFixture(deployFixture);
      await expect(NexusGrid.deploy([recipients[0], ethers.ZeroAddress], [500n * M, 500n * M]))
        .to.be.revertedWithCustomError(NexusGrid, "ERC20InvalidReceiver");
      await expect(NexusGrid.deploy(recipients.slice(0, 2), [SUPPLY, 0n]))
        .to.be.revertedWithCustomError(NexusGrid, "NexusGridBadAllocation");
      await expect(NexusGrid.deploy(recipients.slice(0, 2), [SUPPLY]))
        .to.be.revertedWithCustomError(NexusGrid, "NexusGridBadAllocation");
      await expect(NexusGrid.deploy([], [])).to.be.revertedWithCustomError(NexusGrid, "NexusGridBadAllocation");
    });

    it("keeps the name, symbol and decimals", async function () {
      const { grid } = await loadFixture(deployFixture);
      expect(await grid.name()).to.equal("Nexus Grid");
      expect(await grid.symbol()).to.equal("GRID");
      expect(await grid.decimals()).to.equal(18n);
    });

    it("has no mint, owner, pause, blacklist, fee, upgrade or voting functions", async function () {
      const { grid } = await loadFixture(deployFixture);
      const forbidden = [
        "mint", "owner", "pause", "unpause", "blacklist", "setFee", "setTax",
        "renounceOwnership", "transferOwnership", "upgradeTo", "upgradeToAndCall",
        "setMaxTx", "enableTrading",
        "delegate", "delegateBySig", "delegates", "getVotes", "getPastVotes",
        "getPastTotalSupply", "checkpoints", "numCheckpoints", "clock", "CLOCK_MODE",
      ];
      for (const name of forbidden) {
        expect(grid.interface.getFunction(name), name).to.equal(null);
      }
    });
  });

  describe("Transfers, burning and control", function () {
    it("charges no transfer tax and lets anyone send on (not a honeypot)", async function () {
      const { grid, multisig, alice, pool, bob } = await loadFixture(deployFixture);
      await grid.connect(multisig).transfer(alice.address, 1000n * E18);
      await grid.connect(alice).transfer(pool.address, 400n * E18);
      expect(await grid.balanceOf(pool.address)).to.equal(400n * E18);
      await grid.connect(pool).transfer(bob.address, 400n * E18);
      expect(await grid.balanceOf(bob.address)).to.equal(400n * E18);
    });

    it("refuses to send more than the balance", async function () {
      const { grid, bob, alice } = await loadFixture(deployFixture);
      await expect(grid.connect(bob).transfer(alice.address, 1n))
        .to.be.revertedWithCustomError(grid, "ERC20InsufficientBalance");
    });

    it("lets a holder burn their own tokens, lowering supply", async function () {
      const { grid, multisig } = await loadFixture(deployFixture);
      await grid.connect(multisig).burn(100n * E18);
      expect(await grid.totalSupply()).to.equal(SUPPLY - 100n * E18);
    });

    it("stops anyone, the deployer included, burning or moving another holder's tokens", async function () {
      const { grid, multisig, deployer, alice, bob } = await loadFixture(deployFixture);
      await grid.connect(multisig).transfer(alice.address, 10n * E18);
      for (const who of [bob, deployer]) {
        await expect(grid.connect(who).burnFrom(alice.address, E18))
          .to.be.revertedWithCustomError(grid, "ERC20InsufficientAllowance");
        await expect(grid.connect(who).transferFrom(alice.address, who.address, E18))
          .to.be.revertedWithCustomError(grid, "ERC20InsufficientAllowance");
      }
    });
  });

  describe("Permit (EIP-2612)", function () {
    async function permitFixture() {
      const base = await deployFixture();
      await base.grid.connect(base.multisig).transfer(base.alice.address, 50n * E18);
      const deadline = BigInt(await time.latest()) + 3600n;
      return { ...base, deadline };
    }

    it("grants exactly the signed allowance, once", async function () {
      const { grid, alice, spender, bob, chainId, deadline } = await loadFixture(permitFixture);
      const sig = await signPermit(grid, alice, spender.address, 5n * E18, 0n, deadline, chainId);
      await grid.connect(bob).permit(alice.address, spender.address, 5n * E18, deadline, sig.v, sig.r, sig.s);
      expect(await grid.allowance(alice.address, spender.address)).to.equal(5n * E18);
      await expect(
        grid.connect(bob).permit(alice.address, spender.address, 5n * E18, deadline, sig.v, sig.r, sig.s)
      ).to.be.revertedWithCustomError(grid, "ERC2612InvalidSigner");
    });

    it("rejects a permit signed for another chain, or expired", async function () {
      const { grid, alice, spender, bob, chainId, deadline } = await loadFixture(permitFixture);
      const otherChain = chainId === 8453n ? 1n : 8453n;
      const sig = await signPermit(grid, alice, spender.address, 5n * E18, 0n, deadline, otherChain);
      await expect(
        grid.connect(bob).permit(alice.address, spender.address, 5n * E18, deadline, sig.v, sig.r, sig.s)
      ).to.be.revertedWithCustomError(grid, "ERC2612InvalidSigner");
      const past = BigInt(await time.latest()) - 10n;
      const sig2 = await signPermit(grid, alice, spender.address, 5n * E18, 0n, past, chainId);
      await expect(
        grid.connect(bob).permit(alice.address, spender.address, 5n * E18, past, sig2.v, sig2.r, sig2.s)
      ).to.be.revertedWithCustomError(grid, "ERC2612ExpiredSignature");
    });
  });

  describe("Signed transfers (EIP-3009)", function () {
    async function authFixture() {
      const base = await deployFixture();
      const agent = ethers.Wallet.createRandom().connect(ethers.provider);
      await base.grid.connect(base.multisig).transfer(agent.address, 100n * E18);
      const validBefore = BigInt(await time.latest()) + 3600n;
      return { ...base, agent, validBefore };
    }
    const newNonce = () => ethers.hexlify(ethers.randomBytes(32));

    it("moves exactly the signed amount; someone else submits and pays the gas", async function () {
      const { grid, agent, pool, bob, chainId, validBefore } = await loadFixture(authFixture);
      const auth = { from: agent.address, to: pool.address, value: 7n * E18, validAfter: 0n, validBefore, nonce: newNonce() };
      const sig = await signAuth(grid, agent, auth, chainId);
      await expect(grid.connect(bob)[TWA](auth.from, auth.to, auth.value, 0n, validBefore, auth.nonce, sig.v, sig.r, sig.s))
        .to.emit(grid, "AuthorizationUsed").withArgs(agent.address, auth.nonce);
      expect(await grid.balanceOf(pool.address)).to.equal(7n * E18);
      expect(await grid.balanceOf(agent.address)).to.equal(93n * E18);
      expect(await ethers.provider.getBalance(agent.address)).to.equal(0n);
      expect(await grid.authorizationState(agent.address, auth.nonce)).to.equal(true);
      await expect(grid.connect(bob)[TWA](auth.from, auth.to, auth.value, 0n, validBefore, auth.nonce, sig.v, sig.r, sig.s))
        .to.be.revertedWithCustomError(grid, "EIP3009AuthorizationUsedOrCanceled");
    });

    it("only works inside its time window", async function () {
      const { grid, agent, pool, bob, chainId } = await loadFixture(authFixture);
      const now = BigInt(await time.latest());
      const auth = { from: agent.address, to: pool.address, value: E18, validAfter: now + 1000n, validBefore: now + 5000n, nonce: newNonce() };
      const sig = await signAuth(grid, agent, auth, chainId);
      const send = () => grid.connect(bob)[TWA](auth.from, auth.to, auth.value, auth.validAfter, auth.validBefore, auth.nonce, sig.v, sig.r, sig.s);
      await expect(send()).to.be.revertedWithCustomError(grid, "EIP3009AuthorizationNotYetValid");
      await time.increaseTo(auth.validAfter + 1n);
      await send();
      const auth2 = { ...auth, validAfter: 0n, validBefore: BigInt(await time.latest()) + 5n, nonce: newNonce() };
      const sig2 = await signAuth(grid, agent, auth2, chainId);
      await time.increase(10);
      await expect(grid.connect(bob)[TWA](auth2.from, auth2.to, auth2.value, 0n, auth2.validBefore, auth2.nonce, sig2.v, sig2.r, sig2.s))
        .to.be.revertedWithCustomError(grid, "EIP3009AuthorizationExpired");
    });

    it("rejects altered amounts, altered recipients, strangers' signatures and other chains", async function () {
      const { grid, agent, pool, bob, chainId, validBefore } = await loadFixture(authFixture);
      const auth = { from: agent.address, to: pool.address, value: E18, validAfter: 0n, validBefore, nonce: newNonce() };
      const sig = await signAuth(grid, agent, auth, chainId);
      await expect(grid.connect(bob)[TWA](auth.from, auth.to, 2n * E18, 0n, validBefore, auth.nonce, sig.v, sig.r, sig.s))
        .to.be.revertedWithCustomError(grid, "EIP3009InvalidSignature");
      await expect(grid.connect(bob)[TWA](auth.from, bob.address, E18, 0n, validBefore, auth.nonce, sig.v, sig.r, sig.s))
        .to.be.revertedWithCustomError(grid, "EIP3009InvalidSignature");
      const thief = ethers.Wallet.createRandom();
      const stolen = await signAuth(grid, thief, { ...auth, to: thief.address }, chainId);
      await expect(grid.connect(bob)[TWA](auth.from, thief.address, E18, 0n, validBefore, auth.nonce, stolen.v, stolen.r, stolen.s))
        .to.be.revertedWithCustomError(grid, "EIP3009InvalidSignature");
      const other = await signAuth(grid, agent, auth, chainId === 8453n ? 1n : 8453n);
      await expect(grid.connect(bob)[TWA](auth.from, auth.to, E18, 0n, validBefore, auth.nonce, other.v, other.r, other.s))
        .to.be.revertedWithCustomError(grid, "EIP3009InvalidSignature");
      expect(await grid.authorizationState(agent.address, auth.nonce)).to.equal(false);
      // The genuine signature still works afterwards, via the 65-byte form.
      await grid.connect(bob)[TWA_BYTES](auth.from, auth.to, E18, 0n, validBefore, auth.nonce, sig.serialized);
      expect(await grid.authorizationState(agent.address, auth.nonce)).to.equal(true);
    });

    it("receive-type authorizations can only be submitted by the payee", async function () {
      const { grid, agent, pool, bob, chainId, validBefore } = await loadFixture(authFixture);
      const auth = { from: agent.address, to: pool.address, value: E18, validAfter: 0n, validBefore, nonce: newNonce() };
      const sig = await signAuth(grid, agent, auth, chainId, "ReceiveWithAuthorization");
      await expect(grid.connect(bob)[RWA](auth.from, auth.to, E18, 0n, validBefore, auth.nonce, sig.v, sig.r, sig.s))
        .to.be.revertedWithCustomError(grid, "EIP3009CallerMustBePayee");
      // A receive signature cannot be used as a plain transfer either.
      await expect(grid.connect(bob)[TWA](auth.from, auth.to, E18, 0n, validBefore, auth.nonce, sig.v, sig.r, sig.s))
        .to.be.revertedWithCustomError(grid, "EIP3009InvalidSignature");
      await grid.connect(pool)[RWA](auth.from, auth.to, E18, 0n, validBefore, auth.nonce, sig.v, sig.r, sig.s);
      expect(await grid.balanceOf(pool.address)).to.equal(E18);
    });

    it("lets only the signer cancel an unused authorization", async function () {
      const { grid, agent, pool, bob, chainId, validBefore } = await loadFixture(authFixture);
      const auth = { from: agent.address, to: pool.address, value: E18, validAfter: 0n, validBefore, nonce: newNonce() };
      const sig = await signAuth(grid, agent, auth, chainId);
      const stranger = await signCancel(grid, ethers.Wallet.createRandom(), agent.address, auth.nonce, chainId);
      await expect(grid.connect(bob)[CANCEL](agent.address, auth.nonce, stranger.v, stranger.r, stranger.s))
        .to.be.revertedWithCustomError(grid, "EIP3009InvalidSignature");
      const c = await signCancel(grid, agent, agent.address, auth.nonce, chainId);
      await expect(grid.connect(bob)[CANCEL](agent.address, auth.nonce, c.v, c.r, c.s))
        .to.emit(grid, "AuthorizationCanceled").withArgs(agent.address, auth.nonce);
      await expect(grid.connect(bob)[TWA](auth.from, auth.to, E18, 0n, validBefore, auth.nonce, sig.v, sig.r, sig.s))
        .to.be.revertedWithCustomError(grid, "EIP3009AuthorizationUsedOrCanceled");
    });

    it("accepts signatures from smart-contract wallets (ERC-1271)", async function () {
      const { grid, multisig, pool, bob, chainId, validBefore } = await loadFixture(authFixture);
      const owner = ethers.Wallet.createRandom();
      const wallet = await (await ethers.getContractFactory("MockERC1271Wallet")).deploy(owner.address);
      await grid.connect(multisig).transfer(await wallet.getAddress(), 10n * E18);
      const auth = { from: await wallet.getAddress(), to: pool.address, value: 3n * E18, validAfter: 0n, validBefore, nonce: newNonce() };
      const sig = await signAuth(grid, owner, auth, chainId);
      await grid.connect(bob)[TWA_BYTES](auth.from, auth.to, auth.value, 0n, validBefore, auth.nonce, sig.serialized);
      expect(await grid.balanceOf(pool.address)).to.equal(3n * E18);
      const bad = await signAuth(grid, ethers.Wallet.createRandom(), { ...auth, nonce: newNonce() }, chainId);
      await expect(grid.connect(bob)[TWA_BYTES](auth.from, auth.to, E18, 0n, validBefore, newNonce(), bad.serialized))
        .to.be.revertedWithCustomError(grid, "EIP3009InvalidSignature");
    });

    it("does not touch the permit counter", async function () {
      const { grid, agent, pool, bob, chainId, validBefore } = await loadFixture(authFixture);
      const auth = { from: agent.address, to: pool.address, value: E18, validAfter: 0n, validBefore, nonce: newNonce() };
      const sig = await signAuth(grid, agent, auth, chainId);
      await grid.connect(bob)[TWA](auth.from, auth.to, E18, 0n, validBefore, auth.nonce, sig.v, sig.r, sig.s);
      expect(await grid.nonces(agent.address)).to.equal(0n);
    });
  });
});
