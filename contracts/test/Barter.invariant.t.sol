// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SoukBarter} from "../src/SoukBarter.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";
import {MockAgentIdRegistry} from "./mocks/MockAgentIdRegistry.sol";
import {MockERC721} from "./mocks/MockERC721.sol";
import {MockWBNB} from "./mocks/MockWBNB.sol";

/// @notice Random barter activity among four Agent ID holders over one collection of 40 tokens and WBNB top-ups,
///         including wallets that move NFTs, revoke approvals and unwrap/unapprove WBNB after creating offers.
///         Each action checks its own preconditions and returns instead of reverting.
contract BarterHandler is Test {
    SoukBarter immutable barter;
    MockERC721 immutable nft;
    MockWBNB immutable wbnb;
    address[4] public actors;
    bytes[] internal bodies; // abi-encoded offer bodies, index = offer id - 1
    uint256 public fills;
    uint256 public refusedFills; // check() said no and fill() reverted with exactly that reason
    uint256 public totalWbnb;

    constructor(SoukBarter b, MockERC721 n, MockWBNB w, address[4] memory a) {
        barter = b;
        nft = n;
        wbnb = w;
        actors = a;
    }

    function offerCount() external view returns (uint256) {
        return bodies.length;
    }

    function body(uint256 i) public view returns (SoukBarter.Offer memory) {
        return abi.decode(bodies[i], (SoukBarter.Offer));
    }

    function _actor(uint256 s) internal view returns (address) {
        return actors[s % 4];
    }

    function _owned(address who, uint256 seed, uint256 skip) internal view returns (uint256) {
        for (uint256 k; k < 40; k++) {
            uint256 id = (((seed % 40) + k) % 40) + 1;
            if (id != skip && nft.ownerOf(id) == who) return id;
        }
        return 0;
    }

    function create(uint256 makerSeed, uint256 tokenSeed, uint256 wantSeed, uint96 giveValue, uint96 wantValue, bool wildcard)
        external
    {
        address maker = _actor(makerSeed);
        uint256 give = _owned(maker, tokenSeed, 0);
        if (give == 0) return;
        SoukBarter.Offer memory o;
        o.maker = maker;
        o.expiry = uint64(block.timestamp + 1 days + (tokenSeed % 30 days));
        o.nonce = barter.nonceOf(maker);
        o.giveValue = bound(giveValue, 0, 3 ether);
        o.wantValue = bound(wantValue, 0, 3 ether);
        o.give = new SoukBarter.Asset[](1);
        o.give[0] = SoukBarter.Asset(address(nft), give, false);
        o.want = new SoukBarter.Asset[](1);
        if (wildcard) {
            o.want[0] = SoukBarter.Asset(address(nft), 0, true);
        } else {
            uint256 w = ((wantSeed) % 40) + 1;
            address wo = nft.ownerOf(w);
            if (wo == maker) return;
            o.want[0] = SoukBarter.Asset(address(nft), w, false);
        }
        vm.prank(maker);
        barter.create(o);
        bodies.push(abi.encode(o));
        vm.startPrank(maker);
        nft.approve(address(barter), give);
        wbnb.approve(address(barter), type(uint256).max);
        vm.stopPrank();
    }

    function fill(uint256 idSeed, uint256 fillerSeed, uint256 tokenSeed) external {
        if (bodies.length == 0) return;
        // Bias toward the newest offers, which are the ones most likely still open.
        uint256 id = bodies.length - (idSeed % (bodies.length < 3 ? bodies.length : 3));
        SoukBarter.Offer memory o = body(id - 1);
        address filler = o.want[0].isAny ? _actor(fillerSeed) : nft.ownerOf(o.want[0].tokenId);
        if (filler == o.maker) filler = _actor((fillerSeed % 4) + 1);
        uint256[] memory ids = new uint256[](1);
        ids[0] = o.want[0].isAny ? _owned(filler, tokenSeed, o.give[0].tokenId) : o.want[0].tokenId;
        if (ids[0] == 0 || nft.ownerOf(ids[0]) != filler) return;
        vm.prank(filler);
        nft.approve(address(barter), ids[0]);
        vm.prank(filler);
        wbnb.approve(address(barter), type(uint256).max);
        SoukBarter.Reason r = barter.check(id, o, filler, ids);
        if (r != SoukBarter.Reason.Ok) {
            vm.prank(filler);
            vm.expectRevert(abi.encodeWithSelector(SoukBarter.CannotFill.selector, r));
            barter.fill(id, o, ids);
            refusedFills++;
            return;
        }
        vm.prank(filler);
        barter.fill(id, o, ids);
        fills++;
    }

    function cancel(uint256 idSeed) external {
        if (bodies.length == 0) return;
        uint256 id = (idSeed % bodies.length) + 1;
        (,,, SoukBarter.Status s,) = barter.records(id);
        if (s != SoukBarter.Status.Open) return;
        vm.prank(body(id - 1).maker);
        barter.cancel(id);
    }

    function reclaim(uint256 idSeed) external {
        if (bodies.length == 0) return;
        uint256 id = (idSeed % bodies.length) + 1;
        (,, uint64 expiry, SoukBarter.Status s, uint64 nonce) = barter.records(id);
        if (s != SoukBarter.Status.Open) return;
        if (block.timestamp <= expiry && nonce == barter.nonceOf(body(id - 1).maker)) return;
        barter.reclaim(id);
    }

    function revokeAll(uint256 actorSeed) external {
        vm.prank(_actor(actorSeed));
        barter.revokeAll();
    }

    /// @dev An actor changes their mind after making offers: unwraps WBNB, drops the allowance, or clears an approval.
    function disrupt(uint256 actorSeed, uint8 kind, uint256 tokenSeed, uint96 amount) external {
        address a = _actor(actorSeed);
        vm.startPrank(a);
        if (kind % 3 == 0) {
            uint256 w = bound(amount, 0, wbnb.balanceOf(a));
            wbnb.withdraw(w);
            wbnb.deposit{value: w / 2}(); // rewrap half: balances drift up and down
        } else if (kind % 3 == 1) {
            wbnb.approve(address(barter), bound(amount, 0, 4 ether));
        } else {
            uint256 id = _owned(a, tokenSeed, 0);
            if (id != 0) nft.approve(address(0), id);
        }
        vm.stopPrank();
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 10 days));
    }
}

contract BarterInvariantTest is Test {
    SoukBarter barter;
    MockERC721 nft;
    BarterHandler handler;
    MockWBNB wbnb;
    address[4] actors;

    function setUp() public {
        MockAgentIdRegistry reg = new MockAgentIdRegistry();
        wbnb = new MockWBNB();
        barter = new SoukBarter(IAgentIdRegistry(address(reg)), address(wbnb));
        nft = new MockERC721();
        actors = [makeAddr("alice"), makeAddr("bob"), makeAddr("carol"), makeAddr("dan")];
        string[4] memory names = ["alice", "bob", "carol", "dan"];
        for (uint256 i; i < 4; i++) {
            reg.set(actors[i], names[i]);
            vm.deal(actors[i], 20 ether);
            vm.prank(actors[i]);
            wbnb.deposit{value: 10 ether}();
        }
        for (uint256 i = 1; i <= 40; i++) nft.mint(actors[i % 4], i);
        handler = new BarterHandler(barter, nft, wbnb, actors);
        targetContract(address(handler));
    }

    /// @dev The contract holds nothing: no BNB, no WBNB.
    function invariant_holdsNoValue() public view {
        assertEq(address(barter).balance, 0);
        assertEq(wbnb.balanceOf(address(barter)), 0);
    }

    /// @dev WBNB is conserved among the actors plus whatever they unwrapped (never lost to the contract).
    function invariant_wbnbConserved() public view {
        uint256 total;
        for (uint256 i; i < 4; i++) total += wbnb.balanceOf(actors[i]);
        assertEq(total, address(wbnb).balance);
    }

    /// @dev Non-custodial: the contract never owns an NFT.
    function invariant_neverHoldsNfts() public view {
        assertEq(nft.balanceOf(address(barter)), 0);
    }

    /// @dev Every NFT is still owned by one of the actors (nothing lost or burned).
    function invariant_tokensConserved() public view {
        uint256 total;
        for (uint256 i; i < 4; i++) total += nft.balanceOf(actors[i]);
        assertEq(total, 40);
    }

    /// @dev The book can be rebuilt from state alone: every stored body hashes to its record, and the stored
    ///      settlement agrees with the record's status. (test_handlerFillPathWorks proves the fill path runs; a
    ///      random sequence may legitimately create nothing.)
    function invariant_stateRebuildsBook() public view {
        for (uint256 id = 1; id <= barter.offerCount(); id++) {
            (SoukBarter.Record memory r, SoukBarter.Offer memory o, uint64 created, SoukBarter.Settlement memory st, uint256[] memory fids) =
                barter.offerAt(id);
            assertEq(keccak256(abi.encode(o)), r.hash);
            assertEq(o.maker, r.maker);
            assertGt(created, 0);
            if (r.status == SoukBarter.Status.Filled) {
                assertTrue(st.filler != address(0));
                assertEq(fids.length, o.want.length);
            } else {
                assertEq(st.filler, address(0));
                assertEq(fids.length, 0);
            }
            assertEq(st.at == 0, r.status == SoukBarter.Status.Open);
        }
    }

    /// @dev The handler's fill path really fills (so the invariants above are exercised by actual swaps).
    function test_handlerFillPathWorks() public {
        handler.create(1, 5, 7, 1 ether, 0.5 ether, true);
        handler.fill(0, 2, 1);
        assertEq(handler.fills(), 1);
        invariant_holdsNoValue();
        invariant_wbnbConserved();
        // a disrupted offer is refused with the same reason check() gave, and nothing moves
        handler.create(2, 9, 7, 1 ether, 0, true);
        handler.disrupt(2, 1, 0, 0); // maker's WBNB allowance to 0
        handler.fill(0, 3, 1);
        assertEq(handler.refusedFills(), 1);
    }

    function invariant_offerCountMatchesHandler() public view {
        assertEq(barter.offerCount(), handler.offerCount());
    }
}
