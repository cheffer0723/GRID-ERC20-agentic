// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// TEST ONLY. Stands in for the ERC-8004 identity registry (an ERC-721) in tests.
// The practice launch on Base Sepolia uses the real ERC-8004 registry there.
contract MockIdentityRegistry {
    mapping(address => uint256) internal _balances;
    bool public broken;

    function register(address agent) external {
        _balances[agent] += 1;
    }

    /// Makes balanceOf revert, to prove a broken registry can't block swaps.
    function setBroken(bool b) external {
        broken = b;
    }

    function balanceOf(address agent) external view returns (uint256) {
        require(!broken, "registry broken");
        return _balances[agent];
    }
}
