// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {SoukLaunchpad} from "../src/SoukLaunchpad.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";

/// @notice Deploys Souk to BNB Chain mainnet. Neither contract has an owner: the deployer keeps no powers.
///   forge script script/Deploy.s.sol --rpc-url https://bsc-dataseed.bnbchain.org --account deployer \
///     --broadcast --verify --etherscan-api-key $ETHERSCAN_API_KEY
contract Deploy is Script {
    address constant AGENT_ID_REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;

    function deploy(IAgentIdRegistry reg) public returns (SoukMarket market, SoukLaunchpad launchpad) {
        market = new SoukMarket(reg);
        launchpad = new SoukLaunchpad(reg);
    }

    function run() external {
        require(block.chainid == 56, "Deploy: chain id is not 56 (BNB Chain)");
        vm.startBroadcast();
        (SoukMarket market, SoukLaunchpad launchpad) = deploy(IAgentIdRegistry(AGENT_ID_REGISTRY));
        vm.stopBroadcast();

        console.log("SoukMarket:        ", address(market));
        console.log("SoukLaunchpad:     ", address(launchpad));
        console.log("SoukDrop (impl):   ", launchpad.implementation());

        // Only a real broadcast records addresses; a dry run must not leave simulated ones on disk.
        if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) {
            string memory k = "deployment";
            vm.serializeAddress(k, "market", address(market));
            vm.serializeAddress(k, "launchpad", address(launchpad));
            vm.serializeAddress(k, "dropImplementation", launchpad.implementation());
            vm.serializeUint(k, "chainId", block.chainid);
            string memory json = vm.serializeUint(k, "block", block.number);
            vm.writeJson(json, "deployments/56.json");
        }
    }
}
