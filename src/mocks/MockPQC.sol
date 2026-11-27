// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { IQorePQC } from "../interfaces/IQorePQC.sol";

/// @notice Test double for the PQ precompile. Does not implement ML-DSA.
contract MockPQC is IQorePQC {
    mapping(bytes32 => bool) public valid;
    bool public revertOnVerify;

    function _key(bytes memory pubkey, bytes memory message) private pure returns (bytes32) {
        return keccak256(abi.encode(pubkey, message));
    }

    /// @notice Mark a (pubkey, 32-byte digest) pair as valid.
    function setValid(bytes calldata pubkey, bytes32 digest) external {
        valid[_key(pubkey, abi.encodePacked(digest))] = true;
    }

    function clearValid(bytes calldata pubkey, bytes32 digest) external {
        valid[_key(pubkey, abi.encodePacked(digest))] = false;
    }

    function setRevert(bool value) external {
        revertOnVerify = value;
    }

    function pqcVerify(bytes calldata pubkey, bytes calldata, bytes calldata message)
        external
        view
        returns (bool)
    {
        if (revertOnVerify) revert("MockPQC: revert");
        return valid[_key(pubkey, message)];
    }

    function pqcKeyStatus(address) external pure returns (bool, uint8, bytes memory, bool) {
        return (false, 0, "", false);
    }
}
