// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title IQorePQC
/// @notice QoreChain post-quantum precompiles (pqcVerify 0x...0a01, pqcKeyStatus 0x...0a02).
interface IQorePQC {
    /// @notice Verify an ML-DSA-87 signature over a message.
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        view
        returns (bool);

    /// @notice Query a registered key's status. Semantics confirmed by Spike S2.
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}
