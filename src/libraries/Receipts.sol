// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Strings } from "@openzeppelin/contracts/utils/Strings.sol";

/// @notice Thrown when a receipt note violates the canonical format.
error InvalidNote();
/// @notice Thrown when a receipt note exceeds the 140-byte Native limit.
error NoteTooLong();

/// @title Receipts
/// @notice Builds and validates the canonical Qlarc Native-lane receipt note.
/// @dev Canonical form: QLARC1|<lcId>|<event>|<state>|<amount>|<root8>|<timestamp>
library Receipts {
    uint256 internal constant MAX_NOTE_LENGTH = 140;
    uint256 internal constant MAX_AMOUNT = 1_000_000_000 * 1e6; // 1e15

    bytes4 internal constant EV_CREATE = "CREA";
    bytes4 internal constant EV_ACCEPT = "ACCP";
    bytes4 internal constant EV_PRESENT = "PRES";
    bytes4 internal constant EV_APPROVE = "APPR";
    bytes4 internal constant EV_DISCREPANCY = "DISC";
    bytes4 internal constant EV_RESOLVE = "RESL";
    bytes4 internal constant EV_SETTLE = "SETL";
    bytes4 internal constant EV_EXPIRY = "EXPR";
    bytes4 internal constant EV_SILENCE = "SILN";
    bytes4 internal constant EV_TIMEOUT = "TOUT";

    bytes1 internal constant ST_CREATED = "C";
    bytes1 internal constant ST_ACCEPTED = "A";
    bytes1 internal constant ST_PRESENTED = "P";
    bytes1 internal constant ST_DISCREPANT = "D";
    bytes1 internal constant ST_SETTLED = "S";
    bytes1 internal constant ST_REFUNDED = "R";

    bytes16 private constant HEX = "0123456789abcdef";

    /// @notice Build the canonical note for a state transition.
    /// @dev Reverts with InvalidNote for an invalid event/state pair or an out-of-range
    ///      field, and with NoteTooLong if the result exceeds 140 bytes.
    function buildNote(
        uint64 lcId,
        bytes4 eventCode,
        uint8 stateCode,
        uint256 amount,
        bytes32 contextRoot,
        uint64 timestamp
    ) public pure returns (string memory) {
        if (lcId == 0 || amount == 0 || amount > MAX_AMOUNT) revert InvalidNote();
        if (!_validPair(eventCode, stateCode)) revert InvalidNote();

        string memory note = string.concat(
            "QLARC1|",
            Strings.toString(lcId),
            "|",
            string(abi.encodePacked(eventCode)),
            "|",
            string(abi.encodePacked(stateCode)),
            "|",
            Strings.toString(amount),
            "|",
            _root8(contextRoot),
            "|",
            Strings.toString(timestamp)
        );

        if (bytes(note).length > MAX_NOTE_LENGTH) revert NoteTooLong();
        return note;
    }

    /// @notice Validate a note against the canonical format.
    function validateNote(bytes memory note) public pure returns (bool) {
        if (note.length == 0 || note.length > MAX_NOTE_LENGTH) return false;

        // Charset: A-Z a-z 0-9 | . _ -
        for (uint256 i = 0; i < note.length; i++) {
            bytes1 c = note[i];
            bool charOk = (c >= "A" && c <= "Z") || (c >= "a" && c <= "z") || (c >= "0" && c <= "9")
                || c == "|" || c == "." || c == "_" || c == "-";
            if (!charOk) return false;
        }

        // Split into exactly 7 fields on '|'.
        uint256[7] memory starts;
        uint256[7] memory ends;
        uint256 field = 0;
        uint256 start = 0;
        for (uint256 i = 0; i < note.length; i++) {
            if (note[i] == "|") {
                if (field >= 6) return false; // more than 7 fields
                starts[field] = start;
                ends[field] = i;
                field++;
                start = i + 1;
            }
        }
        if (field != 6) return false; // fewer than 7 fields
        starts[6] = start;
        ends[6] = note.length;

        // Field 0: literal QLARC1
        if (ends[0] - starts[0] != 6) return false;
        if (
            note[starts[0]] != "Q" || note[starts[0] + 1] != "L" || note[starts[0] + 2] != "A"
                || note[starts[0] + 3] != "R" || note[starts[0] + 4] != "C"
                || note[starts[0] + 5] != "1"
        ) return false;

        // Field 1: lcId (1..2^64-1)
        (bool ok, uint256 lcId) = _parseUint(note, starts[1], ends[1], 20);
        if (!ok || lcId == 0 || lcId > type(uint64).max) return false;

        // Field 2: event
        if (ends[2] - starts[2] != 4) return false;
        bytes4 eventCode;
        for (uint256 i = 0; i < 4; i++) {
            eventCode |= bytes4(note[starts[2] + i]) >> (8 * i);
        }
        if (!_isEvent(eventCode)) return false;

        // Field 3: state (single char)
        if (ends[3] - starts[3] != 1) return false;
        uint8 stateCode = uint8(note[starts[3]]);
        if (!_validPair(eventCode, stateCode)) return false;

        // Field 4: amount (1..1e15)
        (ok, lcId) = _parseUint(note, starts[4], ends[4], 16);
        if (!ok || lcId == 0 || lcId > MAX_AMOUNT) return false;

        // Field 5: root8 (8 lowercase hex)
        if (ends[5] - starts[5] != 8) return false;
        for (uint256 i = starts[5]; i < ends[5]; i++) {
            bytes1 c = note[i];
            if (!((c >= "0" && c <= "9") || (c >= "a" && c <= "f"))) return false;
        }

        // Field 6: timestamp (0..2^64-1)
        (ok,) = _parseUint(note, starts[6], ends[6], 20);
        if (!ok) return false;

        return true;
    }

    /// @notice First 8 lowercase hex characters of a context root.
    function _root8(bytes32 root) private pure returns (string memory) {
        bytes memory out = new bytes(8);
        for (uint256 i = 0; i < 4; i++) {
            uint8 b = uint8(root[i]);
            out[i * 2] = HEX[b >> 4];
            out[i * 2 + 1] = HEX[b & 0x0f];
        }
        return string(out);
    }

    function _isEvent(bytes4 eventCode) private pure returns (bool) {
        return eventCode == EV_CREATE || eventCode == EV_ACCEPT || eventCode == EV_PRESENT
            || eventCode == EV_APPROVE || eventCode == EV_DISCREPANCY || eventCode == EV_RESOLVE
            || eventCode == EV_SETTLE || eventCode == EV_EXPIRY || eventCode == EV_SILENCE
            || eventCode == EV_TIMEOUT;
    }

    function _validPair(bytes4 eventCode, uint8 stateCode) private pure returns (bool) {
        bytes1 s = bytes1(stateCode);
        if (eventCode == EV_CREATE) return s == ST_CREATED;
        if (eventCode == EV_ACCEPT) return s == ST_ACCEPTED;
        if (eventCode == EV_PRESENT) return s == ST_PRESENTED;
        if (eventCode == EV_APPROVE) return s == ST_PRESENTED;
        if (eventCode == EV_DISCREPANCY) return s == ST_DISCREPANT;
        if (eventCode == EV_RESOLVE) return s == ST_SETTLED || s == ST_REFUNDED;
        if (eventCode == EV_SETTLE) return s == ST_SETTLED;
        if (eventCode == EV_EXPIRY) return s == ST_REFUNDED;
        if (eventCode == EV_SILENCE) return s == ST_SETTLED;
        if (eventCode == EV_TIMEOUT) return s == ST_REFUNDED;
        return false;
    }

    /// @dev Parse an unsigned decimal with no leading zeros. `maxDigits` bounds the length.
    function _parseUint(bytes memory note, uint256 start, uint256 end, uint256 maxDigits)
        private
        pure
        returns (bool ok, uint256 value)
    {
        uint256 len = end - start;
        if (len == 0 || len > maxDigits) return (false, 0);
        if (len > 1 && note[start] == "0") return (false, 0);
        uint256 acc = 0;
        for (uint256 i = start; i < end; i++) {
            bytes1 c = note[i];
            if (c < "0" || c > "9") return (false, 0);
            acc = acc * 10 + (uint8(c) - 48);
        }
        return (true, acc);
    }
}
