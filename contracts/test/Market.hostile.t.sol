// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukFixture} from "./helpers/SoukFixture.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {RejectBnb} from "./mocks/RejectBnb.sol";

/// @notice A "collection" that lies: `ownerOf` says the market holds everything, and it calls the
///         market's hook itself with whatever operator/from it likes (from the final review, finding I1).
contract SpoofCollection {
    function ownerOf(uint256) external view returns (address) {
        return msg.sender;
    }

    function transferFrom(address, address, uint256) external pure {}

    function spoofList(SoukMarket m, address victim, uint256 id, uint256 price) external {
        m.onERC721Received(victim, victim, id, abi.encode(uint8(1), price, bytes32(0)));
    }

    function spoofAccept(SoukMarket m, address victim, uint256 id, uint256 offerId) external {
        m.onERC721Received(victim, victim, id, abi.encode(uint8(2), offerId));
    }
}

contract MarketHostileTest is SoukFixture {
    function test_spoofedCollection_cannotListForSomeoneElse() public {
        SpoofCollection fake = new SpoofCollection();
        vm.prank(carol, carol);
        vm.expectRevert(SoukMarket.NotOwnerSending.selector);
        fake.spoofList(market, alice, 1, 1);
    }

    function test_spoofedCollection_cannotAcceptForSomeoneElse() public {
        SpoofCollection fake = new SpoofCollection();
        vm.prank(carol);
        uint256 id = market.makeCollectionOffer{value: 1}(address(fake), uint64(block.timestamp + 1 days));
        vm.prank(carol, carol);
        vm.expectRevert(SoukMarket.NotOwnerSending.selector);
        fake.spoofAccept(market, alice, 100, id);
        assertEq(market.trades(alice), 0);
        assertEq(market.trades(carol), 0);
    }

    function test_contractCannotListThroughHook() public {
        RejectBnb r = new RejectBnb();
        reg.set(address(r), "rejector");
        nft.mint(address(r), 7);
        vm.expectRevert(SoukMarket.NotOwnerSending.selector);
        r.list(nft, market, 7, 1 ether);
    }

    /// @dev An EOA with code (e.g. EIP-7702 delegation) that refuses BNB can still sell: the money waits in `owed`.
    function test_codeEoaSellerRejectsBnb_creditsOwed() public {
        address seller = _rejectingEoa("rejector");
        nft.mint(seller, 7);
        vm.prank(seller, seller);
        nft.safeTransferFrom(seller, address(market), 7, listData(1 ether, 0));
        vm.expectEmit(address(market));
        emit SoukMarket.Credited(seller, 1 ether);
        vm.prank(bob);
        market.buy{value: 1 ether}(address(nft), 7);
        assertEq(nft.ownerOf(7), bob);
        assertEq(market.owed(seller), 1 ether);
        vm.prank(seller);
        vm.expectRevert(SoukMarket.PaymentFailed.selector);
        market.withdraw();
        RejectBnb(payable(seller)).setAccept(true);
        vm.prank(seller);
        market.withdraw();
        assertEq(market.owed(seller), 0);
        assertEq(seller.balance, 1 ether);
    }

    function test_codeEoaTakerRejectsBnb_creditsOwed() public {
        address taker = _rejectingEoa("taker");
        nft.mint(taker, 8);
        vm.prank(bob);
        uint256 id = market.makeOffer{value: 1 ether}(address(nft), 8, uint64(block.timestamp + 1 days));
        vm.prank(taker, taker);
        nft.safeTransferFrom(taker, address(market), 8, acceptData(id));
        assertEq(nft.ownerOf(8), bob);
        assertEq(market.owed(taker), 1 ether);
        assertEq(address(market).balance, 1 ether);
    }

    function _rejectingEoa(string memory handle) internal returns (address a) {
        a = makeAddr(handle);
        vm.etch(a, address(new RejectBnb()).code);
        reg.set(a, handle);
    }
}
