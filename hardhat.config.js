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
 *   BASESCAN_API_KEY       — for contract verification on Basescan
 */

const DEPLOYER_PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY || "";
const BASESCAN_API_KEY = process.env.BASESCAN_API_KEY || "";

// Warn loudly if no private key is set
if (!DEPLOYER_PRIVATE_KEY && process.env.HARDHAT_NETWORK !== "hardhat") {
  console.warn("⚠️  DEPLOYER_PRIVATE_KEY not set in .env — deploy will fail on live networks.");
}

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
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

  // Contract verification on Basescan
  etherscan: {
    apiKey: {
      base: BASESCAN_API_KEY,
      "base-sepolia": BASESCAN_API_KEY,
    },
    customChains: [
      {
        network: "base",
        chainId: 8453,
        urls: {
          apiURL: "https://api.basescan.org/api",
          browserURL: "https://basescan.org",
        },
      },
      {
        network: "base-sepolia",
        chainId: 84532,
        urls: {
          apiURL: "https://api-sepolia.basescan.org/api",
          browserURL: "https://sepolia.basescan.org",
        },
      },
    ],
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
