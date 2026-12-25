const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

// Behavior tests for the GRID token. They run on Hardhat's local in-memory
// chain only; nothing is sent to any real network.

const E18 = 10n ** 18n;
const SUPPLY = 1_000_000_000n * E18;

async function deployFixture() {
  const [deployer, alice, bob, pool, spender] = await ethers.getSigners();
  const NexusGrid = await ethers.getContractFactory("NexusGrid");
  const grid = await NexusGrid.deploy();
  await grid.waitForDeployment();
  return { grid, deployer, alice, bob, pool, spender };
}

async function signPermit(grid, owner, spender, value, nonce, deadline, chainId) {
  const domain = {
    name: "Nexus Grid",
    version: "1",
    chainId,
    verifyingContract: await grid.getAddress(),
  };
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
  return ethers.Signature.from(await owner.signTypedData(domain, types, message));
}

describe("NexusGrid (GRID)", function () {
  describe("Supply and metadata", function () {
    it("has exactly 1,000,000,000 GRID", async function () {
      const { grid } = await loadFixture(deployFixture);
      expect(await grid.totalSupply()).to.equal(SUPPLY);
    });

    it("gives 100% of supply to the deployer at launch", async function () {
      const { grid, deployer } = await loadFixture(deployFixture);
      expect(await grid.balanceOf(deployer.address)).to.equal(SUPPLY);
    });

    it("has the expected name, symbol and decimals", async function () {
      const { grid } = await loadFixture(deployFixture);
      expect(await grid.name()).to.equal("Nexus Grid");
      expect(await grid.symbol()).to.equal("GRID");
      expect(await grid.decimals()).to.equal(18n);
    });

    it("has no mint, owner, pause, blacklist, fee or upgrade functions", async function () {
      const { grid } = await loadFixture(deployFixture);
      const forbidden = [
        "mint", "owner", "pause", "unpause", "blacklist", "setFee", "setTax",
        "renounceOwnership", "transferOwnership", "upgradeTo", "upgradeToAndCall",
        "setMaxTx", "enableTrading",
      ];
      for (const name of forbidden) {
        expect(grid.interface.getFunction(name), name).to.equal(null);
      }
    });
  });

  describe("Transfers", function () {
    it("charges no transfer tax", async function () {
      const { grid, deployer, alice, pool } = await loadFixture(deployFixture);
      await grid.connect(deployer).transfer(alice.address, 1000n * E18);
      await grid.connect(alice).transfer(pool.address, 400n * E18);
      expect(await grid.balanceOf(pool.address)).to.equal(400n * E18);
    });

    it("lets anyone send on, including out of a pool (not a honeypot)", async function () {
      const { grid, deployer, pool, bob } = await loadFixture(deployFixture);
      await grid.connect(deployer).transfer(pool.address, 400n * E18);
      await grid.connect(pool).transfer(bob.address, 400n * E18);
      expect(await grid.balanceOf(bob.address)).to.equal(400n * E18);
    });

    it("refuses to send more than the balance", async function () {
      const { grid, bob, alice } = await loadFixture(deployFixture);
      await expect(grid.connect(bob).transfer(alice.address, 1n))
        .to.be.revertedWithCustomError(grid, "ERC20InsufficientBalance");
    });
  });

  describe("Burning and control", function () {
    it("lets a holder burn their own tokens, lowering supply", async function () {
      const { grid, deployer } = await loadFixture(deployFixture);
      await grid.connect(deployer).burn(100n * E18);
      expect(await grid.totalSupply()).to.equal(SUPPLY - 100n * E18);
    });

    it("stops anyone burning another holder's tokens without approval", async function () {
      const { grid, deployer, alice, bob } = await loadFixture(deployFixture);
      await grid.connect(deployer).transfer(alice.address, 10n * E18);
      await expect(grid.connect(bob).burnFrom(alice.address, E18))
        .to.be.revertedWithCustomError(grid, "ERC20InsufficientAllowance");
    });

    it("stops the deployer burning a holder's tokens", async function () {
      const { grid, deployer, alice } = await loadFixture(deployFixture);
      await grid.connect(deployer).transfer(alice.address, 10n * E18);
      await expect(grid.connect(deployer).burnFrom(alice.address, E18))
        .to.be.revertedWithCustomError(grid, "ERC20InsufficientAllowance");
    });

    it("stops the deployer moving a holder's tokens", async function () {
      const { grid, deployer, alice } = await loadFixture(deployFixture);
      await grid.connect(deployer).transfer(alice.address, 10n * E18);
      await expect(grid.connect(deployer).transferFrom(alice.address, deployer.address, E18))
        .to.be.revertedWithCustomError(grid, "ERC20InsufficientAllowance");
    });
  });

  describe("Permit (EIP-2612)", function () {
    async function permitFixture() {
      const base = await deployFixture();
      const { grid, deployer, alice } = base;
      await grid.connect(deployer).transfer(alice.address, 50n * E18);
      const { chainId } = await ethers.provider.getNetwork();
      const deadline = BigInt(await time.latest()) + 3600n;
      return { ...base, chainId, deadline };
    }

    it("grants exactly the signed allowance", async function () {
      const { grid, alice, spender, bob, chainId, deadline } = await loadFixture(permitFixture);
      const sig = await signPermit(grid, alice, spender.address, 5n * E18, 0n, deadline, chainId);
      await grid.connect(bob).permit(alice.address, spender.address, 5n * E18, deadline, sig.v, sig.r, sig.s);
      expect(await grid.allowance(alice.address, spender.address)).to.equal(5n * E18);
    });

    it("cannot be replayed", async function () {
      const { grid, alice, spender, bob, chainId, deadline } = await loadFixture(permitFixture);
      const sig = await signPermit(grid, alice, spender.address, 5n * E18, 0n, deadline, chainId);
      await grid.connect(bob).permit(alice.address, spender.address, 5n * E18, deadline, sig.v, sig.r, sig.s);
      await expect(
        grid.connect(bob).permit(alice.address, spender.address, 5n * E18, deadline, sig.v, sig.r, sig.s)
      ).to.be.revertedWithCustomError(grid, "ERC2612InvalidSigner");
    });

    it("rejects a permit signed for another chain", async function () {
      const { grid, alice, spender, bob, chainId, deadline } = await loadFixture(permitFixture);
      const otherChain = chainId === 8453n ? 1n : 8453n;
      const sig = await signPermit(grid, alice, spender.address, 5n * E18, 0n, deadline, otherChain);
      await expect(
        grid.connect(bob).permit(alice.address, spender.address, 5n * E18, deadline, sig.v, sig.r, sig.s)
      ).to.be.revertedWithCustomError(grid, "ERC2612InvalidSigner");
    });

    it("rejects an expired permit", async function () {
      const { grid, alice, spender, bob, chainId } = await loadFixture(permitFixture);
      const past = BigInt(await time.latest()) - 10n;
      const sig = await signPermit(grid, alice, spender.address, 5n * E18, 0n, past, chainId);
      await expect(
        grid.connect(bob).permit(alice.address, spender.address, 5n * E18, past, sig.v, sig.r, sig.s)
      ).to.be.revertedWithCustomError(grid, "ERC2612ExpiredSignature");
    });

    it("lets the spender pull only the permitted amount", async function () {
      const { grid, alice, spender, pool, bob, chainId, deadline } = await loadFixture(permitFixture);
      const sig = await signPermit(grid, alice, spender.address, 5n * E18, 0n, deadline, chainId);
      await grid.connect(bob).permit(alice.address, spender.address, 5n * E18, deadline, sig.v, sig.r, sig.s);
      await grid.connect(spender).transferFrom(alice.address, pool.address, 5n * E18);
      await expect(grid.connect(spender).transferFrom(alice.address, pool.address, 1n))
        .to.be.revertedWithCustomError(grid, "ERC20InsufficientAllowance");
    });
  });

  describe("Voting", function () {
    it("gives no votes until a holder delegates", async function () {
      const { grid, deployer, alice } = await loadFixture(deployFixture);
      await grid.connect(deployer).transfer(alice.address, 10n * E18);
      expect(await grid.getVotes(alice.address)).to.equal(0n);
    });

    it("turns balance into votes after self-delegation", async function () {
      const { grid, deployer, alice } = await loadFixture(deployFixture);
      await grid.connect(deployer).transfer(alice.address, 10n * E18);
      await grid.connect(alice).delegate(alice.address);
      expect(await grid.getVotes(alice.address)).to.equal(10n * E18);
    });

    it("counts votes by block number", async function () {
      const { grid } = await loadFixture(deployFixture);
      expect(await grid.CLOCK_MODE()).to.equal("mode=blocknumber&from=default");
    });
  });
});
