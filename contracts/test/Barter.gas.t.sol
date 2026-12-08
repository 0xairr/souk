// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console} from "forge-std/console.sol";
import {SoukBarter} from "../src/SoukBarter.sol";
import {BarterFixture} from "./helpers/BarterFixture.sol";

/// @notice Gas of create() and fill() for 1x1, 4x4 and 8x8, exact and wildcard, with every account and storage slot
///         cooled first (vm.cool) so the numbers reflect a fresh mainnet transaction. Reported numbers add the
///         21,000 intrinsic cost and the calldata cost (EIP-2028: 16 gas per non-zero byte, 4 per zero byte;
///         EIP-7623 floor pricing is ignored, it only binds for calldata-heavy, execution-light txs).
///         Run with: forge test --match-contract BarterGasTest -vv
contract BarterGasTest is BarterFixture {
    uint256 constant AGENTIC_WALLET_CAP = 15_000_000;

    function _calldataGas(bytes memory data) internal pure returns (uint256 g) {
        for (uint256 i; i < data.length; i++) g += data[i] == 0 ? 4 : 16;
    }

    function _cool() internal {
        vm.cool(address(barter));
        vm.cool(address(A));
        vm.cool(address(B));
        vm.cool(address(reg));
        vm.cool(alice);
        vm.cool(bob);
    }

    function _offer(uint256 n, bool wildcard, bool bnb) internal view returns (SoukBarter.Offer memory o) {
        SoukBarter.Asset[] memory give = new SoukBarter.Asset[](n);
        SoukBarter.Asset[] memory want = new SoukBarter.Asset[](n);
        for (uint256 i; i < n; i++) {
            give[i] = exact(address(A), i + 1);
            want[i] = wildcard ? any(address(B)) : exact(address(B), i + 1);
        }
        o = offer(alice, address(0), give, want);
        if (bnb) {
            o.giveValue = 0.1 ether;
            o.wantValue = 0.05 ether;
        }
    }

    function _measure(uint256 n, bool wildcard, bool bnb) internal returns (uint256 createGas, uint256 fillGas) {
        SoukBarter.Offer memory o = _offer(n, wildcard, bnb);
        uint256[] memory ids = new uint256[](n);
        for (uint256 i; i < n; i++) ids[i] = i + 1;

        _cool();
        vm.prank(alice);
        uint256 g0 = gasleft();
        uint256 id = barter.create(o);
        createGas = g0 - gasleft() + 21_000 + _calldataGas(abi.encodeCall(SoukBarter.create, (o)));

        approveAll(o, ids, bob);
        _cool();
        vm.prank(bob);
        g0 = gasleft();
        barter.fill(id, o, ids);
        fillGas = g0 - gasleft() + 21_000 + _calldataGas(abi.encodeCall(SoukBarter.fill, (id, o, ids)));
        assertEq(B.ownerOf(n), alice);
        assertLt(fillGas, AGENTIC_WALLET_CAP);
        assertLt(createGas, AGENTIC_WALLET_CAP);
    }

    function _report(string memory label, uint256 n, bool wildcard, bool bnb) internal {
        (uint256 c, uint256 f) = _measure(n, wildcard, bnb);
        console.log(label);
        console.log("  create:", c);
        console.log("  fill:  ", f);
    }

    function test_gas_exact_1x1() public { _report("exact 1x1", 1, false, false); }
    function test_gas_exact_4x4() public { _report("exact 4x4", 4, false, false); }
    function test_gas_exact_8x8() public { _report("exact 8x8", 8, false, false); }
    function test_gas_wildcard_1x1() public { _report("wildcard 1x1", 1, true, false); }
    function test_gas_wildcard_4x4() public { _report("wildcard 4x4", 4, true, false); }
    function test_gas_wildcard_8x8() public { _report("wildcard 8x8", 8, true, false); }
    function test_gas_exact_8x8_withBnbBothSides() public { _report("exact 8x8 + WBNB both sides", 8, false, true); }

    /// @dev check() is a free eth_call for agents, but it must also fit comfortably.
    function test_gas_check_8x8() public {
        SoukBarter.Offer memory o = _offer(8, true, false);
        uint256 id = create(o);
        uint256[] memory ids = new uint256[](8);
        for (uint256 i; i < 8; i++) ids[i] = i + 1;
        _cool();
        uint256 g0 = gasleft();
        barter.check(id, o, bob, ids);
        console.log("check 8x8 wildcard (execution only):", g0 - gasleft());
    }
}
