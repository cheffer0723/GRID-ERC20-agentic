/**
 * x402 Payment Middleware — NexusGrid (GRID)
 * ===========================================
 * Middleware that charges agents GRID tokens via the x402 payment protocol
 * before allowing access to a paid API endpoint.
 *
 * x402 docs:   https://x402.org
 * x402 GitHub: https://github.com/coinbase/x402
 *
 * How it works:
 *   1. Client (agent) calls your API endpoint.
 *   2. If no payment header, server responds HTTP 402 with payment requirements.
 *   3. Agent signs an EIP-2612 permit for GRID and retries with X-Payment header.
 *   4. Middleware verifies permit, submits on-chain, then allows the request through.
 *
 * Prerequisites:
 *   npm install x402 dotenv ethers
 *
 * Environment variables (see .env.example):
 *   GRID_TOKEN_ADDRESS   — deployed NexusGrid contract address
 *   X402_RECEIVER        — wallet address that receives GRID payments
 *   X402_PRICE_GRID      — GRID per API call (e.g., "1" for 1 GRID)
 *   COINBASE_NETWORK_ID  — "base-mainnet" or "base-sepolia"
 *
 * Usage (Express):
 *   const { gridPaymentMiddleware } = require("./coinbase/x402-middleware");
 *   app.use("/api/paid-endpoint", gridPaymentMiddleware, yourHandler);
 */

const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });

// ── Config ───────────────────────────────────────────────────────────────────

const TOKEN_ADDRESS  = process.env.GRID_TOKEN_ADDRESS  || "";
const RECEIVER       = process.env.X402_RECEIVER       || "";
const PRICE_GRID     = process.env.X402_PRICE_GRID     || "1";     // 1 GRID per call
const NETWORK_ID     = process.env.COINBASE_NETWORK_ID || "base-sepolia";

const CHAIN_ID = NETWORK_ID === "base-mainnet" ? 8453 : 84532;

// Convert GRID amount to wei (18 decimals)
function toWei(gridAmount) {
  // ethers.parseUnits(gridAmount, 18) — requires ethers installed
  return BigInt(Math.round(parseFloat(gridAmount) * 1e18)).toString();
}

// ── Payment requirements payload (HTTP 402 response body) ────────────────────
//
// Returned to the agent when no payment is present.
// Agent reads this, signs a permit, and retries with X-Payment header.

function buildPaymentRequirements() {
  if (!TOKEN_ADDRESS) {
    throw new Error("GRID_TOKEN_ADDRESS not set — deploy NexusGrid.sol first.");
  }
  if (!RECEIVER) {
    throw new Error("X402_RECEIVER not set — set the wallet that collects GRID fees.");
  }

  return {
    scheme: "erc20-permit",                // x402 payment scheme
    network: NETWORK_ID,
    chainId: CHAIN_ID,
    token: {
      address: TOKEN_ADDRESS,
      symbol: "GRID",
      decimals: 18,
    },
    payTo: RECEIVER,
    maxAmountRequired: toWei(PRICE_GRID),  // exact or max GRID in wei
    resource: "nexusgrid-api",             // human-readable resource name
    description: `${PRICE_GRID} GRID per API call`,
    mimeType: "application/json",
    outputSchema: null,                    // optional: JSON schema of response
    extra: {
      permitVersion: "1",
      name: "Nexus Grid",                  // EIP-712 domain name — must match contract
    },
  };
}

// ── Payment verification ──────────────────────────────────────────────────────
//
// Validates the X-Payment header sent by the agent.
// In production: use the x402 SDK's verifyPayment() and settlePayment().

async function verifyAndSettlePayment(paymentHeader) {
  // TODO: uncomment after `npm install x402`
  //
  // const { verifyPayment, settlePayment } = require("x402/server");
  //
  // const paymentPayload = JSON.parse(
  //   Buffer.from(paymentHeader, "base64").toString("utf8")
  // );
  //
  // const verifyResult = await verifyPayment(paymentPayload, buildPaymentRequirements());
  // if (!verifyResult.isValid) {
  //   return { ok: false, reason: verifyResult.invalidReason };
  // }
  //
  // const settleTx = await settlePayment(paymentPayload);
  // return { ok: true, txHash: settleTx.hash, payer: verifyResult.payer };

  console.warn("[x402-middleware] verifyAndSettlePayment() is a stub — install x402 to activate.");

  // Stub: accept any non-empty header so you can test routing during dev.
  if (paymentHeader && paymentHeader.length > 0) {
    return { ok: true, txHash: "0xSTUB", payer: "0xSTUB" };
  }
  return { ok: false, reason: "No payment header" };
}

// ── Express middleware ────────────────────────────────────────────────────────
//
// Drop this in front of any route you want to monetize with GRID.
//
// Usage:
//   app.get("/api/signal", gridPaymentMiddleware, (req, res) => { ... });

async function gridPaymentMiddleware(req, res, next) {
  const paymentHeader = req.headers["x-payment"] || req.headers["x-payload"];

  // No payment header → return 402 with requirements
  if (!paymentHeader) {
    const requirements = buildPaymentRequirements();
    return res.status(402).json({
      error: "Payment Required",
      x402Version: 1,
      accepts: [requirements],
    });
  }

  // Has payment header → verify and settle
  try {
    const result = await verifyAndSettlePayment(paymentHeader);

    if (!result.ok) {
      return res.status(402).json({
        error: "Payment Invalid",
        reason: result.reason,
      });
    }

    // Attach payment metadata to request for downstream handlers
    req.x402 = {
      payer: result.payer,
      txHash: result.txHash,
      amountGrid: PRICE_GRID,
    };

    next();
  } catch (err) {
    console.error("[x402-middleware] Payment settlement error:", err);
    return res.status(500).json({ error: "Payment settlement failed", detail: err.message });
  }
}

// ── Standalone usage (non-Express) ───────────────────────────────────────────
//
// If you're not using Express, call these directly:
//   const reqs = getPaymentRequirements();  // send to agent on 402
//   const result = await verifyAndSettle(header);  // validate agent's retry

module.exports = {
  gridPaymentMiddleware,        // Express middleware
  buildPaymentRequirements,     // 402 response body
  verifyAndSettlePayment,       // verify + settle payment header
  toWei,                        // GRID amount → wei string
  TOKEN_ADDRESS,
  CHAIN_ID,
  NETWORK_ID,
};
