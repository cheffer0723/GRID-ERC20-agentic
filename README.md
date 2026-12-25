# NexusGrid (GRID)

**GRID** is the native ERC20 token of the Nexus agentic payment network — a fully immutable, governance-ready token deployed on Base (Coinbase L2), purpose-built for agent-to-agent micropayments via the x402 protocol and Coinbase AgentKit.

---

## Overview

NexusGrid is designed from the ground up for agentic economies: autonomous AI agents that transact with each other, pay for API access, and settle on-chain without human intervention.

| Property | Value |
|---|---|
| Token Name | Nexus Grid |
| Symbol | GRID |
| Decimals | 18 |
| Total Supply | 1,000,000,000 GRID (fixed) |
| Network | Base (Coinbase L2) |
| Mainnet Chain ID | 8453 |
| Testnet | Base Sepolia (84532) |

---

## Why Base?

Base is the natural home for GRID:

- **Coinbase AgentKit** — first-class wallet management for autonomous agents, native to Base
- **x402 protocol** — HTTP 402 micropayment standard built by Coinbase, Base-native
- **Negligible gas fees** — sub-cent transactions make agent micropayments economically viable
- **EIP-3009 signed transfers** — an agent signs one message and the payment settles in one transaction, the method x402 uses by default (same as USDC)

---

## Token Design

### Fully Immutable
No owner. No admin. No pause. No upgrade proxy. Once deployed, the contract cannot be altered. Trust is structural — baked into the bytecode, not promised in a doc.

### Signed transfers (EIP-3009)
A holder signs a payment message off-chain; anyone (an agent, an x402 facilitator) submits it and pays the gas. One signature = one payment, no approve step. Each signature has a one-time random nonce and a time window, can be cancelled by its signer before use, and works for normal wallets and smart-contract wallets (ERC-1271, e.g. Coinbase Smart Wallet). Same rules as USDC's implementation, which x402 was built around.

### ERC20Permit (EIP-2612)
Sign-to-approve, kept for apps and x402's Permit2 route that use it.

### ERC20Burnable
Agents or protocol mechanics can burn GRID. Designed for fee-burn models, slashing conditions, or deflationary mechanics.

### No built-in voting
Voting was removed: it made every transfer cost more gas for all holders. If governance is ever wanted, it can be a separate contract later.

### Launch supply goes straight to its destinations
All 1,000,000,000 GRID are minted once at deploy, directly to the recipients in `config/launch-allocation.js` (locked liquidity, vesting, agent rewards pool, multisig). The deployer wallet gets nothing. The contract refuses any split that doesn't add up to exactly 1,000,000,000, and the deploy script refuses to deploy to a real network while any address or amount is still a placeholder or any recipient is a plain wallet instead of a contract.

---

## Project Structure

```
nexus-grid/
├── contracts/
│   ├── NexusGrid.sol          # ERC20 token contract
│   ├── EIP3009.sol            # Signed transfers (EIP-3009)
│   └── mocks/                 # Test-only helpers, never deployed
├── config/
│   └── launch-allocation.js   # Where the 1B GRID go at deploy (placeholders)
├── scripts/
│   └── deploy.js              # Hardhat deployment script
├── test/
│   └── NexusGrid.test.js      # Token behavior tests
├── coinbase/
│   ├── agentkit-config.js     # Coinbase AgentKit wallet scaffold
│   └── x402-middleware.js     # HTTP 402 payment middleware
├── hardhat.config.js          # Hardhat config (Base + Base Sepolia)
├── package.json
└── .env.example               # Environment variable template
```

---

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Fill in your `.env`:

```
DEPLOYER_PRIVATE_KEY=your_deployer_wallet_private_key
BASESCAN_API_KEY=your_basescan_api_key
```

### 3. Run the tests

```bash
npm test
```

Tests run on Hardhat's local in-memory chain. Nothing is sent to any network.

> OpenZeppelin is pinned to exactly `5.0.2` because the compiler is pinned to `0.8.20`. Newer OpenZeppelin 5.x releases need Solidity `0.8.24`+ with the Cancun EVM. Change both together if you upgrade.

### 4. Deploy to Base Sepolia (testnet)

```bash
npm run deploy:testnet
```

Output includes the contract address and a Basescan link. Copy the address into your `.env`:

```
GRID_TOKEN_ADDRESS=0x...
```

### 5. Verify on Basescan

```bash
npx hardhat verify --network base-sepolia --constructor-args deployments/base-sepolia-constructor-args.js <DEPLOYED_ADDRESS>
```

### 6. Deploy to Base mainnet

```bash
CONFIRM_MAINNET_DEPLOY="deploy GRID to Base mainnet" npm run deploy:mainnet
```

The deploy script refuses to touch Base mainnet unless `CONFIRM_MAINNET_DEPLOY` is set to that exact phrase.

> ⚠️ Mainnet deploy is irreversible, and so is the launch split. Fill in `config/launch-allocation.js` (every recipient a deployed contract) and test the exact split on Base Sepolia first.

---

## Coinbase Integration

### AgentKit

`coinbase/agentkit-config.js` provides the scaffold for a Coinbase AgentKit wallet that holds and transacts GRID. It loads your CDP key from the path specified in `.env` and exposes:

- `createAgentWallet()` — initialize a managed wallet
- `sendGrid(wallet, toAddress, amount)` — transfer GRID
- `signGridPermit(...)` — sign an EIP-2612 permit for x402

### x402 Middleware

`coinbase/x402-middleware.js` is an Express middleware that gates API endpoints behind GRID payments using the x402 protocol:

```js
const { gridPaymentMiddleware } = require('./coinbase/x402-middleware');

// Charge 1 GRID per call to this endpoint
app.get('/api/signal', gridPaymentMiddleware, (req, res) => {
  res.json({ signal: '...' });
});
```

**Flow:**
1. Agent calls your endpoint
2. No payment → server returns `HTTP 402` with GRID payment requirements
3. Agent signs an EIP-3009 transfer authorization and retries with `X-Payment` header
4. Facilitator verifies and settles the signed transfer on-chain
5. Request proceeds

> 🚧 **Not finished.** Payment verification is not implemented yet, so the middleware currently refuses every payment (it fails closed). It will be rebuilt on the current x402 SDK using the EIP-3009 signed transfers now built into GRID (x402's default "exact" method).

---

## Environment Variables

| Variable | Description |
|---|---|
| `DEPLOYER_PRIVATE_KEY` | Deployer wallet private key (hex, no 0x) |
| `BASE_RPC_URL` | Base mainnet RPC (defaults to public endpoint) |
| `BASE_SEPOLIA_RPC_URL` | Base Sepolia RPC (defaults to public endpoint) |
| `BASESCAN_API_KEY` | For contract verification on Basescan |
| `GRID_TOKEN_ADDRESS` | Deployed contract address (set after deploy) |
| `COINBASE_CDP_KEY_NAME` | CDP API key name from Coinbase Developer Platform |
| `COINBASE_CDP_PRIVATE_KEY` | CDP private key (inline PEM) |
| `COINBASE_CDP_KEY_PATH` | Path to CDP PEM file |
| `COINBASE_NETWORK_ID` | `base-mainnet` or `base-sepolia` |
| `X402_RECEIVER` | Wallet that collects GRID payment fees |
| `X402_PRICE_GRID` | GRID per API call (e.g. `"1"`) |

---

## License

MIT
