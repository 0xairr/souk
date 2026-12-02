// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {DropFixture} from "./helpers/DropFixture.sol";
import {SoukDrop, DropConfig, PhaseConfig} from "../src/SoukDrop.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";

/// @notice Lists can name a wallet instead of a .ai name; minting still needs an Agent ID.
contract DropWalletListTest is DropFixture {
    function _key(address a) internal pure returns (bytes32) {
        return bytes32(uint256(uint160(a)));
    }

    function test_walletKey_isTheAddressLeftPadded() public view {
        SoukDrop impl = SoukDrop(launchpad.implementation());
        assertEq(impl.walletKey(bob), _key(bob));
    }

    function test_mainAllowlist_acceptsAWallet() public {
        DropConfig memory c = editionConfig();
        c.allowlist = new bytes32[](1);
        c.allowlist[0] = _key(bob); // bob listed by wallet, not by name
        SoukDrop d = create(alice, c);
        vm.prank(bob);
        d.mint(1);
        assertEq(d.balanceOf(bob), 1);
        vm.prank(carol);
        vm.expectRevert(SoukDrop.NotAllowlisted.selector);
        d.mint(1);
    }

    function test_aListedWalletStillNeedsAnAgentId() public {
        DropConfig memory c = editionConfig();
        c.allowlist = new bytes32[](1);
        c.allowlist[0] = _key(nobody);
        SoukDrop d = create(alice, c);
        vm.prank(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        d.mint(1);
    }

    function test_phases_acceptWalletsAndNamesTogether() public {
        uint64 t0 = uint64(block.timestamp + 1 days);
        DropConfig memory c = editionConfig();
        c.maxSupply = 10;
        c.start = t0 + 2 hours;
        bytes32[] memory gtd = new bytes32[](2);
        gtd[0] = _key(bob); // a wallet
        gtd[1] = keccak256("carol"); // a name
        c.phases = new PhaseConfig[](1);
        c.phases[0] = PhaseConfig({kind: 1, start: t0, price: 0, perPerson: 1, names: gtd});
        SoukDrop d = create(alice, c);
        vm.warp(t0);
        vm.prank(bob);
        d.mint(1);
        vm.prank(carol);
        d.mint(1);
        vm.prank(alice);
        vm.expectRevert(SoukDrop.NotOnPhaseList.selector);
        d.mint(1);
    }

    function test_creatorCanAllowAWalletLater() public {
        DropConfig memory c = editionConfig();
        c.allowlist = new bytes32[](1);
        c.allowlist[0] = keccak256("carol");
        SoukDrop d = create(alice, c);
        bytes32[] memory add = new bytes32[](1);
        add[0] = _key(bob);
        vm.prank(alice);
        d.allow(add);
        vm.prank(bob);
        d.mint(1);
        assertEq(d.balanceOf(bob), 1);
    }
}
