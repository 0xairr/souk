// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Create2Kit} from "../script/Create2Kit.s.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {SoukLaunchpad} from "../src/SoukLaunchpad.sol";
import {SoukDrop} from "../src/SoukDrop.sol";

/// @notice On a BSC fork: the exact calls an Agentic Wallet will send to the deterministic deployer create working
///         contracts at the predicted addresses, and the gas fits the wallet's 15M cap.
contract Create2KitForkTest is Test {
    function test_fork_walletDeploysThroughTheDeterministicDeployer() public {
        if (block.chainid != 56) {
            vm.skip(true);
            return;
        }
        Create2Kit kit = new Create2Kit();
        address wallet = makeAddr("agentic-wallet");
        vm.deal(wallet, 1 ether);

        bytes memory m = kit.marketInit();
        bytes memory l = kit.launchpadInit();
        address mAddr = kit.predict(m);
        address lAddr = kit.predict(l);
        if (mAddr.code.length == 0) {
            vm.prank(wallet, wallet);
            uint256 g = gasleft();
            (bool ok1,) = kit.PROXY().call(kit.callData(m));
            uint256 gm = g - gasleft();
            vm.prank(wallet, wallet);
            g = gasleft();
            (bool ok2,) = kit.PROXY().call(kit.callData(l));
            uint256 gl = g - gasleft();
            assertTrue(ok1 && ok2);
            emit log_named_uint("market deploy gas", gm);
            emit log_named_uint("launchpad deploy gas", gl);
            assertLt(gm, 14_000_000);
            assertLt(gl, 14_000_000);
        } else {
            // Live on mainnet: the market under salt souk.v1 (2026-12-02), the current launchpad under souk.v3
            // (2026-12-03). Matching addresses mean this source is byte-identical to what is deployed.
            emit log("already deployed on mainnet: checking the live contracts");
            lAddr = kit.predictWith(kit.SALT_V3(), l);
            assertEq(mAddr, 0xF6e40C38adc92b76C62806773e8526d0Af5fa502, "market source differs from the live one");
            assertEq(lAddr, 0x26F74fCf8D58685D88F660b7c839B11A86c054ee, "launchpad source differs from the live v3");
        }

        assertGt(mAddr.code.length, 0);
        assertGt(lAddr.code.length, 0);
        assertEq(address(SoukMarket(mAddr).registry()), kit.REGISTRY());
        SoukLaunchpad lp = SoukLaunchpad(lAddr);
        assertEq(address(lp.registry()), kit.REGISTRY());
        // the implementation was made by the launchpad, so only the launchpad can initialise clones
        assertEq(address(SoukDrop(lp.implementation()).registry()), kit.REGISTRY());
    }
}
