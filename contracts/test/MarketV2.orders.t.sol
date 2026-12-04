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
        "Order(address seller,address collection,uint256 tokenId,uint256 price,bytes32 reservedFor,uint64 expiry,uint256 nonce)"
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
        for (uint256 id = 1; id <= 5; id++) nft.mint(alice, id);
        nft.mint(nobody, 9);
    }

    function order(uint256 tokenId, uint256 price) internal view returns (Order memory o) {
        o.seller = alice;
        o.collection = address(nft);
        o.tokenId = tokenId;
        o.price = price;
        o.reservedFor = bytes32(0);
        o.expiry = uint64(block.timestamp + 1 days);
        o.nonce = 1;
    }

    function digest(Order memory o) internal view returns (bytes32) {
        bytes32 domain = keccak256(
            abi.encode(
                DOMAIN_TYPEHASH, keccak256("Souk"), keccak256("2"), block.chainid, address(market)
            )
        );
        bytes32 structHash = keccak256(
            abi.encode(
                ORDER_TYPEHASH, o.seller, o.collection, o.tokenId, o.price, o.reservedFor, o.expiry, o.nonce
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
        market.cancelOrder(o.nonce);

        vm.prank(bob);
        vm.expectRevert(SoukMarketV2.NonceUsed.selector);
        market.fillOrder{value: 1 ether}(o, sig);
    }

    /// @dev One seller cancelling must not touch another seller's identically numbered order.
    function test_cancelIsScopedToTheCallersOwnNonces() public {
        reg.set(nobody, "nobodyhandle");
        vm.prank(nobody);
        market.cancelOrder(1);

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

        (address carol, ) = makeAddrAndKey("carol");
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
}
