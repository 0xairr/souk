// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../script/Deploy.s.sol";

contract DeployTest is Test {
    function test_run_refusesAnyChainButBnbChain() public {
        Deploy d = new Deploy();
        vm.chainId(1);
        vm.expectRevert(bytes("Deploy: chain id is not 56 (BNB Chain)"));
        d.run();
    }
}
