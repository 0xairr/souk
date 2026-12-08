// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukBarter} from "../src/SoukBarter.sol";
import {BarterFixture} from "./helpers/BarterFixture.sol";
import {NoReturnERC721, FakeTransferERC721, FalseReturnERC721, ReentrantERC721} from "./mocks/WeirdERC721.sol";

contract BarterHostileTest is BarterFixture {
    function test_nonStandard_noReturnValue_works() public {
        NoReturnERC721 n = new NoReturnERC721();
        n.mint(bob, 5);
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(any(address(n))));
        uint256 id = create(o);
        vm.prank(alice);
        A.approve(address(barter), 1);
        vm.prank(bob);
        n.approve(address(barter), 5);
        fill(bob, id, o, ids1(5));
        assertEq(n.ownerOf(5), alice);
        assertEq(A.ownerOf(1), bob);
    }

    function test_nonStandard_transferThatDoesNothing_reverts() public {
        FakeTransferERC721 f = new FakeTransferERC721();
        f.mint(bob, 5);
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(exact(address(f), 5)));
        uint256 id = create(o);
        vm.prank(alice);
        A.approve(address(barter), 1);
        f.approve(address(barter), 5);
        assertEq(uint8(barter.check(id, o, bob, ids1(5))), 0); // looks fine to check()
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.TransferInvariantFailed.selector, address(f), 5, alice));
        barter.fill(id, o, ids1(5));
        // nothing moved: the whole fill reverted
        assertEq(A.ownerOf(1), alice);
        assertEq(uint8(status(id)), uint8(SoukBarter.Status.Open));
    }

    function test_nonStandard_falseReturn_reverts() public {
        FalseReturnERC721 f = new FalseReturnERC721();
        f.mint(bob, 5);
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(exact(address(f), 5)));
        uint256 id = create(o);
        vm.prank(alice);
        A.approve(address(barter), 1);
        f.approve(address(barter), 5);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.TransferFailed.selector, address(f), 5));
        barter.fill(id, o, ids1(5));
    }

    /// @dev A collection that calls back into fill() / reclaim() / revokeAll() mid-transfer is stopped by the guard.
    function test_reentrancy_blocked() public {
        ReentrantERC721 r = new ReentrantERC721();
        r.mint(bob, 5);
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(exact(address(r), 5)));
        o.giveValue = 1 ether;
        uint256 id = create(o);
        allowWbnb(alice, 1 ether);
        vm.prank(alice);
        A.approve(address(barter), 1);
        r.approve(address(barter), 5);
        bytes[3] memory payloads = [
            abi.encodeCall(SoukBarter.fill, (id, o, ids1(5))),
            abi.encodeCall(SoukBarter.reclaim, (id)),
            abi.encodeCall(SoukBarter.revokeAll, ())
        ];
        for (uint256 i; i < 3; i++) {
            uint256 snap = vm.snapshotState();
            r.arm(address(barter), payloads[i]);
            vm.prank(bob);
            barter.fill(id, o, ids1(5));
            assertTrue(r.reentryReverted());
            assertEq(bytes4(r.reentryError()), SoukBarter.ReentrantCall.selector);
            assertEq(wbnb.balanceOf(bob), 51 ether); // the WBNB top-up went to the filler exactly once
            vm.revertToState(snap);
        }
    }

    function test_revokedOffer_cannotFillEvenIfNonceRepeats() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        vm.startPrank(alice);
        barter.revokeAll();
        barter.revokeAll();
        vm.stopPrank();
        assertEq(uint8(barter.check(id, o, bob, wantIds(o))), uint8(SoukBarter.Reason.Revoked));
    }

    function test_cancelledOffer_holdsNothing_andCannotBeReclaimedTwice() public {
        SoukBarter.Offer memory o = basic();
        o.giveValue = 3 ether;
        uint256 id = create(o);
        vm.prank(alice);
        barter.cancel(id);
        vm.warp(o.expiry + 1);
        vm.expectRevert(SoukBarter.NotOpen.selector);
        barter.reclaim(id);
        assertEq(address(barter).balance, 0);
        assertEq(wbnb.balanceOf(address(barter)), 0);
    }
}
