// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {SoukBarter} from "../src/SoukBarter.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";

/// @notice Deploys SoukBarter to BNB Chain mainnet. It has no owner: the deployer keeps no powers.
///   Key in an encrypted keystore only:  cast wallet import deployer --interactive
///   Dry run on a local fork first:       anvil --fork-url https://bsc-rpc.publicnode.com
///                                        forge script script/DeployBarter.s.sol --rpc-url http://127.0.0.1:8545
///   Mainnet (the user runs this):        forge script script/DeployBarter.s.sol --rpc-url https://bsc-dataseed.bnbchain.org \
///                                          --account deployer --broadcast --verify --etherscan-api-key $ETHERSCAN_API_KEY
contract DeployBarter is Script {
    address constant AGENT_ID_REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    address constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;

    function deploy(IAgentIdRegistry reg, address wbnb) public returns (SoukBarter barter) {
        barter = new SoukBarter(reg, wbnb);
    }

    function deploy(IAgentIdRegistry reg) public returns (SoukBarter) {
        return deploy(reg, WBNB);
    }

    function run() external {
        require(block.chainid == 56, "BSC mainnet (or a BSC fork) only");
        require(WBNB.code.length != 0, "WBNB missing");
        vm.startBroadcast();
        SoukBarter barter = deploy(IAgentIdRegistry(AGENT_ID_REGISTRY));
        vm.stopBroadcast();
        console.log("SoukBarter:", address(barter));

        // Only a real broadcast records the address; a dry run must not leave a simulated one on disk.
        if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) {
            string memory k = "barter";
            vm.serializeAddress(k, "barter", address(barter));
            vm.serializeUint(k, "chainId", block.chainid);
            string memory json = vm.serializeUint(k, "block", block.number);
            vm.writeJson(json, "deployments/56-barter.json");
        }
    }
}
