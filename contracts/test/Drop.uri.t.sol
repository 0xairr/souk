// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {DropFixture} from "./helpers/DropFixture.sol";
import {SoukDrop, DropConfig} from "../src/SoukDrop.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";

contract DropUriTest is DropFixture {
    function _uri(string memory json) internal pure returns (string memory) {
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function test_tokenURI_edition() public {
        SoukDrop d = create(alice, editionConfig());
        vm.prank(bob);
        d.mint(1);
        assertEq(
            d.tokenURI(1),
            _uri(
                '{"name":"Cats #1","description":"Nine lives.","image":"ipfs://bafyart","attributes":[{"trait_type":"Minted by","value":"bob.ai"},{"trait_type":"Created by","value":"alice.ai"}]}'
            )
        );
    }

    function test_tokenURI_collection_perTokenImage() public {
        DropConfig memory c = editionConfig();
        c.perTokenImage = true;
        c.image = "ipfs://bafyfolder/";
        c.imageExt = ".png";
        c.perPerson = 2;
        SoukDrop d = create(alice, c);
        vm.prank(bob);
        d.mint(2);
        assertEq(
            d.tokenURI(2),
            _uri(
                '{"name":"Cats #2","description":"Nine lives.","image":"ipfs://bafyfolder/2.png","attributes":[{"trait_type":"Minted by","value":"bob.ai"},{"trait_type":"Created by","value":"alice.ai"}]}'
            )
        );
    }

    function test_tokenURI_onchainSvgPassesThrough() public {
        DropConfig memory c = editionConfig();
        c.image = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=";
        SoukDrop d = create(alice, c);
        vm.prank(carol);
        d.mint(1);
        assertEq(
            d.tokenURI(1),
            _uri(
                '{"name":"Cats #1","description":"Nine lives.","image":"data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=","attributes":[{"trait_type":"Minted by","value":"carol.ai"},{"trait_type":"Created by","value":"alice.ai"}]}'
            )
        );
    }

    function test_tokenURI_revertsForUnminted() public {
        SoukDrop d = create(alice, editionConfig());
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 5));
        d.tokenURI(5);
    }
}
