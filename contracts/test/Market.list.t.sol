// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukFixture} from "./helpers/SoukFixture.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";

contract MarketListTest is SoukFixture {
    function test_list_viaSafeTransfer_storesListing() public {
        vm.expectEmit(address(market));
        emit SoukMarket.Listed(address(nft), 1, alice, 1 ether, bytes32(0));
        list(alice, 1, 1 ether, 0);
        SoukMarket.Listing memory l = market.getListing(address(nft), 1);
        assertEq(l.seller, alice);
        assertEq(l.price, 1 ether);
        assertEq(l.reservedFor, bytes32(0));
        assertEq(nft.ownerOf(1), address(market));
    }

    function test_list_reserved_storesLabelhash() public {
        list(alice, 1, 1 ether, keccak256("bob"));
        assertEq(market.getListing(address(nft), 1).reservedFor, keccak256("bob"));
    }

    function test_list_revertsWithoutAgentId() public {
        vm.prank(nobody, nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        nft.safeTransferFrom(nobody, address(market), 9, listData(1 ether, 0));
    }

    function test_list_revertsWhenOperatorIsNotOwner() public {
        vm.prank(alice);
        nft.setApprovalForAll(carol, true); // test-only: proves operators are refused
        vm.prank(carol, carol);
        vm.expectRevert(SoukMarket.NotOwnerSending.selector);
        nft.safeTransferFrom(alice, address(market), 1, listData(1 ether, 0));
    }

    function test_list_revertsOnZeroPrice() public {
        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.ZeroPrice.selector);
        nft.safeTransferFrom(alice, address(market), 1, listData(0, 0));
    }

    function test_list_revertsOnEmptyOrUnknownData() public {
        vm.startPrank(alice, alice);
        vm.expectRevert(SoukMarket.BadData.selector);
        nft.safeTransferFrom(alice, address(market), 1, "");
        vm.expectRevert(SoukMarket.BadData.selector);
        nft.safeTransferFrom(alice, address(market), 1, abi.encode(uint8(7), uint256(1)));
        vm.stopPrank();
    }

    function test_hook_directCallWithoutToken_reverts() public {
        vm.prank(address(nft), alice); // origin = the claimed owner, so the custody check is what fails
        vm.expectRevert(SoukMarket.NotReceived.selector);
        market.onERC721Received(alice, alice, 1, listData(1 ether, 0));
    }

    function test_plainTransferFrom_createsNoListing() public {
        vm.prank(alice);
        nft.transferFrom(alice, address(market), 1);
        assertEq(market.getListing(address(nft), 1).seller, address(0));
        (, uint256 total) = market.activeListings(0, 10);
        assertEq(total, 0);
    }

    function test_cancel_returnsNftAndClears() public {
        list(alice, 1, 1 ether, 0);
        vm.expectEmit(address(market));
        emit SoukMarket.Cancelled(address(nft), 1, alice);
        vm.prank(alice);
        market.cancel(address(nft), 1);
        assertEq(nft.ownerOf(1), alice);
        assertEq(market.getListing(address(nft), 1).seller, address(0));
    }

    function test_cancel_reverts() public {
        vm.expectRevert(SoukMarket.NotListed.selector);
        vm.prank(alice);
        market.cancel(address(nft), 1);
        list(alice, 1, 1 ether, 0);
        vm.expectRevert(SoukMarket.NotSeller.selector);
        vm.prank(bob);
        market.cancel(address(nft), 1);
    }

    function test_setPrice_updatesAndGuards() public {
        list(alice, 1, 1 ether, 0);
        vm.expectEmit(address(market));
        emit SoukMarket.PriceChanged(address(nft), 1, 2 ether);
        vm.prank(alice);
        market.setPrice(address(nft), 1, 2 ether);
        assertEq(market.getListing(address(nft), 1).price, 2 ether);
        vm.expectRevert(SoukMarket.NotSeller.selector);
        vm.prank(bob);
        market.setPrice(address(nft), 1, 3 ether);
        vm.expectRevert(SoukMarket.ZeroPrice.selector);
        vm.prank(alice);
        market.setPrice(address(nft), 1, 0);
    }

    function test_activeListings_pagesAndSwapPops() public {
        for (uint256 i = 1; i <= 5; i++) list(alice, i, i * 1 ether, 0);
        vm.prank(alice);
        market.cancel(address(nft), 2);
        (SoukMarket.ListingView[] memory page, uint256 total) = market.activeListings(0, 10);
        assertEq(total, 4);
        assertEq(page.length, 4);
        for (uint256 i; i < 4; i++) assertTrue(page[i].tokenId != 2);
        (page,) = market.activeListings(3, 10);
        assertEq(page.length, 1);
        (page,) = market.activeListings(10, 5);
        assertEq(page.length, 0);
        (page,) = market.activeListings(1, type(uint256).max);
        assertEq(page.length, 3);
    }

    function test_noReceive_plainBnbReverts() public {
        vm.prank(alice);
        (bool ok,) = address(market).call{value: 1}("");
        assertFalse(ok);
    }

    /// @dev Audit: a token pulled out of escrow by a collection admin left a record that blocked relisting forever.
    function test_list_overwritesAStaleListingAfterAnAdminPull() public {
        list(alice, 1, 1 ether, bytes32(0));
        nft.adminMove(address(market), bob, 1); // escrow emptied behind the market's back
        vm.expectEmit(true, true, true, true, address(market));
        emit SoukMarket.Cancelled(address(nft), 1, alice);
        list(bob, 1, 2 ether, bytes32(0));
        assertEq(market.getListing(address(nft), 1).seller, bob);
        assertEq(market.getListing(address(nft), 1).price, 2 ether);
        (, uint256 total) = market.activeListings(0, 10);
        assertEq(total, 1);
    }

    /// @dev Delta review: a token pulled out of escrow and then sold through ACCEPT left the ghost listing behind,
    ///      which a later plain transfer into the market would have made buyable at the old seller's price.
    function test_acceptViaHook_alsoClearsAStaleListing() public {
        list(alice, 1, 1 ether, bytes32(0));
        nft.adminMove(address(market), bob, 1);
        vm.prank(carol);
        uint256 offerId = market.makeOffer{value: 0.5 ether}(address(nft), 1, uint64(block.timestamp + 1 days));
        vm.prank(bob, bob);
        nft.safeTransferFrom(bob, address(market), 1, acceptData(offerId));
        assertEq(nft.ownerOf(1), carol);
        assertEq(market.getListing(address(nft), 1).seller, address(0));
        (, uint256 total) = market.activeListings(0, 10);
        assertEq(total, 0);
    }
}
