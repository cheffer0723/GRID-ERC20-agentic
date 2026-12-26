require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

/**
 * Hardhat configuration for NexusGrid (GRID)
 *
 * Networks:
 *   base-sepolia  — testnet, use this first
 *   base          — mainnet, use after testnet validation
 *
 * Environment variables (see .env.example):
 *   DEPLOYER_PRIVATE_KEY   — deployer wallet private key (never commit this)
 *   BASE_RPC_URL           — optional custom RPC (defaults to public endpoints)
 *   ETHERSCAN_API_KEY      — etherscan.io key, verifies on Basescan (V2 API)
 */

const DEPLOYER_PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY || "";
const ETHERSCAN_API_KEY = process.env.ETHERSCAN_API_KEY || process.env.BASESCAN_API_KEY || "";

// Warn loudly if no private key is set
if (!DEPLOYER_PRIVATE_KEY && process.env.HARDHAT_NETWORK !== "hardhat") {
  console.warn("⚠️  DEPLOYER_PRIVATE_KEY not set in .env — deploy will fail on live networks.");
}

/** @type import('hardhat/config').HardhatUserConfig */
// Uniswap v4 code (pool contract, test pool manager) needs solc 0.8.26 + the "cancun"
// EVM, which Base supports. The token and vesting stay on 0.8.20, as already tested.
const V4_COMPILER = {
  version: "0.8.26",
  settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun" },
};
const TOKEN_COMPILER = {
  version: "0.8.20",
  settings: { optimizer: { enabled: true, runs: 200 } },
};

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    compilers: [TOKEN_COMPILER, V4_COMPILER],
    overrides: {
      "contracts/NexusGrid.sol": TOKEN_COMPILER,
      "contracts/EIP3009.sol": TOKEN_COMPILER,
      "contracts/launch/GridVestingWallet.sol": TOKEN_COMPILER,
      "contracts/launch/GridPoolHook.sol": V4_COMPILER,
      "contracts/mocks/TestSwapRouter.sol": V4_COMPILER,
      // TEST ONLY: Uniswap's PoolManager, built the way Uniswap builds it.
      "contracts/mocks/TestPoolManager.sol": {
        version: "0.8.26",
        settings: { optimizer: { enabled: true, runs: 44444444 }, viaIR: true, evmVersion: "cancun" },
      },
      "@uniswap/v4-core/src/PoolManager.sol": {
        version: "0.8.26",
        settings: { optimizer: { enabled: true, runs: 44444444 }, viaIR: true, evmVersion: "cancun" },
      },
    },
  },

  networks: {
    // Local development
    hardhat: {
      chainId: 31337,
    },

    // Base Sepolia — testnet (chainId 84532)
    "base-sepolia": {
      url: process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
      accounts: DEPLOYER_PRIVATE_KEY ? [DEPLOYER_PRIVATE_KEY] : [],
      chainId: 84532,
      gasPrice: "auto",
    },

    // Base mainnet (chainId 8453)
    base: {
      url: process.env.BASE_RPC_URL || "https://mainnet.base.org",
      accounts: DEPLOYER_PRIVATE_KEY ? [DEPLOYER_PRIVATE_KEY] : [],
      chainId: 8453,
      gasPrice: "auto",
    },
  },

  // Contract verification on Basescan through Etherscan's V2 API: one etherscan.io
  // key covers Base and Base Sepolia (hardhat-verify 2.1.x knows both chains).
  etherscan: {
    apiKey: ETHERSCAN_API_KEY,
  },

  // Gas reporting (optional but useful)
  gasReporter: {
    enabled: process.env.REPORT_GAS === "true",
    currency: "USD",
  },

  // Source paths
  paths: {
    sources:   "./contracts",
    tests:     "./test",
    cache:     "./cache",
    artifacts: "./artifacts",
  },
};
