// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// TEST ONLY. Same job as the standard CREATE2 deployer used on real networks
// (0x4e59b44847b379578588920cA78FbF26c0B4956C): deploys code at an address fixed
// by (factory, salt, code). Uniswap v4 needs this because a hook's address
// must carry its permission flags.
contract TestCreate2Factory {
    event Deployed(address addr);

    function deploy(bytes32 salt, bytes calldata initCode) external returns (address addr) {
        bytes memory code = initCode;
        assembly {
            addr := create2(0, add(code, 0x20), mload(code), salt)
        }
        require(addr != address(0), "create2 failed");
        emit Deployed(addr);
    }
}
