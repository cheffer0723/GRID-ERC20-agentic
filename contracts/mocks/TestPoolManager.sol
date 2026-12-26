// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// TEST ONLY. Compiles Uniswap's own v4 PoolManager (from @uniswap/v4-core) so local
// tests run against the real pool code. Real networks use Uniswap's deployed
// PoolManager (addresses in config/launch-settings.js); this is never deployed there.
import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";
