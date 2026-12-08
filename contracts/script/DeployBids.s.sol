// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {SoukBids} from "../src/SoukBids.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";

/// @notice Deploys SoukBids to BNB Chain mainnet. No owner: the deployer keeps no powers.
///   Dry run on a local fork first:  anvil --fork-url https://bsc-rpc.publicnode.com --port 8546
///                                   forge script script/DeployBids.s.sol --rpc-url http://127.0.0.1:8546 --account deployer
///   Mainnet (the user runs this):   forge script script/DeployBids.s.sol --rpc-url https://bsc-dataseed.bnbchain.org \
///                                     --account deployer --broadcast --verify --etherscan-api-key $ETHERSCAN_API_KEY
contract DeployBids is Script {
    address constant AGENT_ID_REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    address constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;

    function deploy(IAgentIdRegistry reg, address wbnb) public returns (SoukBids bids) {
        bids = new SoukBids(reg, wbnb);
    }

    function deploy(IAgentIdRegistry reg) public returns (SoukBids) {
        return deploy(reg, WBNB);
    }

    function run() external {
        require(block.chainid == 56, "BSC mainnet (or a BSC fork) only");
        require(WBNB.code.length != 0, "WBNB missing");
        vm.startBroadcast();
        SoukBids bids = deploy(IAgentIdRegistry(AGENT_ID_REGISTRY));
        vm.stopBroadcast();
        console.log("SoukBids:", address(bids));
        if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) {
            string memory k = "bids";
            vm.serializeAddress(k, "bids", address(bids));
            vm.serializeUint(k, "chainId", block.chainid);
            string memory json = vm.serializeUint(k, "block", block.number);
            vm.writeJson(json, "deployments/56-bids.json");
        }
    }
}
