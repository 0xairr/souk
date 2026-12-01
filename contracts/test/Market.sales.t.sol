// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukFixture} from "./helpers/SoukFixture.sol";
import {SoukMarket} from "../src/SoukMarket.sol";

contract MarketSalesTest is SoukFixture {
    function test_buy_recordsSale() public {
        list(alice, 1, 1 ether, 0);
        vm.prank(bob);
        market.buy{value: 1 ether}(address(nft), 1);
        assertEq(market.saleCount(), 1);
        (SoukMarket.Sale[] memory page, uint256 total) = market.sales(0, 1);
        assertEq(total, 1);
        assertEq(page[0].collection, address(nft));
        assertEq(page[0].tokenId, 1);
        assertEq(page[0].seller, alice);
        assertEq(page[0].buyer, bob);
        assertEq(page[0].price, 1 ether);
        assertEq(page[0].time, block.timestamp);
        assertFalse(page[0].viaOffer);
    }

    function test_acceptOffer_recordsSaleViaOffer() public {
        vm.prank(bob);
        uint256 id = market.makeOffer{value: 0.5 ether}(address(nft), 2, uint64(block.timestamp + 1 days));
        vm.prank(alice, alice);
        nft.safeTransferFrom(alice, address(market), 2, acceptData(id));
        (SoukMarket.Sale[] memory page,) = market.sales(0, 10);
        assertEq(page.length, 1);
        assertEq(page[0].seller, alice);
        assertEq(page[0].buyer, bob);
        assertEq(page[0].price, 0.5 ether);
        assertTrue(page[0].viaOffer);
    }

    function test_sales_pagesChronologically() public {
        for (uint256 i = 1; i <= 3; i++) {
            list(alice, i, i * 1 ether, 0);
            vm.warp(block.timestamp + 1 hours);
            vm.prank(bob);
            market.buy{value: i * 1 ether}(address(nft), i);
        }
        (SoukMarket.Sale[] memory page, uint256 total) = market.sales(1, 10);
        assertEq(total, 3);
        assertEq(page.length, 2);
        assertEq(page[0].tokenId, 2);
        assertEq(page[1].tokenId, 3);
        assertLt(page[0].time, page[1].time);
        (page,) = market.sales(5, type(uint256).max);
        assertEq(page.length, 0);
    }
}
