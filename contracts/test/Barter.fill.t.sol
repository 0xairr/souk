// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukBarter} from "../src/SoukBarter.sol";
import {BarterFixture} from "./helpers/BarterFixture.sol";
import {MockERC721} from "./mocks/MockERC721.sol";

contract BarterFillTest is BarterFixture {
    SoukBarter.Reason constant OK = SoukBarter.Reason.Ok;

    function _check(uint256 id, SoukBarter.Offer memory o, address taker, uint256[] memory ids)
        internal
        view
        returns (SoukBarter.Reason)
    {
        return barter.check(id, o, taker, ids);
    }

    /// @dev check() and fill() agree on the reason, and a failed fill moves nothing (owners and WBNB unchanged).
    function _expectFillReason(address filler, uint256 id, SoukBarter.Offer memory o, uint256[] memory ids, SoukBarter.Reason r)
        internal
    {
        assertEq(uint8(_check(id, o, filler, ids)), uint8(r), "check() reason");
        address[] memory owners = new address[](o.give.length + o.want.length);
        for (uint256 i; i < o.give.length; i++) owners[i] = _safeOwner(o.give[i].collection, o.give[i].tokenId);
        for (uint256 i; i < o.want.length && i < ids.length; i++) owners[o.give.length + i] = _safeOwner(o.want[i].collection, ids[i]);
        uint256 wm = wbnb.balanceOf(o.maker);
        uint256 wf = wbnb.balanceOf(filler);
        vm.prank(filler);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.CannotFill.selector, r));
        barter.fill(id, o, ids);
        for (uint256 i; i < o.give.length; i++) assertEq(_safeOwner(o.give[i].collection, o.give[i].tokenId), owners[i]);
        for (uint256 i; i < o.want.length && i < ids.length; i++) {
            assertEq(_safeOwner(o.want[i].collection, ids[i]), owners[o.give.length + i]);
        }
        assertEq(wbnb.balanceOf(o.maker), wm);
        assertEq(wbnb.balanceOf(filler), wf);
    }

    function _safeOwner(address c, uint256 id) internal view returns (address) {
        try MockERC721(c).ownerOf(id) returns (address o) {
            return o;
        } catch {
            return address(0);
        }
    }

    // ------------------------------------------------------------ happy paths

    function test_fill_exact_1x1() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        uint256[] memory ids = wantIds(o);
        approveAll(o, ids, bob);
        assertEq(uint8(_check(id, o, bob, ids)), uint8(OK));
        vm.expectEmit(true, true, true, true, address(barter));
        emit SoukBarter.OfferFilled(id, bob, alice, ids, "bob");
        fill(bob, id, o, ids);
        assertEq(A.ownerOf(1), bob);
        assertEq(B.ownerOf(1), alice);
        assertEq(uint8(status(id)), uint8(SoukBarter.Status.Filled));
        // approvals are consumed by the transfer
        assertEq(A.getApproved(1), address(0));
        assertEq(B.getApproved(1), address(0));
    }

    function test_fill_targeted_onlyTaker() public {
        SoukBarter.Offer memory o = offer(alice, carol, one(exact(address(A), 1)), one(any(address(B))));
        uint256 id = create(o);
        // bob also holds B tokens but is not the taker
        vm.prank(bob);
        B.approve(address(barter), 2);
        vm.prank(alice);
        A.approve(address(barter), 1);
        _expectFillReason(bob, id, o, ids1(2), SoukBarter.Reason.TakerNotAllowed);
        vm.prank(carol);
        B.approve(address(barter), 105);
        fill(carol, id, o, ids1(105));
        assertEq(B.ownerOf(105), alice);
        assertEq(A.ownerOf(1), carol);
    }

    function test_fill_wildcard_anyTwoOfCollection() public {
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), two(any(address(B)), any(address(B))));
        uint256 id = create(o);
        uint256[] memory ids = ids2(7, 9);
        approveAll(o, ids, bob);
        fill(bob, id, o, ids);
        assertEq(B.ownerOf(7), alice);
        assertEq(B.ownerOf(9), alice);
        assertEq(A.ownerOf(1), bob);
    }

    function test_fill_mixedExactAndWildcard() public {
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), two(exact(address(B), 4), any(address(A))));
        uint256 id = create(o);
        uint256[] memory ids = ids2(4, 110); // bob's B#4 (exact) and A#110 (any A)
        approveAll(o, ids, bob);
        fill(bob, id, o, ids);
        assertEq(B.ownerOf(4), alice);
        assertEq(A.ownerOf(110), alice);
        assertEq(A.ownerOf(1), bob);
    }

    function test_fill_wbnbTopUps_bothSides() public {
        SoukBarter.Offer memory o = basic();
        o.giveValue = 1 ether;
        o.wantValue = 0.25 ether;
        uint256 id = create(o);
        uint256 a0 = wbnb.balanceOf(alice);
        uint256 b0 = wbnb.balanceOf(bob);
        uint256 ab = alice.balance;
        uint256[] memory ids = wantIds(o);
        approveAll(o, ids, bob);
        fill(bob, id, o, ids);
        assertEq(wbnb.balanceOf(alice), a0 - 1 ether + 0.25 ether);
        assertEq(wbnb.balanceOf(bob), b0 + 1 ether - 0.25 ether);
        assertEq(alice.balance, ab); // native BNB untouched
        assertEq(wbnb.balanceOf(address(barter)), 0);
        assertEq(address(barter).balance, 0);
        assertEq(wbnb.allowance(alice, address(barter)), 0); // exact allowance consumed
        assertEq(uint8(status(id)), uint8(SoukBarter.Status.Filled));
    }

    function test_fill_isNotPayable() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        vm.prank(bob);
        (bool ok,) = address(barter).call{value: 1}(abi.encodeCall(SoukBarter.fill, (id, o, wantIds(o))));
        assertFalse(ok);
    }

    // ------------------------------------------------------------ every check() reason

    function test_reason_NotOpen() public {
        SoukBarter.Offer memory o = basic();
        _expectFillReason(bob, 1, o, wantIds(o), SoukBarter.Reason.NotOpen); // unknown id
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        fill(bob, id, o, wantIds(o));
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.NotOpen); // already filled
    }

    function test_reason_WrongOffer() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        o.giveValue = 1; // body no longer matches the stored hash
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.WrongOffer);
    }

    function test_reason_Expired() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        vm.warp(o.expiry + 1);
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.Expired);
    }

    function test_reason_Revoked() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        vm.prank(alice);
        barter.revokeAll();
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.Revoked);
    }

    function test_reason_TakerNotAllowed_maker() public {
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(any(address(A))));
        uint256 id = create(o);
        _expectFillReason(alice, id, o, ids1(2), SoukBarter.Reason.TakerNotAllowed);
    }

    function test_reason_TakerNoAgentId() public {
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(any(address(B))));
        uint256 id = create(o);
        B.mint(dave, 777);
        vm.prank(dave);
        B.approve(address(barter), 777);
        _expectFillReason(dave, id, o, ids1(777), SoukBarter.Reason.TakerNoAgentId);
        reg.setBalanceOnly(dave); // a balance without a handle still doesn't count
        _expectFillReason(dave, id, o, ids1(777), SoukBarter.Reason.TakerNoAgentId);
    }

    function test_reason_MakerNoAgentId() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        vm.mockCall(address(reg), abi.encodeWithSignature("balanceOf(address)", alice), abi.encode(uint256(0)));
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.MakerNoAgentId);
        assertEq(uint8(barter.checkMaker(id, o)), uint8(SoukBarter.Reason.MakerNoAgentId));
        vm.clearMockedCalls();
        assertEq(uint8(barter.checkMaker(id, o)), uint8(OK));
        fill(bob, id, o, wantIds(o));
    }

    function test_reason_BadFillIds() public {
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), two(exact(address(B), 4), any(address(B))));
        uint256 id = create(o);
        _expectFillReason(bob, id, o, ids1(4), SoukBarter.Reason.BadFillIds); // too few
        _expectFillReason(bob, id, o, ids2(5, 6), SoukBarter.Reason.BadFillIds); // exact item replaced
    }

    function test_reason_DuplicateFillToken() public {
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), two(any(address(B)), any(address(B))));
        uint256 id = create(o);
        _expectFillReason(bob, id, o, ids2(3, 3), SoukBarter.Reason.DuplicateFillToken);
        // a wildcard filled with the token the maker is giving
        SoukBarter.Offer memory o2 = offer(alice, address(0), one(exact(address(A), 2)), one(any(address(A))));
        uint256 id2 = create(o2);
        _expectFillReason(bob, id2, o2, ids1(2), SoukBarter.Reason.DuplicateFillToken);
    }

    function test_reason_TakerMissingToken() public {
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(any(address(B))));
        uint256 id = create(o);
        _expectFillReason(bob, id, o, ids1(101), SoukBarter.Reason.TakerMissingToken); // carol's token
        _expectFillReason(bob, id, o, ids1(9999), SoukBarter.Reason.TakerMissingToken); // nonexistent
        // exact: bob sold the wanted token after the offer was made
        SoukBarter.Offer memory o2 = basic();
        uint256 id2 = create(o2);
        vm.prank(bob);
        B.transferFrom(bob, carol, 1);
        _expectFillReason(bob, id2, o2, wantIds(o2), SoukBarter.Reason.TakerMissingToken);
    }

    function test_reason_TakerNotApproved_operatorApprovalIgnored() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        vm.prank(alice);
        A.approve(address(barter), 1);
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.TakerNotApproved);
        vm.prank(bob);
        B.setApprovalForAll(address(barter), true); // global approval is deliberately not accepted
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.TakerNotApproved);
    }

    function test_reason_MakerMissingToken() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        vm.prank(alice);
        A.transferFrom(alice, carol, 1);
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.MakerMissingToken);
    }

    function test_reason_MakerNotApproved() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        vm.prank(bob);
        B.approve(address(barter), 1);
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.MakerNotApproved);
        vm.prank(alice);
        A.setApprovalForAll(address(barter), true);
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.MakerNotApproved);
    }

    function test_offerCannotReviveAfterResaleAndBuyback() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        vm.prank(alice);
        A.approve(address(barter), 1);
        vm.prank(alice);
        A.transferFrom(alice, carol, 1); // approval cleared
        vm.prank(carol);
        A.transferFrom(carol, alice, 1);
        vm.prank(bob);
        B.approve(address(barter), 1);
        assertEq(uint8(_check(id, o, bob, wantIds(o))), uint8(SoukBarter.Reason.MakerNotApproved));
    }

    // ------------------------------------------------------------ invalidation after create (maker and filler)

    function test_invalid_makerTransfersNftAway_thenComesBackUnapproved() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        assertEq(uint8(barter.checkMaker(id, o)), uint8(OK));
        vm.prank(alice);
        A.transferFrom(alice, carol, 1);
        assertEq(uint8(barter.checkMaker(id, o)), uint8(SoukBarter.Reason.MakerMissingToken));
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.MakerMissingToken);
        vm.prank(carol);
        A.transferFrom(carol, alice, 1); // back, but the transfer cleared the approval
        assertEq(uint8(barter.checkMaker(id, o)), uint8(SoukBarter.Reason.MakerNotApproved));
    }

    function test_invalid_makerRevokesNftApproval() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        vm.prank(alice);
        A.approve(address(0), 1);
        assertEq(uint8(barter.checkMaker(id, o)), uint8(SoukBarter.Reason.MakerNotApproved));
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.MakerNotApproved);
    }

    function test_invalid_makerWbnbBalance() public {
        SoukBarter.Offer memory o = basic();
        o.giveValue = 2 ether;
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        assertEq(uint8(barter.checkMaker(id, o)), uint8(OK));
        uint256 bal = wbnb.balanceOf(alice);
        vm.prank(alice);
        wbnb.withdraw(bal - 1 ether); // unwraps most of it
        assertEq(uint8(barter.checkMaker(id, o)), uint8(SoukBarter.Reason.MakerWbnbBalance));
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.MakerWbnbBalance);
        vm.prank(alice);
        wbnb.deposit{value: 1 ether}();
        fill(bob, id, o, wantIds(o));
        assertEq(wbnb.balanceOf(alice), 0);
    }

    function test_invalid_makerWbnbMovedAway() public {
        SoukBarter.Offer memory o = basic();
        o.giveValue = 1 ether;
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        uint256 bal = wbnb.balanceOf(alice);
        vm.prank(alice);
        wbnb.transfer(carol, bal);
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.MakerWbnbBalance);
    }

    function test_invalid_makerWbnbAllowance() public {
        SoukBarter.Offer memory o = basic();
        o.giveValue = 1 ether;
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        allowWbnb(alice, 1 ether - 1);
        assertEq(uint8(barter.checkMaker(id, o)), uint8(SoukBarter.Reason.MakerWbnbAllowance));
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.MakerWbnbAllowance);
        allowWbnb(alice, 0);
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.MakerWbnbAllowance);
        allowWbnb(alice, type(uint256).max);
        fill(bob, id, o, wantIds(o));
    }

    function test_invalid_takerWbnbBalance() public {
        SoukBarter.Offer memory o = basic();
        o.wantValue = 1 ether;
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        uint256 bal = wbnb.balanceOf(bob);
        vm.prank(bob);
        wbnb.transfer(carol, bal);
        assertEq(uint8(barter.checkMaker(id, o)), uint8(OK)); // maker side still fine
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.TakerWbnbBalance);
    }

    function test_invalid_takerWbnbAllowance() public {
        SoukBarter.Offer memory o = basic();
        o.wantValue = 1 ether;
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        allowWbnb(bob, 0.5 ether);
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.TakerWbnbAllowance);
    }

    function test_invalid_takerTransfersNftAwayOrRevokes() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        vm.prank(bob);
        B.approve(address(0), 1);
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.TakerNotApproved);
        vm.prank(bob);
        B.transferFrom(bob, carol, 1);
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.TakerMissingToken);
    }

    // ------------------------------------------------------------ closing

    function test_cancel_closes() public {
        SoukBarter.Offer memory o = basic();
        o.giveValue = 2 ether;
        uint256 id = create(o);
        vm.prank(bob);
        vm.expectRevert(SoukBarter.NotMaker.selector);
        barter.cancel(id);
        vm.expectEmit(true, true, false, true, address(barter));
        emit SoukBarter.OfferClosed(id, alice, SoukBarter.CloseKind.Cancelled);
        vm.prank(alice);
        barter.cancel(id);
        assertEq(uint8(status(id)), uint8(SoukBarter.Status.Closed));
        approveAll(o, wantIds(o), bob);
        _expectFillReason(bob, id, o, wantIds(o), SoukBarter.Reason.NotOpen);
        assertEq(uint8(barter.checkMaker(id, o)), uint8(SoukBarter.Reason.NotOpen));
        vm.prank(alice);
        vm.expectRevert(SoukBarter.NotOpen.selector);
        barter.cancel(id);
    }

    function test_reclaim_expired_anyoneCanTidy() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        vm.prank(carol);
        vm.expectRevert(SoukBarter.NotReclaimable.selector);
        barter.reclaim(id);
        vm.warp(o.expiry + 1);
        assertEq(uint8(barter.checkMaker(id, o)), uint8(SoukBarter.Reason.Expired));
        vm.expectEmit(true, true, false, true, address(barter));
        emit SoukBarter.OfferClosed(id, alice, SoukBarter.CloseKind.Expired);
        vm.prank(carol);
        barter.reclaim(id);
        vm.prank(carol);
        vm.expectRevert(SoukBarter.NotOpen.selector);
        barter.reclaim(id);
    }

    function test_reclaim_revoked() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        vm.prank(alice);
        barter.revokeAll();
        assertEq(uint8(barter.checkMaker(id, o)), uint8(SoukBarter.Reason.Revoked));
        vm.expectEmit(true, true, false, true, address(barter));
        emit SoukBarter.OfferClosed(id, alice, SoukBarter.CloseKind.Revoked);
        vm.prank(carol);
        barter.reclaim(id);
    }

    function test_reclaim_unknownId_isNotOpen() public {
        vm.expectRevert(SoukBarter.NotOpen.selector); // expiry 0 is in the past, so it tries to close and finds nothing open
        barter.reclaim(42);
    }

    // ------------------------------------------------------------ fuzz

    /// @dev Any combination of WBNB top-ups settles exactly and the contract ends with nothing.
    function testFuzz_fill_settlesWbnbExactly(uint96 giveValue, uint96 wantValue) public {
        SoukBarter.Offer memory o = basic();
        o.giveValue = giveValue;
        o.wantValue = wantValue;
        fund(alice, giveValue);
        fund(bob, wantValue);
        uint256 id = create(o);
        uint256 a0 = wbnb.balanceOf(alice);
        uint256 b0 = wbnb.balanceOf(bob);
        approveAll(o, wantIds(o), bob);
        fill(bob, id, o, wantIds(o));
        assertEq(wbnb.balanceOf(alice), a0 - giveValue + wantValue);
        assertEq(wbnb.balanceOf(bob), b0 + giveValue - wantValue);
        assertEq(wbnb.balanceOf(address(barter)), 0);
        assertEq(address(barter).balance, 0);
    }

    /// @dev Random wildcard fill ids: fill succeeds iff check() said Ok, and on success every token moved.
    function testFuzz_wildcard_checkMatchesFill(uint256 x, uint256 y, bool approveX, bool approveY) public {
        x = bound(x, 1, 25);
        y = bound(y, 1, 25);
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), two(any(address(B)), any(address(B))));
        uint256 id = create(o);
        vm.prank(alice);
        A.approve(address(barter), 1);
        if (approveX && x <= 20) {
            vm.prank(bob);
            B.approve(address(barter), x);
        }
        if (approveY && y <= 20) {
            vm.prank(bob);
            B.approve(address(barter), y);
        }
        uint256[] memory ids = ids2(x, y);
        SoukBarter.Reason r = barter.check(id, o, bob, ids);
        vm.prank(bob);
        if (r == OK) {
            barter.fill(id, o, ids);
            assertEq(B.ownerOf(x), alice);
            assertEq(B.ownerOf(y), alice);
            assertEq(A.ownerOf(1), bob);
        } else {
            vm.expectRevert(abi.encodeWithSelector(SoukBarter.CannotFill.selector, r));
            barter.fill(id, o, ids);
        }
    }

    /// @dev Exact offers of n-for-m tokens always swap everything.
    function testFuzz_exact_nForM(uint8 n, uint8 m) public {
        n = uint8(bound(n, 1, 8));
        m = uint8(bound(m, 1, 8));
        SoukBarter.Asset[] memory give = new SoukBarter.Asset[](n);
        SoukBarter.Asset[] memory want = new SoukBarter.Asset[](m);
        for (uint256 i; i < n; i++) give[i] = exact(address(A), i + 1);
        for (uint256 i; i < m; i++) want[i] = exact(address(B), i + 1);
        SoukBarter.Offer memory o = offer(alice, address(0), give, want);
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        fill(bob, id, o, wantIds(o));
        for (uint256 i; i < n; i++) assertEq(A.ownerOf(i + 1), bob);
        for (uint256 i; i < m; i++) assertEq(B.ownerOf(i + 1), alice);
    }
}
