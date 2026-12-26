// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {FixedPoint96} from "@uniswap/v4-core/src/libraries/FixedPoint96.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";

interface IERC20Minimal {
    function balanceOf(address) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function totalSupply() external view returns (uint256);
}

interface IVestingWalletMinimal {
    function owner() external view returns (address);
    function release(address token) external;
}

/**
 * @title GridPoolHook
 * @notice One contract that does three jobs for the GRID launch, with no owner:
 *
 *   1. Locked liquidity. It opens the ETH/GRID Uniswap v4 pool and puts its
 *      400M GRID into it as one position. There is NO code path that removes
 *      that liquidity, so it is locked forever.
 *   2. Fee routing. Anyone can call collectFees(). The ETH side of the trading
 *      fees goes to the treasury Safe, the GRID side stays here as agent rewards.
 *   3. Agent rewards. The pool is open to everyone. A swap whose hookData names
 *      an agent registered in the ERC-8004 identity registry pays that agent a
 *      rebate in GRID of REBATE_SHARE_BPS of the pool fee. The rebate is always
 *      less than half the fee the swap paid, so trading just to farm rebates
 *      always loses money. Rebates are paid from GRID this contract holds:
 *      the 4-year agent rewards stream plus the GRID side of the fees.
 *
 * Safety rules built in:
 *   - A swap can never fail because of this hook: identity checks and rebate
 *     payments are wrapped so any error just means "no rebate".
 *   - Only this contract can create the pool (beforeInitialize always reverts
 *     for anyone else; Uniswap skips the hook when the hook itself initializes).
 *   - launch() can be called once, by the deployer, and only sets things up.
 *     After it, no address has any special power here.
 */
contract GridPoolHook is IHooks, IUnlockCallback {
    using Hooks for IHooks;

    // ── Fixed rules ───────────────────────────────────────────────
    /// Uniswap pool fee: 1% (in hundredths of a basis point).
    uint24 public constant POOL_FEE = 10_000;
    int24 public constant TICK_SPACING = 200;
    /// Share of the pool fee paid back to verified agents: 40% (always < 50%).
    uint256 public constant REBATE_SHARE_BPS = 4_000;
    uint256 internal constant BPS = 10_000;
    uint256 internal constant FEE_DENOMINATOR = 1_000_000;
    /// Gas allowed for the identity registry lookup, so a broken registry can't eat a swap.
    uint256 internal constant REGISTRY_GAS = 60_000;
    uint256 internal constant RELEASE_GAS = 120_000;
    uint256 internal constant TRANSFER_GAS = 80_000;

    uint8 internal constant ACTION_ADD = 1;
    uint8 internal constant ACTION_COLLECT = 2;

    // ── Set once at deploy ────────────────────────────────────────
    IPoolManager public immutable poolManager;
    /// ERC-8004 identity registry (an ERC-721: one NFT per registered agent).
    address public immutable identityRegistry;
    /// Treasury Safe: receives the ETH side of the trading fees.
    address public immutable treasury;
    /// Deployer: may call launch() once, and nothing else, ever.
    address public immutable launcher;

    // ── Set once by launch() ──────────────────────────────────────
    address public grid;
    address public rewardsStream;
    int24 public tickLower;
    int24 public tickUpper;
    uint128 public lockedLiquidity;
    bool public launched;

    // ── Running totals (for anyone to read) ───────────────────────
    uint256 public totalRebatesPaid;
    uint256 public totalEthFeesToTreasury;
    uint256 public totalGridFeesToRewards;

    event Launched(address indexed grid, address indexed rewardsStream, uint160 sqrtPriceX96, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 gridInPool);
    event FeesCollected(uint256 ethToTreasury, uint256 gridToRewards);
    event AgentRebate(address indexed agent, uint256 gridAmount);

    error NotPoolManager();
    error NotLauncher();
    error AlreadyLaunched();
    error NotLaunched();
    error PoolCreatedOnlyByHook();
    error HookNotImplemented();
    error BadLaunchSettings();

    constructor(IPoolManager _poolManager, address _identityRegistry, address _treasury, address _launcher) {
        if (address(_poolManager) == address(0) || _treasury == address(0) || _launcher == address(0)) {
            revert BadLaunchSettings();
        }
        poolManager = _poolManager;
        identityRegistry = _identityRegistry;
        treasury = _treasury;
        launcher = _launcher;
        // Reverts unless this contract's address carries exactly these hook flags.
        Hooks.validateHookPermissions(IHooks(address(this)), getHookPermissions());
    }

    function getHookPermissions() public pure returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.afterSwap = true;
    }

    /// The pool's key. currency0 = native ETH, currency1 = GRID.
    function poolKey() public view returns (PoolKey memory) {
        return PoolKey({
            currency0: Currency.wrap(address(0)),
            currency1: Currency.wrap(grid),
            fee: POOL_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(this))
        });
    }

    // ── Launch (once) ─────────────────────────────────────────────

    /**
     * @notice Opens the pool and locks every GRID this contract holds into it.
     * @param _grid           GRID token. This contract must already hold its launch share.
     * @param _rewardsStream  Vesting contract that streams agent rewards to this contract.
     * @param _tickLower      Bottom of the price range (GRID at its most expensive).
     * @param _tickUpper      Top of the range = starting price (GRID at its cheapest).
     *                        Starting price is exactly the top, so the position holds only GRID.
     */
    function launch(address _grid, address _rewardsStream, int24 _tickLower, int24 _tickUpper) external {
        if (msg.sender != launcher) revert NotLauncher();
        if (launched) revert AlreadyLaunched();
        if (
            _grid == address(0) || _tickLower >= _tickUpper || _tickLower % TICK_SPACING != 0
                || _tickUpper % TICK_SPACING != 0 || _tickLower < TickMath.minUsableTick(TICK_SPACING)
                || _tickUpper > TickMath.maxUsableTick(TICK_SPACING)
        ) revert BadLaunchSettings();
        // The rewards stream must pay this contract, so nobody else can redirect agent rewards.
        if (_rewardsStream == address(0) || IVestingWalletMinimal(_rewardsStream).owner() != address(this)) {
            revert BadLaunchSettings();
        }
        uint256 amount = IERC20Minimal(_grid).balanceOf(address(this));
        if (amount == 0) revert BadLaunchSettings();

        launched = true;
        grid = _grid;
        rewardsStream = _rewardsStream;
        tickLower = _tickLower;
        tickUpper = _tickUpper;

        // Liquidity for a GRID-only position: L = amount * 2^96 / (sqrtUpper - sqrtLower), rounded down,
        // so the GRID needed never exceeds what this contract holds.
        uint160 sqrtPriceStart = TickMath.getSqrtPriceAtTick(_tickUpper);
        uint160 sqrtLower = TickMath.getSqrtPriceAtTick(_tickLower);
        uint256 liq = FullMath.mulDiv(amount, FixedPoint96.Q96, sqrtPriceStart - sqrtLower);
        if (liq == 0 || liq > type(uint128).max) revert BadLaunchSettings();
        lockedLiquidity = uint128(liq);

        poolManager.initialize(poolKey(), sqrtPriceStart);
        poolManager.unlock(abi.encode(ACTION_ADD));

        emit Launched(_grid, _rewardsStream, sqrtPriceStart, _tickLower, _tickUpper, uint128(liq), amount - IERC20Minimal(_grid).balanceOf(address(this)));
    }

    // ── Fees (anyone, any time after launch) ──────────────────────

    /// @notice Sends the ETH side of trading fees to the treasury and keeps the GRID side for agent rewards.
    function collectFees() external returns (uint256 ethToTreasury, uint256 gridToRewards) {
        if (!launched) revert NotLaunched();
        bytes memory result = poolManager.unlock(abi.encode(ACTION_COLLECT));
        (ethToTreasury, gridToRewards) = abi.decode(result, (uint256, uint256));
        totalEthFeesToTreasury += ethToTreasury;
        totalGridFeesToRewards += gridToRewards;
        emit FeesCollected(ethToTreasury, gridToRewards);
    }

    /// @notice Pulls whatever the 4-year rewards stream has unlocked so far into this contract.
    function pullRewards() public {
        if (!launched) revert NotLaunched();
        IVestingWalletMinimal(rewardsStream).release(grid);
    }

    /// GRID currently available for agent rebates.
    function rewardsBalance() external view returns (uint256) {
        return grid == address(0) ? 0 : IERC20Minimal(grid).balanceOf(address(this));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        uint8 action = abi.decode(data, (uint8));
        PoolKey memory key = poolKey();

        if (action == ACTION_ADD) {
            (BalanceDelta delta,) = poolManager.modifyLiquidity(
                key,
                ModifyLiquidityParams({
                    tickLower: tickLower,
                    tickUpper: tickUpper,
                    liquidityDelta: int256(uint256(lockedLiquidity)),
                    salt: bytes32(0)
                }),
                ""
            );
            // GRID-only position: we owe GRID (negative amount1) and no ETH.
            if (delta.amount0() != 0 || delta.amount1() >= 0) revert BadLaunchSettings();
            uint256 owed = uint256(uint128(-delta.amount1()));
            poolManager.sync(key.currency1);
            if (!IERC20Minimal(grid).transfer(address(poolManager), owed)) revert BadLaunchSettings();
            poolManager.settle();
            return "";
        }

        if (action == ACTION_COLLECT) {
            // Zero liquidity change = collect fees only. There is no other call that touches the position.
            (BalanceDelta delta,) = poolManager.modifyLiquidity(
                key,
                ModifyLiquidityParams({
                    tickLower: tickLower,
                    tickUpper: tickUpper,
                    liquidityDelta: 0,
                    salt: bytes32(0)
                }),
                ""
            );
            uint256 eth = delta.amount0() > 0 ? uint256(uint128(delta.amount0())) : 0;
            uint256 gridFees = delta.amount1() > 0 ? uint256(uint128(delta.amount1())) : 0;
            if (eth > 0) poolManager.take(key.currency0, treasury, eth);
            if (gridFees > 0) poolManager.take(key.currency1, address(this), gridFees);
            return abi.encode(eth, gridFees);
        }

        revert HookNotImplemented();
    }

    // ── Hook callbacks used ───────────────────────────────────────

    /// Anyone other than this contract trying to create a pool with this hook is refused.
    function beforeInitialize(address, PoolKey calldata, uint160) external view returns (bytes4) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        revert PoolCreatedOnlyByHook();
    }

    /**
     * Pays a GRID rebate to a registered agent named in hookData (abi.encode(address agent)).
     * Rebate = GRID moved by the swap x pool fee x 40%.
     *   - Selling GRID: the fee is paid in GRID, so the rebate is exactly 40% of it.
     *   - Buying GRID: the fee is paid in ETH worth slightly more than (GRID out x fee),
     *     so the rebate is a little under 40% of it.
     * Never reverts: any problem means no rebate, and the swap goes through untouched.
     */
    function afterSwap(address, PoolKey calldata key, SwapParams calldata, BalanceDelta delta, bytes calldata hookData)
        external
        returns (bytes4, int128)
    {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        if (hookData.length == 32 && Currency.unwrap(key.currency1) == grid && address(key.hooks) == address(this)) {
            _maybeRebate(abi.decode(hookData, (address)), delta.amount1());
        }
        return (IHooks.afterSwap.selector, 0);
    }

    function _maybeRebate(address agent, int128 gridDelta) internal {
        if (agent == address(0) || !_isRegisteredAgent(agent)) return;
        uint256 moved = gridDelta < 0 ? uint256(uint128(-gridDelta)) : uint256(uint128(gridDelta));
        uint256 rebate = moved * POOL_FEE * REBATE_SHARE_BPS / (FEE_DENOMINATOR * BPS);
        if (rebate == 0) return;

        IERC20Minimal token = IERC20Minimal(grid);
        if (token.balanceOf(address(this)) < rebate) {
            // Top up from the rewards stream; failure just means a smaller or no rebate.
            try IVestingWalletMinimal(rewardsStream).release{gas: RELEASE_GAS}(grid) {} catch {}
            uint256 bal = token.balanceOf(address(this));
            if (bal < rebate) rebate = bal;
            if (rebate == 0) return;
        }
        try token.transfer{gas: TRANSFER_GAS}(agent, rebate) returns (bool ok) {
            if (ok) {
                totalRebatesPaid += rebate;
                emit AgentRebate(agent, rebate);
            }
        } catch {}
    }

    function _isRegisteredAgent(address agent) internal view returns (bool) {
        if (identityRegistry == address(0) || identityRegistry.code.length == 0) return false;
        (bool ok, bytes memory ret) = identityRegistry.staticcall{gas: REGISTRY_GAS}(
            abi.encodeWithSignature("balanceOf(address)", agent)
        );
        return ok && ret.length >= 32 && abi.decode(ret, (uint256)) > 0;
    }

    // ── Hook callbacks not used (their flags are off, so Uniswap never calls them) ──

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }

    function afterAddLiquidity(
        address,
        PoolKey calldata,
        ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert HookNotImplemented();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }

    function afterRemoveLiquidity(
        address,
        PoolKey calldata,
        ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert HookNotImplemented();
    }

    function beforeSwap(address, PoolKey calldata, SwapParams calldata, bytes calldata)
        external
        pure
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        revert HookNotImplemented();
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert HookNotImplemented();
    }
}
