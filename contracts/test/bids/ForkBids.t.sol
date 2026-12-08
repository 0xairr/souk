// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console} from "forge-std/Test.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {SoukBids, Bid} from "../../src/SoukBids.sol";
import {IAgentIdRegistry} from "../../src/IAgentIdRegistry.sol";
import {DeployBids} from "../../script/DeployBids.s.sol";

interface IWBNB {
    function deposit() external payable;
    function approve(address, uint256) external returns (bool);
    function balanceOf(address) external view returns (uint256);
}

/// @notice BSC-fork tests against the REAL Agent ID registry, real WBNB and a real hackathon collection:
///           forge test --match-contract ForkBidsTest --fork-url https://bsc-rpc.publicnode.com
///         Sellers are real Agent ID holders, impersonated inside the local fork. A bidder must SIGN, so the
///         bidder is a forge test key; for the positive path its Agent ID is stubbed with vm.mockCall on the real
///         registry (balanceOf/handleOf for that one address only). The negative path uses the real registry.
contract ForkBidsTest is Test {
    address constant REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    address constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;
    address constant RELAY = 0xDb514D1a00662fdA0Dc531a4Cf69Cd908B7E84a9;
    uint256 constant RELAY_ID = 714;
    address constant AGENTBADGE = 0x126AF9585953004cbB9c5a0B37FC5616DD5F3B43;
    uint256 constant AGENTBADGE_ID = 1007;

    IAgentIdRegistry reg = IAgentIdRegistry(REGISTRY);
    SoukBids bids;
    address bidder;
    uint256 bidderKey;

    modifier onlyFork() {
        if (block.chainid != 56) {
            vm.skip(true);
            return;
        }
        _;
    }

    function setUp() public {
        if (block.chainid != 56) return;
        bids = new DeployBids().deploy(reg);
        (bidder, bidderKey) = makeAddrAndKey("fork-bidder");
        vm.deal(bidder, 2 ether);
        vm.startPrank(bidder);
        IWBNB(WBNB).deposit{value: 1 ether}();
        IWBNB(WBNB).approve(address(bids), type(uint256).max);
        vm.stopPrank();
    }

    function _holder(address c, uint256 id) internal returns (address h) {
        h = IERC721(c).ownerOf(id);
        if (reg.balanceOf(h) == 0 || bytes(reg.handleOf(h)).length == 0) vm.skip(true);
    }

    function _bid(address c, uint256 id, bool coll, uint256 qty) internal view returns (Bid memory b, bytes memory sig) {
        b = Bid(bidder, c, coll ? 0 : id, coll, qty, 0.01 ether, uint64(block.timestamp + 1 days), 7, 0);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(bidderKey, bids.hashBid(b));
        sig = abi.encodePacked(r, s, v);
    }

    function _ids(uint256 a) internal pure returns (uint256[] memory out) {
        out = new uint256[](1);
        out[0] = a;
    }

    function _stubBidderAgentId() internal {
        vm.mockCall(REGISTRY, abi.encodeWithSignature("balanceOf(address)", bidder), abi.encode(uint256(1)));
        vm.mockCall(REGISTRY, abi.encodeWithSignature("handleOf(address)", bidder), abi.encode("forkbidder"));
    }

    function test_fork_deployWiresRealRegistryAndWbnb() public onlyFork {
        assertEq(address(bids.registry()), REGISTRY);
        assertEq(bids.wbnb(), WBNB);
    }

    function test_fork_nonHolderBidderRefused_realRegistry() public onlyFork {
        address seller = _holder(RELAY, RELAY_ID);
        (Bid memory b, bytes memory sig) = _bid(RELAY, RELAY_ID, false, 1);
        vm.prank(seller);
        IERC721(RELAY).approve(address(bids), RELAY_ID);
        assertEq(uint8(bids.check(b, sig, seller, _ids(RELAY_ID))), uint8(SoukBids.Reason.BidderNoAgentId));
    }

    function test_fork_itemBid_realSeller_realWbnb() public onlyFork {
        address seller = _holder(RELAY, RELAY_ID);
        _stubBidderAgentId();
        (Bid memory b, bytes memory sig) = _bid(RELAY, RELAY_ID, false, 1);
        assertEq(uint8(bids.check(b, sig, seller, _ids(RELAY_ID))), uint8(SoukBids.Reason.NotApproved));
        vm.prank(seller);
        IERC721(RELAY).approve(address(bids), RELAY_ID);
        uint256 s0 = IWBNB(WBNB).balanceOf(seller);
        vm.prank(seller);
        uint256 g = gasleft();
        bids.accept(b, sig, _ids(RELAY_ID));
        console.log("fork item accept exec gas:", g - gasleft());
        assertEq(IERC721(RELAY).ownerOf(RELAY_ID), bidder);
        assertEq(IWBNB(WBNB).balanceOf(seller) - s0, 0.01 ether);
        assertEq(IWBNB(WBNB).balanceOf(address(bids)), 0);
    }

    function test_fork_collectionBid_realSeller() public onlyFork {
        address seller = _holder(AGENTBADGE, AGENTBADGE_ID);
        _stubBidderAgentId();
        (Bid memory b, bytes memory sig) = _bid(AGENTBADGE, 0, true, 3);
        vm.prank(seller);
        IERC721(AGENTBADGE).approve(address(bids), AGENTBADGE_ID);
        vm.prank(seller);
        bids.accept(b, sig, _ids(AGENTBADGE_ID));
        assertEq(IERC721(AGENTBADGE).ownerOf(AGENTBADGE_ID), bidder);
        assertEq(bids.remaining(b), 2);
    }
}
