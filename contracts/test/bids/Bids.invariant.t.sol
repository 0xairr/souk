// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SoukBids, Bid} from "../../src/SoukBids.sol";
import {IAgentIdRegistry} from "../../src/IAgentIdRegistry.sol";
import {MockAgentIdRegistry} from "../mocks/MockAgentIdRegistry.sol";
import {MockERC721} from "../mocks/MockERC721.sol";
import {MockWBNB} from "../mocks/MockWBNB.sol";

/// @notice Random signing, accepting, cancelling, unwrapping and approval changes among four Agent ID holders.
contract BidsHandler is Test {
    SoukBids immutable bids;
    MockERC721 immutable nft;
    MockWBNB immutable wbnb;
    address[4] public actors;
    uint256[4] keys;
    bytes[] internal bodies;
    bytes[] internal sigs;
    uint256 public accepted;
    uint256 public refused;

    constructor(SoukBids b, MockERC721 n, MockWBNB w, address[4] memory a, uint256[4] memory k) {
        bids = b;
        nft = n;
        wbnb = w;
        actors = a;
        keys = k;
    }

    function count() external view returns (uint256) {
        return bodies.length;
    }

    function body(uint256 i) public view returns (Bid memory) {
        return abi.decode(bodies[i], (Bid));
    }

    function signBid(uint256 who, uint256 tokenSeed, bool isCollection, uint8 qty, uint96 price) external {
        uint256 i = who % 4;
        Bid memory b;
        b.bidder = actors[i];
        b.collection = address(nft);
        b.isCollection = isCollection;
        b.tokenId = isCollection ? 0 : (tokenSeed % 40) + 1;
        b.quantity = isCollection ? bound(qty, 1, 5) : 1;
        b.price = bound(price, 1, 1 ether);
        b.expiry = uint64(block.timestamp + 1 + (tokenSeed % 20 days));
        b.salt = bodies.length;
        b.counter = bids.counterOf(b.bidder);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(keys[i], bids.hashBid(b));
        bodies.push(abi.encode(b));
        sigs.push(abi.encodePacked(r, s, v));
    }

    function acceptBid(uint256 idx, uint256 sellerSeed, uint256 tokenSeed) external {
        if (bodies.length == 0) return;
        uint256 k = idx % bodies.length;
        Bid memory b = body(k);
        uint256 tid = b.isCollection ? (tokenSeed % 40) + 1 : b.tokenId;
        address seller = nft.ownerOf(tid);
        if (sellerSeed % 5 == 0) seller = actors[sellerSeed % 4]; // sometimes the wrong seller
        vm.prank(nft.ownerOf(tid));
        nft.approve(address(bids), tid);
        uint256[] memory ids = new uint256[](1);
        ids[0] = tid;
        SoukBids.Reason r = bids.check(b, sigs[k], seller, ids);
        vm.prank(seller);
        if (r != SoukBids.Reason.Ok) {
            vm.expectRevert(abi.encodeWithSelector(SoukBids.CannotAccept.selector, r));
            bids.accept(b, sigs[k], ids);
            refused++;
            return;
        }
        bids.accept(b, sigs[k], ids);
        accepted++;
    }

    function cancel(uint256 idx) external {
        if (bodies.length == 0) return;
        Bid memory b = body(idx % bodies.length);
        vm.prank(b.bidder);
        bids.cancel(b);
    }

    function cancelAll(uint256 who) external {
        vm.prank(actors[who % 4]);
        bids.cancelAll();
    }

    function disrupt(uint256 who, bool unwrap, uint96 amount) external {
        address a = actors[who % 4];
        vm.startPrank(a);
        if (unwrap) {
            uint256 w = bound(amount, 0, wbnb.balanceOf(a));
            wbnb.withdraw(w);
            wbnb.deposit{value: w / 2}();
        } else {
            wbnb.approve(address(bids), bound(amount, 0, 3 ether));
        }
        vm.stopPrank();
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 1, 5 days));
    }
}

contract BidsInvariantTest is Test {
    SoukBids bids;
    MockERC721 nft;
    MockWBNB wbnb;
    BidsHandler handler;
    address[4] actors;

    function setUp() public {
        MockAgentIdRegistry reg = new MockAgentIdRegistry();
        wbnb = new MockWBNB();
        bids = new SoukBids(IAgentIdRegistry(address(reg)), address(wbnb));
        nft = new MockERC721();
        uint256[4] memory keys;
        string[4] memory names = ["alice", "bob", "carol", "dan"];
        for (uint256 i; i < 4; i++) {
            (actors[i], keys[i]) = makeAddrAndKey(names[i]);
            reg.set(actors[i], names[i]);
            vm.deal(actors[i], 20 ether);
            vm.startPrank(actors[i]);
            wbnb.deposit{value: 10 ether}();
            wbnb.approve(address(bids), type(uint256).max);
            vm.stopPrank();
        }
        for (uint256 i = 1; i <= 40; i++) nft.mint(actors[i % 4], i);
        handler = new BidsHandler(bids, nft, wbnb, actors, keys);
        targetContract(address(handler));
    }

    function invariant_holdsNothing() public view {
        assertEq(address(bids).balance, 0);
        assertEq(wbnb.balanceOf(address(bids)), 0);
        assertEq(nft.balanceOf(address(bids)), 0);
    }

    function invariant_filledNeverExceedsQuantity() public view {
        uint256 n = handler.count();
        uint256 sum;
        for (uint256 i; i < n; i++) {
            Bid memory b = handler.body(i);
            uint256 f = bids.filled(bids.hashBid(b));
            assertLe(f, b.quantity);
            sum += f;
        }
        assertEq(sum, bids.acceptCount()); // one token per handler accept
    }

    function invariant_wbnbAndNftsConserved() public view {
        uint256 w;
        uint256 t;
        for (uint256 i; i < 4; i++) {
            w += wbnb.balanceOf(actors[i]);
            t += nft.balanceOf(actors[i]);
        }
        assertEq(w, address(wbnb).balance);
        assertEq(t, 40);
    }

    function test_handlerAcceptPathWorks() public {
        handler.signBid(0, 1, true, 2, 0.1 ether);
        handler.acceptBid(0, 1, 1); // token 2 is owned by actors[2]
        assertEq(handler.accepted(), 1);
        handler.disrupt(0, false, 0); // allowance 0
        handler.acceptBid(0, 1, 2);
        assertEq(handler.refused(), 1);
        invariant_holdsNothing();
        invariant_filledNeverExceedsQuantity();
    }
}
