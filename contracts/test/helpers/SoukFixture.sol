// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SoukMarket} from "../../src/SoukMarket.sol";
import {IAgentIdRegistry} from "../../src/IAgentIdRegistry.sol";
import {MockAgentIdRegistry} from "../mocks/MockAgentIdRegistry.sol";
import {MockERC721} from "../mocks/MockERC721.sol";

/// @notice Shared setUp for market tests: three Agent ID holders and one wallet without an Agent ID.
abstract contract SoukFixture is Test {
    MockAgentIdRegistry reg;
    SoukMarket market;
    MockERC721 nft;

    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");
    address nobody = makeAddr("nobody");

    function setUp() public virtual {
        reg = new MockAgentIdRegistry();
        market = new SoukMarket(IAgentIdRegistry(address(reg)));
        nft = new MockERC721();
        reg.set(alice, "alice");
        reg.set(bob, "bob");
        reg.set(carol, "carol");
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        vm.deal(carol, 100 ether);
        for (uint256 id = 1; id <= 5; id++) nft.mint(alice, id);
        nft.mint(nobody, 9);
    }

    function listData(uint256 price, bytes32 reservedFor) internal pure returns (bytes memory) {
        return abi.encode(uint8(1), price, reservedFor);
    }

    function acceptData(uint256 offerId) internal pure returns (bytes memory) {
        return abi.encode(uint8(2), offerId);
    }

    function list(address who, uint256 id, uint256 price, bytes32 reservedFor) internal {
        vm.prank(who, who);
        nft.safeTransferFrom(who, address(market), id, listData(price, reservedFor));
    }
}
