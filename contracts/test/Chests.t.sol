// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukFixture} from "./helpers/SoukFixture.sol";
import {SoukChests} from "../src/SoukChests.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";

contract ChestsTest is SoukFixture {
    SoukChests chests;
    address team = makeAddr("team"); // the creator
    address dave = makeAddr("dave");
    uint64 start;

    function setUp() public override {
        super.setUp();
        reg.set(team, "team");
        reg.set(dave, "dave");
        vm.deal(dave, 100 ether);
        for (uint256 id = 10; id <= 15; id++) nft.mint(bob, id);
        for (uint256 id = 20; id <= 25; id++) nft.mint(carol, id);
        start = uint64(block.timestamp + 1 hours);
        chests = new SoukChests(
            IAgentIdRegistry(address(reg)), market, team, new address[](0), "ipfs://bafychests/", ".svg", start
        );
    }

    // ---- helpers: real market activity
    function sell(address seller, address buyer, uint256 id, uint256 price) internal returns (uint256 saleIndex) {
        vm.prank(seller, seller);
        nft.safeTransferFrom(seller, address(market), id, listData(price, bytes32(0)));
        vm.prank(buyer);
        market.buy{value: price}(address(nft), id);
        return market.saleCount() - 1;
    }

    function gift(address from, uint256 id, string memory handle) internal returns (uint256 giftIndex) {
        vm.prank(from, from);
        nft.safeTransferFrom(from, address(market), id, abi.encode(uint8(3), handle));
        return market.giftCount() - 1;
    }

    function open() internal {
        vm.warp(start);
    }

    // ---- public mint
    function test_publicMint_needsAgentId_once_andOpensOnTime() public {
        vm.prank(bob);
        vm.expectRevert(SoukChests.NotStarted.selector);
        chests.mint();
        open();
        vm.prank(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        chests.mint();
        vm.prank(bob);
        chests.mint();
        assertEq(chests.ownerOf(1), bob);
        vm.prank(bob);
        vm.expectRevert(SoukChests.AlreadyMinted.selector);
        chests.mint();
    }

    function test_publicMint_capsAt299_andRecordsTheSellOutBlock() public {
        open();
        for (uint256 i; i < 299; i++) {
            address a = address(uint160(0x10000 + i));
            reg.set(a, string.concat("u", vm.toString(i)));
            vm.prank(a);
            chests.mint();
        }
        assertEq(chests.publicMinted(), 299);
        assertEq(chests.soldOutBlock(), block.number);
        vm.prank(bob);
        vm.expectRevert(SoukChests.SoldOut.selector);
        chests.mint();
    }

    // ---- team
    function test_team_onlyCreator_once_beforePublic() public {
        vm.prank(bob);
        vm.expectRevert(SoukChests.NotCreator.selector);
        chests.mintTeam();
        vm.prank(team);
        chests.mintTeam();
        assertEq(chests.balanceOf(team), 10);
        assertEq(chests.ownerOf(1), team);
        assertEq(chests.ownerOf(10), team);
        vm.prank(team);
        vm.expectRevert(SoukChests.TeamMintClosed.selector);
        chests.mintTeam();
    }

    function test_team_cantUseThePublicMint() public {
        open();
        vm.prank(team);
        vm.expectRevert(abi.encodeWithSelector(SoukChests.NotEligible.selector, "team wallet"));
        chests.mint();
    }

    function test_team_closedOncePublicOpens() public {
        open();
        vm.prank(team);
        vm.expectRevert(SoukChests.TeamMintClosed.selector);
        chests.mintTeam();
    }

    // ---- claims
    function test_claim_bothSidesOfOneSale() public {
        open();
        uint256 s = sell(alice, bob, 1, 0.01 ether);
        vm.prank(bob);
        chests.claimBuy(s);
        vm.prank(alice);
        chests.claimSell(s);
        assertEq(chests.balanceOf(bob), 1);
        assertEq(chests.balanceOf(alice), 1);
        assertEq(chests.claimMinted(), 2);
        assertTrue(chests.claimed(bob, chests.BUY()));
    }

    function test_claim_aPairBacksOnlyOneRecord() public {
        open();
        uint256 s1 = sell(alice, bob, 1, 0.01 ether);
        uint256 s2 = sell(bob, alice, 10, 0.01 ether); // trading back
        vm.prank(alice);
        chests.claimSell(s1);
        vm.prank(alice);
        vm.expectRevert(SoukChests.PairUsed.selector);
        chests.claimBuy(s2);
        uint256 g = gift(alice, 2, "bob");
        vm.prank(alice);
        vm.expectRevert(SoukChests.PairUsed.selector);
        chests.claimGift(g);
    }

    function test_claim_eachTaskOncePerPerson_differentPeople() public {
        open();
        uint256 s1 = sell(alice, bob, 1, 0.01 ether);
        uint256 s2 = sell(carol, alice, 20, 0.01 ether);
        uint256 g1 = gift(alice, 2, "dave");
        uint256 s3 = sell(alice, dave, 3, 0.01 ether);
        vm.startPrank(alice);
        chests.claimSell(s1);
        chests.claimBuy(s2);
        chests.claimGift(g1);
        vm.expectRevert(SoukChests.AlreadyClaimed.selector);
        chests.claimSell(s3);
        vm.stopPrank();
        assertEq(chests.balanceOf(alice), 3);
    }

    function test_claim_rules() public {
        uint256 early = sell(alice, bob, 1, 0.01 ether); // before the campaign
        open();
        uint256 cheap = sell(alice, bob, 2, 0.0009 ether);
        uint256 ok = sell(carol, dave, 20, 0.01 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SoukChests.NotEligible.selector, "before the campaign"));
        chests.claimBuy(early);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SoukChests.NotEligible.selector, "sale under the minimum"));
        chests.claimBuy(cheap);
        vm.prank(bob);
        vm.expectRevert(SoukChests.NotYours.selector);
        chests.claimBuy(ok); // someone else's sale
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SoukChests.NotEligible.selector, "no such sale"));
        chests.claimBuy(999);
    }

    function test_claim_teamCantClaim_norCountAsTheOtherSide() public {
        nft.mint(team, 30);
        open();
        uint256 s = sell(team, bob, 30, 0.01 ether);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(SoukChests.NotEligible.selector, "trade with yourself or the team"));
        chests.claimBuy(s);
        vm.prank(team);
        vm.expectRevert(abi.encodeWithSelector(SoukChests.NotEligible.selector, "team wallet"));
        chests.claimSell(s);
    }

    function test_claim_capAt190() public {
        open();
        // 190 distinct seller/buyer pairs, each claiming its buy chest
        for (uint256 i; i < 191; i++) {
            address s = address(uint160(0x20000 + i));
            address b = address(uint160(0x30000 + i));
            reg.set(s, string.concat("s", vm.toString(i)));
            reg.set(b, string.concat("b", vm.toString(i)));
            vm.deal(b, 1 ether);
            nft.mint(s, 1000 + i);
            uint256 idx = sell(s, b, 1000 + i, 0.001 ether);
            vm.prank(b);
            if (i == 190) vm.expectRevert(SoukChests.AllClaimed.selector);
            chests.claimBuy(idx);
        }
        assertEq(chests.claimMinted(), 190);
    }

    // ---- metadata, rarity and the random draw
    function test_tokenURI_hasArtAndRarity() public {
        open();
        vm.prank(bob);
        chests.mint();
        string memory uri = chests.tokenURI(1);
        assertEq(vm.indexOf(uri, "data:application/json;base64,"), 0);
        uint256 art = chests.artOf(1);
        assertTrue(art >= 1 && art <= 499);
        string memory r = chests.rarityOf(1);
        assertTrue(keccak256(bytes(r)) == keccak256("Common") || keccak256(bytes(r)) == keccak256("Rare") || keccak256(bytes(r)) == keccak256("Legendary"));
        assertTrue(chests.supportsInterface(0x80ac58cd));
    }

    /// All 499 minted (team, public, claims): every art file is used exactly once, so the rarity totals are exact.
    function test_fullRun_everyArtOnce_exactRarities() public {
        vm.prank(team);
        chests.mintTeam();
        open();
        for (uint256 i; i < 299; i++) {
            address a = address(uint160(0x10000 + i));
            reg.set(a, string.concat("u", vm.toString(i)));
            vm.roll(block.number + 1);
            vm.prank(a);
            chests.mint();
        }
        for (uint256 i; i < 190; i++) {
            address s = address(uint160(0x20000 + i));
            address b = address(uint160(0x30000 + i));
            reg.set(s, string.concat("s", vm.toString(i)));
            reg.set(b, string.concat("b", vm.toString(i)));
            vm.deal(b, 1 ether);
            nft.mint(s, 1000 + i);
            uint256 idx = sell(s, b, 1000 + i, 0.001 ether);
            vm.roll(block.number + 1);
            vm.prank(b);
            chests.claimBuy(idx);
        }
        assertEq(chests.totalMinted(), 499);
        bool[500] memory seen;
        uint256 l;
        uint256 r;
        for (uint256 id = 1; id <= 499; id++) {
            uint256 art = chests.artOf(id);
            assertFalse(seen[art]);
            seen[art] = true;
            bytes32 h = keccak256(bytes(chests.rarityOf(id)));
            if (h == keccak256("Legendary")) l++;
            else if (h == keccak256("Rare")) r++;
        }
        assertEq(l, 25);
        assertEq(r, 100);
    }

    function test_totalNeverPassesSupply() public {
        vm.prank(team);
        chests.mintTeam();
        open();
        assertEq(chests.MAX_SUPPLY(), 499);
        assertEq(chests.totalMinted(), 10);
    }
}
