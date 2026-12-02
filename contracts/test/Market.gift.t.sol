// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SoukFixture} from "./helpers/SoukFixture.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";
import {IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";

/// @notice Gifting an NFT to a .ai name: the market resolves the name on-chain, so nobody types an address.
contract MarketGiftTest is SoukFixture {
    function giftData(string memory handle) internal pure returns (bytes memory) {
        return abi.encode(uint8(3), handle);
    }

    function gift(address who, uint256 id, string memory handle) internal {
        vm.prank(who, who);
        nft.safeTransferFrom(who, address(market), id, giftData(handle));
    }

    function test_gift_sendsTheNftToWhoeverOwnsTheName() public {
        vm.expectEmit(true, true, true, true, address(market));
        emit SoukMarket.Gifted(address(nft), 1, alice, bob, "bob");
        gift(alice, 1, "bob");

        assertEq(nft.ownerOf(1), bob);
        assertEq(market.giftCount(), 1);
        (SoukMarket.Gift[] memory g, uint256 total) = market.gifts(0, 10);
        assertEq(total, 1);
        assertEq(g[0].collection, address(nft));
        assertEq(g[0].tokenId, 1);
        assertEq(g[0].from, alice);
        assertEq(g[0].to, bob);
        assertEq(g[0].time, block.timestamp);
        assertEq(market.trades(alice), 0); // a gift is not a trade
    }

    function test_gift_unknownNameIsRefusedAndTheNftStays() public {
        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.UnknownName.selector);
        nft.safeTransferFrom(alice, address(market), 1, giftData("nosuchname"));
        assertEq(nft.ownerOf(1), alice);

        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.UnknownName.selector);
        nft.safeTransferFrom(alice, address(market), 1, giftData("bob.ai")); // names go without ".ai"
    }

    function test_gift_toYourselfIsRefused() public {
        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.SelfGift.selector);
        nft.safeTransferFrom(alice, address(market), 1, giftData("alice"));
    }

    function test_gift_senderNeedsAnAgentId() public {
        vm.prank(nobody, nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        nft.safeTransferFrom(nobody, address(market), 9, giftData("bob"));
    }

    function test_gift_badNamesAreBadData() public {
        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.BadData.selector);
        nft.safeTransferFrom(alice, address(market), 1, giftData(""));
        vm.prank(alice, alice);
        vm.expectRevert(SoukMarket.BadData.selector);
        nft.safeTransferFrom(alice, address(market), 1, giftData(_long()));
    }

    function test_gift_toAContractThatCantHoldNftsReverts() public {
        reg.set(address(reg), "dave"); // a contract without onERC721Received holding an Agent ID
        vm.prank(alice, alice);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InvalidReceiver.selector, address(reg)));
        nft.safeTransferFrom(alice, address(market), 1, giftData("dave"));
        assertEq(nft.ownerOf(1), alice);
    }

    function test_gift_clearsAStaleListing() public {
        list(alice, 1, 1 ether, bytes32(0));
        nft.adminMove(address(market), alice, 1); // escrow emptied behind the market's back
        gift(alice, 1, "bob");
        assertEq(market.getListing(address(nft), 1).seller, address(0));
        (, uint256 total) = market.activeListings(0, 10);
        assertEq(total, 0);
    }

    function _long() internal pure returns (string memory s) {
        bytes memory b = new bytes(65);
        for (uint256 i; i < 65; i++) b[i] = "a";
        s = string(b);
    }
}
