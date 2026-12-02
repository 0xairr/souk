// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";
import {MockAgentIdRegistry} from "./mocks/MockAgentIdRegistry.sol";
import {MockERC721} from "./mocks/MockERC721.sol";

/// @notice Drives random market activity among three Agent ID holders over tokens 1..20.
///         Every action checks its own preconditions and returns early instead of reverting.
contract MarketHandler is Test {
    SoukMarket immutable market;
    MockERC721 immutable nft;
    address[3] actors;
    string[3] names = ["alice", "bob", "carol"];

    constructor(SoukMarket m, MockERC721 n, address[3] memory a) {
        market = m;
        nft = n;
        actors = a;
    }

    function list(uint256 idSeed, uint256 price, uint256 reserveSeed) external {
        uint256 id = _id(idSeed);
        address owner = nft.ownerOf(id);
        if (owner == address(market)) return;
        price = bound(price, 1, 10 ether);
        bytes32 reservedFor = reserveSeed % 4 == 3 ? bytes32(0) : keccak256(bytes(names[reserveSeed % 4]));
        if (reserveSeed % 2 == 0) reservedFor = 0; // half of listings are public
        vm.prank(owner, owner);
        nft.safeTransferFrom(owner, address(market), id, abi.encode(uint8(1), price, reservedFor));
    }

    function cancel(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        SoukMarket.Listing memory l = market.getListing(address(nft), id);
        if (l.seller == address(0)) return;
        vm.prank(l.seller);
        market.cancel(address(nft), id);
    }

    function buy(uint256 actorSeed, uint256 idSeed) external {
        uint256 id = _id(idSeed);
        SoukMarket.Listing memory l = market.getListing(address(nft), id);
        uint256 a = actorSeed % 3;
        address buyer = actors[a];
        if (l.seller == address(0) || buyer == l.seller) return;
        if (l.reservedFor != 0 && keccak256(bytes(names[a])) != l.reservedFor) return;
        vm.deal(buyer, buyer.balance + l.price);
        vm.prank(buyer);
        market.buy{value: l.price}(address(nft), id);
    }

    function makeOffer(uint256 actorSeed, uint256 idSeed, uint256 amount, uint256 duration) external {
        address maker = actors[actorSeed % 3];
        amount = bound(amount, 1, 5 ether);
        duration = bound(duration, 1, 30 days);
        vm.deal(maker, maker.balance + amount);
        vm.prank(maker);
        market.makeOffer{value: amount}(address(nft), _id(idSeed), uint64(block.timestamp + duration));
    }

    function makeCollectionOffer(uint256 actorSeed, uint256 amount, uint256 duration) external {
        address maker = actors[actorSeed % 3];
        amount = bound(amount, 1, 5 ether);
        duration = bound(duration, 1, 30 days);
        vm.deal(maker, maker.balance + amount);
        vm.prank(maker);
        market.makeCollectionOffer{value: amount}(address(nft), uint64(block.timestamp + duration));
    }

    function cancelOffer(uint256 offerSeed, uint256 actorSeed, uint256 warpBy) external {
        uint256 n = market.offerCount();
        if (n == 0) return;
        uint256 offerId = offerSeed % n;
        SoukMarket.Offer memory o = market.getOffer(offerId);
        if (!o.open) return;
        vm.warp(block.timestamp + bound(warpBy, 0, 31 days));
        address caller = actors[actorSeed % 3];
        if (caller != o.maker && block.timestamp < o.expiry) return;
        vm.prank(caller);
        market.cancelOffer(offerId);
    }

    function acceptViaHook(uint256 offerSeed, uint256 idSeed) external {
        uint256 n = market.offerCount();
        if (n == 0) return;
        uint256 offerId = offerSeed % n;
        SoukMarket.Offer memory o = market.getOffer(offerId);
        if (!o.open || block.timestamp >= o.expiry) return;
        uint256 id = o.anyToken ? _id(idSeed) : o.tokenId;
        address owner = nft.ownerOf(id);
        if (owner == address(market) || owner == o.maker) return;
        vm.prank(owner, owner);
        nft.safeTransferFrom(owner, address(market), id, abi.encode(uint8(2), offerId));
    }

    function acceptListed(uint256 offerSeed, uint256 idSeed) external {
        uint256 n = market.offerCount();
        if (n == 0) return;
        uint256 offerId = offerSeed % n;
        SoukMarket.Offer memory o = market.getOffer(offerId);
        if (!o.open || block.timestamp >= o.expiry) return;
        uint256 id = o.anyToken ? _id(idSeed) : o.tokenId;
        SoukMarket.Listing memory l = market.getListing(address(nft), id);
        if (l.seller == address(0) || l.seller == o.maker) return;
        vm.prank(l.seller);
        market.acceptOffer(offerId, id);
    }

    /// @dev Give a token in a wallet to another actor's .ai name.
    function gift(uint256 idSeed, uint256 toSeed) external {
        uint256 id = _id(idSeed);
        address owner = nft.ownerOf(id);
        if (owner == address(market)) return;
        uint256 t = toSeed % 3;
        if (actors[t] == owner) t = (t + 1) % 3;
        vm.prank(owner, owner);
        nft.safeTransferFrom(owner, address(market), id, abi.encode(uint8(3), names[t]));
    }

    /// @dev A collection admin pulls an escrowed token out behind the market's back, leaving a ghost listing.
    function adminMoveOut(uint256 idSeed, uint256 toSeed) external {
        uint256 id = _id(idSeed);
        if (nft.ownerOf(id) != address(market)) return;
        nft.adminMove(address(market), actors[toSeed % 3], id);
        ghosts++;
    }

    uint256 public ghosts;

    function _id(uint256 seed) private pure returns (uint256) {
        return (seed % 20) + 1;
    }
}

contract MarketInvariantTest is Test {
    MockAgentIdRegistry reg;
    SoukMarket market;
    MockERC721 nft;
    MarketHandler handler;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");

    function setUp() public {
        reg = new MockAgentIdRegistry();
        market = new SoukMarket(IAgentIdRegistry(address(reg)));
        nft = new MockERC721();
        reg.set(alice, "alice");
        reg.set(bob, "bob");
        reg.set(carol, "carol");
        address[3] memory actors = [alice, bob, carol];
        for (uint256 id = 1; id <= 20; id++) nft.mint(actors[id % 3], id);
        handler = new MarketHandler(market, nft, actors);
        targetContract(address(handler));
    }

    /// forge-config: default.invariant.runs = 64
    /// forge-config: default.invariant.depth = 64
    function invariant_escrowEqualsActiveListings() public view {
        uint256 escrowed;
        uint256 records;
        for (uint256 id = 1; id <= 20; id++) {
            bool held = nft.ownerOf(id) == address(market);
            bool listed = market.getListing(address(nft), id).seller != address(0);
            if (held) assertTrue(listed); // everything in escrow is listed
            if (held) escrowed++;
            if (listed) records++;
        }
        (SoukMarket.ListingView[] memory page, uint256 total) = market.activeListings(0, type(uint256).max);
        assertEq(total, records); // the active index matches the records, ghosts included
        for (uint256 i; i < page.length; i++) {
            assertTrue(page[i].seller != address(0));
            assertEq(market.getListing(page[i].collection, page[i].tokenId).seller, page[i].seller);
        }
        if (handler.ghosts() == 0) assertEq(escrowed, total); // without admin moves, no ghosts at all
    }

    /// forge-config: default.invariant.runs = 64
    /// forge-config: default.invariant.depth = 64
    function invariant_salesMatchTrades() public view {
        assertEq(market.trades(alice) + market.trades(bob) + market.trades(carol), 2 * market.saleCount());
    }

    /// forge-config: default.invariant.runs = 64
    /// forge-config: default.invariant.depth = 64
    function invariant_bnbFullyBacked() public view {
        (, SoukMarket.Offer[] memory open, uint256 n) = market.openOffers(0, type(uint256).max);
        uint256 sum;
        for (uint256 i; i < n; i++) sum += open[i].amount;
        sum += market.owed(alice) + market.owed(bob) + market.owed(carol);
        assertEq(address(market).balance, sum);
    }
}
