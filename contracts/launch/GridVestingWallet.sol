// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/finance/VestingWallet.sol";

/**
 * @title GridVestingWallet
 * @notice OpenZeppelin's audited VestingWallet (v5.0.2), unchanged, under a GRID name
 *         so each copy reads clearly on Basescan. Used three times at launch:
 *
 *   - Agent rewards stream: 350M GRID to GridPoolHook, linear over 4 years.
 *     Its beneficiary is the hook contract, which has no code to change it,
 *     so the rewards can never be redirected.
 *   - Founder vesting: 100M GRID to Chris, nothing for 1 year, then linear over 3 years.
 *   - Treasury vesting: 145.5M GRID to the treasury Safe, linear over 2 years.
 *
 * Anyone can call release(token) to push what has unlocked to the beneficiary.
 * The beneficiary (owner) can hand its right to a new address; nobody can speed
 * up, stop or claw back the schedule.
 */
contract GridVestingWallet is VestingWallet {
    constructor(address beneficiary, uint64 startTimestamp, uint64 durationSeconds)
        VestingWallet(beneficiary, startTimestamp, durationSeconds)
    {}
}
