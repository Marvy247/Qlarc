// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Test } from "forge-std/Test.sol";
import { Merkle } from "../src/libraries/Merkle.sol";

contract MerkleTest is Test {
    bytes32 constant H0 = 0x322ef370b8ea5197573c5849712996c3cd479c9dc47071c4ba1b8c956bfc18ba;
    bytes32 constant H1 = 0xa469ada3faf03befaaa631c1be204c1b0a557e97367ec00abed554d9437b76c1;
    bytes32 constant H2 = 0x9a48c05c5bd820e5399529229d462f917a8a43e0b7efc41e72cf1e5975b36a7d;

    bytes32 constant L0H = 0x7064f23ca766655761723f88bba9e51d53bb5955e1258a7b0590a0f58b7a1289;
    bytes32 constant L1H = 0xb43885beb28dbcb736e59da0bf8ae7c0c6512a12c0108df8943ba869c3fd8b12;
    bytes32 constant L2H = 0x3e723f6700b862002bf982d442f96e1368e345936593c7206d88d67d97a01129;

    bytes32 constant N0 = 0x00514a86d32c950d821b5d5587b1489464a2a1d2be5611574be20e9677d4a29d;
    bytes32 constant N1 = 0x6f1dbb25330a2d502db314195d73e127fc041e5b80138871e82448f5ef3ba30d;
    bytes32 constant N2 = 0x1a277e78056869a72da49b4636a7de4db1f0e18806dad4fb5d11e4531fc6a025;
    bytes32 constant N01 = 0x720dd4977648f2fbde1046415eb5484b70ee538674ab0fe143ac35c4b4c44260;
    bytes32 constant ROOT = 0x45d1e92337b55e447dd5d0154d116a7ffebe0e3d69a221d6054fda38bf144511;

    function test_LeafHash_GoldenVector() public pure {
        assertEq(Merkle.leafHash(1, 0, 3, 0, H0, 1, 1767225600), L0H);
        assertEq(Merkle.leafHash(1, 1, 3, 1, H1, 1, 1767225600), L1H);
        assertEq(Merkle.leafHash(1, 2, 3, 2, H2, 1, 1767225600), L2H);
    }

    function test_LeafNode_HasZeroPrefix() public pure {
        assertEq(Merkle.leafNode(L0H), N0);
        assertEq(Merkle.leafNode(L1H), N1);
        assertEq(Merkle.leafNode(L2H), N2);
    }

    function test_HashPair_SortsChildren() public pure {
        assertEq(Merkle.hashPair(N0, N1), Merkle.hashPair(N1, N0));
        assertEq(Merkle.hashPair(N0, N1), N01);
    }

    function test_Verify_ThreeLeafProof0() public pure {
        assertTrue(Merkle.verify(ROOT, L0H, _p(N1, N2)));
    }

    function test_Verify_ThreeLeafProof1() public pure {
        assertTrue(Merkle.verify(ROOT, L1H, _p(N0, N2)));
    }

    function test_Verify_ThreeLeafProof2() public pure {
        assertTrue(Merkle.verify(ROOT, L2H, _p(N01)));
    }

    function test_Verify_SingleLeafEmptyProof() public pure {
        bytes32 leaf = keccak256("only");
        assertTrue(Merkle.verify(Merkle.leafNode(leaf), leaf, new bytes32[](0)));
    }

    function test_Verify_WrongRoot() public pure {
        assertFalse(Merkle.verify(bytes32(uint256(1)), L0H, _p(N1, N2)));
    }

    function test_Verify_WrongLeaf() public pure {
        assertFalse(Merkle.verify(ROOT, L1H, _p(N1, N2)));
    }

    function test_Verify_ExtraProofElement() public pure {
        assertFalse(Merkle.verify(ROOT, L0H, _p(N1, N2, N0)));
    }

    function test_Verify_ZeroRootOrLeaf() public pure {
        assertFalse(Merkle.verify(bytes32(0), L0H, _p(N1, N2)));
        assertFalse(Merkle.verify(ROOT, bytes32(0), _p(N1, N2)));
    }

    function test_Verify_ProofAbove32() public pure {
        bytes32[] memory proof = new bytes32[](33);
        for (uint256 i = 0; i < 33; i++) {
            proof[i] = bytes32(uint256(i + 1));
        }
        assertFalse(Merkle.verify(ROOT, L0H, proof));
    }

    function testFuzz_Verify_RoundTrip(uint64 lcId, uint32 index, uint32 treeSize) public pure {
        vm.assume(treeSize >= 1 && treeSize <= 1024);
        vm.assume(index < treeSize);
        bytes32 h = keccak256(abi.encode(lcId, index));
        bytes32 leaf = Merkle.leafHash(lcId, index, treeSize, 0, h, 0, 1);
        bytes32 root = Merkle.leafNode(leaf);
        assertTrue(Merkle.verify(root, leaf, new bytes32[](0)));
    }

    function _p(bytes32 a) internal pure returns (bytes32[] memory p) {
        p = new bytes32[](1);
        p[0] = a;
    }

    function _p(bytes32 a, bytes32 b) internal pure returns (bytes32[] memory p) {
        p = new bytes32[](2);
        p[0] = a;
        p[1] = b;
    }

    function _p(bytes32 a, bytes32 b, bytes32 c) internal pure returns (bytes32[] memory p) {
        p = new bytes32[](3);
        p[0] = a;
        p[1] = b;
        p[2] = c;
    }
}
