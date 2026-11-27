// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { ICrossVM } from "../interfaces/ICrossVM.sol";

/// @notice Test double for the CrossVM precompile.
contract MockCrossVM is ICrossVM {
    uint8 public lastVm;
    string public lastTarget;
    bytes public lastPayload;
    uint256 public callCount;
    bool public fail;

    function setFail(bool value) external {
        fail = value;
    }

    function executeCrossVMCall(uint8 targetVm, string calldata target, bytes calldata payload)
        external
        returns (bytes memory)
    {
        lastVm = targetVm;
        lastTarget = target;
        lastPayload = payload;
        callCount++;
        if (fail) return "";
        return bytes("ok");
    }
}
