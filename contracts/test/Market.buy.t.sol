// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukFixture} from "./helpers/SoukFixture.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";
import {RejectBnb} from "./mocks/RejectBnb.sol";

contract MarketBuyTest is SoukFixture {
    function test_buy_movesNftAndPaysSeller() public {
        list(alice, 1, 1 ether, 0);
        uint256 before = alice.balance;
        vm.expectEmit(address(market));
        emit SoukMarket.Sold(address(nft), 1, alice, bob, 1 ether);
        vm.prank(bob);
        market.buy{value: 1 ether}(address(nft), 1);
        assertEq(nft.ownerOf(1), bob);
        assertEq(alice.balance - before, 1 ether);
        assertEq(market.getListing(address(nft), 1).seller, address(0));
        assertEq(market.trades(alice), 1);
        assertEq(market.trades(bob), 1);
    }

    function testFuzz_buy_exactPriceOnly(uint256 price, uint256 sent) public {
        price = bound(price, 1, 1e24);
        sent = bound(sent, 0, 1e24);
        vm.assume(sent != price);
        list(alice, 1, price, 0);
        vm.deal(bob, sent);
        vm.prank(bob);
        vm.expectRevert(SoukMarket.WrongPayment.selector);
        market.buy{value: sent}(address(nft), 1);
    }

    function test_buy_reverts_basicGuards() public {
        vm.prank(bob);
        vm.expectRevert(SoukMarket.NotListed.selector);
        market.buy{value: 1 ether}(address(nft), 1);
        list(alice, 1, 1 ether, 0);
        vm.deal(nobody, 1 ether);
        vm.prank(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        market.buy{value: 1 ether}(address(nft), 1);
        vm.prank(alice);
        vm.expectRevert(SoukMarket.OwnListing.selector);
        market.buy{value: 1 ether}(address(nft), 1);
    }

    function test_buy_reserved_onlyNamedBuyer() public {
        list(alice, 1, 1 ether, keccak256("bob"));
        vm.prank(carol);
        vm.expectRevert(SoukMarket.NotReservedForYou.selector);
        market.buy{value: 1 ether}(address(nft), 1);
        vm.prank(bob);
        market.buy{value: 1 ether}(address(nft), 1);
        assertEq(nft.ownerOf(1), bob);
    }

    function test_buy_sellerRejectsBnb_creditsOwed() public {
        RejectBnb r = new RejectBnb();
        reg.set(address(r), "rejector");
        nft.mint(address(r), 7);
        r.list(nft, market, 7, 1 ether);
        vm.expectEmit(address(market));
        emit SoukMarket.Credited(address(r), 1 ether);
        vm.prank(bob);
        market.buy{value: 1 ether}(address(nft), 7);
        assertEq(nft.ownerOf(7), bob);
        assertEq(market.owed(address(r)), 1 ether);
        assertEq(address(market).balance, 1 ether);
        vm.expectRevert(SoukMarket.PaymentFailed.selector);
        r.withdrawFrom(market);
        r.setAccept(true);
        r.withdrawFrom(market);
        assertEq(market.owed(address(r)), 0);
        assertEq(address(r).balance, 1 ether);
    }

    function test_withdraw_revertsWhenNothingOwed() public {
        vm.prank(bob);
        vm.expectRevert(SoukMarket.NothingOwed.selector);
        market.withdraw();
    }

    function test_relistAfterSale_freshState() public {
        list(alice, 1, 1 ether, keccak256("bob"));
        vm.prank(bob);
        market.buy{value: 1 ether}(address(nft), 1);
        list(bob, 1, 2 ether, 0);
        SoukMarket.Listing memory l = market.getListing(address(nft), 1);
        assertEq(l.seller, bob);
        assertEq(l.reservedFor, bytes32(0));
        assertEq(l.price, 2 ether);
        vm.prank(carol);
        market.buy{value: 2 ether}(address(nft), 1);
        assertEq(nft.ownerOf(1), carol);
        assertEq(market.trades(bob), 2);
        (, uint256 total) = market.activeListings(0, 10);
        assertEq(total, 0);
    }
}
