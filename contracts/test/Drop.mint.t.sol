// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {DropFixture} from "./helpers/DropFixture.sol";
import {SoukDrop, DropConfig} from "../src/SoukDrop.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";

contract DropMintTest is DropFixture {
    function test_mint_free_onePerPerson() public {
        SoukDrop d = create(alice, editionConfig());
        vm.expectEmit(address(d));
        emit SoukDrop.Minted(bob, 1, 1);
        vm.prank(bob);
        d.mint(1);
        assertEq(d.ownerOf(1), bob);
        assertEq(d.info().totalMinted, 1);
        assertEq(d.mintedBy(bob), 1);
        vm.prank(bob);
        vm.expectRevert(SoukDrop.OverPerPerson.selector);
        d.mint(1);
    }

    function testFuzz_mint_paid_exactValue(uint256 qty) public {
        DropConfig memory c = editionConfig();
        c.price = 0.01 ether;
        c.perPerson = 5;
        SoukDrop d = create(alice, c);
        qty = bound(qty, 1, 5);
        vm.prank(bob);
        vm.expectRevert(SoukDrop.WrongPayment.selector);
        d.mint{value: qty * 0.01 ether - 1}(qty);
        vm.prank(bob);
        d.mint{value: qty * 0.01 ether}(qty);
        assertEq(d.balanceOf(bob), qty);
        assertEq(d.ownerOf(qty), bob); // ids run 1..qty
    }

    function test_mint_guards() public {
        SoukDrop d = create(alice, editionConfig());
        vm.prank(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        d.mint(1);
        vm.prank(bob);
        vm.expectRevert(SoukDrop.ZeroQty.selector);
        d.mint(0);

        DropConfig memory c = editionConfig();
        c.start = uint64(block.timestamp + 1 hours);
        d = create(alice, c);
        vm.prank(bob);
        vm.expectRevert(SoukDrop.NotStarted.selector);
        d.mint(1);

        c = editionConfig();
        c.end = uint64(block.timestamp + 1 hours);
        d = create(alice, c);
        vm.warp(c.end);
        vm.prank(bob);
        vm.expectRevert(SoukDrop.Ended.selector);
        d.mint(1);

        c = editionConfig();
        c.maxSupply = 2;
        d = create(alice, c);
        vm.prank(bob);
        d.mint(1);
        vm.prank(carol);
        d.mint(1);
        vm.prank(alice);
        vm.expectRevert(SoukDrop.SoldOut.selector);
        d.mint(1);

        c = editionConfig();
        c.maxSupply = 3;
        c.perPerson = 3;
        d = create(alice, c);
        vm.prank(bob);
        d.mint(2);
        vm.prank(carol);
        vm.expectRevert(SoukDrop.SoldOut.selector);
        d.mint(2);
    }

    function test_mint_allowlist_byHandle() public {
        DropConfig memory c = editionConfig();
        c.perPerson = 2;
        c.allowlist = new bytes32[](1);
        c.allowlist[0] = keccak256("bob");
        SoukDrop d = create(alice, c);
        vm.prank(carol);
        vm.expectRevert(SoukDrop.NotAllowlisted.selector);
        d.mint(1);
        vm.prank(bob);
        d.mint(1);
        bytes32[] memory l = new bytes32[](1);
        l[0] = keccak256("carol");
        vm.prank(bob);
        vm.expectRevert(SoukDrop.NotCreator.selector);
        d.allow(l);
        vm.expectEmit(address(d));
        emit SoukDrop.AllowlistChanged(keccak256("carol"), true);
        vm.prank(alice);
        d.allow(l);
        vm.prank(carol);
        d.mint(1);
        l[0] = keccak256("bob");
        vm.prank(alice);
        d.disallow(l);
        vm.prank(bob);
        vm.expectRevert(SoukDrop.NotAllowlisted.selector);
        d.mint(1);
    }

    function test_allow_onOpenDrop_reverts() public {
        SoukDrop d = create(alice, editionConfig());
        vm.prank(alice);
        vm.expectRevert(SoukDrop.NotAllowlistDrop.selector);
        d.allow(new bytes32[](0));
    }

    function test_endMint_stopsMinting() public {
        SoukDrop d = create(alice, editionConfig());
        vm.prank(bob);
        vm.expectRevert(SoukDrop.NotCreator.selector);
        d.endMint();
        vm.expectEmit(address(d));
        emit SoukDrop.MintEnded(uint64(block.timestamp));
        vm.prank(alice);
        d.endMint();
        vm.prank(bob);
        vm.expectRevert(SoukDrop.Ended.selector);
        d.mint(1);
        vm.prank(alice);
        vm.expectRevert(SoukDrop.Ended.selector);
        d.endMint();
    }

    function test_withdraw_paysCreator() public {
        DropConfig memory c = editionConfig();
        c.price = 0.01 ether;
        SoukDrop d = create(alice, c);
        vm.prank(bob);
        d.mint{value: 0.01 ether}(1);
        vm.prank(carol);
        d.mint{value: 0.01 ether}(1);
        uint256 before = alice.balance;
        vm.expectEmit(address(d));
        emit SoukDrop.Withdrawn(alice, 0.02 ether);
        vm.prank(carol);
        d.withdraw();
        assertEq(alice.balance - before, 0.02 ether);
        assertEq(address(d).balance, 0);
    }

    /// @dev v3 stores no minter names, so a long handle mints fine, and name lists compare the full name (never cut).
    function test_mint_longHandle_mints_andListsUseFullName() public {
        address longName = makeAddr("longName");
        string memory h = "abcdefghijabcdefghijabcdefghijabzz"; // 34 bytes
        reg.set(longName, h);
        SoukDrop open = create(alice, editionConfig());
        vm.prank(longName);
        open.mint(1);
        assertEq(open.ownerOf(1), longName);

        DropConfig memory c = editionConfig();
        c.allowlist = new bytes32[](1);
        c.allowlist[0] = AgentIdLib.labelhash("abcdefghijabcdefghijabcdefghijab"); // the first 32 bytes only
        SoukDrop listed = create(alice, c);
        vm.prank(longName);
        vm.expectRevert(SoukDrop.NotAllowlisted.selector);
        listed.mint(1);
    }

    function test_noAgentId_cannotMint_inPublic_orListedPhases() public {
        SoukDrop d = create(alice, editionConfig());
        vm.prank(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        d.mint(1);
        // listed by wallet but holding no Agent ID: still refused
        DropConfig memory c = editionConfig();
        c.allowlist = new bytes32[](1);
        c.allowlist[0] = bytes32(uint256(uint160(nobody)));
        SoukDrop w = create(alice, c);
        vm.prank(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        w.mint(1);
    }

    function test_supportsInterface_erc721_and_erc4906() public {
        SoukDrop d = create(alice, editionConfig());
        assertTrue(d.supportsInterface(0x80ac58cd)); // ERC-721
        assertTrue(d.supportsInterface(0x49064906)); // ERC-4906
        assertTrue(d.supportsInterface(0x01ffc9a7)); // ERC-165
        assertFalse(d.supportsInterface(0xffffffff));
    }

}
