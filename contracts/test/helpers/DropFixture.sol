// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SoukLaunchpad} from "../../src/SoukLaunchpad.sol";
import {SoukDrop, DropConfig} from "../../src/SoukDrop.sol";
import {IAgentIdRegistry} from "../../src/IAgentIdRegistry.sol";
import {MockAgentIdRegistry} from "../mocks/MockAgentIdRegistry.sol";

/// @notice Shared setUp for launchpad and drop tests.
abstract contract DropFixture is Test {
    MockAgentIdRegistry reg;
    SoukLaunchpad launchpad;

    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");
    address nobody = makeAddr("nobody");

    function setUp() public virtual {
        reg = new MockAgentIdRegistry();
        launchpad = new SoukLaunchpad(IAgentIdRegistry(address(reg)));
        reg.set(alice, "alice");
        reg.set(bob, "bob");
        reg.set(carol, "carol");
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        vm.deal(carol, 100 ether);
    }

    function editionConfig() internal pure returns (DropConfig memory c) {
        c.name = "Cats";
        c.symbol = "CAT";
        c.description = "Nine lives.";
        c.image = "ipfs://bafyart";
        c.imageExt = "";
        c.perTokenImage = false;
        c.maxSupply = 100;
        c.perPerson = 1;
        c.price = 0;
        c.start = 0;
        c.end = 0;
        c.allowlist = new bytes32[](0);
    }

    function create(address who, DropConfig memory cfg) internal returns (SoukDrop) {
        vm.prank(who);
        return SoukDrop(launchpad.createDrop(cfg));
    }

    /// @dev editionConfig() with one string field replaced.
    function _with(string memory field, string memory value) internal pure returns (DropConfig memory c) {
        c = editionConfig();
        bytes32 f = keccak256(bytes(field));
        if (f == keccak256("name")) c.name = value;
        else if (f == keccak256("symbol")) c.symbol = value;
        else if (f == keccak256("description")) c.description = value;
        else if (f == keccak256("image")) c.image = value;
        else if (f == keccak256("imageExt")) c.imageExt = value;
        else revert("unknown field");
    }

    function _expectBad(string memory field, DropConfig memory cfg) internal {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukDrop.BadConfig.selector, field));
        launchpad.createDrop(cfg);
    }

    function _repeat(string memory s, uint256 n) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        bytes memory out = new bytes(b.length * n);
        for (uint256 i; i < n; i++) {
            for (uint256 j; j < b.length; j++) out[i * b.length + j] = b[j];
        }
        return string(out);
    }
}
