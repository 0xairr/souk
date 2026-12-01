// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukFixture} from "./helpers/SoukFixture.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";
import {MockERC721} from "./mocks/MockERC721.sol";
import {RejectBnb} from "./mocks/RejectBnb.sol";

contract MarketOffersTest is SoukFixture {
    uint64 exp;

    function setUp() public override {
        super.setUp();
        exp = uint64(block.timestamp + 1 days);
    }

    function test_makeOffer_holdsBnb() public {
        vm.prank(bob);
        uint256 id = market.makeOffer{value: 1 ether}(address(nft), 1, exp);
        SoukMarket.Offer memory o = market.getOffer(id);
        assertEq(id, 0);
        assertEq(o.maker, bob);
        assertEq(o.amount, 1 ether);
        assertTrue(o.open);
        assertFalse(o.anyToken);
        assertEq(address(market).balance, 1 ether);
        assertEq(market.offerCount(), 1);
    }

    function testFuzz_makeOffer_rejectsBadExpiry(uint64 e) public {
        vm.assume(e <= block.timestamp || e > block.timestamp + 30 days);
        vm.prank(bob);
        vm.expectRevert(SoukMarket.BadExpiry.selector);
        market.makeOffer{value: 1 ether}(address(nft), 1, e);
    }

    function test_makeOffer_rejectsZeroAndNoAgentId() public {
        vm.prank(bob);
        vm.expectRevert(SoukMarket.ZeroAmount.selector);
        market.makeOffer(address(nft), 1, exp);
        vm.deal(nobody, 1 ether);
        vm.prank(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        market.makeCollectionOffer{value: 1 ether}(address(nft), exp);
    }

    function test_acceptViaHook_singleOffer() public {
        vm.prank(bob);
        uint256 id = market.makeOffer{value: 1 ether}(address(nft), 1, exp);
        uint256 before = alice.balance;
        vm.expectEmit(address(market));
        emit SoukMarket.OfferAccepted(id, address(nft), 1, alice, bob, 1 ether);
        vm.prank(alice, alice);
        nft.safeTransferFrom(alice, address(market), 1, acceptData(id));
        assertEq(nft.ownerOf(1), bob);
        assertEq(alice.balance - before, 1 ether);
        assertFalse(market.getOffer(id).open);
        assertEq(market.trades(alice), 1);
        assertEq(market.trades(bob), 1);
    }

    function test_acceptViaHook_collectionOffer_anyToken() public {
        vm.prank(bob);
        uint256 id = market.makeCollectionOffer{value: 1 ether}(address(nft), exp);
        assertTrue(market.getOffer(id).anyToken);
        vm.prank(alice, alice);
        nft.safeTransferFrom(alice, address(market), 3, acceptData(id));
        assertEq(nft.ownerOf(3), bob);
    }

    function test_accept_reverts_wrongTokenOrCollection() public {
        vm.prank(bob);
        uint256 id = market.makeOffer{value: 1 ether}(address(nft), 1, exp);
        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.OfferMismatch.selector);
        nft.safeTransferFrom(alice, address(market), 2, acceptData(id));
        MockERC721 other = new MockERC721();
        other.mint(alice, 1);
        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.OfferMismatch.selector);
        other.safeTransferFrom(alice, address(market), 1, acceptData(id));
    }

    function test_accept_reverts_ownOfferExpiredClosedNoAgentId() public {
        vm.prank(alice);
        uint256 own = market.makeCollectionOffer{value: 1 ether}(address(nft), exp);
        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.OwnOffer.selector);
        nft.safeTransferFrom(alice, address(market), 1, acceptData(own));

        vm.prank(bob);
        uint256 id = market.makeCollectionOffer{value: 1 ether}(address(nft), exp);
        vm.prank(alice, alice);
        nft.safeTransferFrom(alice, address(market), 1, acceptData(id));
        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.OfferNotOpen.selector);
        nft.safeTransferFrom(alice, address(market), 2, acceptData(id));

        vm.prank(nobody, nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        nft.safeTransferFrom(nobody, address(market), 9, acceptData(own));

        vm.prank(carol);
        uint256 late = market.makeCollectionOffer{value: 1 ether}(address(nft), exp);
        vm.warp(exp);
        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.OfferExpired.selector);
        nft.safeTransferFrom(alice, address(market), 2, acceptData(late));
    }

    function test_accept_reverts_unknownOfferId() public {
        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.OfferNotOpen.selector);
        nft.safeTransferFrom(alice, address(market), 1, acceptData(42));
    }

    function test_acceptOffer_forListedToken() public {
        list(alice, 1, 5 ether, 0);
        vm.prank(bob);
        uint256 id = market.makeOffer{value: 1 ether}(address(nft), 1, exp);
        vm.prank(carol);
        vm.expectRevert(SoukMarket.NotSeller.selector);
        market.acceptOffer(id, 1);
        vm.prank(alice);
        market.acceptOffer(id, 1);
        assertEq(nft.ownerOf(1), bob);
        assertEq(market.getListing(address(nft), 1).seller, address(0));
        (, uint256 total) = market.activeListings(0, 10);
        assertEq(total, 0);
    }

    function test_offerSurvivesSale_newOwnerCanAccept() public {
        vm.prank(carol);
        uint256 id = market.makeOffer{value: 1 ether}(address(nft), 1, exp);
        list(alice, 1, 2 ether, 0);
        vm.prank(bob);
        market.buy{value: 2 ether}(address(nft), 1);
        vm.prank(bob, bob);
        nft.safeTransferFrom(bob, address(market), 1, acceptData(id));
        assertEq(nft.ownerOf(1), carol);
    }

    function test_cancelOffer_rules() public {
        vm.prank(bob);
        uint256 id = market.makeOffer{value: 1 ether}(address(nft), 1, exp);
        vm.prank(carol);
        vm.expectRevert(SoukMarket.NotYourOffer.selector);
        market.cancelOffer(id);
        uint256 before = bob.balance;
        vm.warp(exp);
        vm.prank(carol);
        market.cancelOffer(id); // anyone, after expiry
        assertEq(bob.balance - before, 1 ether);
        assertEq(carol.balance, 100 ether);
        vm.prank(bob);
        vm.expectRevert(SoukMarket.OfferNotOpen.selector);
        market.cancelOffer(id);
    }

    function test_cancelOffer_makerRejectsBnb_creditsOwed() public {
        RejectBnb r = new RejectBnb();
        reg.set(address(r), "rejector");
        uint256 id = r.makeOfferFrom{value: 1 ether}(market, address(nft), 1, exp);
        r.cancelOfferFrom(market, id);
        assertEq(market.owed(address(r)), 1 ether);
        assertEq(address(market).balance, 1 ether);
    }

    function test_openOffers_pages() public {
        vm.startPrank(bob);
        market.makeOffer{value: 1}(address(nft), 1, exp);
        uint256 mid = market.makeOffer{value: 1}(address(nft), 2, exp);
        market.makeOffer{value: 1}(address(nft), 3, exp);
        market.cancelOffer(mid);
        vm.stopPrank();
        (uint256[] memory ids,, uint256 total) = market.openOffers(0, 10);
        assertEq(total, 2);
        for (uint256 i; i < ids.length; i++) assertTrue(ids[i] != mid);
    }
}
