// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IAgentIdRegistry} from "./IAgentIdRegistry.sol";

/// @notice Agent ID helpers shared by every Souk contract. A party counts as an Agent ID holder only if
///         the registry reports a token AND a non-empty handle (the handle is what Souk records and checks).
library AgentIdLib {
    error NoAgentId();
    error HandleTooLong();

    /// @return The caller's handle (without ".ai"). Reverts NoAgentId for non-holders or an empty handle.
    function handle(IAgentIdRegistry reg, address who) internal view returns (string memory) {
        if (reg.balanceOf(who) == 0) revert NoAgentId();
        string memory h = reg.handleOf(who);
        if (bytes(h).length == 0) revert NoAgentId();
        return h;
    }

    /// @notice The value stored for reserved listings and allowlists: keccak256 of the bare handle.
    function labelhash(string memory h) internal pure returns (bytes32) {
        return keccak256(bytes(h));
    }

    /// @notice Packs a handle into one word. Handles are [a-z0-9]{3,20} today, but the registry owner can raise the
    ///         maximum (up to 64), so a handle that doesn't fit reverts rather than being cut.
    function pack(string memory h) internal pure returns (bytes32) {
        if (bytes(h).length > 32) revert HandleTooLong();
        return bytes32(bytes(h));
    }

    /// @notice Inverse of pack: the bytes before the first zero byte.
    function unpack(bytes32 p) internal pure returns (string memory) {
        uint256 n;
        while (n < 32 && p[n] != 0) n++;
        bytes memory out = new bytes(n);
        for (uint256 i; i < n; i++) out[i] = p[i];
        return string(out);
    }
}
