// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {DropFixture} from "./helpers/DropFixture.sol";
import {SoukLaunchpad} from "../src/SoukLaunchpad.sol";
import {SoukDrop, DropConfig} from "../src/SoukDrop.sol";
import {GenesisCalldata} from "../script/GenesisCalldata.s.sol";

contract GenesisTest is DropFixture {
    GenesisCalldata builder;
    address air = makeAddr("air");

    function setUp() public override {
        super.setUp();
        builder = new GenesisCalldata();
    }

    function test_genesis_svgWithinBudget() public view {
        string memory svg = vm.readFile("art/genesis.svg");
        assertLe(bytes(svg).length, 6000);
        assertEq(vm.indexOf(svg, "<script"), type(uint256).max);
        // The SVG namespace URI is required for an SVG to render as an image; any other "http" is an external reference.
        string memory noNamespace = vm.replace(svg, 'xmlns="http://www.w3.org/2000/svg"', "");
        assertEq(vm.indexOf(noNamespace, "http"), type(uint256).max);
        assertEq(vm.indexOf(svg, "Binance"), type(uint256).max);
        assertEq(vm.indexOf(svg, "BNB"), type(uint256).max);
    }

    function test_genesis_calldataFitsCommandLine() public {
        bytes memory cd = abi.encodeCall(SoukLaunchpad.createDrop, (builder.genesisConfig()));
        emit log_named_uint("Genesis createDrop calldata, hex chars", 2 + cd.length * 2);
        assertLe(2 + cd.length * 2, 30_000); // Windows command line 32,767 chars minus the rest of the baw command
    }

    function test_genesis_createsWorkingDrop() public {
        reg.set(air, "air");
        DropConfig memory cfg = builder.genesisConfig(); // built first: vm.prank applies to the next call only
        vm.prank(air);
        SoukDrop g = SoukDrop(launchpad.createDrop(cfg));
        assertEq(g.name(), "Souk Genesis");
        assertEq(g.symbol(), "SOUKG");
        assertEq(g.info().price, 0);
        assertEq(g.info().perPerson, 1);
        assertEq(g.info().maxSupply, 10_000);
        vm.prank(bob);
        g.mint(1);
        assertEq(vm.indexOf(g.tokenURI(1), "data:application/json;base64,"), 0);
        assertEq(g.minterHandleOf(1), "bob");
    }

    function test_probeConfig_exactSize() public view {
        assertEq(bytes(builder.probeConfig(8000).image).length, 8000);
        assertEq(builder.probeConfig(8000).name, "Souk Probe");
    }
}
