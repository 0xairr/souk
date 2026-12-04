// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SoukMarketV2, Order} from "../src/SoukMarketV2.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";
import {MockAgentIdRegistry} from "./mocks/MockAgentIdRegistry.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";
import {MockERC721} from "./mocks/MockERC721.sol";

/// @notice Signed listing orders: the NFT stays in the seller's wallet, approved one token at a time.
///         The digest is rebuilt here from the literal EIP-712 strings rather than asked of the
///         contract, so a wrong type hash in the contract fails these tests instead of hiding.
contract MarketV2OrdersTest is Test {
    bytes32 constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 constant ORDER_TYPEHASH = keccak256(
        "Order(address seller,address collection,uint256 tokenId,uint256 price,bytes32 reservedFor,uint64 signedAt,uint64 expiry,uint256 nonce)"
    );

    MockAgentIdRegistry reg;
    SoukMarketV2 market;
    MockERC721 nft;

    address alice;
    uint256 aliceKey;
    address bob;
    uint256 bobKey;
    address nobody;
    uint256 nobodyKey;

    function setUp() public {
        (alice, aliceKey) = makeAddrAndKey("alice");
        (bob, bobKey) = makeAddrAndKey("bob");
        (nobody, nobodyKey) = makeAddrAndKey("nobody");

        reg = new MockAgentIdRegistry();
        market = new SoukMarketV2(IAgentIdRegistry(address(reg)));
        nft = new MockERC721();
        reg.set(alice, "alice");
        reg.set(bob, "bob");
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        vm.deal(nobody, 100 ether);
        for (uint256 id = 1; id <= 5; id++) {
            nft.mint(alice, id);
        }
        nft.mint(nobody, 9);
    }

    function order(uint256 tokenId, uint256 price) internal view returns (Order memory o) {
        o.seller = alice;
        o.collection = address(nft);
        o.tokenId = tokenId;
        o.price = price;
        o.reservedFor = bytes32(0);
        o.signedAt = uint64(block.timestamp);
        o.expiry = uint64(block.timestamp + 1 days);
        o.nonce = 1;
    }

    function digest(Order memory o) internal view returns (bytes32) {
        bytes32 domain =
            keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("Souk"), keccak256("2"), block.chainid, address(market)));
        bytes32 structHash = keccak256(
            abi.encode(
                ORDER_TYPEHASH, o.seller, o.collection, o.tokenId, o.price, o.reservedFor, o.signedAt, o.expiry, o.nonce
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domain, structHash));
    }

    function sign(uint256 key, Order memory o) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, digest(o));
        return abi.encodePacked(r, s, v);
    }

    /// @dev The whole point of the design: seller keeps custody until the moment of sale.
    function test_fillTransfersFromSellerWalletAndPaysThem() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);

        assertEq(nft.ownerOf(1), alice, "seller should still hold it while listed");

        uint256 before = alice.balance;
        vm.prank(bob);
        market.fillOrder{value: 1 ether}(o, sig);

        assertEq(nft.ownerOf(1), bob);
        assertEq(alice.balance, before + 1 ether);
    }

    /// @dev Without this an order is a bearer cheque: the buyer could resell it back and replay.
    function test_sameOrderCannotFillTwice() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);
        vm.prank(bob);
        market.fillOrder{value: 1 ether}(o, sig);

        // Bob hands it back and re-approves; the signed order must still be spent.
        vm.prank(bob);
        nft.transferFrom(bob, alice, 1);
        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.NonceUsed.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    function test_expiredOrderIsRefused() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.warp(o.expiry);
        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.Expired.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    /// @dev Cancelling is the seller's only on-chain cost in this design, so it must actually work.
    function test_sellerCanCancelBeforeAnyoneFills() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);
        vm.prank(alice);
        market.cancelOrdersUpTo(o.collection, o.tokenId, o.nonce);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.NonceUsed.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    /// @dev One seller cancelling must not touch another seller's identically numbered order.
    function test_cancelIsScopedToTheCallersOwnNonces() public {
        reg.set(nobody, "nobodyhandle");
        vm.prank(nobody);
        market.cancelOrdersUpTo(address(nft), 1, 1);

        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);
        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(bob);
        market.fillOrder{value: 1 ether}(o, sig);
        assertEq(nft.ownerOf(1), bob);
    }

    function test_signatureFromSomeoneElseIsRefused() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(bobKey, o); // bob signs an order that claims alice is the seller

        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.BadSignature.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    /// @dev Every field is in the struct hash, so editing one after signing must break the signature.
    function test_priceCannotBeEditedAfterSigning() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);

        o.price = 0.01 ether;
        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.BadSignature.selector);
        market.fillOrder{value: 0.01 ether}(o, sig);
    }

    // ------------------------------------------------------------ who may trade

    /// @dev Agent ID is the product, not a bolt-on: a wallet without one cannot buy.
    function test_buyerWithoutAnAgentIdIsRefused() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    /// @dev A seller who signed while holding an Agent ID and then lost it cannot keep selling.
    function test_sellerWithoutAnAgentIdIsRefused() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);
        reg.set(alice, "");

        vm.prank(bob);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    function test_reservedOrderOnlyFillsForTheNamedBuyer() public {
        Order memory o = order(1, 1 ether);
        o.reservedFor = keccak256(bytes("carol"));
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.NotReservedForYou.selector);
        market.fillOrder{value: 1 ether}(o, sig);

        (address carol,) = makeAddrAndKey("carol");
        reg.set(carol, "carol");
        vm.deal(carol, 10 ether);
        vm.prank(carol);
        market.fillOrder{value: 1 ether}(o, sig);
        assertEq(nft.ownerOf(1), carol);
    }

    function test_sellerCannotFillTheirOwnOrder() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(alice);
        vm.expectRevert(SoukMarketV2.OwnListing.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    function test_zeroPriceOrderIsRefused() public {
        Order memory o = order(1, 0);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.ZeroPrice.selector);
        market.fillOrder{value: 0}(o, sig);
    }

    function test_wrongPaymentIsRefused() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.WrongPayment.selector);
        market.fillOrder{value: 0.9 ether}(o, sig);
    }

    // ------------------------------------------- relisting must void the old price

    /// @dev The hole an automated review caught: signing a new order does not invalidate the old one.
    ///      Alice lists at 1 BNB, thinks better of it and relists at 5. The 1 BNB order is still
    ///      signed, still approved and still inside its 30 days, so a buyer takes the cheap one.
    ///      One cancel must void every order older than it, not just one nonce.
    function test_oneCancelVoidsEveryOlderOrderForThatToken() public {
        Order memory cheap = order(1, 1 ether);
        cheap.nonce = 100;
        bytes memory cheapSig = sign(aliceKey, cheap);

        Order memory dear = order(1, 5 ether);
        dear.nonce = 200;

        vm.prank(alice);
        nft.approve(address(market), 1);

        // Alice relists higher and cancels everything up to the new order.
        vm.prank(alice);
        market.cancelOrdersUpTo(address(nft), 1, dear.nonce);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.NonceUsed.selector);
        market.fillOrder{value: 1 ether}(cheap, cheapSig);
    }

    /// @dev Filling the newer order must also retire the older one, with no extra transaction.
    function test_fillingANewerOrderRetiresOlderOnesForThatToken() public {
        Order memory cheap = order(1, 1 ether);
        cheap.nonce = 100;
        bytes memory cheapSig = sign(aliceKey, cheap);

        Order memory dear = order(1, 5 ether);
        dear.nonce = 200;
        bytes memory dearSig = sign(aliceKey, dear);

        vm.prank(alice);
        nft.approve(address(market), 1);
        vm.prank(bob);
        market.fillOrder{value: 5 ether}(dear, dearSig);

        vm.prank(bob);
        nft.transferFrom(bob, alice, 1);
        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.NonceUsed.selector);
        market.fillOrder{value: 1 ether}(cheap, cheapSig);
    }

    /// @dev A cancel that went backwards would un-void orders the seller had already killed.
    function test_cancelCannotGoBackwards() public {
        vm.prank(alice);
        market.cancelOrdersUpTo(address(nft), 1, 500);
        vm.prank(alice);
        vm.expectRevert(SoukMarketV2.NonceUsed.selector);
        market.cancelOrdersUpTo(address(nft), 1, 400);
        assertEq(market.spentUpTo(alice, address(nft), 1), 500);
    }

    /// @dev Cancelling one token must leave the seller's other listings alone.
    function test_cancelOnlyTouchesTheTokenNamed() public {
        Order memory other = order(2, 1 ether);
        other.nonce = 100;
        bytes memory sig = sign(aliceKey, other);

        vm.prank(alice);
        market.cancelOrdersUpTo(address(nft), 1, 999);
        vm.prank(alice);
        nft.approve(address(market), 2);

        vm.prank(bob);
        market.fillOrder{value: 1 ether}(other, sig);
        assertEq(nft.ownerOf(2), bob);
    }

    // ------------------------------------------------- nonces are milliseconds

    /// @dev An independent audit proved this: `cancelOrdersUpTo(c, id, type(uint256).max)` is the
    ///      obvious way to express "cancel everything for this token", and an agent told that would
    ///      reach for it. It used to set the watermark to 2^256-1, after which no order could ever
    ///      fill for that token again and the cancel itself reverted forever. Self-inflicted, but
    ///      permanent and irrecoverable, so the protocol now refuses a nonce no real order can have.
    function test_cancellingToAnImpossibleNonceIsRefused() public {
        vm.prank(alice);
        vm.expectRevert(SoukMarketV2.BadNonce.selector);
        market.cancelOrdersUpTo(address(nft), 1, type(uint256).max);

        // The token is untouched: an ordinary listing still works afterwards.
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);
        vm.prank(alice);
        nft.approve(address(market), 1);
        vm.prank(bob);
        market.fillOrder{value: 1 ether}(o, sig);
        assertEq(nft.ownerOf(1), bob);
    }

    /// @dev Same reasoning on the signing side: a max-nonce order would brick the token on fill.
    function test_orderWithAnImpossibleNonceIsRefused() public {
        Order memory o = order(1, 1 ether);
        o.nonce = type(uint256).max;
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);
        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.BadNonce.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    /// @dev Nonce 0 can never fill (the watermark starts at 0 and the test is `<=`). The contract
    ///      should say so distinctly rather than share the cancelled-order error.
    function test_nonceZeroIsRefusedWithItsOwnReason() public {
        Order memory o = order(1, 1 ether);
        o.nonce = 0;
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);
        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.BadNonce.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    /// @dev A nonce a day ahead of the clock is still plausible (clock skew); far beyond is not.
    function test_aNonceJustAheadOfTheClockStillWorks() public {
        Order memory o = order(1, 1 ether);
        o.nonce = (block.timestamp + 1 hours) * 1000;
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);
        vm.prank(bob);
        market.fillOrder{value: 1 ether}(o, sig);
        assertEq(market.spentUpTo(alice, address(nft), 1), o.nonce);
    }

    // --------------------------------------------- how long an order may stay alive

    /// @dev The 2022 OpenSea losses: an order signed long ago, forgotten, still fillable at the old
    ///      price once the token appreciated. An order must not be able to outlive the seller's memory.
    function test_orderLiveForLongerThanThirtyDaysIsRefused() public {
        Order memory o = order(1, 1 ether);
        o.expiry = uint64(block.timestamp + 31 days);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.BadExpiry.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    function test_orderExpiringBeforeItWasSignedIsRefused() public {
        Order memory o = order(1, 1 ether);
        o.signedAt = uint64(block.timestamp);
        o.expiry = o.signedAt;
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.BadExpiry.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    function test_orderDatedInTheFutureIsNotYetFillable() public {
        Order memory o = order(1, 1 ether);
        o.signedAt = uint64(block.timestamp + 1 hours);
        o.expiry = uint64(block.timestamp + 2 hours);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.NotStarted.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    /// @dev Exactly 30 days must still work, or the bound is off by one.
    function test_orderLiveForExactlyThirtyDaysIsAllowed() public {
        Order memory o = order(1, 1 ether);
        o.expiry = uint64(block.timestamp + 30 days);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);
        vm.prank(bob);
        market.fillOrder{value: 1 ether}(o, sig);
        assertEq(nft.ownerOf(1), bob);
    }

    // ------------------------------------------------- the collection is untrusted

    /// @dev Anyone can list any address as a collection, so a seller can point an order at a contract
    ///      they wrote. This one reports ownership and approval honestly and then simply does not
    ///      transfer. Without a delivery check the buyer pays and receives nothing.
    function test_collectionThatDoesNotDeliverCannotTakeTheBuyersMoney() public {
        LyingERC721 fake = new LyingERC721();
        fake.mint(alice, 1);
        vm.prank(alice);
        fake.approve(address(market), 1);

        Order memory o = order(1, 1 ether);
        o.collection = address(fake);
        bytes memory sig = sign(aliceKey, o);

        uint256 sellerBefore = alice.balance;
        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.NotDelivered.selector);
        market.fillOrder{value: 1 ether}(o, sig);

        assertEq(alice.balance, sellerBefore, "the fake seller must not get paid");
    }

    /// @dev A seller can sign two orders for one token, or just move it. The second fill must say why.
    function test_orderOnATokenTheSellerNoLongerOwnsFailsClearly() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);
        vm.prank(alice);
        nft.transferFrom(alice, bob, 1);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.NotOwner.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    function test_orderWithTheApprovalRevokedFailsClearly() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);
        vm.prank(alice);
        nft.approve(address(0), 1);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.NotApproved.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    /// @dev /stats and the honesty rule need real sale records, same shape as the escrow market's.
    function test_saleIsRecordedAndCountedForBothSides() public {
        Order memory o = order(1, 1 ether);
        bytes memory sig = sign(aliceKey, o);

        vm.prank(alice);
        nft.approve(address(market), 1);
        vm.prank(bob);
        market.fillOrder{value: 1 ether}(o, sig);

        assertEq(market.saleCount(), 1);
        (SoukMarketV2.Sale[] memory page,) = market.sales(0, 1);
        assertEq(page[0].collection, address(nft));
        assertEq(page[0].tokenId, 1);
        assertEq(page[0].seller, alice);
        assertEq(page[0].buyer, bob);
        assertEq(page[0].price, 1 ether);
        assertEq(market.trades(alice), 1);
        assertEq(market.trades(bob), 1);
    }
}

/// @notice Reports ownership and approval truthfully, but its `transferFrom` is a no-op.
contract LyingERC721 {
    mapping(uint256 => address) private _owner;
    mapping(uint256 => address) private _approved;

    function mint(address to, uint256 id) external {
        _owner[id] = to;
    }

    function ownerOf(uint256 id) external view returns (address) {
        return _owner[id];
    }

    function approve(address to, uint256 id) external {
        _approved[id] = to;
    }

    function getApproved(uint256 id) external view returns (address) {
        return _approved[id];
    }

    function isApprovedForAll(address, address) external pure returns (bool) {
        return false;
    }

    function transferFrom(address, address, uint256) external {}
}
