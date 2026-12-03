// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {DropFixture} from "./helpers/DropFixture.sol";
import {SoukDrop, DropConfig, PhaseConfig} from "../src/SoukDrop.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";

/// @notice The creator's reserve (fixed at creation) and the optional one-time reveal.
contract DropReserveTest is DropFixture {
    function reserved(uint32 supply, uint32 reserve) internal pure returns (DropConfig memory c) {
        c = editionConfig();
        c.maxSupply = supply;
        c.reserve = reserve;
    }

    function test_reserve_creatorMintsFree_recordedAsCreator() public {
        SoukDrop d = create(alice, reserved(10, 4));
        vm.expectEmit(address(d));
        emit SoukDrop.ReserveMinted(1, 3);
        vm.prank(alice);
        d.mintReserve(3);
        assertEq(d.balanceOf(alice), 3);
        assertEq(d.ownerOf(3), alice);
        assertEq(d.minterHandleOf(2), "alice");
        assertEq(d.info().reserveMinted, 3);
        assertEq(d.info().totalMinted, 3);
        assertEq(d.mintedBy(alice), 0, "reserve doesn't use the creator's public allowance");
    }

    function test_reserve_cannotExceed_orBeMintedByOthers() public {
        SoukDrop d = create(alice, reserved(10, 4));
        vm.prank(bob);
        vm.expectRevert(SoukDrop.NotCreator.selector);
        d.mintReserve(1);
        vm.prank(alice);
        vm.expectRevert(SoukDrop.ZeroQty.selector);
        d.mintReserve(0);
        vm.prank(alice);
        d.mintReserve(4);
        vm.prank(alice);
        vm.expectRevert(SoukDrop.OverReserve.selector);
        d.mintReserve(1);
    }

    function test_reserve_publicCanNeverUseIt() public {
        DropConfig memory c = reserved(5, 2);
        c.perPerson = 3;
        SoukDrop d = create(alice, c);
        vm.prank(bob);
        d.mint(3); // the whole public share (5 - 2)
        vm.prank(carol);
        vm.expectRevert(SoukDrop.SoldOut.selector);
        d.mint(1);
        // the reserve is still there, and ids keep counting from where the public mint stopped
        vm.prank(alice);
        d.mintReserve(2);
        assertEq(d.ownerOf(4), alice);
        assertEq(d.ownerOf(5), alice);
        assertEq(d.info().totalMinted, 5);
    }

    function test_reserve_mintedFirst_publicStillGetsItsShare() public {
        DropConfig memory c = reserved(5, 2);
        c.perPerson = 3;
        SoukDrop d = create(alice, c);
        vm.prank(alice);
        d.mintReserve(2);
        vm.prank(bob);
        d.mint(3);
        assertEq(d.ownerOf(3), bob);
        assertEq(d.ownerOf(5), bob);
    }

    function test_reserve_worksBeforeStart_andAfterEnd() public {
        DropConfig memory c = reserved(10, 2);
        c.start = uint64(block.timestamp + 1 days);
        c.end = uint64(block.timestamp + 2 days);
        SoukDrop d = create(alice, c);
        vm.prank(alice);
        d.mintReserve(1); // before the public mint opens
        vm.warp(block.timestamp + 3 days);
        vm.prank(alice);
        d.mintReserve(1); // after it ended
        assertEq(d.info().reserveMinted, 2);
    }

    function testFuzz_reserve_neverBreaksSupply(uint32 supply, uint32 reserve, uint8 publicQty, uint8 reserveQty) public {
        supply = uint32(bound(supply, 1, 300));
        reserve = uint32(bound(reserve, 0, supply));
        DropConfig memory c = reserved(supply, reserve);
        c.perPerson = 100 > supply ? uint16(supply) : 100;
        SoukDrop d = create(alice, c);
        uint256 pub = bound(publicQty, 0, supply - reserve);
        uint256 res = bound(reserveQty, 0, reserve);
        if (pub > 0) {
            uint256 left = pub;
            address[3] memory who = [bob, carol, nobody];
            reg.set(nobody, "nobody");
            for (uint256 i; i < 3 && left > 0; i++) {
                uint256 q = left > c.perPerson ? c.perPerson : left;
                vm.prank(who[i]);
                d.mint(q);
                left -= q;
            }
            pub -= left; // three people may not cover a large public share; count what was minted
        }
        if (res > 0) {
            vm.prank(alice);
            d.mintReserve(res);
        }
        assertEq(d.info().totalMinted, pub + res);
        assertLe(d.info().totalMinted, supply);
    }

    function test_reserve_validation() public {
        _expectBad("reserve", reserved(10, 11));
        // a GTD phase must fit in the supply left after the reserve
        DropConfig memory c = reserved(10, 9);
        c.start = uint64(block.timestamp + 1 days);
        c.phases = new PhaseConfig[](1);
        c.phases[0].kind = 1;
        c.phases[0].start = uint64(block.timestamp + 1 hours);
        c.phases[0].perPerson = 1;
        c.phases[0].names = new bytes32[](2);
        c.phases[0].names[0] = AgentIdLib.labelhash("bob");
        c.phases[0].names[1] = AgentIdLib.labelhash("carol");
        _expectBad("phases", c);
        c.reserve = 8;
        create(alice, c); // 2 guaranteed + 8 reserved = 10 fits
    }

    /// @dev The team mints its whole reserve in one transaction from an Agentic Wallet, which caps gas at 15M.
    function test_reserve_hundredInOneTx_fitsWalletGasCap() public {
        SoukDrop d = create(alice, reserved(599, 100));
        vm.prank(alice);
        uint256 before = gasleft();
        d.mintReserve(100);
        uint256 used = before - gasleft();
        assertLt(used, 12_000_000, "100 reserve mints must stay well under 15M gas");
        emit log_named_uint("gas for 100 reserve mints", used);
    }

    // ---------------------------------------------------------------- reveal

    function test_reveal_once_changesArt_forEveryToken() public {
        DropConfig memory c = editionConfig();
        c.revealable = true;
        SoukDrop d = create(alice, c);
        vm.prank(bob);
        d.mint(1);
        assertTrue(d.info().revealable);
        assertFalse(d.info().revealed);

        vm.expectEmit(address(d));
        emit SoukDrop.BatchMetadataUpdate(1, type(uint256).max);
        vm.prank(alice);
        d.reveal("ipfs://bafyopen/", ".png", true);
        assertTrue(d.info().revealed);
        assertEq(d.info().image, "ipfs://bafyopen/");
        assertTrue(d.info().perTokenImage);

        vm.prank(alice);
        vm.expectRevert(SoukDrop.AlreadyRevealed.selector);
        d.reveal("ipfs://bafyagain", "", false);
    }

    function test_reveal_onlyCreator_onlyRevealable_validated() public {
        SoukDrop locked = create(alice, editionConfig());
        vm.prank(alice);
        vm.expectRevert(SoukDrop.NotRevealable.selector);
        locked.reveal("ipfs://bafyopen", "", false);

        DropConfig memory c = editionConfig();
        c.revealable = true;
        SoukDrop d = create(alice, c);
        vm.prank(bob);
        vm.expectRevert(SoukDrop.NotCreator.selector);
        d.reveal("ipfs://bafyopen", "", false);
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukDrop.BadConfig.selector, "image"));
        d.reveal("https://evil.example/x.png", "", false);
        vm.expectRevert(abi.encodeWithSelector(SoukDrop.BadConfig.selector, "image"));
        d.reveal("ipfs://folder-without-slash", ".png", true);
        vm.expectRevert(abi.encodeWithSelector(SoukDrop.BadConfig.selector, "imageExt"));
        d.reveal("ipfs://bafyopen", ".png", false);
        vm.expectRevert(abi.encodeWithSelector(SoukDrop.BadConfig.selector, "image"));
        d.reveal('ipfs://bad"quote', "", false);
        vm.stopPrank();
        assertFalse(d.info().revealed, "failed reveals don't use up the one reveal");
    }
}
