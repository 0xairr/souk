// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console} from "forge-std/Test.sol";
import {SoukBids, Bid} from "../../src/SoukBids.sol";
import {BidsFixture} from "./BidsFixture.sol";

/// @notice Pessimistic gas for accept(): every account cooled, plus intrinsic and calldata. Run with -vv for the table.
contract BidsGasTest is BidsFixture {
    function _calldataGas(bytes memory d) internal pure returns (uint256 g) {
        for (uint256 i; i < d.length; i++) g += d[i] == 0 ? 4 : 16;
    }

    function _measure(uint256 n, bool collection) internal returns (uint256 g) {
        Bid memory b = collection ? collectionBid(alice, n, 0.1 ether) : itemBid(alice, 1, 0.1 ether);
        bytes memory sig = sign(b);
        uint256[] memory ids = new uint256[](n);
        for (uint256 i; i < n; i++) ids[i] = i + 1;
        approveIds(bob, ids);
        vm.cool(address(bids));
        vm.cool(address(A));
        vm.cool(address(wbnb));
        vm.cool(address(reg));
        vm.cool(alice);
        vm.cool(bob);
        vm.prank(bob);
        uint256 g0 = gasleft();
        bids.accept(b, sig, ids);
        g = g0 - gasleft() + 21_000 + _calldataGas(abi.encodeCall(SoukBids.accept, (b, sig, ids)));
        assertLt(g, 15_000_000);
    }

    function test_gas_item() public {
        console.log("accept item bid (1 token):", _measure(1, false));
    }

    function test_gas_collection_1() public {
        console.log("accept collection bid, 1 token:", _measure(1, true));
    }

    function test_gas_collection_5() public {
        console.log("accept collection bid, 5 tokens:", _measure(5, true));
    }

    function test_gas_collection_20() public {
        console.log("accept collection bid, 20 tokens (max per call):", _measure(20, true));
    }

    function test_gas_cancel_and_cancelAll() public {
        Bid memory b = itemBid(alice, 1, 1 ether);
        vm.prank(alice);
        uint256 g0 = gasleft();
        bids.cancel(b);
        console.log("cancel (exec only):", g0 - gasleft());
        vm.prank(alice);
        g0 = gasleft();
        bids.cancelAll();
        console.log("cancelAll (exec only):", g0 - gasleft());
    }
}
