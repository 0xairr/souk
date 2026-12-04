// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {SoukLaunchpad} from "../src/SoukLaunchpad.sol";
import {SoukMarketV2} from "../src/SoukMarketV2.sol";

/// @notice Deploy Souk from an Agentic Wallet, which can only call contracts (baw needs a `--to`). The standard
///         deterministic deployer (0x4e59…956C, no owner, on every major chain) CREATE2-deploys whatever creation code
///         it is sent. This writes the two calls' input data to deployments/ and prints the addresses they will create.
///           forge script script/Create2Kit.s.sol
///         Then, from the wallet: to = 0x4e59b44847b379578588920cA78FbF26c0B4956C, value 0, inputData = the file.
contract Create2Kit is Script {
    address public constant PROXY = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    address public constant REGISTRY = 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F;
    bytes32 public constant SALT = keccak256("souk.v1");
    /// @dev Launchpad v2 (drops with a team reserve and an optional one-time reveal). The market is unchanged.
    bytes32 public constant SALT_V2 = keccak256("souk.v2");
    /// @dev Launchpad v3 (no stored minter names, cheaper Agent ID check, ERC-4906). The final launchpad.
    bytes32 public constant SALT_V3 = keccak256("souk.v3");
    /// @dev SoukMarketV2: signed listing orders, the NFT stays in the seller's wallet. Runs beside the
    ///      escrow market, which keeps Souk Chests so the chest claims keep reading its sale log.
    bytes32 public constant SALT_MARKET_V2 = keccak256("souk.market.v2");

    function marketInit() public pure returns (bytes memory) {
        return abi.encodePacked(type(SoukMarket).creationCode, abi.encode(REGISTRY));
    }

    function marketV2Init() public pure returns (bytes memory) {
        return abi.encodePacked(type(SoukMarketV2).creationCode, abi.encode(REGISTRY));
    }

    function launchpadInit() public pure returns (bytes memory) {
        return abi.encodePacked(type(SoukLaunchpad).creationCode, abi.encode(REGISTRY));
    }

    /// @dev The proxy's calldata is just salt ++ creation code.
    function callData(bytes memory init) public pure returns (bytes memory) {
        return abi.encodePacked(SALT, init);
    }

    function predict(bytes memory init) public pure returns (address) {
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), PROXY, SALT, keccak256(init))))));
    }

    function predictWith(bytes32 salt, bytes memory init) public pure returns (address) {
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), PROXY, salt, keccak256(init))))));
    }

    /// @notice Only the v2 launchpad:  forge script script/Create2Kit.s.sol --sig "runV2()"
    function runV2() external {
        bytes memory l = launchpadInit();
        vm.writeFile("deployments/create2-launchpad-v2.hex", vm.toString(abi.encodePacked(SALT_V2, l)));
        console.log("SoukLaunchpad v2 will be:   ", predictWith(SALT_V2, l));
        console.log("launchpad v2 calldata bytes:", abi.encodePacked(SALT_V2, l).length);
    }

    /// @notice Only the v3 launchpad:  forge script script/Create2Kit.s.sol --sig "runV3()"
    function runV3() external {
        bytes memory l = launchpadInit();
        vm.writeFile("deployments/create2-launchpad-v3.hex", vm.toString(abi.encodePacked(SALT_V3, l)));
        console.log("SoukLaunchpad v3 will be:   ", predictWith(SALT_V3, l));
        console.log("launchpad v3 calldata bytes:", abi.encodePacked(SALT_V3, l).length);
    }

    /// @notice Only the signed-order market:  forge script script/Create2Kit.s.sol --sig "runMarketV2()"
    function runMarketV2() external {
        bytes memory m = marketV2Init();
        vm.writeFile("deployments/create2-market-v2.hex", vm.toString(abi.encodePacked(SALT_MARKET_V2, m)));
        console.log("to (deterministic deployer):", PROXY);
        console.log("SoukMarketV2 will be:       ", predictWith(SALT_MARKET_V2, m));
        console.log("market v2 calldata bytes:   ", abi.encodePacked(SALT_MARKET_V2, m).length);
    }

    function run() external {
        bytes memory m = marketInit();
        bytes memory l = launchpadInit();
        vm.writeFile("deployments/create2-market.hex", vm.toString(callData(m)));
        vm.writeFile("deployments/create2-launchpad.hex", vm.toString(callData(l)));
        console.log("to (deterministic deployer):", PROXY);
        console.log("SoukMarket will be:         ", predict(m));
        console.log("SoukLaunchpad will be:      ", predict(l));
        console.log("market calldata bytes:      ", callData(m).length);
        console.log("launchpad calldata bytes:   ", callData(l).length);
    }
}
