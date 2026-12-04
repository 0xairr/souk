// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {SoukMarketV2} from "../src/SoukMarketV2.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";

/// @notice Deploys SoukMarketV2 (signed listing orders) to BNB Chain mainnet. It has no owner: the
///         deployer keeps no powers at all, and the registry is immutable once set.
///   forge script script/DeployMarketV2.s.sol --rpc-url https://bsc-rpc.publicnode.com --account deployer \
///     --broadcast --verify --etherscan-api-key $ETHERSCAN_API_KEY
///
/// An Agentic Wallet cannot run forge script. To deploy from one, send the creation code as a plain
/// transaction with no `to`; `constructorArgs()` below is the appended argument.
contract DeployMarketV2 is Script {
    address constant AGENT_ID_REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;

    function constructorArgs() public pure returns (bytes memory) {
        return abi.encode(AGENT_ID_REGISTRY);
    }

    function run() external returns (SoukMarketV2 market) {
        require(block.chainid == 56, "DeployMarketV2: chain id is not 56 (BNB Chain)");
        vm.startBroadcast();
        market = new SoukMarketV2(IAgentIdRegistry(AGENT_ID_REGISTRY));
        vm.stopBroadcast();
        console.log("SoukMarketV2:", address(market));
        console.log("registry:    ", address(market.registry()));
    }
}
