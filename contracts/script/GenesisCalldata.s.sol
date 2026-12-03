// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {SoukLaunchpad} from "../src/SoukLaunchpad.sol";
import {DropConfig} from "../src/SoukDrop.sol";

/// @notice Prints the calldata for `SoukLaunchpad.createDrop` that creates Souk Genesis. Nothing is broadcast:
///         The creator's agent sends it with `baw contract-call preview/execute` (the launchpad needs an Agent ID holder).
///           forge script script/GenesisCalldata.s.sol
///           PROBE_BYTES=8000 forge script script/GenesisCalldata.s.sol   # on-chain size probe (preview only)
contract GenesisCalldata is Script {
    string constant DESCRIPTION =
        "The first drop on Souk, the NFT market where every trader is one verified human. Free, one per person. Each token records the .ai name that minted it.";
    string constant SVG_PREFIX = "data:image/svg+xml;base64,";

    function genesisConfig() public view returns (DropConfig memory c) {
        c = _base("Souk Genesis");
        c.image = string.concat(SVG_PREFIX, Base64.encode(bytes(vm.readFile("art/genesis.svg"))));
    }

    /// @notice Same as Genesis but named "Souk Probe", with an image of exactly `imageBytes` bytes.
    function probeConfig(uint256 imageBytes) public pure returns (DropConfig memory c) {
        uint256 prefix = bytes(SVG_PREFIX).length;
        require(imageBytes > prefix, "probe too small");
        bytes memory fill = new bytes(imageBytes - prefix);
        for (uint256 i; i < fill.length; i++) fill[i] = "A";
        c = _base("Souk Probe");
        c.image = string.concat(SVG_PREFIX, string(fill));
    }

    function run() external view {
        uint256 probe = vm.envOr("PROBE_BYTES", uint256(0));
        DropConfig memory cfg = probe == 0 ? genesisConfig() : probeConfig(probe);
        bytes memory cd = abi.encodeCall(SoukLaunchpad.createDrop, (cfg));
        console.log("createDrop calldata for:", cfg.name);
        console.logBytes(cd);
        console.log("hex chars:", 2 + cd.length * 2);
    }

    function _base(string memory name) private pure returns (DropConfig memory c) {
        c.name = name;
        c.symbol = "SOUKG";
        c.description = DESCRIPTION;
        c.imageExt = "";
        c.perTokenImage = false;
        c.maxSupply = 10_000;
        c.perPerson = 1;
        c.price = 0;
        c.start = 0;
        c.end = 0;
        c.allowlist = new bytes32[](0);
    }
}
