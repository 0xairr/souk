// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {SoukLaunchpad} from "../src/SoukLaunchpad.sol";
import {SoukDrop, DropConfig} from "../src/SoukDrop.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";
import {Deploy} from "../script/Deploy.s.sol";

/// @notice Runs against the REAL Agent ID registry and real hackathon NFT collections on a BSC mainnet fork:
///           forge test --match-contract ForkSoukTest --fork-url https://bsc-rpc.publicnode.com
///         Holders are impersonated only inside the local fork. Skipped when not forked (chain id != 56).
contract ForkSoukTest is Test {
    address constant REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    address constant RELAY = 0xDb514D1a00662fdA0Dc531a4Cf69Cd908B7E84a9;
    uint256 constant RELAY_ID = 714;
    address constant AGENTBADGE = 0x126AF9585953004cbB9c5a0B37FC5616DD5F3B43;
    uint256 constant AGENTBADGE_ID = 1007;
    address constant AGENT_AI = 0x17151e925274E878912D339760132E966dEE67C3; // handle "agent"
    address constant OTHER_AI = 0x5E3fBbc8D260a63C9fe19CbBb0A9d5792C3375eA;

    IAgentIdRegistry reg = IAgentIdRegistry(REGISTRY);
    SoukMarket market;
    SoukLaunchpad launchpad;

    function setUp() public {
        if (block.chainid != 56) return;
        (market, launchpad) = new Deploy().deploy(reg);
        vm.deal(AGENT_AI, 1 ether);
        vm.deal(OTHER_AI, 1 ether);
    }

    modifier onlyFork() {
        if (block.chainid != 56) {
            vm.skip(true);
            return;
        }
        _;
    }

    /// @dev The current holder of a real token, skipping the test if they no longer hold an Agent ID.
    function _holder(address collection, uint256 id) internal returns (address h) {
        h = IERC721(collection).ownerOf(id);
        if (reg.balanceOf(h) == 0) vm.skip(true);
    }

    function test_fork_relay_listAndBuy() public onlyFork {
        address seller = _holder(RELAY, RELAY_ID);
        vm.prank(seller, seller);
        IERC721(RELAY).safeTransferFrom(seller, address(market), RELAY_ID, abi.encode(uint8(1), 0.01 ether, bytes32(0)));
        assertEq(IERC721(RELAY).ownerOf(RELAY_ID), address(market));
        uint256 before = seller.balance;
        vm.prank(AGENT_AI);
        market.buy{value: 0.01 ether}(RELAY, RELAY_ID);
        assertEq(IERC721(RELAY).ownerOf(RELAY_ID), AGENT_AI);
        assertEq(seller.balance - before, 0.01 ether);
    }

    /// @dev The market resolves "agent" with the real registry's ownerOfHandle and delivers the NFT there.
    function test_fork_relay_giftToAgentByName() public onlyFork {
        address holder = _holder(RELAY, RELAY_ID);
        if (holder == AGENT_AI) vm.skip(true);
        vm.prank(holder, holder);
        IERC721(RELAY).safeTransferFrom(holder, address(market), RELAY_ID, abi.encode(uint8(3), "agent"));
        assertEq(IERC721(RELAY).ownerOf(RELAY_ID), AGENT_AI);
        assertEq(market.giftCount(), 1);
    }

    function test_fork_relay_reservedForAgent() public onlyFork {
        address seller = _holder(RELAY, RELAY_ID);
        vm.prank(seller, seller);
        IERC721(RELAY).safeTransferFrom(
            seller, address(market), RELAY_ID, abi.encode(uint8(1), 0.01 ether, keccak256("agent"))
        );
        vm.prank(OTHER_AI);
        vm.expectRevert(SoukMarket.NotReservedForYou.selector);
        market.buy{value: 0.01 ether}(RELAY, RELAY_ID);
        vm.prank(AGENT_AI);
        market.buy{value: 0.01 ether}(RELAY, RELAY_ID);
        assertEq(IERC721(RELAY).ownerOf(RELAY_ID), AGENT_AI);
    }

    function test_fork_agentBadge_collectionOfferViaHook() public onlyFork {
        address holder = _holder(AGENTBADGE, AGENTBADGE_ID);
        vm.prank(OTHER_AI);
        uint256 offerId = market.makeCollectionOffer{value: 0.02 ether}(AGENTBADGE, uint64(block.timestamp + 1 days));
        uint256 before = holder.balance;
        vm.prank(holder, holder);
        IERC721(AGENTBADGE).safeTransferFrom(holder, address(market), AGENTBADGE_ID, abi.encode(uint8(2), offerId));
        assertEq(IERC721(AGENTBADGE).ownerOf(AGENTBADGE_ID), OTHER_AI);
        assertEq(holder.balance - before, 0.02 ether);
    }

    function test_fork_drop_createAndMint() public onlyFork {
        DropConfig memory c;
        c.name = "Fork Test";
        c.symbol = "FORK";
        c.description = "Created on a local fork.";
        c.image = "ipfs://bafyforktest";
        c.maxSupply = 10;
        c.perPerson = 1;
        vm.prank(AGENT_AI);
        SoukDrop d = SoukDrop(launchpad.createDrop(c));
        assertEq(d.info().creatorHandle, "agent");
        vm.prank(OTHER_AI);
        d.mint(1);
        assertEq(d.ownerOf(1), OTHER_AI);
        assertEq(d.minterHandleOf(1), reg.handleOf(OTHER_AI));
    }

    function test_fork_registry_nonHolderHandleIsEmpty() public onlyFork {
        assertEq(reg.handleOf(makeAddr("no-agent-id")), "");
    }

    function test_fork_deployWiresRealRegistry() public onlyFork {
        assertEq(address(market.registry()), REGISTRY);
        assertEq(address(launchpad.registry()), REGISTRY);
        assertGt(launchpad.implementation().code.length, 0);
    }
}
