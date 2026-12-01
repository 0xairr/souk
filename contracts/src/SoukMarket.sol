// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IAgentIdRegistry} from "./IAgentIdRegistry.sol";
import {AgentIdLib} from "./AgentIdLib.sol";

/// @title Souk market: escrow NFT market for Agent ID holders on BNB Chain.
/// @notice List by sending the NFT here with `safeTransferFrom(owner, market, tokenId, data)`, where
///         `data = abi.encode(uint8(1), uint256 price, bytes32 reservedFor)`. No approvals are ever needed.
///         This contract has no owner, no admin, no fee and no upgrade path. An NFT sent with a plain
///         `transferFrom` (no receive hook) is not listed and cannot be recovered.
contract SoukMarket is IERC721Receiver, ReentrancyGuard {
    uint8 public constant LIST = 1;
    uint8 public constant ACCEPT = 2;

    struct Listing {
        address seller;
        bytes32 reservedFor; // 0 = anyone; else keccak256(bytes(handle)) of the only allowed buyer
        uint256 price; // wei
    }

    struct ListingView {
        address collection;
        uint256 tokenId;
        address seller;
        bytes32 reservedFor;
        uint256 price;
    }

    struct Key {
        address collection;
        uint256 tokenId;
    }

    IAgentIdRegistry public immutable registry;

    mapping(address collection => mapping(uint256 tokenId => Listing)) private _listings;
    Key[] private _active;
    mapping(bytes32 key => uint256 indexPlusOne) private _activeIndex;

    event Listed(
        address indexed collection, uint256 indexed tokenId, address indexed seller, uint256 price, bytes32 reservedFor
    );
    event PriceChanged(address indexed collection, uint256 indexed tokenId, uint256 price);
    event Cancelled(address indexed collection, uint256 indexed tokenId, address indexed seller);

    error NotOwnerSending();
    error BadData();
    error NotReceived();
    error AlreadyListed();
    error ZeroPrice();
    error NotListed();
    error NotSeller();

    constructor(IAgentIdRegistry registry_) {
        registry = registry_;
    }

    // ---------------------------------------------------------------- listing

    /// @dev `msg.sender` is the collection. The owner must send the token themselves (operator == from).
    function onERC721Received(address operator, address from, uint256 tokenId, bytes calldata data)
        external
        nonReentrant
        returns (bytes4)
    {
        if (operator != from) revert NotOwnerSending();
        if (data.length < 32) revert BadData();
        if (IERC721(msg.sender).ownerOf(tokenId) != address(this)) revert NotReceived();
        AgentIdLib.handle(registry, from);

        uint256 action = abi.decode(data[:32], (uint256));
        if (action == LIST && data.length == 96) {
            (, uint256 price, bytes32 reservedFor) = abi.decode(data, (uint8, uint256, bytes32));
            _list(msg.sender, tokenId, from, price, reservedFor);
        } else {
            revert BadData();
        }
        return IERC721Receiver.onERC721Received.selector;
    }

    function cancel(address collection, uint256 tokenId) external nonReentrant {
        Listing memory l = _requireSeller(collection, tokenId);
        _unlist(collection, tokenId);
        emit Cancelled(collection, tokenId, l.seller);
        IERC721(collection).transferFrom(address(this), l.seller, tokenId);
    }

    function setPrice(address collection, uint256 tokenId, uint256 price) external {
        _requireSeller(collection, tokenId);
        if (price == 0) revert ZeroPrice();
        _listings[collection][tokenId].price = price;
        emit PriceChanged(collection, tokenId, price);
    }

    // ---------------------------------------------------------------- views

    function getListing(address collection, uint256 tokenId) external view returns (Listing memory) {
        return _listings[collection][tokenId];
    }

    /// @notice Page through active listings. Order is not stable (removal moves the last entry into the gap).
    function activeListings(uint256 offset, uint256 limit)
        external
        view
        returns (ListingView[] memory page, uint256 total)
    {
        total = _active.length;
        uint256 n = _pageSize(total, offset, limit);
        page = new ListingView[](n);
        for (uint256 i; i < n; i++) {
            Key memory k = _active[offset + i];
            Listing memory l = _listings[k.collection][k.tokenId];
            page[i] = ListingView(k.collection, k.tokenId, l.seller, l.reservedFor, l.price);
        }
    }

    // ---------------------------------------------------------------- internals

    function _list(address collection, uint256 tokenId, address seller, uint256 price, bytes32 reservedFor) private {
        if (_listings[collection][tokenId].seller != address(0)) revert AlreadyListed();
        if (price == 0) revert ZeroPrice();
        _listings[collection][tokenId] = Listing(seller, reservedFor, price);
        _active.push(Key(collection, tokenId));
        _activeIndex[_key(collection, tokenId)] = _active.length;
        emit Listed(collection, tokenId, seller, price, reservedFor);
    }

    function _unlist(address collection, uint256 tokenId) private {
        delete _listings[collection][tokenId];
        bytes32 k = _key(collection, tokenId);
        uint256 i = _activeIndex[k] - 1;
        uint256 last = _active.length - 1;
        if (i != last) {
            Key memory moved = _active[last];
            _active[i] = moved;
            _activeIndex[_key(moved.collection, moved.tokenId)] = i + 1;
        }
        _active.pop();
        delete _activeIndex[k];
    }

    function _requireSeller(address collection, uint256 tokenId) private view returns (Listing memory l) {
        l = _listings[collection][tokenId];
        if (l.seller == address(0)) revert NotListed();
        if (l.seller != msg.sender) revert NotSeller();
    }

    function _key(address collection, uint256 tokenId) private pure returns (bytes32) {
        return keccak256(abi.encode(collection, tokenId));
    }

    /// @dev Number of items from `offset`, at most `limit`, never past `total`; no `offset + limit` overflow.
    function _pageSize(uint256 total, uint256 offset, uint256 limit) private pure returns (uint256) {
        if (offset >= total) return 0;
        uint256 left = total - offset;
        return limit < left ? limit : left;
    }
}
