// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// @notice Plain ERC-721 for tests. `mint` uses `_mint`, so no receiver check runs.
contract MockERC721 is ERC721("Mock", "MOCK") {
    function mint(address to, uint256 id) external {
        _mint(to, id);
    }

    /// @dev A collection admin power some real collections have: move any token without its owner.
    function adminMove(address from, address to, uint256 id) external {
        _transfer(from, to, id);
    }
}
