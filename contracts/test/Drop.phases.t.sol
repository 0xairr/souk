// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {DropFixture} from "./helpers/DropFixture.sol";
import {SoukDrop, DropConfig, PhaseConfig, PhaseInfo} from "../src/SoukDrop.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";

/// @notice GTD -> FCFS -> public mint phases, each for its own list of .ai names.
contract DropPhasesTest is DropFixture {
    uint64 t0;

    function setUp() public override {
        super.setUp();
        t0 = uint64(block.timestamp + 1 days);
    }

    function _names(string memory a) internal pure returns (bytes32[] memory n) {
        n = new bytes32[](1);
        n[0] = keccak256(bytes(a));
    }

    function _names(string memory a, string memory b) internal pure returns (bytes32[] memory n) {
        n = new bytes32[](2);
        n[0] = keccak256(bytes(a));
        n[1] = keccak256(bytes(b));
    }

    /// GTD for bob (free, 1), FCFS for carol and bob (0.01, 2), then public (0.02, 1).
    function _threePhase() internal view returns (DropConfig memory c) {
        c = editionConfig();
        c.maxSupply = 10;
        c.perPerson = 1;
        c.price = 0.02 ether;
        c.start = t0 + 2 hours;
        c.phases = new PhaseConfig[](2);
        c.phases[0] = PhaseConfig({kind: 1, start: t0, price: 0, perPerson: 1, names: _names("bob")});
        c.phases[1] = PhaseConfig({kind: 2, start: t0 + 1 hours, price: 0.01 ether, perPerson: 2, names: _names("carol", "bob")});
    }

    function test_phases_runInOrderWithTheirOwnListsPricesAndLimits() public {
        SoukDrop d = create(alice, _threePhase());

        vm.prank(bob);
        vm.expectRevert(SoukDrop.NotStarted.selector);
        d.mint(1);

        vm.warp(t0); // GTD
        (bool started, uint256 idx, uint8 kind) = d.currentPhase();
        assertTrue(started);
        assertEq(idx, 0);
        assertEq(kind, 1);
        vm.prank(carol);
        vm.expectRevert(SoukDrop.NotOnPhaseList.selector);
        d.mint(1);
        vm.prank(bob);
        d.mint(1);
        vm.prank(bob);
        vm.expectRevert(SoukDrop.OverPerPerson.selector);
        d.mint(1);

        vm.warp(t0 + 1 hours); // FCFS: its own limit and price
        vm.prank(alice);
        vm.expectRevert(SoukDrop.NotOnPhaseList.selector);
        d.mint{value: 0.01 ether}(1);
        vm.prank(carol);
        vm.expectRevert(SoukDrop.WrongPayment.selector);
        d.mint{value: 0.02 ether}(1);
        vm.prank(bob);
        d.mint{value: 0.02 ether}(2);

        vm.warp(t0 + 2 hours); // public: any Agent ID
        (, idx, kind) = d.currentPhase();
        assertEq(idx, 2);
        assertEq(kind, 0);
        vm.prank(alice);
        d.mint{value: 0.02 ether}(1);
        vm.deal(nobody, 1 ether);
        vm.prank(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        d.mint{value: 0.02 ether}(1);

        assertEq(d.balanceOf(bob), 3);
        assertEq(d.mintedBy(bob), 3);
        assertEq(d.mintedInPhase(0, bob), 1);
        assertEq(d.mintedInPhase(1, bob), 2);
        assertEq(d.info().totalMinted, 4);
    }

    function test_phases_viewsDescribeTheSchedule() public {
        SoukDrop d = create(alice, _threePhase());
        PhaseInfo[] memory p = d.phases();
        assertEq(p.length, 2);
        assertEq(p[0].kind, 1);
        assertEq(p[0].start, t0);
        assertEq(p[0].names, 1);
        assertEq(p[1].kind, 2);
        assertEq(p[1].price, 0.01 ether);
        assertEq(p[1].perPerson, 2);
        assertEq(p[1].names, 2);
        assertTrue(d.onPhaseList(1, keccak256("carol")));
        assertFalse(d.onPhaseList(0, keccak256("carol")));
    }

    function test_phases_gtdMustFitInSupply() public {
        DropConfig memory c = _threePhase();
        c.maxSupply = 3;
        c.phases[0] = PhaseConfig({kind: 1, start: t0, price: 0, perPerson: 2, names: _names("bob", "carol")}); // 4 > 3
        _expectBad("phases", c);
    }

    function test_phases_badSchedulesAreRefused() public {
        DropConfig memory c = _threePhase();
        c.phases[1].start = t0; // not after the previous phase
        _expectBad("phases", c);

        c = _threePhase();
        c.phases[1].start = c.start; // must end before the main mint starts
        _expectBad("phases", c);

        c = _threePhase();
        c.phases[1].kind = 1; // GTD can only come first
        _expectBad("phases", c);

        c = _threePhase();
        c.phases[0].kind = 3;
        _expectBad("phases", c);

        c = _threePhase();
        c.phases[0].names = new bytes32[](0);
        _expectBad("phases", c);

        c = _threePhase();
        c.phases[0].perPerson = 0;
        _expectBad("phases", c);

        c = _threePhase();
        PhaseConfig[] memory three = new PhaseConfig[](3);
        three[0] = c.phases[0];
        three[1] = c.phases[1];
        three[2] = PhaseConfig({kind: 2, start: t0 + 90 minutes, price: 0, perPerson: 1, names: _names("carol")});
        c.phases = three;
        _expectBad("phases", c);

        c = _threePhase();
        c.start = 0; // a drop with phases needs an explicit main start
        _expectBad("start", c);
    }

    function test_noPhases_behavesExactlyAsBefore() public {
        SoukDrop d = create(alice, editionConfig());
        (bool started, uint256 idx, uint8 kind) = d.currentPhase();
        assertTrue(started);
        assertEq(idx, 0);
        assertEq(kind, 0);
        vm.prank(bob);
        d.mint(1);
        assertEq(d.mintedInPhase(0, bob), 1);
        assertEq(d.phases().length, 0);
    }

    function test_endMint_cannotCancelGtd() public {
        SoukDrop d = create(alice, _threePhase());
        vm.prank(alice);
        vm.expectRevert(SoukDrop.GtdLocked.selector);
        d.endMint(); // before GTD
        vm.warp(t0 + 10 minutes);
        vm.prank(alice);
        vm.expectRevert(SoukDrop.GtdLocked.selector);
        d.endMint(); // during GTD
        vm.warp(t0 + 1 hours);
        vm.prank(alice);
        d.endMint(); // FCFS: allowed
        vm.prank(carol);
        vm.expectRevert(SoukDrop.Ended.selector);
        d.mint{value: 0.01 ether}(1);
    }

    function test_phases_mustLastTenMinutes() public {
        DropConfig memory c = _threePhase();
        c.phases[1].start = t0 + 9 minutes; // GTD would last 9 minutes
        _expectBad("phases", c);
        c = _threePhase();
        c.start = c.phases[1].start + 5 minutes; // FCFS would last 5 minutes
        _expectBad("phases", c);
    }

    function test_names_cappedAt500InTotal() public {
        DropConfig memory c = _threePhase();
        c.allowlist = new bytes32[](498); // + 1 GTD + 2 FCFS = 501
        _expectBad("phases", c);
    }
}
