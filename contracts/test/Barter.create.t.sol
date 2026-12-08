// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukBarter} from "../src/SoukBarter.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";
import {BarterFixture} from "./helpers/BarterFixture.sol";
import {NotErc721} from "./mocks/WeirdERC721.sol";

contract BarterCreateTest is BarterFixture {
    function test_constructor_rejectsRegistryWithoutCode() public {
        vm.expectRevert(SoukBarter.BadConfig.selector);
        new SoukBarter(IAgentIdRegistry(makeAddr("eoa")), address(wbnb));
        vm.expectRevert(SoukBarter.BadConfig.selector);
        new SoukBarter(IAgentIdRegistry(address(reg)), makeAddr("eoaWbnb"));
    }

    function test_noOwnerOrAdminSurface() public view {
        // The only state-changing functions are create/fill/cancel/reclaim/revokeAll/signalOpenToOffers. None is payable.
        assertEq(address(barter.registry()), address(reg));
        assertEq(barter.wbnb(), address(wbnb));
        assertEq(barter.MAX_ITEMS(), 8);
        assertEq(barter.MAX_DURATION(), 90 days);
    }

    function test_create_exact_recordsHashAndEmitsFullBody() public {
        SoukBarter.Offer memory o = basic();
        vm.expectEmit(true, true, true, true, address(barter));
        emit SoukBarter.OfferCreated(1, alice, address(0), o, "alice");
        uint256 id = create(o);
        assertEq(id, 1);
        (bytes32 h, address maker, uint64 expiry, SoukBarter.Status s, uint64 nonce) = barter.records(1);
        assertEq(h, keccak256(abi.encode(o)));
        assertEq(h, barter.hashOffer(o));
        assertEq(maker, alice);
        assertEq(expiry, o.expiry);
        assertEq(uint8(s), uint8(SoukBarter.Status.Open));
        assertEq(nonce, 0);
        assertEq(barter.offerCount(), 1);
    }

    function test_create_withGiveValue_holdsNothing() public {
        SoukBarter.Offer memory o = basic();
        o.giveValue = 1.5 ether;
        uint256 a0 = wbnb.balanceOf(alice);
        create(o);
        assertEq(address(barter).balance, 0);
        assertEq(wbnb.balanceOf(address(barter)), 0);
        assertEq(wbnb.balanceOf(alice), a0); // nothing pulled at create
    }

    function test_create_isNotPayable() public {
        SoukBarter.Offer memory o = basic();
        vm.prank(alice);
        (bool ok,) = address(barter).call{value: 1}(abi.encodeCall(SoukBarter.create, (o)));
        assertFalse(ok);
        (ok,) = address(barter).call{value: 1}("");
        assertFalse(ok);
    }

    function test_create_wildcardAndTargeted() public {
        // "any 2 of collection B" from carol only
        SoukBarter.Offer memory o = offer(alice, carol, one(exact(address(A), 1)), two(any(address(B)), any(address(B))));
        assertEq(create(o), 1);
        // targeted with exact items owned by the taker
        SoukBarter.Offer memory o2 = offer(alice, bob, one(exact(address(A), 2)), one(exact(address(B), 3)));
        assertEq(create(o2), 2);
        // mixed exact + wildcard
        SoukBarter.Offer memory o3 = offer(alice, address(0), one(exact(address(A), 3)), two(exact(address(B), 4), any(address(A))));
        assertEq(create(o3), 3);
    }

    function test_create_reverts_noAgentId() public {
        SoukBarter.Offer memory o = offer(dave, address(0), one(exact(address(A), 1)), one(exact(address(B), 1)));
        vm.prank(dave);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        barter.create(o);
    }

    function test_create_reverts_balanceButNoHandle() public {
        reg.setBalanceOnly(dave);
        A.mint(dave, 999);
        SoukBarter.Offer memory o = offer(dave, address(0), one(exact(address(A), 999)), one(exact(address(B), 1)));
        vm.prank(dave);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        barter.create(o);
    }

    function test_create_reverts_notMaker() public {
        SoukBarter.Offer memory o = basic();
        vm.prank(bob);
        vm.expectRevert(SoukBarter.NotMaker.selector);
        barter.create(o);
    }

    function test_create_reverts_selfTrade() public {
        SoukBarter.Offer memory o = basic();
        o.taker = alice;
        vm.prank(alice);
        vm.expectRevert(SoukBarter.SelfTrade.selector);
        barter.create(o);
        // wanting your own token
        SoukBarter.Offer memory o2 = offer(alice, address(0), one(exact(address(A), 1)), one(exact(address(A), 2)));
        vm.prank(alice);
        vm.expectRevert(SoukBarter.SelfTrade.selector);
        barter.create(o2);
    }

    function test_create_reverts_badNonce() public {
        SoukBarter.Offer memory o = basic();
        o.nonce = 1;
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadNonce.selector);
        barter.create(o);
    }

    function test_create_reverts_badExpiry() public {
        SoukBarter.Offer memory o = basic();
        o.expiry = uint64(block.timestamp);
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadExpiry.selector);
        barter.create(o);
        o.expiry = uint64(block.timestamp + 90 days + 1);
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadExpiry.selector);
        barter.create(o);
        o.expiry = uint64(block.timestamp + 90 days);
        create(o);
    }

    function test_create_reverts_badItems_emptyOrTooMany() public {
        SoukBarter.Offer memory o = basic();
        o.give = new SoukBarter.Asset[](0);
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadItems.selector);
        barter.create(o);

        o = basic();
        o.want = new SoukBarter.Asset[](0);
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadItems.selector);
        barter.create(o);

        o = basic();
        o.give = new SoukBarter.Asset[](9);
        for (uint256 i; i < 9; i++) o.give[i] = exact(address(A), i + 1);
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadItems.selector);
        barter.create(o);

        o = basic();
        o.want = new SoukBarter.Asset[](9);
        for (uint256 i; i < 9; i++) o.want[i] = any(address(B));
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadItems.selector);
        barter.create(o);
    }

    function test_create_reverts_badItems_duplicates() public {
        // same token twice on the give side
        SoukBarter.Offer memory o = offer(alice, address(0), two(exact(address(A), 1), exact(address(A), 1)), one(exact(address(B), 1)));
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadItems.selector);
        barter.create(o);
        // same token twice on the want side
        o = offer(alice, address(0), one(exact(address(A), 1)), two(exact(address(B), 1), exact(address(B), 1)));
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadItems.selector);
        barter.create(o);
        // same collection+id on both sides
        o = offer(alice, address(0), one(exact(address(A), 1)), one(exact(address(A), 1)));
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadItems.selector);
        barter.create(o);
    }

    function test_create_reverts_badItems_wildcardRules() public {
        // a wildcard on the give side
        SoukBarter.Offer memory o = offer(alice, address(0), one(any(address(A))), one(exact(address(B), 1)));
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadItems.selector);
        barter.create(o);
        // a wildcard with a non-zero tokenId
        o = offer(alice, address(0), one(exact(address(A), 1)), one(SoukBarter.Asset(address(B), 5, true)));
        vm.prank(alice);
        vm.expectRevert(SoukBarter.BadItems.selector);
        barter.create(o);
    }

    function test_create_reverts_badCollection() public {
        address eoa = makeAddr("eoa");
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(any(eoa)));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.BadCollection.selector, eoa));
        barter.create(o);

        NotErc721 bad = new NotErc721();
        o = offer(alice, address(0), one(exact(address(A), 1)), one(any(address(bad))));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.BadCollection.selector, address(bad)));
        barter.create(o);

        // the registry itself (no supportsInterface) and the barter contract are refused
        o = offer(alice, address(0), one(exact(address(A), 1)), one(any(address(reg))));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.BadCollection.selector, address(reg)));
        barter.create(o);
        o = offer(alice, address(0), one(exact(address(A), 1)), one(any(address(barter))));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.BadCollection.selector, address(barter)));
        barter.create(o);
    }

    function test_create_reverts_notOwner() public {
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(B), 2)), one(exact(address(B), 101)));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.NotOwner.selector, address(B), 2));
        barter.create(o);
    }

    function test_create_reverts_badWantedOwner() public {
        // nonexistent token
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(exact(address(B), 5000)));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.BadWantedOwner.selector, address(B), 5000));
        barter.create(o);
        // exact wants spread over two wallets (bob's B#1 and carol's B#101)
        o = offer(alice, address(0), one(exact(address(A), 1)), two(exact(address(B), 1), exact(address(B), 101)));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.BadWantedOwner.selector, address(B), 101));
        barter.create(o);
        // targeted at carol but wants bob's token
        o = offer(alice, carol, one(exact(address(A), 1)), one(exact(address(B), 1)));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.BadWantedOwner.selector, address(0), 0));
        barter.create(o);
    }

    function test_revokeAll_bumpsNonce() public {
        vm.expectEmit(true, false, false, true, address(barter));
        emit SoukBarter.Revoked(alice, 1);
        vm.prank(alice);
        barter.revokeAll();
        assertEq(barter.nonceOf(alice), 1);
        SoukBarter.Offer memory o = basic(); // picks up nonce 1
        assertEq(create(o), 1);
    }

    function test_signalOpenToOffers() public {
        vm.expectEmit(true, true, true, true, address(barter));
        emit SoukBarter.OpenToOffers(alice, address(A), 1, true, "swap for any B", "alice");
        vm.prank(alice);
        barter.signalOpenToOffers(address(A), 1, true, "swap for any B");
        // withdraw the signal
        vm.prank(alice);
        barter.signalOpenToOffers(address(A), 1, false, "");
    }

    function test_signalOpenToOffers_reverts() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.NotOwner.selector, address(B), 1));
        barter.signalOpenToOffers(address(B), 1, true, "");
        A.mint(dave, 500);
        vm.prank(dave);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        barter.signalOpenToOffers(address(A), 500, true, "");
        bytes memory long = new bytes(281);
        vm.prank(alice);
        vm.expectRevert(SoukBarter.NoteTooLong.selector);
        barter.signalOpenToOffers(address(A), 1, true, string(long));
        // an address without code is "not owner", not a crash
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.NotOwner.selector, makeAddr("eoa"), 1));
        barter.signalOpenToOffers(makeAddr("eoa"), 1, true, "");
    }
}
