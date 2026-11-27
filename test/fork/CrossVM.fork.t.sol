// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Test } from "forge-std/Test.sol";

/// @notice Diana fork checks. Skipped unless QORE_EVM_RPC is set.
/// @dev A fork reproduces chain *state* only. QoreChain's PQ and CrossVM precompiles are
///      node-side (they are stateless: nothing is deployed at their addresses), so a fork
///      cannot execute them and asserting `extcodesize` there is meaningless. Their
///      behaviour is proven against the live RPC by `tools/e2e/probe.mjs`. This suite keeps
///      the state-level expectations that a fork can actually check.
contract CrossVMForkTest is Test {
    address constant FUSD = 0x97143B771D34ddb9130b807b135Ae675A5a963CA;

    bool internal forked;

    function setUp() public {
        string memory rpc = vm.envOr("QORE_EVM_RPC", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        forked = true;
    }

    function test_Fork_ChainId() public {
        if (!forked) {
            vm.skip(true);
            return;
        }
        assertEq(block.chainid, 9800);
    }

    /// @dev The fUSD token the LC escrows is the real 6-decimal contract on Diana.
    function test_Fork_FusdToken() public {
        if (!forked) {
            vm.skip(true);
            return;
        }
        assertGt(FUSD.code.length, 0, "fUSD has no code");
        (bool ok, bytes memory ret) = FUSD.staticcall(abi.encodeWithSignature("decimals()"));
        assertTrue(ok);
        assertEq(abi.decode(ret, (uint8)), 6);
    }

    /// @dev Spike S2 result, recorded here so the assumption has a test: the PQ precompiles
    ///      cannot be exercised from a fork. See `tools/e2e/probe.mjs` for the live probe.
    function test_Fork_PrecompilesAreNodeSide() public {
        if (!forked) {
            vm.skip(true);
            return;
        }
        assertEq(address(0x0000000000000000000000000000000000000a01).code.length, 0);
        assertEq(address(0x0000000000000000000000000000000000000901).code.length, 0);
    }

    /// @dev Spike S1 placeholder: once a signature fixture exists, call
    ///      IQorePQC(PQC_VERIFY).pqcVerify(pubkey, sig, digest) here and assert true for a
    ///      known-good pair and false for a tampered one.
    function test_Fork_PQVerifyFixturePending() public {
        if (!forked) {
            vm.skip(true);
            return;
        }
        vm.skip(true);
    }

    /// @dev Spike S4 placeholder: once the qday-receipts query schema is confirmed, assert
    ///      the LC contract's derived qor1 sender equals the recorded sender.
    function test_Fork_Qor1MappingPending() public {
        if (!forked) {
            vm.skip(true);
            return;
        }
        vm.skip(true);
    }
}
