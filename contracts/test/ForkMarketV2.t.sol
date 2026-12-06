// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Create2Kit} from "../script/Create2Kit.s.sol";
import {SoukMarketV2, Order} from "../src/SoukMarketV2.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";
import {MockERC721} from "./mocks/MockERC721.sol";

/// @notice On a BSC mainnet fork: SoukMarketV2 deployed exactly as the Agentic Wallet will deploy it,
///         through the deterministic deployer, then driven through list, buy, cancel and reprice against
///         the live Agent ID registry.
///
///         The buyer is a real mainnet Agent ID holder, checked by the real registry. The seller is a
///         key this test controls, because signing an order needs the private key and a real holder's
///         is not available; only the seller's two registry answers are mocked, everything else
///         (including the buyer's check) hits the live contract.
///   forge test --match-path test/ForkMarketV2.t.sol --fork-url https://bsc-rpc.publicnode.com
contract ForkMarketV2Test is Test {
    bytes32 constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 constant ORDER_TYPEHASH = keccak256(
        "Order(address seller,address collection,uint256 tokenId,uint256 price,bytes32 reservedFor,uint64 signedAt,uint64 expiry,uint256 nonce)"
    );
    /// @dev A real Agent ID holder on the live registry (found with ownerOfHandle); not a Souk builder wallet.
    address constant REAL_HOLDER = 0xC96eACB13BC3CEf272FF6352cE1E6Dce37d3c607;

    Create2Kit kit;
    SoukMarketV2 market;
    MockERC721 nft;
    address seller;
    uint256 sellerKey;

    function setUp() public {
        if (block.chainid != 56) return;
        kit = new Create2Kit();
        (seller, sellerKey) = makeAddrAndKey("fork-seller");
        IAgentIdRegistry reg = IAgentIdRegistry(kit.REGISTRY());
        vm.mockCall(address(reg), abi.encodeCall(reg.balanceOf, (seller)), abi.encode(uint256(1)));
        vm.mockCall(address(reg), abi.encodeCall(reg.handleOf, (seller)), abi.encode("forkseller"));
        vm.deal(REAL_HOLDER, 10 ether);
        nft = new MockERC721();
        nft.mint(seller, 1);
    }

    /// @dev Once SoukMarketV2 is live (it has been since block 137519829) the tests run against the
    ///      deployed contract itself, which is a stronger check than a fresh deploy. Before that, they
    ///      deploy it exactly as the wallet would. Returns 0 gas when it was already deployed.
    function _deploy() internal returns (uint256 gasUsed) {
        bytes memory init = kit.marketV2Init();
        address predicted = kit.predictWith(kit.SALT_MARKET_V2(), init);
        if (predicted.code.length > 0) {
            market = SoukMarketV2(predicted);
            return 0;
        }
        address wallet = makeAddr("agentic-wallet");
        vm.deal(wallet, 1 ether);
        vm.prank(wallet, wallet);
        uint256 g = gasleft();
        (bool ok,) = kit.PROXY().call(abi.encodePacked(kit.SALT_MARKET_V2(), init));
        gasUsed = g - gasleft();
        assertTrue(ok, "deterministic deployer refused the call");
        assertGt(predicted.code.length, 0, "nothing deployed at the predicted address");
        market = SoukMarketV2(predicted);
    }

    function _order(uint256 price, uint256 nonce) internal view returns (Order memory o) {
        o = Order({
            seller: seller,
            collection: address(nft),
            tokenId: 1,
            price: price,
            reservedFor: bytes32(0),
            signedAt: uint64(block.timestamp),
            expiry: uint64(block.timestamp + 7 days),
            nonce: nonce
        });
    }

    function _sign(Order memory o) internal view returns (bytes memory) {
        bytes32 domain =
            keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("Souk"), keccak256("2"), block.chainid, address(market)));
        bytes32 structHash = keccak256(
            abi.encode(
                ORDER_TYPEHASH, o.seller, o.collection, o.tokenId, o.price, o.reservedFor, o.signedAt, o.expiry, o.nonce
            )
        );
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(sellerKey, keccak256(abi.encodePacked("\x19\x01", domain, structHash)));
        return abi.encodePacked(r, s, v);
    }

    function test_fork_deployedThroughTheDeterministicDeployerWithTheRealRegistry() public {
        if (block.chainid != 56) {
            vm.skip(true);
            return;
        }
        uint256 gasUsed = _deploy();
        if (gasUsed == 0) {
            emit log("already deployed on mainnet: checking the live contract");
            assertEq(address(market), 0xb410bd24dffeBe674a4a375Ccf2B74EECed7bbC9, "not at the recorded address");
        } else {
            emit log_named_uint("SoukMarketV2 deploy gas", gasUsed);
            assertLt(gasUsed, 14_000_000, "over the Agentic Wallet's gas cap");
        }
        assertEq(address(market.registry()), kit.REGISTRY());
        assertEq(market.MAX_ORDER_DURATION(), 30 days);
    }

    /// @dev The whole seller journey on mainnet state: list, reprice, a real holder buys, the old price
    ///      is dead, and the token went wallet to wallet without ever touching the market.
    function test_fork_listRepriceAndBuyAgainstTheLiveRegistry() public {
        if (block.chainid != 56) {
            vm.skip(true);
            return;
        }
        _deploy();
        uint256 t = block.timestamp * 1000;

        // List at 1 BNB: one-token approval, then a signature.
        vm.prank(seller);
        nft.approve(address(market), 1);
        Order memory cheap = _order(1 ether, t);
        bytes memory cheapSig = _sign(cheap);
        assertEq(nft.ownerOf(1), seller, "a listed token stays in the seller's wallet");

        // Reprice to 2 BNB the way the plan API does it: cancel up to now, sign above the watermark.
        vm.prank(seller);
        market.cancelOrdersUpTo(address(nft), 1, t);
        Order memory dear = _order(2 ether, t + 1);
        bytes memory dearSig = _sign(dear);

        // The old price is dead for everyone, including a real holder.
        vm.prank(REAL_HOLDER);
        vm.expectRevert(SoukMarketV2.NonceUsed.selector);
        market.fillOrder{value: 1 ether}(cheap, cheapSig);

        // A real mainnet Agent ID holder, checked by the live registry, buys at the new price.
        uint256 before = seller.balance;
        // relative counts: the live contract already holds real sales
        uint256 salesBefore = market.saleCount();
        uint256 tradesBefore = market.trades(REAL_HOLDER);
        vm.prank(REAL_HOLDER);
        market.fillOrder{value: 2 ether}(dear, dearSig);

        assertEq(nft.ownerOf(1), REAL_HOLDER);
        assertEq(seller.balance, before + 2 ether);
        assertEq(address(market).balance, 0, "the market keeps no BNB");
        assertEq(market.saleCount(), salesBefore + 1);
        assertEq(market.trades(REAL_HOLDER), tradesBefore + 1);
    }

    /// @dev Someone with no Agent ID on the live registry cannot buy, however good the order.
    function test_fork_aWalletWithoutAnAgentIdCannotBuy() public {
        if (block.chainid != 56) {
            vm.skip(true);
            return;
        }
        _deploy();
        address stranger = makeAddr("no-agent-id");
        vm.deal(stranger, 10 ether);
        assertEq(IAgentIdRegistry(kit.REGISTRY()).balanceOf(stranger), 0, "stranger unexpectedly holds an Agent ID");

        vm.prank(seller);
        nft.approve(address(market), 1);
        Order memory o = _order(1 ether, block.timestamp * 1000);
        bytes memory sig = _sign(o);

        vm.prank(stranger);
        vm.expectRevert();
        market.fillOrder{value: 1 ether}(o, sig);
        assertEq(nft.ownerOf(1), seller);
    }
}
