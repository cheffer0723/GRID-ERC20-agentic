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
- **EIP-2612 Permit support** — gasless approvals mean agents can authorize payments off-chain

---

## Token Design

### Fully Immutable
No owner. No admin. No pause. No upgrade proxy. Once deployed, the contract cannot be altered. Trust is structural — baked into the bytecode, not promised in a doc.

### ERC20Permit (EIP-2612)
Enables gasless approvals via signed messages. This is the mechanism x402 uses — agents authorize GRID payments off-chain without spending ETH on an approval transaction first.

### ERC20Burnable
Agents or protocol mechanics can burn GRID. Designed for fee-burn models, slashing conditions, or deflationary mechanics.

### ERC20Votes
On-chain governance weight is included at zero marginal cost. This cannot be added post-deployment — including it now keeps all governance options open.

---

## Project Structure

```
nexus-grid/
├── contracts/
│   └── NexusGrid.sol          # ERC20 token contract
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
npx hardhat verify --network base-sepolia <DEPLOYED_ADDRESS>
```

### 6. Deploy to Base mainnet

```bash
CONFIRM_MAINNET_DEPLOY="deploy GRID to Base mainnet" npm run deploy:mainnet
```

The deploy script refuses to touch Base mainnet unless `CONFIRM_MAINNET_DEPLOY` is set to that exact phrase.

> ⚠️ Mainnet deploy is irreversible. The deployer receives 1,000,000,000 GRID. Transfer to a treasury multisig immediately before going public.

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
3. Agent signs EIP-2612 permit and retries with `X-Payment` header
4. Middleware verifies and settles the permit on-chain
5. Request proceeds

> 🚧 **Not finished.** Payment verification is not implemented yet, so the middleware currently refuses every payment (it fails closed). It will be rebuilt on the current x402 SDK using the Permit2 transfer method, since GRID supports EIP-2612 permit but not EIP-3009.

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
