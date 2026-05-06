/**
 * Coinbase AgentKit Configuration — NexusGrid (GRID)
 * =====================================================
 * Scaffold for wiring up a Coinbase AgentKit wallet that holds and spends GRID.
 *
 * AgentKit docs: https://docs.cdp.coinbase.com/agentkit/docs/welcome
 * CDP key management: https://docs.cdp.coinbase.com/developer-platform/docs/authentication
 *
 * Prerequisites:
 *   npm install @coinbase/agentkit @coinbase/coinbase-sdk dotenv
 *
 * Environment variables (see .env.example):
 *   COINBASE_CDP_KEY_NAME        — CDP API key name (e.g., "projects/my-project/apiKeys/xxx")
 *   COINBASE_CDP_PRIVATE_KEY     — CDP API private key (PEM string or path)
 *   COINBASE_CDP_KEY_PATH        — path to PEM file (alternative to inline key)
 *   GRID_TOKEN_ADDRESS           — deployed NexusGrid contract address on Base
 *   COINBASE_NETWORK_ID          — "base-mainnet" or "base-sepolia"
 *
 * NOTE: The CDP PEM key already lives at:
 *   ../mvp/secrets/coinbase_cdp_key.pem
 * Load it via COINBASE_CDP_KEY_PATH or inline it in COINBASE_CDP_PRIVATE_KEY.
 */

const path = require("path");
const fs = require("fs");
require("dotenv").config({ path: path.join(__dirname, "../.env") });

// ── CDP credential resolution ────────────────────────────────────────────────
//
// Priority:
//   1. COINBASE_CDP_PRIVATE_KEY env var (inline PEM)
//   2. COINBASE_CDP_KEY_PATH env var (path to PEM file)
//   3. Default path relative to this repo (mvp/secrets/coinbase_cdp_key.pem)

function loadCdpPrivateKey() {
  if (process.env.COINBASE_CDP_PRIVATE_KEY) {
    return process.env.COINBASE_CDP_PRIVATE_KEY;
  }

  const keyPath =
    process.env.COINBASE_CDP_KEY_PATH ||
    path.resolve(__dirname, "../../mvp/secrets/coinbase_cdp_key.pem");

  if (fs.existsSync(keyPath)) {
    return fs.readFileSync(keyPath, "utf8");
  }

  throw new Error(
    `CDP private key not found. Set COINBASE_CDP_PRIVATE_KEY or COINBASE_CDP_KEY_PATH in .env, ` +
    `or place key at: ${keyPath}`
  );
}

// ── Config object ────────────────────────────────────────────────────────────

const AGENTKIT_CONFIG = {
  // CDP API credentials
  cdp: {
    apiKeyName: process.env.COINBASE_CDP_KEY_NAME || "",
    privateKey: loadCdpPrivateKey(),
  },

  // Network — always Base for GRID token
  networkId: process.env.COINBASE_NETWORK_ID || "base-sepolia", // use "base-mainnet" on mainnet

  // GRID token — set this after deploying NexusGrid.sol
  gridToken: {
    address: process.env.GRID_TOKEN_ADDRESS || "",
    symbol: "GRID",
    decimals: 18,
    chainId: process.env.COINBASE_NETWORK_ID === "base-mainnet" ? 8453 : 84532,
  },
};

// ── Wallet factory ───────────────────────────────────────────────────────────
//
// Call this to get a funded AgentKit wallet that can hold and send GRID.
// The wallet is persisted by CDP — same address across restarts.
//
// Usage:
//   const { wallet, address } = await createAgentWallet();

async function createAgentWallet() {
  // TODO: uncomment after `npm install @coinbase/agentkit`
  //
  // const { AgentKit } = require("@coinbase/agentkit");
  //
  // const agentKit = await AgentKit.from({
  //   cdpApiKeyName: AGENTKIT_CONFIG.cdp.apiKeyName,
  //   cdpApiKeyPrivateKey: AGENTKIT_CONFIG.cdp.privateKey,
  //   networkId: AGENTKIT_CONFIG.networkId,
  // });
  //
  // const wallet = agentKit.wallet;
  // const address = await wallet.getDefaultAddress();
  //
  // console.log(`AgentKit wallet: ${address.getId()}`);
  // return { agentKit, wallet, address };

  console.warn("[agentkit-config] createAgentWallet() is a stub — install @coinbase/agentkit to activate.");
  return null;
}

// ── ERC20 GRID transfer helper ───────────────────────────────────────────────
//
// Send GRID from the agent wallet to a recipient.
// AgentKit handles gas (ETH on Base is very cheap).
//
// Usage:
//   await sendGrid(wallet, "0xRecipient", "100");  // 100 GRID

async function sendGrid(wallet, toAddress, amountGrid) {
  if (!AGENTKIT_CONFIG.gridToken.address) {
    throw new Error("GRID_TOKEN_ADDRESS not set — deploy NexusGrid.sol first and add to .env");
  }

  // TODO: uncomment after `npm install @coinbase/agentkit`
  //
  // const transfer = await wallet.createTransfer({
  //   amount: amountGrid,
  //   assetId: AGENTKIT_CONFIG.gridToken.address, // ERC20 contract address
  //   destination: toAddress,
  //   gasless: false, // set true if you have Coinbase gasless enabled
  // });
  //
  // await transfer.wait();
  // return transfer;

  console.warn("[agentkit-config] sendGrid() is a stub — install @coinbase/agentkit to activate.");
  return null;
}

// ── Permit helper (for x402 gasless approvals) ───────────────────────────────
//
// Sign an EIP-2612 permit for the x402 middleware.
// This lets agents authorize GRID spending WITHOUT an on-chain approval tx.
// The permit is submitted by the x402 server when charging the agent.
//
// See: coinbase/x402-middleware.js for how this permit is consumed.

async function signGridPermit({ wallet, spender, value, deadline }) {
  // TODO: implement EIP-2612 permit signing
  // Requires reading the nonce from NexusGrid.nonces(owner) and signing the
  // EIP-712 typed data off-chain.
  //
  // Libraries: ethers.js signTypedData or viem signTypedData
  //
  // Domain:
  //   name: "Nexus Grid"
  //   version: "1"
  //   chainId: AGENTKIT_CONFIG.gridToken.chainId
  //   verifyingContract: AGENTKIT_CONFIG.gridToken.address
  //
  // Types:
  //   Permit(address owner, address spender, uint256 value, uint256 nonce, uint256 deadline)

  console.warn("[agentkit-config] signGridPermit() is a stub — implement EIP-2612 signing.");
  return null;
}

module.exports = {
  AGENTKIT_CONFIG,
  createAgentWallet,
  sendGrid,
  signGridPermit,
};
