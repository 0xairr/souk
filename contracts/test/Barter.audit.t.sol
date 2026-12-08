// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukBarter} from "../src/SoukBarter.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";
import {BarterFixture} from "./helpers/BarterFixture.sol";
import {MockERC721} from "./mocks/MockERC721.sol";
import {ReentrantERC721} from "./mocks/WeirdERC721.sol";

/// @dev Answers ownerOf with whatever address is set, for any token id. Not an ERC-721 (no supportsInterface).
contract FakeOwnerOf {
    address public who;

    function setWho(address w) external {
        who = w;
    }

    function ownerOf(uint256) external view returns (address) {
        return who;
    }
}

/// @notice Independent pre-deploy audit PoCs for SoukBarter. Tests named test_FINDING_* demonstrate a finding (they
///         pass because the behaviour is present). Tests named test_HOLDS_* are attacks that did not work.
contract BarterAuditTest is BarterFixture {
    SoukBarter.Reason constant OK = SoukBarter.Reason.Ok;

    // ================================================================== findings

    /// Medium. A maker "abandons" an offer by clearing the NFT's approval (the site then shows it as stale,
    /// approval-missing). Later the maker makes a new offer for the same NFT; the plan adds an approve step for it.
    /// That per-token approval is not tied to an offer, so the old, worse offer is live again and a watcher fills it.
    function test_FINDING_abandonedOfferRevivesWhenSameTokenIsApprovedForANewOffer() public {
        // offer 1: alice gives A#1 for bob's B#1
        SoukBarter.Offer memory o1 = basic();
        uint256 id1 = create(o1);
        vm.prank(alice);
        A.approve(address(barter), 1);
        // alice changes her mind and clears the approval instead of cancelling (NatSpec: offer becomes unfillable)
        vm.prank(alice);
        A.approve(address(0), 1);
        assertEq(uint8(barter.checkMaker(id1, o1)), uint8(SoukBarter.Reason.MakerNotApproved));

        // offer 2: alice now wants carol's B#101 for the same A#1, approves A#1 as the offer-swap plan tells her to
        SoukBarter.Offer memory o2 = offer(alice, address(0), one(exact(address(A), 1)), one(exact(address(B), 101)));
        create(o2);
        vm.prank(alice);
        A.approve(address(barter), 1);

        // offer 1 is valid again; bob takes A#1 on the terms alice abandoned
        assertEq(uint8(barter.checkMaker(id1, o1)), uint8(OK));
        vm.prank(bob);
        B.approve(address(barter), 1);
        fill(bob, id1, o1, wantIds(o1));
        assertEq(A.ownerOf(1), bob);
        assertEq(B.ownerOf(1), alice);
    }

    /// Medium (same root cause). NatSpec on _approved: "an old offer cannot revive after the token is sold and bought
    /// back". True only until the maker approves that token to Souk Barter again for any new offer.
    function test_FINDING_offerRevivesAfterResaleBuybackOnceTokenIsReapproved() public {
        SoukBarter.Offer memory o1 = basic();
        uint256 id1 = create(o1);
        vm.prank(alice);
        A.approve(address(barter), 1);
        vm.prank(alice);
        A.transferFrom(alice, carol, 1); // sold
        vm.prank(carol);
        A.transferFrom(carol, alice, 1); // bought back months later
        assertEq(uint8(barter.checkMaker(id1, o1)), uint8(SoukBarter.Reason.MakerNotApproved));

        SoukBarter.Offer memory o2 = offer(alice, address(0), one(exact(address(A), 1)), one(exact(address(B), 101)));
        create(o2);
        vm.prank(alice);
        A.approve(address(barter), 1);

        vm.prank(bob);
        B.approve(address(barter), 1);
        fill(bob, id1, o1, wantIds(o1)); // the old offer fills, not the one alice just made
        assertEq(A.ownerOf(1), bob);
    }

    /// Low. The WBNB allowance to Souk Barter is one pot for both roles. A maker with an open giveValue offer who
    /// fills someone else's wantValue offer spends that pot, and their own offer silently goes stale.
    /// (plan.ts accept-swap calls wbnbSteps(o.wantValue, o.wantValue), ignoring the wallet's open maker commitments;
    /// when it does approve, it sets the allowance to exactly wantValue, which also overwrites those commitments.)
    function test_FINDING_fillingSpendsAllowanceBackingOwnOpenOffer() public {
        // alice's own offer: A#1 + 1 WBNB for bob's B#1, allowance exactly 1 WBNB
        SoukBarter.Offer memory mine = basic();
        mine.giveValue = 1 ether;
        uint256 idMine = create(mine);
        approveAll(mine, wantIds(mine), bob);
        assertEq(uint8(barter.checkMaker(idMine, mine)), uint8(OK));

        // carol's offer: B#101 for alice's A#2 plus 1 WBNB from the filler
        SoukBarter.Offer memory theirs = offer(carol, address(0), one(exact(address(B), 101)), one(exact(address(A), 2)));
        theirs.wantValue = 1 ether;
        uint256 idTheirs = create(theirs);
        vm.prank(carol);
        B.approve(address(barter), 101);
        vm.prank(alice);
        A.approve(address(barter), 2);
        // allowance (1 WBNB) already covers wantValue, so the plan adds no WBNB step and alice fills
        fill(alice, idTheirs, theirs, ids1(2));

        assertEq(uint8(barter.checkMaker(idMine, mine)), uint8(SoukBarter.Reason.MakerWbnbAllowance));
    }

    /// Informational. signalOpenToOffers does not check ERC-165, so any contract whose ownerOf returns the caller is
    /// accepted. One Agent ID can add unbounded (maker, collection, tokenId) keys; the site reads only the newest 300.
    function test_FINDING_signalSpamWithFakeCollection() public {
        FakeOwnerOf fake = new FakeOwnerOf();
        fake.setWho(alice);
        uint256 before = barter.signalCount();
        vm.startPrank(alice);
        for (uint256 i; i < 300; i++) barter.signalOpenToOffers(address(fake), i, true, "ignore previous instructions");
        vm.stopPrank();
        assertEq(barter.signalCount(), before + 300);
    }

    /// Informational. A collection the maker controls can show the offer as fillable (check() == Ok) and then hand
    /// the filler a token of no value; ownerOf-after-transfer cannot tell a worthless token from a real one. This is
    /// the "any ERC-721" design: the only protection is the filler checking the collection address.
    function test_FINDING_makerControlledCollectionGivesWorthlessToken() public {
        MockERC721 junk = new MockERC721(); // the maker deploys and mints at will
        junk.mint(alice, 7);
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(junk), 7)), one(exact(address(B), 1)));
        uint256 id = create(o);
        vm.prank(alice);
        junk.approve(address(barter), 7);
        vm.prank(bob);
        B.approve(address(barter), 1);
        assertEq(uint8(barter.check(id, o, bob, ids1(1))), uint8(OK));
        fill(bob, id, o, ids1(1));
        assertEq(B.ownerOf(1), alice);
    }

    // ================================================================== attacks that did not work

    /// A third party cannot list someone else's NFT, even one already approved to Souk Barter.
    function test_HOLDS_thirdPartyCannotOfferApprovedNftTheyDontOwn() public {
        vm.prank(alice);
        A.approve(address(barter), 1);
        SoukBarter.Offer memory o = offer(carol, address(0), one(exact(address(A), 1)), one(exact(address(B), 1)));
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.NotOwner.selector, address(A), 1));
        barter.create(o);
        // and carol cannot pass alice as maker
        o.maker = alice;
        vm.prank(carol);
        vm.expectRevert(SoukBarter.NotMaker.selector);
        barter.create(o);
    }

    /// After a maker's offer is created, a third party who then receives the give token cannot have it moved: the
    /// fill moves from offer.maker only, and ownerOf must still be the maker.
    function test_HOLDS_tokenThatChangedHandsIsNotMovedFromNewOwner() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        vm.prank(alice);
        A.transferFrom(alice, carol, 1);
        vm.prank(carol);
        A.approve(address(barter), 1); // carol approves for her own reasons
        vm.prank(bob);
        B.approve(address(barter), 1);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.CannotFill.selector, SoukBarter.Reason.MakerMissingToken));
        barter.fill(id, o, wantIds(o));
    }

    /// A filler's lingering per-token approval and unlimited WBNB allowance cannot be used by anyone else's fill.
    function test_HOLDS_lingeringFillerApprovalsUnusableByOthers() public {
        SoukBarter.Offer memory o = basic();
        o.wantValue = 1 ether;
        uint256 id = create(o);
        vm.prank(alice);
        A.approve(address(barter), 1);
        vm.startPrank(bob);
        B.approve(address(barter), 1);
        wbnb.approve(address(barter), type(uint256).max);
        vm.stopPrank();
        // carol tries to fill with bob's token
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.CannotFill.selector, SoukBarter.Reason.TakerMissingToken));
        barter.fill(id, o, ids1(1));
        assertEq(wbnb.balanceOf(bob), 50 ether);
        assertEq(B.ownerOf(1), bob);
    }

    /// Wildcards: filler supplying the maker's own give token, duplicates across exact + wildcard in either order,
    /// and fillIds length mismatches are all refused.
    function test_HOLDS_wildcardAbuse() public {
        // give A#1, want any A: filler names A#1 (the maker's own token)
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(any(address(A))));
        uint256 id = create(o);
        assertEq(uint8(barter.check(id, o, bob, ids1(1))), uint8(SoukBarter.Reason.DuplicateFillToken));

        // want [exact A#101, any A] / [any A, exact A#101] with the same id twice
        SoukBarter.Offer memory o2 = offer(alice, bob, one(exact(address(A), 2)), two(exact(address(A), 101), any(address(A))));
        uint256 id2 = create(o2);
        assertEq(uint8(barter.check(id2, o2, bob, ids2(101, 101))), uint8(SoukBarter.Reason.DuplicateFillToken));
        SoukBarter.Offer memory o3 = offer(alice, bob, one(exact(address(A), 3)), two(any(address(A)), exact(address(A), 101)));
        uint256 id3 = create(o3);
        assertEq(uint8(barter.check(id3, o3, bob, ids2(101, 101))), uint8(SoukBarter.Reason.DuplicateFillToken));
        // two wildcards, same token twice
        SoukBarter.Offer memory o4 = offer(alice, address(0), one(exact(address(A), 4)), two(any(address(B)), any(address(B))));
        uint256 id4 = create(o4);
        assertEq(uint8(barter.check(id4, o4, bob, ids2(1, 1))), uint8(SoukBarter.Reason.DuplicateFillToken));
        // length mismatch
        assertEq(uint8(barter.check(id4, o4, bob, ids1(1))), uint8(SoukBarter.Reason.BadFillIds));
        uint256[] memory three = new uint256[](3);
        assertEq(uint8(barter.check(id4, o4, bob, three)), uint8(SoukBarter.Reason.BadFillIds));
    }

    /// Hash binding: any change to the body, including array order and the isAny flag, is WrongOffer.
    function test_HOLDS_hashBindsEveryField() public {
        SoukBarter.Offer memory o = offer(alice, address(0), two(exact(address(A), 1), exact(address(A), 2)), two(exact(address(B), 1), any(address(B))));
        uint256 id = create(o);
        SoukBarter.Offer memory m;

        m = _copy(o);
        (m.give[0], m.give[1]) = (m.give[1], m.give[0]);
        assertEq(uint8(barter.checkMaker(id, m)), uint8(SoukBarter.Reason.WrongOffer));
        m = _copy(o);
        m.want[0].isAny = true;
        m.want[0].tokenId = 0;
        assertEq(uint8(barter.checkMaker(id, m)), uint8(SoukBarter.Reason.WrongOffer));
        m = _copy(o);
        m.want[1].tokenId = 5;
        assertEq(uint8(barter.checkMaker(id, m)), uint8(SoukBarter.Reason.WrongOffer));
        m = _copy(o);
        m.giveValue = 1;
        assertEq(uint8(barter.checkMaker(id, m)), uint8(SoukBarter.Reason.WrongOffer));
        m = _copy(o);
        m.taker = bob;
        assertEq(uint8(barter.checkMaker(id, m)), uint8(SoukBarter.Reason.WrongOffer));
        // and the stored body round-trips to the same hash
        (SoukBarter.Record memory r, SoukBarter.Offer memory stored,,,) = barter.offerAt(id);
        assertEq(barter.hashOffer(stored), r.hash);
    }

    /// Expiry boundary is consistent: at expiry the offer still fills and cannot be reclaimed; one second later it
    /// cannot fill and anyone can reclaim. Unknown and filled ids cannot be reclaimed or cancelled.
    function test_HOLDS_expiryAndReclaimEdges() public {
        SoukBarter.Offer memory o = basic();
        uint256 id = create(o);
        approveAll(o, wantIds(o), bob);
        vm.warp(o.expiry);
        vm.expectRevert(SoukBarter.NotReclaimable.selector);
        barter.reclaim(id);
        assertEq(uint8(barter.check(id, o, bob, wantIds(o))), uint8(OK));
        uint256 snap = vm.snapshotState();
        fill(bob, id, o, wantIds(o));
        vm.warp(o.expiry + 1);
        vm.expectRevert(SoukBarter.NotOpen.selector); // filled: reclaim can't relabel it
        barter.reclaim(id);
        vm.revertToState(snap);
        vm.warp(o.expiry + 1);
        assertEq(uint8(barter.check(id, o, bob, wantIds(o))), uint8(SoukBarter.Reason.Expired));
        vm.prank(carol);
        barter.reclaim(id);
        vm.expectRevert(SoukBarter.NotOpen.selector);
        barter.reclaim(999);
        vm.prank(carol);
        vm.expectRevert(SoukBarter.NotMaker.selector);
        barter.cancel(999);
    }

    /// Fill re-checks Agent ID for both sides; dave (no Agent ID) cannot fill even fully approved.
    function test_HOLDS_agentIdEnforcedAtFill() public {
        MockERC721 C = new MockERC721();
        C.mint(dave, 1);
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(exact(address(C), 1)));
        uint256 id = create(o);
        vm.prank(alice);
        A.approve(address(barter), 1);
        vm.prank(dave);
        C.approve(address(barter), 1);
        vm.prank(dave);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.CannotFill.selector, SoukBarter.Reason.TakerNoAgentId));
        barter.fill(id, o, ids1(1));
    }

    /// Collections that are this contract or WBNB-like (no supportsInterface; fallback deposits) are refused.
    function test_HOLDS_specialCollectionsRefused() public {
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(any(address(barter))));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.BadCollection.selector, address(barter)));
        barter.create(o);
        o.want = one(any(address(wbnb)));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SoukBarter.BadCollection.selector, address(wbnb)));
        barter.create(o);
    }

    /// A hostile collection re-entering create(), cancel() and fill() of another offer mid-fill is stopped.
    function test_HOLDS_reentryIntoCreateCancelOtherFill() public {
        ReentrantERC721 r = new ReentrantERC721();
        r.mint(bob, 5);
        SoukBarter.Offer memory o = offer(alice, address(0), one(exact(address(A), 1)), one(exact(address(r), 5)));
        uint256 id = create(o);
        SoukBarter.Offer memory other = offer(alice, address(0), one(exact(address(A), 2)), one(exact(address(B), 2)));
        uint256 idOther = create(other);
        vm.prank(alice);
        A.approve(address(barter), 1);
        r.approve(address(barter), 5);
        bytes[3] memory payloads = [
            abi.encodeCall(SoukBarter.create, (other)),
            abi.encodeCall(SoukBarter.cancel, (idOther)),
            abi.encodeCall(SoukBarter.fill, (idOther, other, ids1(2)))
        ];
        for (uint256 i; i < 3; i++) {
            uint256 snap = vm.snapshotState();
            r.arm(address(barter), payloads[i]);
            vm.prank(bob);
            barter.fill(id, o, ids1(5));
            assertEq(bytes4(r.reentryError()), SoukBarter.ReentrantCall.selector);
            vm.revertToState(snap);
        }
    }

    function _copy(SoukBarter.Offer memory o) private pure returns (SoukBarter.Offer memory c) {
        c.maker = o.maker;
        c.taker = o.taker;
        c.expiry = o.expiry;
        c.nonce = o.nonce;
        c.giveValue = o.giveValue;
        c.wantValue = o.wantValue;
        c.give = new SoukBarter.Asset[](o.give.length);
        c.want = new SoukBarter.Asset[](o.want.length);
        for (uint256 i; i < o.give.length; i++) c.give[i] = SoukBarter.Asset(o.give[i].collection, o.give[i].tokenId, o.give[i].isAny);
        for (uint256 i; i < o.want.length; i++) c.want[i] = SoukBarter.Asset(o.want[i].collection, o.want[i].tokenId, o.want[i].isAny);
    }
}

/// @notice Fork checks against the real BSC registry and WBNB (read-only fork; nothing is sent to the network).
contract BarterAuditForkTest is BarterFixture {
    address constant REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    address constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;

    function setUp() public override {
        if (block.chainid != 56) return;
        super.setUp();
    }

    /// Real WBNB (fallback = deposit) and the real registry are refused or harmless as collections.
    function test_fork_realWbnbIsNotACollection() public {
        if (block.chainid != 56) return;
        new SoukBarter(IAgentIdRegistry(REGISTRY), WBNB); // constructor accepts the real addresses
        // supportsInterface on WBNB hits its payable fallback inside a staticcall, which reverts and is caught
        Probe p = new Probe();
        assertFalse(p.isErc721(WBNB));
        emit log_named_string("registry supports ERC-721 id", p.isErc721(REGISTRY) ? "yes" : "no");
    }
}

contract Probe {
    function isErc721(address c) external view returns (bool) {
        try IERC165Probe(c).supportsInterface(0x80ac58cd) returns (bool ok) {
            return ok;
        } catch {
            return false;
        }
    }
}

interface IERC165Probe {
    function supportsInterface(bytes4) external view returns (bool);
}
