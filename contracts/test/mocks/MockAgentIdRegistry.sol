// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Test double for the SPACE ID Agent ID registry (balanceOf / handleOf / ownerOfHandle).
contract MockAgentIdRegistry {
    mapping(address => string) public handleOf;
    mapping(address => uint256) public balanceOf;
    mapping(bytes32 => address) private owners;

    function set(address who, string calldata handle) external {
        handleOf[who] = handle;
        balanceOf[who] = 1;
        owners[keccak256(bytes(handle))] = who;
    }

    /// @dev Edge case: holds a token but has no handle recorded.
    function setBalanceOnly(address who) external {
        balanceOf[who] = 1;
    }

    function ownerOfHandle(string calldata handle) external view returns (address) {
        return owners[keccak256(bytes(handle))];
    }
}
