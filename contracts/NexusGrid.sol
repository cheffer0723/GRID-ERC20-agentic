// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "./EIP3009.sol";

/**
 * @title NexusGrid
 * @dev GRID — the native token of the Nexus Grid agentic payment network.
 *
 * Design principles:
 *   - Fully immutable: no owner, no admin, no pause, no upgrade proxy,
 *     no mint after deploy. Once deployed, nobody can change it.
 *   - EIP-3009 signed transfers: a holder (human or agent) signs one message
 *     and anyone can submit it. One signature = one payment, no approve step.
 *     This is the method x402 uses by default (same as USDC).
 *   - ERC20Permit (EIP-2612): sign-to-approve, kept for apps and x402's
 *     Permit2 route that use it.
 *   - ERC20Burnable: holders can burn their own tokens. Supply can only shrink.
 *   - No voting built in. Governance, if ever wanted, can be a separate
 *     contract later; holders don't pay extra gas for it on every transfer.
 *
 * Supply: exactly 1,000,000,000 GRID, minted once in the constructor straight
 * to the launch recipients (locked liquidity, vesting contracts, agent rewards
 * pool, multisig). The deployer receives nothing unless listed. The amounts
 * must add up to exactly 1,000,000,000 GRID or the deploy fails.
 *
 * Deployment target: Base (Coinbase L2).
 */
contract NexusGrid is ERC20, ERC20Permit, ERC20Burnable, EIP3009 {
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 * 10 ** 18;

    error NexusGridBadAllocation();
    error NexusGridSupplyMismatch(uint256 allocated, uint256 required);

    constructor(address[] memory recipients, uint256[] memory amounts)
        ERC20("Nexus Grid", "GRID")
        ERC20Permit("Nexus Grid")
    {
        if (recipients.length == 0 || recipients.length != amounts.length) revert NexusGridBadAllocation();

        uint256 allocated = 0;
        for (uint256 i = 0; i < recipients.length; i++) {
            if (amounts[i] == 0) revert NexusGridBadAllocation();
            // _mint reverts on the zero address (ERC20InvalidReceiver).
            _mint(recipients[i], amounts[i]);
            allocated += amounts[i];
        }
        if (allocated != TOTAL_SUPPLY) revert NexusGridSupplyMismatch(allocated, TOTAL_SUPPLY);
    }
}
