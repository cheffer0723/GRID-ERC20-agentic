// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";

/**
 * @title NexusGrid
 * @dev GRID — the native token of the Nexus Grid agentic payment network.
 *
 * Design principles:
 *   - Fully immutable: no owner, no admin, no pause, no upgrade proxy.
 *     Once deployed, the contract cannot be altered. Trust is structural.
 *   - ERC20Permit: enables gasless approvals via EIP-2612 signatures.
 *     This is what x402 uses for off-chain approval flows — agents can
 *     authorize payments without an on-chain transaction for the approval step.
 *   - ERC20Burnable: agents or protocol mechanics can burn GRID tokens.
 *     Useful for fee-burn models, slashing, or deflationary mechanics later.
 *   - ERC20Votes: on-chain governance weight baked in at zero extra cost.
 *     Cannot be added post-deployment — including it now keeps all options open.
 *
 * Deployment target: Base (Coinbase L2)
 *   Base is the natural home for this token — Coinbase AgentKit and x402
 *   are both Base-native, gas fees are negligible for micro-payments,
 *   and Coinbase wallet infrastructure integrates directly.
 *
 * Supply: 1,000,000,000 GRID (1 billion), minted to deployer on construction.
 *   The deployer is expected to immediately distribute via vesting contracts,
 *   liquidity pools, or a treasury multisig. No further minting is possible.
 *
 * x402 integration:
 *   x402 does NOT live in this contract. It lives in your agent/server code.
 *   This contract provides ERC20Permit — the EIP-2612 signature standard —
 *   which x402 uses to authorize payments gaslessly. See:
 *   coinbase/x402-middleware.js for the server-side integration.
 *
 * Coinbase AgentKit integration:
 *   See coinbase/agentkit-config.js for wallet setup.
 *   The CDP key at mvp/secrets/coinbase_cdp_key.pem is used for server-side
 *   wallet management. Update GRID_TOKEN_ADDRESS in .env after deployment.
 */
contract NexusGrid is ERC20, ERC20Permit, ERC20Burnable, ERC20Votes {

    constructor()
        ERC20("Nexus Grid", "GRID")
        ERC20Permit("Nexus Grid")
    {
        // Mint entire supply to deployer.
        // Deployer should immediately transfer to vesting/treasury/multisig.
        // No additional minting is ever possible.
        _mint(msg.sender, 1_000_000_000 * 10 ** decimals());
    }

    // ── Required overrides ────────────────────────────────────────────────────

    /**
     * @dev ERC20Votes requires overriding _update to hook into vote tracking.
     */
    function _update(address from, address to, uint256 value)
        internal
        override(ERC20, ERC20Votes)
    {
        super._update(from, to, value);
    }

    /**
     * @dev Both ERC20Permit and Nonces define nonces(). Resolve the ambiguity.
     */
    function nonces(address owner)
        public
        view
        override(ERC20Permit, Nonces)
        returns (uint256)
    {
        return super.nonces(owner);
    }
}
