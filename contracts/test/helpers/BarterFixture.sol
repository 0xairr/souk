// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SoukBarter} from "../../src/SoukBarter.sol";
import {IAgentIdRegistry} from "../../src/IAgentIdRegistry.sol";
import {MockAgentIdRegistry} from "../mocks/MockAgentIdRegistry.sol";
import {MockERC721} from "../mocks/MockERC721.sol";
import {MockWBNB} from "../mocks/MockWBNB.sol";

/// @notice Shared setup: a mock Agent ID registry, two OZ ERC-721 collections, three Agent ID holders and one
///         wallet without an Agent ID. alice holds A#1..20, bob holds B#1..20 and A#101..120, carol holds B#101..120.
abstract contract BarterFixture is Test {
    MockAgentIdRegistry reg;
    SoukBarter barter;
    MockWBNB wbnb;
    MockERC721 A;
    MockERC721 B;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");
    address dave = makeAddr("dave"); // no Agent ID

    function setUp() public virtual {
        reg = new MockAgentIdRegistry();
        wbnb = new MockWBNB();
        barter = new SoukBarter(IAgentIdRegistry(address(reg)), address(wbnb));
        A = new MockERC721();
        B = new MockERC721();
        reg.set(alice, "alice");
        reg.set(bob, "bob");
        reg.set(carol, "carol");
        for (uint256 i = 1; i <= 20; i++) {
            A.mint(alice, i);
            B.mint(bob, i);
            A.mint(bob, 100 + i);
            B.mint(carol, 100 + i);
        }
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        vm.deal(carol, 100 ether);
        vm.deal(dave, 100 ether);
        address[4] memory who = [alice, bob, carol, dave];
        for (uint256 i; i < 4; i++) {
            vm.prank(who[i]);
            wbnb.deposit{value: 50 ether}();
        }
    }

    /// @dev Wrapped balance top-up and allowance for `who` (tests set exactly what each case needs).
    function fund(address who, uint256 amount) internal {
        vm.deal(who, who.balance + amount);
        vm.startPrank(who);
        wbnb.deposit{value: amount}();
        wbnb.approve(address(barter), type(uint256).max);
        vm.stopPrank();
    }

    function allowWbnb(address who, uint256 amount) internal {
        vm.prank(who);
        wbnb.approve(address(barter), amount);
    }

    // ---------------------------------------------------------------- builders

    function exact(address c, uint256 id) internal pure returns (SoukBarter.Asset memory) {
        return SoukBarter.Asset(c, id, false);
    }

    function any(address c) internal pure returns (SoukBarter.Asset memory) {
        return SoukBarter.Asset(c, 0, true);
    }

    function one(SoukBarter.Asset memory a) internal pure returns (SoukBarter.Asset[] memory out) {
        out = new SoukBarter.Asset[](1);
        out[0] = a;
    }

    function two(SoukBarter.Asset memory a, SoukBarter.Asset memory b) internal pure returns (SoukBarter.Asset[] memory out) {
        out = new SoukBarter.Asset[](2);
        out[0] = a;
        out[1] = b;
    }

    function ids1(uint256 a) internal pure returns (uint256[] memory out) {
        out = new uint256[](1);
        out[0] = a;
    }

    function ids2(uint256 a, uint256 b) internal pure returns (uint256[] memory out) {
        out = new uint256[](2);
        out[0] = a;
        out[1] = b;
    }

    function offer(address maker, address taker, SoukBarter.Asset[] memory give, SoukBarter.Asset[] memory want)
        internal
        view
        returns (SoukBarter.Offer memory o)
    {
        o.maker = maker;
        o.taker = taker;
        o.expiry = uint64(block.timestamp + 7 days);
        o.nonce = barter.nonceOf(maker);
        o.give = give;
        o.want = want;
    }

    /// @dev alice gives A#1 for bob's B#1 (exact, public).
    function basic() internal view returns (SoukBarter.Offer memory) {
        return offer(alice, address(0), one(exact(address(A), 1)), one(exact(address(B), 1)));
    }

    function create(SoukBarter.Offer memory o) internal returns (uint256 id) {
        vm.prank(o.maker);
        id = barter.create(o);
    }

    /// @dev Per-token NFT approvals on both sides plus the WBNB allowances the top-ups need.
    function approveAll(SoukBarter.Offer memory o, uint256[] memory fillIds, address filler) internal {
        if (o.giveValue != 0) allowWbnb(o.maker, o.giveValue);
        if (o.wantValue != 0) allowWbnb(filler, o.wantValue);
        for (uint256 i; i < o.give.length; i++) {
            vm.prank(o.maker);
            MockERC721(o.give[i].collection).approve(address(barter), o.give[i].tokenId);
        }
        for (uint256 i; i < o.want.length; i++) {
            vm.prank(filler);
            MockERC721(o.want[i].collection).approve(address(barter), fillIds[i]);
        }
    }

    function fill(address filler, uint256 id, SoukBarter.Offer memory o, uint256[] memory fillIds) internal {
        vm.prank(filler);
        barter.fill(id, o, fillIds);
    }

    function wantIds(SoukBarter.Offer memory o) internal pure returns (uint256[] memory out) {
        out = new uint256[](o.want.length);
        for (uint256 i; i < o.want.length; i++) out[i] = o.want[i].tokenId;
    }

    function status(uint256 id) internal view returns (SoukBarter.Status s) {
        (,,, s,) = barter.records(id);
    }
}
