// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukBids, Bid} from "../../src/SoukBids.sol";
import {IAgentIdRegistry} from "../../src/IAgentIdRegistry.sol";
import {BidsFixture} from "./BidsFixture.sol";
import {FakeTransferERC721, ReentrantERC721} from "../mocks/WeirdERC721.sol";

contract BidsTest is BidsFixture {
    SoukBids.Reason constant OK = SoukBids.Reason.Ok;

    // ------------------------------------------------------------ config and surface

    function test_constructor_rejectsMissingCode() public {
        vm.expectRevert(SoukBids.BadConfig.selector);
        new SoukBids(IAgentIdRegistry(makeAddr("eoa")), address(wbnb));
        vm.expectRevert(SoukBids.BadConfig.selector);
        new SoukBids(IAgentIdRegistry(address(reg)), makeAddr("eoa2"));
    }

    function test_surface_noAdmin_notPayable() public {
        assertEq(address(bids.registry()), address(reg));
        assertEq(bids.wbnb(), address(wbnb));
        (bool ok,) = address(bids).call{value: 1}("");
        assertFalse(ok);
        Bid memory b = itemBid(alice, 1, 1 ether);
        bytes memory sig = sign(b);
        approveIds(bob, ids1(1));
        vm.prank(bob);
        vm.deal(bob, 1);
        (ok,) = address(bids).call{value: 1}(abi.encodeCall(SoukBids.accept, (b, sig, ids1(1))));
        assertFalse(ok);
    }

    function test_hashBid_isEip712() public view {
        Bid memory b = itemBid(alice, 1, 1 ether);
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("Souk Bids"),
                keccak256("1"),
                block.chainid,
                address(bids)
            )
        );
        assertEq(bids.domainSeparator(), domain);
        bytes32 sh = keccak256(
            abi.encode(bids.BID_TYPEHASH(), b.bidder, b.collection, b.tokenId, b.isCollection, b.quantity, b.price, b.expiry, b.salt, b.counter)
        );
        assertEq(bids.hashBid(b), keccak256(abi.encodePacked("\x19\x01", domain, sh)));
    }

    // ------------------------------------------------------------ happy paths

    function test_itemBid_accept_paysExactPrice_noFee() public {
        Bid memory b = itemBid(alice, 3, 1.25 ether);
        bytes memory sig = sign(b);
        assertEq(uint8(bids.checkBid(b, sig)), uint8(OK));
        approveIds(bob, ids1(3));
        uint256 a0 = wbnb.balanceOf(alice);
        uint256 b0 = wbnb.balanceOf(bob);
        accept(bob, b, sig, ids1(3));
        assertEq(A.ownerOf(3), alice);
        assertEq(wbnb.balanceOf(bob) - b0, 1.25 ether); // 100% to the seller, no fee
        assertEq(a0 - wbnb.balanceOf(alice), 1.25 ether);
        assertEq(wbnb.balanceOf(address(bids)), 0);
        assertEq(bids.filled(bids.hashBid(b)), 1);
        assertEq(bids.remaining(b), 0);
        assertEq(bids.acceptCount(), 1);
        // single use
        expectReason(bob, b, sig, ids1(3), SoukBids.Reason.FullyFilled);
    }

    function test_itemBid_emitsSaleWithHandles() public {
        Bid memory b = itemBid(alice, 3, 1 ether);
        bytes memory sig = sign(b);
        approveIds(bob, ids1(3));
        SoukBids.Sale memory sale = SoukBids.Sale(address(A), ids1(3), 1 ether, 1 ether, "alice", "bob");
        vm.expectEmit(true, true, true, true, address(bids));
        emit SoukBids.BidAccepted(bids.hashBid(b), alice, bob, sale);
        accept(bob, b, sig, ids1(3));
    }

    function test_collectionBid_partialFills_fromTwoSellers() public {
        Bid memory b = collectionBid(alice, 3, 0.5 ether);
        bytes memory sig = sign(b);
        approveIds(bob, ids2(1, 2));
        accept(bob, b, sig, ids2(1, 2));
        assertEq(bids.remaining(b), 1);
        // more than remaining is refused
        approveIds(carol, ids2(101, 102));
        expectReason(carol, b, sig, ids2(101, 102), SoukBids.Reason.BadTokenIds);
        accept(carol, b, sig, ids1(101));
        assertEq(bids.remaining(b), 0);
        assertEq(A.balanceOf(alice), 3);
        assertEq(wbnb.balanceOf(carol), 0.5 ether);
        assertEq(wbnb.balanceOf(bob), 1 ether);
        expectReason(carol, b, sig, ids1(102), SoukBids.Reason.FullyFilled);
    }

    function test_noExpiry_staysValid() public {
        Bid memory b = itemBid(alice, 3, 1 ether);
        b.expiry = 0;
        bytes memory sig = sign(b);
        vm.warp(block.timestamp + 3650 days);
        approveIds(bob, ids1(3));
        accept(bob, b, sig, ids1(3));
    }

    // ------------------------------------------------------------ every reason

    function test_reason_BadSignature() public {
        Bid memory b = itemBid(alice, 3, 1 ether);
        approveIds(bob, ids1(3));
        expectReason(bob, b, sign(b, erinKey), ids1(3), SoukBids.Reason.BadSignature); // wrong signer
        expectReason(bob, b, hex"1234", ids1(3), SoukBids.Reason.BadSignature); // malformed
        bytes memory sig = sign(b);
        b.price = 2 ether; // body changed after signing
        expectReason(bob, b, sig, ids1(3), SoukBids.Reason.BadSignature);
    }

    function test_reason_BadBid() public {
        approveIds(bob, ids1(3));
        Bid memory b = itemBid(alice, 3, 0);
        expectReason(bob, b, sign(b), ids1(3), SoukBids.Reason.BadBid); // zero price
        b = itemBid(alice, 3, 1 ether);
        b.quantity = 2;
        expectReason(bob, b, sign(b), ids1(3), SoukBids.Reason.BadBid); // item bid quantity != 1
        b = collectionBid(alice, 0, 1 ether);
        expectReason(bob, b, sign(b), ids1(3), SoukBids.Reason.BadBid); // zero quantity
        b = collectionBid(alice, 1001, 1 ether);
        expectReason(bob, b, sign(b), ids1(3), SoukBids.Reason.BadBid); // too many
        b = collectionBid(alice, 2, 1 ether);
        b.tokenId = 3;
        expectReason(bob, b, sign(b), ids1(3), SoukBids.Reason.BadBid); // collection bid with a token id
        b = itemBid(alice, 3, uint256(type(uint128).max) + 1);
        expectReason(bob, b, sign(b), ids1(3), SoukBids.Reason.BadBid); // absurd price
    }

    function test_reason_Expired() public {
        Bid memory b = itemBid(alice, 3, 1 ether);
        bytes memory sig = sign(b);
        approveIds(bob, ids1(3));
        vm.warp(b.expiry);
        expectReason(bob, b, sig, ids1(3), SoukBids.Reason.Expired);
        assertEq(uint8(bids.checkBid(b, sig)), uint8(SoukBids.Reason.Expired));
    }

    function test_reason_Cancelled_onlyBidderCanCancel() public {
        Bid memory b = itemBid(alice, 3, 1 ether);
        bytes memory sig = sign(b);
        approveIds(bob, ids1(3));
        vm.prank(bob);
        vm.expectRevert(SoukBids.NotBidder.selector);
        bids.cancel(b);
        vm.expectEmit(true, true, false, true, address(bids));
        emit SoukBids.BidCancelled(bids.hashBid(b), alice);
        vm.prank(alice);
        bids.cancel(b);
        expectReason(bob, b, sig, ids1(3), SoukBids.Reason.Cancelled);
        assertEq(uint8(bids.checkBid(b, sig)), uint8(SoukBids.Reason.Cancelled));
    }

    function test_reason_Revoked_cancelAll() public {
        Bid memory b1 = itemBid(alice, 3, 1 ether);
        Bid memory b2 = collectionBid(alice, 5, 0.1 ether);
        bytes memory s1 = sign(b1);
        bytes memory s2 = sign(b2);
        approveIds(bob, ids1(3));
        vm.expectEmit(true, false, false, true, address(bids));
        emit SoukBids.AllBidsCancelled(alice, 1);
        vm.prank(alice);
        bids.cancelAll();
        expectReason(bob, b1, s1, ids1(3), SoukBids.Reason.Revoked);
        expectReason(bob, b2, s2, ids1(3), SoukBids.Reason.Revoked);
        // a new bid at the new counter works
        Bid memory b3 = itemBid(alice, 3, 1 ether);
        assertEq(b3.counter, 1);
        accept(bob, b3, sign(b3), ids1(3));
    }

    function test_reason_BidderNoAgentId() public {
        Bid memory b = itemBid(dave, 3, 1 ether);
        bytes memory sig = sign(b);
        approveIds(bob, ids1(3));
        expectReason(bob, b, sig, ids1(3), SoukBids.Reason.BidderNoAgentId);
        reg.setBalanceOnly(dave); // a token but no handle still counts as none
        expectReason(bob, b, sig, ids1(3), SoukBids.Reason.BidderNoAgentId);
        // bidder loses the Agent ID after signing
        Bid memory a = itemBid(alice, 3, 1 ether);
        bytes memory as_ = sign(a);
        vm.mockCall(address(reg), abi.encodeWithSignature("balanceOf(address)", alice), abi.encode(uint256(0)));
        expectReason(bob, a, as_, ids1(3), SoukBids.Reason.BidderNoAgentId);
    }

    function test_reason_SellerNoAgentId() public {
        Bid memory b = collectionBid(alice, 1, 1 ether);
        bytes memory sig = sign(b);
        vm.prank(bob);
        A.transferFrom(bob, dave, 3);
        approveIds(dave, ids1(3));
        expectReason(dave, b, sig, ids1(3), SoukBids.Reason.SellerNoAgentId);
    }

    function test_reason_SelfAccept() public {
        vm.prank(bob);
        A.transferFrom(bob, alice, 3);
        Bid memory b = itemBid(alice, 3, 1 ether);
        bytes memory sig = sign(b);
        approveIds(alice, ids1(3));
        expectReason(alice, b, sig, ids1(3), SoukBids.Reason.SelfAccept);
    }

    function test_reason_BadTokenIds() public {
        Bid memory b = itemBid(alice, 3, 1 ether);
        bytes memory sig = sign(b);
        approveIds(bob, ids2(3, 4));
        expectReason(bob, b, sig, new uint256[](0), SoukBids.Reason.BadTokenIds); // none
        expectReason(bob, b, sig, ids1(4), SoukBids.Reason.BadTokenIds); // other token
        expectReason(bob, b, sig, ids2(3, 4), SoukBids.Reason.BadTokenIds); // more than quantity
        Bid memory c = collectionBid(alice, 1000, 0.001 ether);
        uint256[] memory many = new uint256[](21);
        for (uint256 i; i < 21; i++) many[i] = i + 1;
        expectReason(bob, c, sign(c), many, SoukBids.Reason.BadTokenIds); // > MAX_ACCEPT per call
    }

    function test_reason_DuplicateToken() public {
        Bid memory b = collectionBid(alice, 3, 1 ether);
        bytes memory sig = sign(b);
        approveIds(bob, ids1(3));
        expectReason(bob, b, sig, ids2(3, 3), SoukBids.Reason.DuplicateToken);
    }

    function test_reason_SellerMissingToken_transferredAway() public {
        Bid memory b = itemBid(alice, 3, 1 ether);
        bytes memory sig = sign(b);
        approveIds(bob, ids1(3));
        vm.prank(bob);
        A.transferFrom(bob, carol, 3);
        expectReason(bob, b, sig, ids1(3), SoukBids.Reason.SellerMissingToken);
        expectReason(bob, b, sig, ids1(9999), SoukBids.Reason.BadTokenIds); // item bid: wrong id first
        Bid memory c = collectionBid(alice, 1, 1 ether);
        expectReason(bob, c, sign(c), ids1(9999), SoukBids.Reason.SellerMissingToken); // nonexistent
    }

    function test_reason_NotApproved_operatorApprovalIgnored() public {
        Bid memory b = itemBid(alice, 3, 1 ether);
        bytes memory sig = sign(b);
        expectReason(bob, b, sig, ids1(3), SoukBids.Reason.NotApproved);
        vm.prank(bob);
        A.setApprovalForAll(address(bids), true);
        expectReason(bob, b, sig, ids1(3), SoukBids.Reason.NotApproved);
        // approving another market (V2 / Barter) overwrites this one: a token holds one approval
        vm.prank(bob);
        A.approve(address(bids), 3);
        vm.prank(bob);
        A.approve(makeAddr("soukMarketV2"), 3);
        expectReason(bob, b, sig, ids1(3), SoukBids.Reason.NotApproved);
    }

    function test_reason_BidderWbnbBalance_unwrapOrMove() public {
        Bid memory b = collectionBid(alice, 2, 10 ether);
        bytes memory sig = sign(b);
        approveIds(bob, ids2(1, 2));
        vm.startPrank(alice);
        wbnb.withdraw(35 ether); // 15 left
        vm.stopPrank();
        assertEq(uint8(bids.checkBid(b, sig)), uint8(OK)); // one unit still funded
        expectReason(bob, b, sig, ids2(1, 2), SoukBids.Reason.BidderWbnbBalance); // two units are not
        accept(bob, b, sig, ids1(1));
        vm.prank(alice);
        wbnb.transfer(erin, 1); // moving WBNB away also counts
        assertEq(uint8(bids.checkBid(b, sig)), uint8(SoukBids.Reason.BidderWbnbBalance));
        expectReason(bob, b, sig, ids1(2), SoukBids.Reason.BidderWbnbBalance);
    }

    function test_reason_BidderWbnbAllowance() public {
        Bid memory b = itemBid(alice, 3, 1 ether);
        bytes memory sig = sign(b);
        approveIds(bob, ids1(3));
        vm.prank(alice);
        wbnb.approve(address(bids), 1 ether - 1);
        assertEq(uint8(bids.checkBid(b, sig)), uint8(SoukBids.Reason.BidderWbnbAllowance));
        expectReason(bob, b, sig, ids1(3), SoukBids.Reason.BidderWbnbAllowance);
        vm.prank(alice);
        wbnb.approve(address(bids), 1 ether);
        accept(bob, b, sig, ids1(3));
        assertEq(wbnb.allowance(alice, address(bids)), 0);
    }

    // ------------------------------------------------------------ hostile collections

    function test_fakeTransfer_revertsNotDelivered() public {
        FakeTransferERC721 f = new FakeTransferERC721();
        f.mint(bob, 5);
        f.approve(address(bids), 5);
        Bid memory b = itemBid(alice, 5, 1 ether);
        b.collection = address(f);
        bytes memory sig = sign(b);
        assertEq(uint8(bids.check(b, sig, bob, ids1(5))), uint8(OK));
        uint256 b0 = wbnb.balanceOf(bob);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SoukBids.NotDelivered.selector, address(f), 5));
        bids.accept(b, sig, ids1(5));
        assertEq(wbnb.balanceOf(bob), b0);
    }

    function test_reentrancy_blocked() public {
        ReentrantERC721 r = new ReentrantERC721();
        r.mint(bob, 5);
        r.mint(bob, 6);
        r.approve(address(bids), 5);
        r.approve(address(bids), 6);
        Bid memory b = collectionBid(alice, 2, 1 ether);
        b.collection = address(r);
        bytes memory sig = sign(b);
        r.arm(address(bids), abi.encodeCall(SoukBids.accept, (b, sig, ids1(6))));
        vm.prank(bob);
        bids.accept(b, sig, ids1(5));
        assertTrue(r.reentryReverted());
        assertEq(bytes4(r.reentryError()), bytes4(keccak256("ReentrancyGuardReentrantCall()")));
        assertEq(bids.filled(bids.hashBid(b)), 1);
        assertEq(wbnb.balanceOf(bob), 1 ether);
    }

    // ------------------------------------------------------------ fuzz

    /// @dev Any price/quantity/split settles exactly; filled never exceeds quantity; the contract holds nothing.
    function testFuzz_collectionBid_settles(uint96 price, uint8 qty, uint8 firstTake) public {
        price = uint96(bound(price, 1, 2 ether));
        qty = uint8(bound(qty, 1, 20));
        firstTake = uint8(bound(firstTake, 1, qty));
        Bid memory b = collectionBid(alice, qty, price);
        bytes memory sig = sign(b);
        uint256[] memory first = new uint256[](firstTake);
        for (uint256 i; i < firstTake; i++) first[i] = i + 1;
        approveIds(bob, first);
        uint256 a0 = wbnb.balanceOf(alice);
        accept(bob, b, sig, first);
        assertEq(wbnb.balanceOf(bob), uint256(price) * firstTake);
        assertEq(a0 - wbnb.balanceOf(alice), uint256(price) * firstTake);
        assertEq(bids.remaining(b), qty - firstTake);
        if (qty > firstTake) {
            uint256[] memory rest = new uint256[](qty - firstTake);
            for (uint256 i; i < rest.length; i++) rest[i] = 101 + i;
            approveIds(carol, rest);
            accept(carol, b, sig, rest);
        }
        assertEq(bids.remaining(b), 0);
        assertEq(A.balanceOf(alice), qty);
        assertEq(wbnb.balanceOf(address(bids)), 0);
    }

    /// @dev Random funding and approval states: accept succeeds iff check() said Ok.
    function testFuzz_checkMatchesAccept(uint96 bal, uint96 allow, bool approved, uint8 tok) public {
        uint256 id = bound(tok, 1, 25); // 21..25 don't exist
        Bid memory b = collectionBid(alice, 1, 1 ether);
        bytes memory sig = sign(b);
        vm.startPrank(alice);
        wbnb.withdraw(wbnb.balanceOf(alice));
        wbnb.deposit{value: bound(bal, 0, 2 ether)}();
        wbnb.approve(address(bids), bound(allow, 0, 2 ether));
        vm.stopPrank();
        if (approved && id <= 20) approveIds(bob, ids1(id));
        SoukBids.Reason r = bids.check(b, sig, bob, ids1(id));
        vm.prank(bob);
        if (r != OK) vm.expectRevert(abi.encodeWithSelector(SoukBids.CannotAccept.selector, r));
        bids.accept(b, sig, ids1(id));
        if (r == OK) assertEq(A.ownerOf(id), alice);
    }
}
