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
    uint8 public constant GIFT = 3;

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

    struct Offer {
        address maker;
        uint64 expiry; // live while block.timestamp < expiry
        bool anyToken; // collection offer: any token of `collection`
        bool open;
        address collection;
        uint256 tokenId; // ignored when anyToken
        uint256 amount; // wei held by this contract
    }

    /// @notice One completed trade. For an accepted offer, `seller` is the taker and `buyer` the offer maker.
    struct Sale {
        address collection;
        uint256 tokenId;
        address seller;
        address buyer;
        uint256 price;
        uint64 time;
        bool viaOffer;
    }

    /// @notice An NFT given to a .ai name. `to` is whoever owned that name at the time.
    struct Gift {
        address collection;
        uint256 tokenId;
        address from;
        address to;
        uint64 time;
    }

    uint64 public constant MAX_OFFER_DURATION = 30 days;

    IAgentIdRegistry public immutable registry;

    mapping(address collection => mapping(uint256 tokenId => Listing)) private _listings;
    Key[] private _active;
    mapping(bytes32 key => uint256 indexPlusOne) private _activeIndex;

    /// @notice BNB waiting for an address whose direct payment failed; claim with `withdraw()`.
    mapping(address => uint256) public owed;
    /// @notice Completed trades (as buyer or seller, including accepted offers) per address.
    mapping(address => uint256) public trades;

    Sale[] private _sales;
    Gift[] private _gifts;
    Offer[] private _offers;
    uint256[] private _openOffers;
    mapping(uint256 offerId => uint256 indexPlusOne) private _openIndex;

    event Listed(
        address indexed collection, uint256 indexed tokenId, address indexed seller, uint256 price, bytes32 reservedFor
    );
    event PriceChanged(address indexed collection, uint256 indexed tokenId, uint256 price);
    event Gifted(address indexed collection, uint256 indexed tokenId, address indexed from, address to, string toHandle);
    event Cancelled(address indexed collection, uint256 indexed tokenId, address indexed seller);
    event Sold(
        address indexed collection, uint256 indexed tokenId, address indexed seller, address buyer, uint256 price
    );
    event OfferMade(
        uint256 indexed offerId,
        address indexed maker,
        address indexed collection,
        uint256 tokenId,
        bool anyToken,
        uint256 amount,
        uint64 expiry
    );
    event OfferCancelled(uint256 indexed offerId);
    event OfferAccepted(
        uint256 indexed offerId,
        address indexed collection,
        uint256 indexed tokenId,
        address seller,
        address maker,
        uint256 amount
    );
    event Credited(address indexed to, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);

    error NotOwnerSending();
    error BadData();
    error NotReceived();
    error ZeroPrice();
    error NotListed();
    error NotSeller();
    error WrongPayment();
    error OwnListing();
    error NotReservedForYou();
    error NothingOwed();
    error PaymentFailed();
    error BadExpiry();
    error ZeroAmount();
    error OfferNotOpen();
    error OfferExpired();
    error OfferMismatch();
    error OwnOffer();
    error NotYourOffer();
    error UnknownName();
    error SelfGift();

    constructor(IAgentIdRegistry registry_) {
        registry = registry_;
    }

    // ---------------------------------------------------------------- listing

    /// @dev `msg.sender` is the collection. The owner must send the token themselves, from their own wallet:
    ///      operator == from == tx.origin. A collection is untrusted (anyone can deploy one that calls this hook
    ///      with any `from`), so `tx.origin` is what proves `from` really acted. Consequence: contract wallets
    ///      cannot list or accept offers through the hook; Agent ID holders' Agentic Wallets are EOAs.
    function onERC721Received(address operator, address from, uint256 tokenId, bytes calldata data)
        external
        nonReentrant
        returns (bytes4)
    {
        if (operator != from || tx.origin != from) revert NotOwnerSending();
        if (data.length < 32) revert BadData();
        if (IERC721(msg.sender).ownerOf(tokenId) != address(this)) revert NotReceived();
        AgentIdLib.handle(registry, from);
        // The token just arrived from its owner's wallet, so any listing record for it is stale (it left escrow
        // without a sale or cancel, e.g. moved by a collection admin). Clear it before LIST, ACCEPT or GIFT.
        _clearStale(msg.sender, tokenId);

        uint256 action = abi.decode(data[:32], (uint256));
        if (action == LIST && data.length == 96) {
            (, uint256 price, bytes32 reservedFor) = abi.decode(data, (uint8, uint256, bytes32));
            _list(msg.sender, tokenId, from, price, reservedFor);
        } else if (action == ACCEPT && data.length == 64) {
            (, uint256 offerId) = abi.decode(data, (uint8, uint256));
            _fillOffer(offerId, msg.sender, tokenId, from);
        } else if (action == GIFT && data.length >= 128 && data.length <= 160) {
            (, string memory toHandle) = abi.decode(data, (uint8, string));
            _gift(msg.sender, tokenId, from, toHandle);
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

    // ---------------------------------------------------------------- buying

    /// @notice Buy a listed NFT for exactly its price. A reserved listing can only be bought by the named `.ai`.
    function buy(address collection, uint256 tokenId) external payable nonReentrant {
        Listing memory l = _listings[collection][tokenId];
        if (l.seller == address(0)) revert NotListed();
        if (msg.value != l.price) revert WrongPayment();
        string memory buyerHandle = AgentIdLib.handle(registry, msg.sender);
        if (msg.sender == l.seller) revert OwnListing();
        if (l.reservedFor != 0 && AgentIdLib.labelhash(buyerHandle) != l.reservedFor) revert NotReservedForYou();

        _unlist(collection, tokenId);
        trades[l.seller]++;
        trades[msg.sender]++;
        _sales.push(Sale(collection, tokenId, l.seller, msg.sender, l.price, uint64(block.timestamp), false));
        emit Sold(collection, tokenId, l.seller, msg.sender, l.price);
        IERC721(collection).transferFrom(address(this), msg.sender, tokenId);
        _pay(l.seller, l.price);
    }

    /// @notice Claim BNB credited to you after a direct payment to you failed.
    function withdraw() external nonReentrant {
        uint256 amount = owed[msg.sender];
        if (amount == 0) revert NothingOwed();
        owed[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert PaymentFailed();
        emit Withdrawn(msg.sender, amount);
    }

    // ---------------------------------------------------------------- offers

    /// @notice Offer `msg.value` for one token. Accept by sending the token with ACCEPT data, or `acceptOffer` if listed.
    function makeOffer(address collection, uint256 tokenId, uint64 expiry)
        external
        payable
        nonReentrant
        returns (uint256)
    {
        return _makeOffer(collection, tokenId, false, expiry);
    }

    /// @notice Offer `msg.value` for any one token of `collection`.
    function makeCollectionOffer(address collection, uint64 expiry) external payable nonReentrant returns (uint256) {
        return _makeOffer(collection, 0, true, expiry);
    }

    /// @notice The maker can cancel any time; anyone can once it has expired. The BNB always goes back to the maker.
    function cancelOffer(uint256 offerId) external nonReentrant {
        Offer storage o = _openOffer(offerId);
        if (msg.sender != o.maker && block.timestamp < o.expiry) revert NotYourOffer();
        _closeOffer(offerId);
        emit OfferCancelled(offerId);
        _pay(o.maker, o.amount);
    }

    /// @notice Accept an offer for a token you have listed here; the listing is removed.
    function acceptOffer(uint256 offerId, uint256 tokenId) external nonReentrant {
        address collection = _openOffer(offerId).collection;
        _requireSeller(collection, tokenId);
        _unlist(collection, tokenId);
        _fillOffer(offerId, collection, tokenId, msg.sender);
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

    function giftCount() external view returns (uint256) {
        return _gifts.length;
    }

    /// @notice NFTs given to .ai names, oldest first.
    function gifts(uint256 offset, uint256 limit) external view returns (Gift[] memory page, uint256 total) {
        total = _gifts.length;
        uint256 n = _pageSize(total, offset, limit);
        page = new Gift[](n);
        for (uint256 i; i < n; i++) page[i] = _gifts[offset + i];
    }

    function saleCount() external view returns (uint256) {
        return _sales.length;
    }

    /// @notice Completed trades, oldest first (index 0 = the first sale ever).
    function sales(uint256 offset, uint256 limit) external view returns (Sale[] memory page, uint256 total) {
        total = _sales.length;
        uint256 n = _pageSize(total, offset, limit);
        page = new Sale[](n);
        for (uint256 i; i < n; i++) page[i] = _sales[offset + i];
    }

    function getOffer(uint256 offerId) external view returns (Offer memory) {
        return _offers[offerId];
    }

    function offerCount() external view returns (uint256) {
        return _offers.length;
    }

    /// @notice Page through open offers (including expired ones not yet refunded). Order is not stable.
    function openOffers(uint256 offset, uint256 limit)
        external
        view
        returns (uint256[] memory ids, Offer[] memory page, uint256 total)
    {
        total = _openOffers.length;
        uint256 n = _pageSize(total, offset, limit);
        ids = new uint256[](n);
        page = new Offer[](n);
        for (uint256 i; i < n; i++) {
            ids[i] = _openOffers[offset + i];
            page[i] = _offers[ids[i]];
        }
    }

    // ---------------------------------------------------------------- internals

    function _makeOffer(address collection, uint256 tokenId, bool anyToken, uint64 expiry)
        private
        returns (uint256 offerId)
    {
        AgentIdLib.handle(registry, msg.sender);
        if (msg.value == 0) revert ZeroAmount();
        if (expiry <= block.timestamp || expiry > block.timestamp + MAX_OFFER_DURATION) revert BadExpiry();
        offerId = _offers.length;
        _offers.push(Offer(msg.sender, expiry, anyToken, true, collection, tokenId, msg.value));
        _openOffers.push(offerId);
        _openIndex[offerId] = _openOffers.length;
        emit OfferMade(offerId, msg.sender, collection, tokenId, anyToken, msg.value, expiry);
    }

    /// @dev The market holds the token when this runs (it arrived through the hook, or was listed here).
    function _fillOffer(uint256 offerId, address collection, uint256 tokenId, address taker) private {
        Offer storage o = _openOffer(offerId);
        if (block.timestamp >= o.expiry) revert OfferExpired();
        if (o.collection != collection || (!o.anyToken && o.tokenId != tokenId)) revert OfferMismatch();
        if (taker == o.maker) revert OwnOffer();
        AgentIdLib.handle(registry, taker);

        _closeOffer(offerId);
        trades[taker]++;
        trades[o.maker]++;
        _sales.push(Sale(collection, tokenId, taker, o.maker, o.amount, uint64(block.timestamp), true));
        emit OfferAccepted(offerId, collection, tokenId, taker, o.maker, o.amount);
        IERC721(collection).transferFrom(address(this), o.maker, tokenId);
        _pay(taker, o.amount);
    }

    function _openOffer(uint256 offerId) private view returns (Offer storage o) {
        if (offerId >= _offers.length || !_offers[offerId].open) revert OfferNotOpen();
        o = _offers[offerId];
    }

    function _closeOffer(uint256 offerId) private {
        _offers[offerId].open = false;
        uint256 i = _openIndex[offerId] - 1;
        uint256 last = _openOffers.length - 1;
        if (i != last) {
            uint256 moved = _openOffers[last];
            _openOffers[i] = moved;
            _openIndex[moved] = i + 1;
        }
        _openOffers.pop();
        delete _openIndex[offerId];
    }

    function _list(address collection, uint256 tokenId, address seller, uint256 price, bytes32 reservedFor) private {
        if (price == 0) revert ZeroPrice();
        _listings[collection][tokenId] = Listing(seller, reservedFor, price);
        _active.push(Key(collection, tokenId));
        _activeIndex[_key(collection, tokenId)] = _active.length;
        emit Listed(collection, tokenId, seller, price, reservedFor);
    }

    /// @dev Give an NFT that just arrived to whoever owns `toHandle` (a .ai name without ".ai"). The name is resolved
    ///      here, on-chain, so the sender never handles the recipient's address. The NFT leaves with
    ///      safeTransferFrom: a recipient contract that can't hold NFTs makes the whole gift revert.
    function _gift(address collection, uint256 tokenId, address from, string memory toHandle) private {
        uint256 len = bytes(toHandle).length;
        if (len == 0 || len > 64) revert BadData();
        address to = registry.ownerOfHandle(toHandle);
        if (to == address(0)) revert UnknownName();
        if (to == from) revert SelfGift();
        _gifts.push(Gift(collection, tokenId, from, to, uint64(block.timestamp)));
        emit Gifted(collection, tokenId, from, to, toHandle);
        IERC721(collection).safeTransferFrom(address(this), to, tokenId);
    }

    /// @dev Drop a listing record left from before the token last left escrow (see onERC721Received).
    function _clearStale(address collection, uint256 tokenId) private {
        address staleSeller = _listings[collection][tokenId].seller;
        if (staleSeller != address(0)) {
            _unlist(collection, tokenId);
            emit Cancelled(collection, tokenId, staleSeller);
        }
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

    /// @dev Push first; if the recipient refuses, keep the BNB for them in `owed` so the trade still completes.
    function _pay(address to, uint256 amount) private {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) {
            owed[to] += amount;
            emit Credited(to, amount);
        }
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
