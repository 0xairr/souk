// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {SoukBarter} from "../src/SoukBarter.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";
import {MockAgentIdRegistry} from "../test/mocks/MockAgentIdRegistry.sol";
import {MockERC721} from "../test/mocks/MockERC721.sol";
import {MockWBNB} from "../test/mocks/MockWBNB.sol";

/// @notice LOCAL ANVIL ONLY. Measures real transaction gas (receipts) for create/fill at 1x1, 4x4, 8x8, exact and
///         wildcard. Uses unlocked anvil accounts; no keys involved.
///   anvil --auto-impersonate &
///   cast rpc anvil_setBalance 0x00000000000000000000000000000000000a11ce 0x56BC75E2D63100000; cast rpc anvil_setBalance 0x0000000000000000000000000000000000000b0b 0x56BC75E2D63100000
///   forge script script/GasProbe.s.sol --rpc-url http://127.0.0.1:8545 --broadcast --unlocked --sender 0x00000000000000000000000000000000000a11ce
///   then read gasUsed from broadcast/GasProbe.s.sol/31337/run-latest.json
contract GasProbe is Script {
    address constant ALICE = address(0xA11CE);
    address constant BOB = address(0xB0B);

    function run() external {
        require(block.chainid == 31337, "local anvil only");
        vm.startBroadcast(ALICE);
        MockAgentIdRegistry reg = new MockAgentIdRegistry();
        MockWBNB wbnb = new MockWBNB();
        SoukBarter barter = new SoukBarter(IAgentIdRegistry(address(reg)), address(wbnb));
        wbnb.deposit{value: 1 ether}();
        wbnb.approve(address(barter), type(uint256).max);
        MockERC721 a = new MockERC721();
        MockERC721 b = new MockERC721();
        reg.set(ALICE, "alice");
        reg.set(BOB, "bob");
        for (uint256 i = 1; i <= 26; i++) {
            a.mint(ALICE, i);
            b.mint(BOB, i);
        }
        vm.stopBroadcast();
        vm.startBroadcast(BOB);
        wbnb.deposit{value: 1 ether}();
        wbnb.approve(address(barter), type(uint256).max);
        vm.stopBroadcast();

        uint256 next = 1;
        uint256[7] memory sizes = [uint256(1), 4, 8, 1, 4, 8, 1];
        for (uint256 s; s < 6; s++) {
            uint256 n = sizes[s];
            bool wildcard = s >= 3;
            SoukBarter.Offer memory o;
            o.maker = ALICE;
            o.expiry = uint64(block.timestamp + 7 days);
            o.give = new SoukBarter.Asset[](n);
            o.want = new SoukBarter.Asset[](n);
            uint256[] memory ids = new uint256[](n);
            for (uint256 i; i < n; i++) {
                o.give[i] = SoukBarter.Asset(address(a), next + i, false);
                o.want[i] = wildcard ? SoukBarter.Asset(address(b), 0, true) : SoukBarter.Asset(address(b), next + i, false);
                ids[i] = next + i;
            }
            if (s == 2) {
                o.giveValue = 0.01 ether;
                o.wantValue = 0.005 ether;
            }
            next += n;
            vm.startBroadcast(ALICE);
            uint256 id = barter.create(o);
            for (uint256 i; i < n; i++) a.approve(address(barter), o.give[i].tokenId);
            vm.stopBroadcast();
            vm.startBroadcast(BOB);
            for (uint256 i; i < n; i++) b.approve(address(barter), ids[i]);
            barter.fill(id, o, ids);
            vm.stopBroadcast();
        }
    }
}
