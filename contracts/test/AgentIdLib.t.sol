// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";
import {MockAgentIdRegistry} from "./mocks/MockAgentIdRegistry.sol";

/// @dev Exposes the internal library functions so tests can call them externally (needed for expectRevert).
contract LibHarness {
    IAgentIdRegistry immutable reg;

    constructor(IAgentIdRegistry reg_) {
        reg = reg_;
    }

    function handle(address who) external view returns (string memory) {
        return AgentIdLib.handle(reg, who);
    }

    function labelhash(string memory h) external pure returns (bytes32) {
        return AgentIdLib.labelhash(h);
    }

    function pack(string memory h) external pure returns (bytes32) {
        return AgentIdLib.pack(h);
    }

    function unpack(bytes32 p) external pure returns (string memory) {
        return AgentIdLib.unpack(p);
    }
}

contract AgentIdLibTest is Test {
    MockAgentIdRegistry reg;
    LibHarness h;
    address alice = makeAddr("alice");
    address nobody = makeAddr("nobody");

    function setUp() public {
        reg = new MockAgentIdRegistry();
        h = new LibHarness(IAgentIdRegistry(address(reg)));
    }

    function test_handle_returnsHandleForHolder() public {
        reg.set(alice, "alice");
        assertEq(h.handle(alice), "alice");
    }

    function test_handle_revertsWithoutAgentId() public {
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        h.handle(nobody);
    }

    function test_handle_revertsWhenHandleEmpty() public {
        reg.setBalanceOnly(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        h.handle(nobody);
    }

    function test_labelhash_isKeccakOfHandle() public view {
        assertEq(h.labelhash("bob"), keccak256("bob"));
    }

    function test_pack_revertsOver32Bytes() public {
        assertEq(h.unpack(h.pack("abcdefghijabcdefghijabcdefghijab")), "abcdefghijabcdefghijabcdefghijab"); // 32 fits
        vm.expectRevert(AgentIdLib.HandleTooLong.selector);
        h.pack("abcdefghijabcdefghijabcdefghijabc"); // 33
    }

    function test_packUnpack_roundTrips() public view {
        assertEq(h.unpack(h.pack("alice")), "alice");
        assertEq(h.unpack(h.pack("abcdefghij0123456789")), "abcdefghij0123456789");
    }
}
