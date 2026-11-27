// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Simple mintable ERC20 with 6 decimals, mirroring fUSD.
contract MockERC20 is ERC20 {
    bool public blocked;

    constructor() ERC20("Mock fUSD", "fUSD") { }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setBlocked(bool value) external {
        blocked = value;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (blocked && from != address(0)) revert("MockERC20: blocked");
        super._update(from, to, value);
    }
}
