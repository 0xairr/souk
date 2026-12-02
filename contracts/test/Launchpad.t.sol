// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {DropFixture} from "./helpers/DropFixture.sol";
import {SoukLaunchpad} from "../src/SoukLaunchpad.sol";
import {SoukDrop, DropConfig, DropInfo} from "../src/SoukDrop.sol";
import {AgentIdLib} from "../src/AgentIdLib.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {Vm} from "forge-std/Vm.sol";

contract LaunchpadTest is DropFixture {
    function test_createDrop_clonesAndInitialises() public {
        vm.expectEmit(false, true, false, true, address(launchpad));
        emit SoukLaunchpad.DropCreated(address(0), alice, "alice", "Cats");
        SoukDrop d = create(alice, editionConfig());
        assertTrue(launchpad.isDrop(address(d)));
        assertEq(launchpad.dropCount(), 1);
        assertEq(d.name(), "Cats");
        assertEq(d.symbol(), "CAT");
        DropInfo memory i = d.info();
        assertEq(i.creator, alice);
        assertEq(i.creatorHandle, "alice");
        assertEq(i.description, "Nine lives.");
        assertEq(i.image, "ipfs://bafyart");
        assertEq(i.maxSupply, 100);
        assertEq(i.perPerson, 1);
        assertEq(i.start, block.timestamp);
        assertEq(i.totalMinted, 0);
        assertFalse(i.allowlistOnly);
        assertEq(d.launchpad(), address(launchpad));
    }

    function test_createDrop_revertsWithoutAgentId() public {
        vm.prank(nobody);
        vm.expectRevert(AgentIdLib.NoAgentId.selector);
        launchpad.createDrop(editionConfig());
    }

    function test_initialize_onlyOnce() public {
        SoukDrop d = create(alice, editionConfig());
        vm.expectRevert(SoukDrop.AlreadyInitialized.selector);
        d.initialize(bob, "bob", editionConfig());
        address impl = launchpad.implementation();
        vm.expectRevert(SoukDrop.AlreadyInitialized.selector);
        SoukDrop(impl).initialize(bob, "bob", editionConfig());
    }

    /// @dev Final review I2: a third party must not clone the verified implementation and claim any creator name.
    function test_initialize_onlyByLaunchpad() public {
        SoukDrop fake = SoukDrop(Clones.clone(launchpad.implementation()));
        vm.prank(nobody);
        vm.expectRevert(SoukDrop.NotLaunchpad.selector);
        fake.initialize(nobody, "alice", editionConfig());
    }

    function test_createDrop_allowlistStored() public {
        DropConfig memory c = editionConfig();
        c.allowlist = new bytes32[](2);
        c.allowlist[0] = keccak256("bob");
        c.allowlist[1] = keccak256("carol");
        SoukDrop d = create(alice, c);
        assertTrue(d.info().allowlistOnly);
        assertTrue(d.allowed(keccak256("bob")));
        assertTrue(d.allowed(keccak256("carol")));
        assertFalse(d.allowed(keccak256("alice")));
    }

    function test_createDrop_badConfig_strings() public {
        _expectBad("name", _with("name", ""));
        _expectBad("name", _with("name", 'Say "hi"'));
        _expectBad("name", _with("name", _repeat("n", 65)));
        _expectBad("symbol", _with("symbol", ""));
        _expectBad("symbol", _with("symbol", _repeat("S", 17)));
        _expectBad("description", _with("description", "line1\nline2"));
        _expectBad("description", _with("description", "back\\slash"));
        _expectBad("description", _with("description", _repeat("d", 1001)));
        _expectBad("image", _with("image", ""));
        _expectBad("image", _with("image", "javascript:alert(1)"));
        _expectBad("image", _with("image", "https://x.io/a.png"));
        _expectBad("name", _with("name", unicode"Café")); // printable ASCII only
        _expectBad("description", _with("description", string(abi.encodePacked("tab", bytes1(0x09), "here"))));
        _expectBad("image", _with("image", unicode"ipfs://bafyé"));
        _expectBad("image", _with("image", string.concat("data:image/svg+xml;base64,", _repeat("A", 7168))));
    }

    function test_createDrop_badConfig_collectionAndNumbers() public {
        DropConfig memory c = editionConfig();
        c.perTokenImage = true;
        c.image = "ipfs://bafyfolder";
        c.imageExt = ".png";
        _expectBad("image", c); // folder must end with "/"
        c.image = "data:image/png;base64,AAAA/";
        _expectBad("image", c); // folder must be ipfs://
        c.image = "ipfs://bafyfolder/";
        c.imageExt = "";
        _expectBad("imageExt", c);
        c.imageExt = "png";
        _expectBad("imageExt", c); // must start with "."
        c.imageExt = ".toolongx";
        _expectBad("imageExt", c);

        c = _with("imageExt", ".png"); // edition with an extension
        _expectBad("imageExt", c);

        c = editionConfig();
        c.maxSupply = 0;
        _expectBad("maxSupply", c);
        c.maxSupply = 100_001;
        _expectBad("maxSupply", c);

        c = editionConfig();
        c.perPerson = 0;
        _expectBad("perPerson", c);
        c.perPerson = 101;
        _expectBad("perPerson", c);
        c.maxSupply = 5;
        c.perPerson = 6;
        _expectBad("perPerson", c);

        c = editionConfig();
        c.start = uint64(block.timestamp + 1 days);
        c.end = c.start;
        _expectBad("end", c);
        c.start = 0;
        c.end = uint64(block.timestamp);
        _expectBad("end", c);

        c = editionConfig();
        c.allowlist = new bytes32[](201);
        _expectBad("allowlist", c);
    }

    function test_createDrop_emitsAllowlistChangedForStartingNames() public {
        DropConfig memory c = editionConfig();
        c.allowlist = new bytes32[](2);
        c.allowlist[0] = keccak256("bob");
        c.allowlist[1] = keccak256("carol");
        vm.recordLogs();
        create(alice, c);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 seen;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].topics[0] == SoukDrop.AllowlistChanged.selector) {
                assertEq(logs[i].topics[1], c.allowlist[seen]);
                assertEq(abi.decode(logs[i].data, (bool)), true);
                seen++;
            }
        }
        assertEq(seen, 2);
    }

    function test_createDrop_textAllowsAllPrintableAscii() public {
        create(alice, _with("description", " !#$%&'()*+,-./0123456789:;<=>?@AZ[]^_`az{|}~"));
    }

    function test_createDrop_collectionConfigAccepted() public {
        DropConfig memory c = editionConfig();
        c.perTokenImage = true;
        c.image = "ipfs://bafyfolder/";
        c.imageExt = ".png";
        SoukDrop d = create(alice, c);
        assertTrue(d.info().perTokenImage);
        assertEq(d.info().imageExt, ".png");
    }

    function test_dropsPage() public {
        create(alice, editionConfig());
        create(bob, editionConfig());
        (address[] memory p, uint256 t) = launchpad.dropsPage(1, 5);
        assertEq(t, 2);
        assertEq(p.length, 1);
        (p,) = launchpad.dropsPage(0, type(uint256).max);
        assertEq(p.length, 2);
    }
}
