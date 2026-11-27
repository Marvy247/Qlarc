// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Strings } from "@openzeppelin/contracts/utils/Strings.sol";

/// @title Merkle
/// @notice Domain-separated Merkle helpers for the Qlarc document bundle.
/// @dev Leaves are canonical ASCII text bound to the LC, position, and tree size.
library Merkle {
    uint256 internal constant MAX_PROOF_LENGTH = 32;
    bytes16 private constant HEX = "0123456789abcdef";

    /// @notice Hash of the canonical document leaf text.
    /// @dev Canonical form:
    ///      QLARC-DOC|1|<lcId>|<index>|<treeSize>|<docType>|<contentHash>|<issuerRole>|<issuedAt>
    function leafHash(
        uint64 lcId,
        uint32 index,
        uint32 treeSize,
        uint8 docType,
        bytes32 contentHash,
        uint8 issuerRole,
        uint64 issuedAt
    ) public pure returns (bytes32) {
        string memory text = string.concat(
            "QLARC-DOC|1|",
            Strings.toString(lcId),
            "|",
            Strings.toString(index),
            "|",
            Strings.toString(treeSize),
            "|",
            Strings.toString(docType),
            "|",
            _hex32(contentHash),
            "|",
            Strings.toString(issuerRole),
            "|",
            Strings.toString(issuedAt)
        );
        return keccak256(bytes(text));
    }

    /// @notice Leaf node with the 0x00 domain separator.
    function leafNode(bytes32 hash) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(bytes1(0x00), hash));
    }

    /// @notice Internal node with the 0x01 prefix and sorted children.
    function hashPair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        (bytes32 lo, bytes32 hi) = a < b ? (a, b) : (b, a);
        return keccak256(abi.encodePacked(bytes1(0x01), lo, hi));
    }

    /// @notice Verify a bottom-up proof for a leaf hash against a root.
    function verify(bytes32 root, bytes32 leaf, bytes32[] memory proof)
        public
        pure
        returns (bool)
    {
        if (root == bytes32(0) || leaf == bytes32(0)) return false;
        if (proof.length > MAX_PROOF_LENGTH) return false;
        bytes32 current = leafNode(leaf);
        for (uint256 i = 0; i < proof.length; i++) {
            bytes32 sibling = proof[i];
            if (sibling == bytes32(0)) return false;
            current = hashPair(current, sibling);
        }
        return current == root;
    }

    /// @notice 64 lowercase hex characters, no 0x prefix.
    function _hex32(bytes32 value) private pure returns (string memory) {
        bytes memory out = new bytes(64);
        for (uint256 i = 0; i < 32; i++) {
            uint8 b = uint8(value[i]);
            out[i * 2] = HEX[b >> 4];
            out[i * 2 + 1] = HEX[b & 0x0f];
        }
        return string(out);
    }
}
