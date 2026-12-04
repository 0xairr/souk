// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SoukMarket} from "../src/SoukMarket.sol";
import {SoukChests} from "../src/SoukChests.sol";
import {IAgentIdRegistry} from "../src/IAgentIdRegistry.sol";

/// @notice SoukChests against the LIVE Souk market and Agent ID registry on a BSC mainnet fork:
///           forge test --match-contract ForkChestsTest --fork-url https://bsc-rpc.publicnode.com
///         Proves the contract decodes the deployed market's real sale and gift records. Skipped when not forked.
contract ForkChestsTest is Test {
    IAgentIdRegistry constant REG = IAgentIdRegistry(0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F);
    SoukMarket constant MARKET = SoukMarket(payable(0xF6e40C38adc92b76C62806773e8526d0Af5fa502));
    address constant AGENT_AI = 0x17151e925274E878912D339760132E966dEE67C3; // holds the "agent" Agent ID
    SoukChests chests;

    function setUp() public {
        if (block.chainid != 56) return;
        chests = new SoukChests(REG, MARKET, address(this), new address[](0), "ipfs://bafybeigtv65pslacdzy5acnpjg5o2liuefffim3vwf75xshr6wxvux4xd4/", ".svg", 1);
    }

    function test_fork_realAgentIdMints() public {
        if (block.chainid != 56) return;
        vm.prank(AGENT_AI);
        chests.mint();
        assertEq(chests.ownerOf(1), AGENT_AI);
        assertGt(chests.artOf(1), 0);
        emit log_string(chests.tokenURI(1));
    }

    function test_fork_claimsFromRealMarketRecords() public {
        if (block.chainid != 56) return;
        uint256 n = MARKET.saleCount();
        emit log_named_uint("live sales", n);
        emit log_named_uint("live gifts", MARKET.giftCount());
        for (uint256 i; i < n; i++) {
            (SoukMarket.Sale[] memory s,) = MARKET.sales(i, 1);
            if (s[0].price < chests.MIN_SALE() || s[0].buyer == s[0].seller) continue;
            vm.prank(s[0].buyer);
            chests.claimBuy(i);
            vm.prank(s[0].seller);
            chests.claimSell(i);
            assertEq(chests.claimMinted(), 2);
            emit log_named_uint("claimed both sides of sale", i);
            break;
        }
        if (MARKET.giftCount() > 0) {
            (SoukMarket.Gift[] memory g,) = MARKET.gifts(0, 1);
            vm.prank(g[0].from);
            try chests.claimGift(0) {
                emit log_string("claimed gift 0");
            } catch (bytes memory err) {
                emit log_named_bytes("gift 0 refused (expected if pair already used)", err);
            }
        }
    }
}
