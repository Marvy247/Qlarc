// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Test } from "forge-std/Test.sol";
import { Receipts, InvalidNote } from "../src/libraries/Receipts.sol";

/// @dev External wrapper so `vm.expectRevert` can observe library reverts.
contract ReceiptsHarness {
    function build(
        uint64 lcId,
        bytes4 eventCode,
        uint8 stateCode,
        uint256 amount,
        bytes32 root,
        uint64 timestamp
    ) external pure returns (string memory) {
        return Receipts.buildNote(lcId, eventCode, stateCode, amount, root, timestamp);
    }
}

contract ReceiptsTest is Test {
    ReceiptsHarness internal h;

    uint64 constant ID = 1;
    uint256 constant AMT = 1_000_000_000;
    uint64 constant TS = 1767225600;

    bytes32 constant TERMS = 0x6d2dc750817e3f8bbe3faab0c3d77b19b509a36e121dbc95835ce455f3a67f24;
    bytes32 constant DOCS = 0x45d1e92337b55e447dd5d0154d116a7ffebe0e3d69a221d6054fda38bf144511;
    bytes32 constant REASON = 0x856a173ebe8ca36d37e450028189c8e39fd3cca779d6604e7960f656e1449499;
    bytes32 constant RESOLUTION = 0x25276c1cfeb714768f19e4b95358d8071efc5d294189b46a67fd35c2309c79af;

    function setUp() public {
        h = new ReceiptsHarness();
    }

    function test_BuildNote_AllEvents() public pure {
        _check(
            "CREA",
            "C",
            TERMS,
            "QLARC1|1|CREA|C|1000000000|6d2dc750|1767225600",
            0x962909425711e741863a468a388958bc1883802f0eeaba466c7972f518e804cf
        );
        _check(
            "ACCP",
            "A",
            bytes32(0),
            "QLARC1|1|ACCP|A|1000000000|00000000|1767225600",
            0x856447d7082c4dae2ae54e82f2ba0edca0f4fbd94e6f17466d27bb05905b83ec
        );
        _check(
            "PRES",
            "P",
            DOCS,
            "QLARC1|1|PRES|P|1000000000|45d1e923|1767225600",
            0x8eadb2dcdaa11830bfc53c04a7275eb3d4b3dd4b630c89f704e7be787b77b90e
        );
        _check(
            "APPR",
            "P",
            DOCS,
            "QLARC1|1|APPR|P|1000000000|45d1e923|1767225600",
            0x8271a17db0133586795a79c35819c2fa3feefd8368cbce59d2bd34c8b2a8b37c
        );
        _check(
            "DISC",
            "D",
            REASON,
            "QLARC1|1|DISC|D|1000000000|856a173e|1767225600",
            0x6053c4b5712f7a62c980c57c1979d1c840569a507ec4a7642d7ff4cfa23427fc
        );
        _check(
            "RESL",
            "S",
            RESOLUTION,
            "QLARC1|1|RESL|S|1000000000|25276c1c|1767225600",
            0x0f41867987cc5070cb019f065c3b29059ca3ffda055053bbf4a273263f882644
        );
        _check(
            "RESL",
            "R",
            RESOLUTION,
            "QLARC1|1|RESL|R|1000000000|25276c1c|1767225600",
            0xf142baf28bb8b3a209ceb2408db1db879e9241326c8d4d9fec1bd0e2cd3c6aff
        );
        _check(
            "SETL",
            "S",
            DOCS,
            "QLARC1|1|SETL|S|1000000000|45d1e923|1767225600",
            0x61033f9db95ecf67e9a71a2be3a59d35ab546359b410c832952fbcd68971aeb1
        );
        _check(
            "EXPR",
            "R",
            bytes32(0),
            "QLARC1|1|EXPR|R|1000000000|00000000|1767225600",
            0xa74f5873fb43b6335efbb5b88b545fd64aff2f98338cd8570d17c2c94f835a8a
        );
        _check(
            "SILN",
            "S",
            DOCS,
            "QLARC1|1|SILN|S|1000000000|45d1e923|1767225600",
            0x84a56753203117f4e235c3cdaf89513d9018226d9a8dda32658ed015a0676334
        );
        _check(
            "TOUT",
            "R",
            bytes32(0),
            "QLARC1|1|TOUT|R|1000000000|00000000|1767225600",
            0x33716b606c148015d8d18462a21d266ce066378a9c0406a2c1bc391b3fd45f19
        );
    }

    function test_BuildNote_MaxFieldsLengthAtMost81() public pure {
        string memory note = Receipts.buildNote(
            type(uint64).max, "TOUT", uint8(bytes1("R")), 1e15, bytes32(0), type(uint64).max
        );
        assertLe(bytes(note).length, 81);
        assertTrue(Receipts.validateNote(bytes(note)));
    }

    function test_BuildNote_RejectsInvalidEvent() public {
        vm.expectRevert(InvalidNote.selector);
        h.build(ID, "XXXX", uint8(bytes1("C")), AMT, TERMS, TS);
    }

    function test_BuildNote_RejectsInvalidState() public {
        vm.expectRevert(InvalidNote.selector);
        h.build(ID, "CREA", uint8(bytes1("Z")), AMT, TERMS, TS);
    }

    function test_BuildNote_RejectsEventStateMismatch() public {
        vm.expectRevert(InvalidNote.selector);
        h.build(ID, "CREA", uint8(bytes1("S")), AMT, TERMS, TS);
    }

    function test_BuildNote_RejectsZeroLcId() public {
        vm.expectRevert(InvalidNote.selector);
        h.build(0, "CREA", uint8(bytes1("C")), AMT, TERMS, TS);
    }

    function test_BuildNote_RejectsZeroAmount() public {
        vm.expectRevert(InvalidNote.selector);
        h.build(ID, "CREA", uint8(bytes1("C")), 0, TERMS, TS);
    }

    function test_BuildNote_RejectsAmountAboveMax() public {
        vm.expectRevert(InvalidNote.selector);
        h.build(ID, "CREA", uint8(bytes1("C")), 1e15 + 1, TERMS, TS);
    }

    function test_ValidateNote_AcceptsGolden() public pure {
        assertTrue(Receipts.validateNote(bytes("QLARC1|1|PRES|P|1000000000|45d1e923|1767225600")));
    }

    function test_ValidateNote_RejectsNegativeVectors() public pure {
        assertFalse(Receipts.validateNote(bytes("QLARC1|01|PRES|P|1|00000000|1")));
        assertFalse(Receipts.validateNote(bytes("QLARC1|1|PRES|P|01|00000000|1")));
        assertFalse(Receipts.validateNote(bytes("QLARC1|1|PRES|P|1|ABCDEF12|1")));
        assertFalse(Receipts.validateNote(bytes("QLARC1|1|PRES|X|1|00000000|1")));
        assertFalse(Receipts.validateNote(bytes("QLARC1|1|CREA|S|1|00000000|1")));
        assertFalse(Receipts.validateNote(bytes("QLARC1|1|PRES|P|1|00000000|1|extra")));
        assertFalse(Receipts.validateNote(bytes("QLARC1|1|PRES|P|0|00000000|1")));
        assertFalse(Receipts.validateNote(bytes("QLARC1|0|PRES|P|1|00000000|1")));
        assertFalse(Receipts.validateNote(bytes("QLARC1|1|PRES|P|1|0000000|1")));
        assertFalse(Receipts.validateNote(bytes("QLARC1|1|PRES|P|1|00000000")));
    }

    function test_ValidateNote_RejectsTooLong() public pure {
        bytes memory long = new bytes(141);
        for (uint256 i = 0; i < 141; i++) {
            long[i] = "A";
        }
        assertFalse(Receipts.validateNote(long));
    }

    function _check(
        bytes4 eventCode,
        string memory state,
        bytes32 root,
        string memory expected,
        bytes32 expectedHash
    ) internal pure {
        bytes memory stateBytes = bytes(state);
        string memory note = Receipts.buildNote(ID, eventCode, uint8(stateBytes[0]), AMT, root, TS);
        assertEq(note, expected);
        assertEq(keccak256(bytes(note)), expectedHash);
        assertTrue(Receipts.validateNote(bytes(note)));
        assertLe(bytes(note).length, 140);
    }
}
