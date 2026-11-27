// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title ICrossVM
/// @notice QoreChain CrossVM precompile (0x...0901).
interface ICrossVM {
    /// @notice Execute a call on another VM. Target VM 1 = Native.
    /// @return result Raw return bytes; empty means failure.
    function executeCrossVMCall(uint8 targetVm, string calldata target, bytes calldata payload)
        external
        returns (bytes memory result);
}
