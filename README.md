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
All 1,000,000,000 GRID are minted once at deploy, directly to the launch contracts. The deployer wallet gets nothing. The contract refuses any split that doesn't add up to exactly 1,000,000,000.

---

## Launch design

`scripts/launch.js` deploys everything in order on Base (or Base Sepolia for practice):

| Step | Contract | What it is | GRID |
|---|---|---|---|
| 1 | `GridPoolHook` | Locked liquidity + fee router + agent rebates (Uniswap v4 hook, no owner) | 400,000,000 |
| 2 | `GridVestingWallet` | Agent rewards stream: pays the hook, linear over 4 years | 350,000,000 |
| 3 | `GridVestingWallet` | Founder: nothing for 1 year, then linear over 3 years | 100,000,000 |
| — | Treasury Safe | 3% of the treasury share on day one (Safe must exist first) | 4,500,000 |
| 4 | `GridVestingWallet` | Treasury: pays the Safe, linear over 2 years | 145,500,000 |
| 5 | `NexusGrid` | The token, minted straight to the five above | 1,000,000,000 |
| 6 | `hook.launch()` | Opens the ETH/GRID pool (1% fee) and locks the 400M forever | — |

**GridPoolHook** holds the pool position itself and has no function that removes it. Anyone can call `collectFees()`: the ETH side of the fees goes to the treasury Safe, the GRID side stays in the hook as agent rewards. The pool is open to everyone. A swap that names an agent registered in the ERC-8004 identity registry (`hookData = abi.encode(agentAddress)`) earns that agent a GRID rebate of 40% of the 1% fee, so rebates can never make wash trading pay. Swaps never fail because of the hook. `launch()` runs once, by the deployer, and only sets things up.

**GridVestingWallet** is OpenZeppelin's audited `VestingWallet` (5.0.2), unchanged.

Only `GridPoolHook` is new code. It needs an outside audit before mainnet.

---

## Project Structure

```
nexus-grid/
├── contracts/
│   ├── NexusGrid.sol          # ERC20 token contract
│   ├── EIP3009.sol            # Signed transfers (EIP-3009)
│   ├── launch/GridPoolHook.sol      # Locked liquidity + fees + agent rebates (Uniswap v4 hook)
│   ├── launch/GridVestingWallet.sol # OpenZeppelin VestingWallet, unchanged
│   └── mocks/                 # Test-only helpers (incl. Uniswap's PoolManager), never deployed
├── config/
│   ├── launch-settings.js     # Uniswap + ERC-8004 addresses, start price, vesting lengths
│   └── launch-allocation.js   # Old token-only split (kept for reference)
├── scripts/
│   ├── launch.js              # Full launch, all contracts in order
│   ├── verify-launch.js       # Verifies every launch contract on Basescan
│   ├── lib/launch-math.js     # Start price ticks + hook address mining
│   └── deploy.js              # Token-only deploy (refuses real networks)
├── test/
│   ├── NexusGrid.test.js      # Token behavior tests
│   └── GridLaunch.test.js     # Full launch on a real Uniswap v4 PoolManager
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
DEPLOYER_PRIVATE_KEY=a_brand_new_wallet_that_only_holds_gas
ETHERSCAN_API_KEY=your_etherscan_api_key
TREASURY_SAFE=0xYourSafe
FOUNDER_WALLET=0xYourWallet
ETH_USD=3000
```

### 3. Run the tests

```bash
npm test
```

Tests run on Hardhat's local in-memory chain. Nothing is sent to any network.

> OpenZeppelin is pinned to exactly `5.0.2` because the compiler is pinned to `0.8.20`. Newer OpenZeppelin 5.x releases need Solidity `0.8.24`+ with the Cancun EVM. Change both together if you upgrade.

### 4. Practice launch on Base Sepolia

```bash
npm run launch:local      # full launch on the local chain first
npm run launch:testnet    # then Base Sepolia (needs test ETH, a test Safe, TREASURY_SAFE, FOUNDER_WALLET, ETH_USD)
```

Every address lands in `deployments/<network>-launch.json`.

### 5. Verify on Basescan

```bash
npm run verify:launch:testnet
```

### 6. Launch on Base mainnet

```bash
CONFIRM_MAINNET_DEPLOY="launch GRID on Base mainnet" npm run launch:mainnet
```

The script refuses Base mainnet unless `CONFIRM_MAINNET_DEPLOY` is that exact phrase.

> ⚠️ Mainnet launch is irreversible: split, start price and pool are final. Do the full practice launch on Base Sepolia first, get `GridPoolHook` audited, and get a lawyer's review.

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
| `DEPLOYER_PRIVATE_KEY` | Brand-new deployer wallet key (hex, no 0x). Only pays gas; never reuse an old key |
| `TREASURY_SAFE` | Treasury Safe multisig address (create it first) |
| `FOUNDER_WALLET` | Wallet that receives founder vesting |
| `ETH_USD` | ETH price at launch, sets the GRID start price |
| `BASE_RPC_URL` | Base mainnet RPC (defaults to public endpoint) |
| `BASE_SEPOLIA_RPC_URL` | Base Sepolia RPC (defaults to public endpoint) |
| `ETHERSCAN_API_KEY` | etherscan.io key; verifies on Basescan via Etherscan's V2 API |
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
