// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console} from "forge-std/Test.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {SoukBarter} from "../src/SoukBarter.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";
import {DeployBarter} from "../script/DeployBarter.s.sol";

/// @notice Runs against the REAL Agent ID registry and real hackathon NFT collections on a BSC mainnet fork:
///           forge test --match-contract ForkBarterTest --fork-url https://bsc-rpc.publicnode.com
///         Real Agent ID holders are impersonated only inside the local fork. Skipped when not forked (chain id != 56).
contract ForkBarterTest is Test {
    address constant REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    address constant RELAY = 0xDb514D1a00662fdA0Dc531a4Cf69Cd908B7E84a9;
    uint256 constant RELAY_ID = 714;
    address constant AGENTBADGE = 0x126AF9585953004cbB9c5a0B37FC5616DD5F3B43;
    uint256 constant AGENTBADGE_ID = 1007;

    IAgentIdRegistry reg = IAgentIdRegistry(REGISTRY);
    SoukBarter barter;
    address maker; // current holder of Relay #714
    address taker; // current holder of AgentBadge #1007

    modifier onlyFork() {
        if (block.chainid != 56) {
            vm.skip(true);
            return;
        }
        _;
    }

    function setUp() public {
        if (block.chainid != 56) return;
        barter = new DeployBarter().deploy(reg);
        maker = _holder(RELAY, RELAY_ID);
        taker = _holder(AGENTBADGE, AGENTBADGE_ID);
        if (maker == taker) vm.skip(true);
        vm.deal(maker, 1 ether);
        vm.deal(taker, 1 ether);
    }

    address constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;

    function _wrap(address who, uint256 amt, address spender) internal {
        vm.startPrank(who);
        (bool ok,) = WBNB.call{value: amt}(abi.encodeWithSignature("deposit()"));
        require(ok);
        (ok,) = WBNB.call(abi.encodeWithSignature("approve(address,uint256)", spender, amt));
        require(ok);
        vm.stopPrank();
    }

    function _wbnbOf(address who) internal view returns (uint256) {
        (, bytes memory r) = WBNB.staticcall(abi.encodeWithSignature("balanceOf(address)", who));
        return abi.decode(r, (uint256));
    }

    /// @dev The current holder of a real token, skipping the test if they no longer hold an Agent ID.
    function _holder(address collection, uint256 id) internal returns (address h) {
        h = IERC721(collection).ownerOf(id);
        if (reg.balanceOf(h) == 0 || bytes(reg.handleOf(h)).length == 0) vm.skip(true);
    }

    function _one(SoukBarter.Asset memory a) internal pure returns (SoukBarter.Asset[] memory out) {
        out = new SoukBarter.Asset[](1);
        out[0] = a;
    }

    function _ids(uint256 a) internal pure returns (uint256[] memory out) {
        out = new uint256[](1);
        out[0] = a;
    }

    function _offer(address t, bool wildcard) internal view returns (SoukBarter.Offer memory o) {
        o.maker = maker;
        o.taker = t;
        o.expiry = uint64(block.timestamp + 3 days);
        o.nonce = barter.nonceOf(maker);
        o.give = _one(SoukBarter.Asset(RELAY, RELAY_ID, false));
        o.want = _one(wildcard ? SoukBarter.Asset(AGENTBADGE, 0, true) : SoukBarter.Asset(AGENTBADGE, AGENTBADGE_ID, false));
    }

    function test_fork_deployWiresRealRegistry() public onlyFork {
        assertEq(address(barter.registry()), REGISTRY);
        assertEq(barter.wbnb(), WBNB);
    }

    function test_fork_exactSwap_withRealWbnbTopUp() public onlyFork {
        SoukBarter.Offer memory o = _offer(address(0), false);
        o.giveValue = 0.01 ether;
        vm.prank(maker);
        uint256 id = barter.create(o);
        assertEq(uint8(barter.checkMaker(id, o)), uint8(SoukBarter.Reason.MakerNotApproved));
        vm.prank(maker);
        IERC721(RELAY).approve(address(barter), RELAY_ID);
        vm.prank(taker);
        IERC721(AGENTBADGE).approve(address(barter), AGENTBADGE_ID);
        assertEq(uint8(barter.check(id, o, taker, _ids(AGENTBADGE_ID))), uint8(SoukBarter.Reason.MakerWbnbBalance));
        _wrap(maker, 0.01 ether, address(barter));
        assertEq(uint8(barter.check(id, o, taker, _ids(AGENTBADGE_ID))), 0);
        uint256 before = _wbnbOf(taker);
        vm.prank(taker);
        uint256 g = gasleft();
        barter.fill(id, o, _ids(AGENTBADGE_ID));
        console.log("fork 1x1 exact fill execution gas (warm-ish, excl. intrinsic):", g - gasleft());
        assertEq(IERC721(RELAY).ownerOf(RELAY_ID), taker);
        assertEq(IERC721(AGENTBADGE).ownerOf(AGENTBADGE_ID), maker);
        assertEq(_wbnbOf(taker) - before, 0.01 ether);
        assertEq(_wbnbOf(address(barter)), 0);
    }

    function test_fork_targetedWildcardSwap() public onlyFork {
        SoukBarter.Offer memory o = _offer(taker, true);
        vm.prank(maker);
        uint256 id = barter.create(o);
        vm.prank(maker);
        IERC721(RELAY).approve(address(barter), RELAY_ID);
        vm.prank(taker);
        IERC721(AGENTBADGE).approve(address(barter), AGENTBADGE_ID);
        // someone else (a real Agent ID holder) is refused: the offer is targeted
        address other = 0x17151e925274E878912D339760132E966dEE67C3; // handle "agent"
        if (other != taker) {
            assertEq(uint8(barter.check(id, o, other, _ids(AGENTBADGE_ID))), uint8(SoukBarter.Reason.TakerNotAllowed));
        }
        vm.prank(taker);
        barter.fill(id, o, _ids(AGENTBADGE_ID));
        assertEq(IERC721(RELAY).ownerOf(RELAY_ID), taker);
        assertEq(IERC721(AGENTBADGE).ownerOf(AGENTBADGE_ID), maker);
    }

    function test_fork_nonHolderCannotCreateOrFill() public onlyFork {
        address nobody = makeAddr("no-agent-id");
        assertEq(reg.handleOf(nobody), "");
        SoukBarter.Offer memory o = _offer(address(0), true);
        vm.prank(maker);
        uint256 id = barter.create(o);
        assertEq(uint8(barter.check(id, o, nobody, _ids(AGENTBADGE_ID))), uint8(SoukBarter.Reason.TakerNoAgentId));
        o.maker = nobody;
        vm.prank(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        barter.create(o);
    }

    function test_fork_openToOffersSignal_carriesRealHandle() public onlyFork {
        vm.expectEmit(true, true, true, true, address(barter));
        emit SoukBarter.OpenToOffers(maker, RELAY, RELAY_ID, true, "open to swaps", reg.handleOf(maker));
        vm.prank(maker);
        barter.signalOpenToOffers(RELAY, RELAY_ID, true, "open to swaps");
    }
}
