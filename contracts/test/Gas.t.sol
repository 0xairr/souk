// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {DropFixture} from "./helpers/DropFixture.sol";
import {SoukDrop, DropConfig, PhaseConfig} from "../src/SoukDrop.sol";

/// @notice Every config the contract accepts must fit in one wallet transaction (baw caps gas at 15M).
contract GasLimitsTest is DropFixture {
    uint256 constant WALLET_CAP = 15_000_000;

    function _names(uint256 n, uint256 salt) internal pure returns (bytes32[] memory a) {
        a = new bytes32[](n);
        for (uint256 i; i < n; i++) a[i] = keccak256(abi.encode(salt, i));
    }

    function _gas(DropConfig memory c) internal returns (uint256 used) {
        vm.prank(alice);
        uint256 g = gasleft();
        launchpad.createDrop(c);
        used = g - gasleft();
    }

    function _worst() internal view returns (DropConfig memory c) {
        c = editionConfig();
        c.name = _repeat("N", 64);
        c.symbol = _repeat("S", 16);
        c.description = _repeat("d", 1000);
        c.image = string.concat("data:image/svg+xml;base64,", _repeat("A", MAX_IMAGE_BYTES() - 26));
        c.maxSupply = 100_000;
        c.start = uint64(block.timestamp + 2 days);
        uint256 budget = MAX_NAMES();
        c.allowlist = _names(budget - 2 * (budget / 4), 1);
        c.phases = new PhaseConfig[](2);
        c.phases[0] = PhaseConfig({kind: 1, start: uint64(block.timestamp + 1 days), price: 0, perPerson: 1, names: _names(budget / 4, 2)});
        c.phases[1] = PhaseConfig({kind: 2, start: uint64(block.timestamp + 1 days + 1 hours), price: 0, perPerson: 1, names: _names(budget / 4, 3)});
    }

    function MAX_IMAGE_BYTES() internal view returns (uint256) {
        return SoukDrop(launchpad.implementation()).MAX_IMAGE();
    }

    function MAX_NAMES() internal view returns (uint256) {
        return SoukDrop(launchpad.implementation()).MAX_ALLOWLIST();
    }

    function test_largestAcceptedConfig_fitsInOneWalletTransaction() public {
        DropConfig memory c = _worst();
        // execution + the 21k base + calldata at 16 gas/byte (all bytes counted as non-zero: an upper bound)
        uint256 used = _gas(c) + 21_000 + 16 * (4 + abi.encode(c).length);
        emit log_named_uint("createDrop gas, every limit at its maximum", used);
        assertLt(used, WALLET_CAP - 1_000_000); // keep 1M of headroom for real-chain differences
    }
}
