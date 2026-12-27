// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

// TEST ONLY. Minimal Uniswap v4 swap router used by the launch tests and the
// Base Sepolia practice launch to trade ETH <-> GRID through the pool.

import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";

interface IERC20Like {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

contract TestSwapRouter is IUnlockCallback {
    IPoolManager public immutable manager;

    struct Job {
        address payer;
        PoolKey key;
        bool zeroForOne;
        int256 amountSpecified;
        bytes hookData;
    }

    constructor(IPoolManager _manager) {
        manager = _manager;
    }

    /// amountSpecified < 0 = exact input. Buying GRID: zeroForOne = true, send ETH as msg.value.
    function swap(PoolKey calldata key, bool zeroForOne, int256 amountSpecified, bytes calldata hookData)
        external
        payable
        returns (BalanceDelta delta)
    {
        delta = abi.decode(
            manager.unlock(abi.encode(Job(msg.sender, key, zeroForOne, amountSpecified, hookData))), (BalanceDelta)
        );
        if (address(this).balance > 0) {
            (bool ok,) = msg.sender.call{value: address(this).balance}("");
            require(ok, "refund failed");
        }
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(manager), "only manager");
        Job memory j = abi.decode(data, (Job));
        BalanceDelta delta = manager.swap(
            j.key,
            SwapParams({
                zeroForOne: j.zeroForOne,
                amountSpecified: j.amountSpecified,
                sqrtPriceLimitX96: j.zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            j.hookData
        );
        _settle(j.key.currency0, j.payer, delta.amount0());
        _settle(j.key.currency1, j.payer, delta.amount1());
        return abi.encode(delta);
    }

    function _settle(Currency c, address payer, int128 amount) internal {
        if (amount < 0) {
            uint256 owed = uint256(uint128(-amount));
            if (Currency.unwrap(c) == address(0)) {
                manager.settle{value: owed}();
            } else {
                manager.sync(c);
                IERC20Like(Currency.unwrap(c)).transferFrom(payer, address(manager), owed);
                manager.settle();
            }
        } else if (amount > 0) {
            manager.take(c, payer, uint256(uint128(amount)));
        }
    }

    receive() external payable {}
}
