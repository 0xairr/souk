// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {SoukMarket} from "../../src/SoukMarket.sol";

/// @notice A contract party that refuses BNB until `setAccept(true)`, to test the pull-payment fallback.
contract RejectBnb is IERC721Receiver {
    bool public accept;

    function setAccept(bool a) external {
        accept = a;
    }

    function list(IERC721 nft, SoukMarket m, uint256 id, uint256 price) external {
        nft.safeTransferFrom(address(this), address(m), id, abi.encode(uint8(1), price, bytes32(0)));
    }

    function makeOfferFrom(SoukMarket m, address collection, uint256 id, uint64 expiry)
        external
        payable
        returns (uint256)
    {
        return m.makeOffer{value: msg.value}(collection, id, expiry);
    }

    function cancelOfferFrom(SoukMarket m, uint256 offerId) external {
        m.cancelOffer(offerId);
    }

    function withdrawFrom(SoukMarket m) external {
        m.withdraw();
    }

    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        return IERC721Receiver.onERC721Received.selector;
    }

    receive() external payable {
        require(accept, "no BNB please");
    }
}
