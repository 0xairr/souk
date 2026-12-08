// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukBarter} from "../src/SoukBarter.sol";
import {BarterFixture} from "./helpers/BarterFixture.sol";

/// @notice The offer book can be rebuilt from contract state alone (no event logs): offerAt() and signalAt().
contract BarterStateTest is BarterFixture {
    function _at(uint256 id)
        internal
        view
        returns (SoukBarter.Record memory r, SoukBarter.Offer memory o, uint64 c, SoukBarter.Settlement memory s, uint256[] memory f)
    {
        return barter.offerAt(id);
    }

    function test_offerAt_open_returnsFullBody() public {
        SoukBarter.Offer memory o = offer(alice, address(0), two(exact(address(A), 1), exact(address(A), 2)), one(any(address(B))));
        o.giveValue = 1 ether;
        o.wantValue = 2 ether;
        uint256 id = create(o);
        (SoukBarter.Record memory r, SoukBarter.Offer memory got, uint64 c, SoukBarter.Settlement memory s, uint256[] memory f) = _at(id);
        assertEq(keccak256(abi.encode(got)), keccak256(abi.encode(o)), "body round-trips");
        assertEq(r.hash, keccak256(abi.encode(o)));
        assertEq(uint8(r.status), uint8(SoukBarter.Status.Open));
        assertEq(c, block.timestamp);
        assertEq(s.filler, address(0));
        assertEq(s.at, 0);
        assertEq(f.length, 0);
    }

    function test_offerAt_filled_recordsFillerAndIds() public {
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(any(address(B))));
        uint256 id = create(o);
        uint256[] memory ids = ids1(1);
        approveAll(o, ids, bob);
        vm.warp(block.timestamp + 100);
        fill(bob, id, o, ids);
        (SoukBarter.Record memory r,,, SoukBarter.Settlement memory s, uint256[] memory f) = _at(id);
        assertEq(uint8(r.status), uint8(SoukBarter.Status.Filled));
        assertEq(s.filler, bob);
        assertEq(s.at, block.timestamp);
        assertEq(f.length, 1);
        assertEq(f[0], 1);
    }

    function test_offerAt_closeKinds() public {
        uint256 a = create(basic());
        vm.prank(alice);
        barter.cancel(a);
        (,,, SoukBarter.Settlement memory s,) = _at(a);
        assertEq(uint8(s.kind), uint8(SoukBarter.CloseKind.Cancelled));
        assertEq(s.at, block.timestamp);

        SoukBarter.Offer memory o = basic();
        uint256 b = create(o);
        vm.warp(o.expiry + 1);
        barter.reclaim(b);
        (,,, s,) = _at(b);
        assertEq(uint8(s.kind), uint8(SoukBarter.CloseKind.Expired));

        uint256 c = create(basic());
        vm.prank(alice);
        barter.revokeAll();
        barter.reclaim(c);
        (,,, s,) = _at(c);
        assertEq(uint8(s.kind), uint8(SoukBarter.CloseKind.Revoked));
    }

    function test_offerAt_unknownId_isEmpty() public view {
        (SoukBarter.Record memory r, SoukBarter.Offer memory o, uint64 c,,) = _at(99);
        assertEq(uint8(r.status), uint8(SoukBarter.Status.None));
        assertEq(o.maker, address(0));
        assertEq(o.give.length, 0);
        assertEq(c, 0);
    }

    function test_signals_storedLatestPerToken() public {
        assertEq(barter.signalCount(), 0);
        vm.prank(alice);
        barter.signalOpenToOffers(address(A), 1, true, "any B");
        vm.prank(alice);
        barter.signalOpenToOffers(address(A), 2, true, "");
        assertEq(barter.signalCount(), 2);
        // a second post for the same token updates it in place
        vm.warp(block.timestamp + 5);
        vm.prank(alice);
        barter.signalOpenToOffers(address(A), 1, false, "");
        assertEq(barter.signalCount(), 2);
        (SoukBarter.SignalKey memory k, SoukBarter.SignalState memory st) = barter.signalAt(0);
        assertEq(k.maker, alice);
        assertEq(k.collection, address(A));
        assertEq(k.tokenId, 1);
        assertFalse(st.open);
        assertEq(st.at, block.timestamp);
        assertEq(st.note, "");
        (k, st) = barter.signalAt(1);
        assertEq(k.tokenId, 2);
        assertTrue(st.open);
    }
}
