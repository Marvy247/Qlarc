// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice ERC20 that takes a 1% fee on every transfer, for failure-lab tests.
contract FeeOnTransferERC20 is ERC20 {
    constructor() ERC20("Fee fUSD", "fUSD") { }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0) && value > 0) {
            uint256 fee = value / 100;
            super._update(from, to, value - fee);
        } else {
            super._update(from, to, value);
        }
    }
}
