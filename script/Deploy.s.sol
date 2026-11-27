// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Script, console2 } from "forge-std/Script.sol";
import { LetterOfCredit } from "../src/LetterOfCredit.sol";

/// @notice Deploy Qlarc's single immutable contract to QoreChain Diana.
/// @dev Required env: DEPLOYER_PRIVATE_KEY, PQC_VERIFY, CROSS_VM, RECEIPTS_TARGET, FUSD.
contract Deploy is Script {
    function run() external returns (LetterOfCredit lc) {
        address pqcVerify = vm.envAddress("PQC_VERIFY");
        address crossVm = vm.envAddress("CROSS_VM");
        string memory receiptsTarget = vm.envString("RECEIPTS_TARGET");
        address fUsd = vm.envAddress("FUSD");
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");

        vm.startBroadcast(pk);
        lc = new LetterOfCredit(pqcVerify, crossVm, receiptsTarget, fUsd);
        vm.stopBroadcast();

        console2.log("LetterOfCredit deployed at", address(lc));
        console2.log("chain id", block.chainid);
        console2.log("pqcVerify", pqcVerify);
        console2.log("crossVm", crossVm);
        console2.log("fUsd", fUsd);
    }
}
