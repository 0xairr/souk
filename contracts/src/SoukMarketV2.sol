// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IAgentIdRegistry} from "./IAgentIdRegistry.sol";
import {AgentIdLib} from "./AgentIdLib.sol";

/// @notice A listing the seller signed off-chain. Nothing is escrowed: the seller keeps the NFT and
///         approves this contract for that one token, so the order is only fillable while both hold.
struct Order {
    address seller;
    address collection;
    uint256 tokenId;
    uint256 price; // wei
    bytes32 reservedFor; // 0 = anyone; else keccak256(bytes(handle)) of the only allowed buyer
    uint64 signedAt; // when the seller signed; bounds how long the order can stay fillable
    uint64 expiry;
    uint256 nonce; // per seller, collection and token; single use; the ms clock at build time
}

/// @title Souk market v2: signed listing orders for Agent ID holders on BNB Chain.
/// @notice The seller signs an order and calls `approve(market, tokenId)` for that one token only.
///         This contract never asks for `setApprovalForAll` and never holds an NFT.
contract SoukMarketV2 is ReentrancyGuard {
    /// @notice The longest a single order may stay fillable, measured from its own `signedAt`.
    ///         This bounds one window's LENGTH, not the time since the seller actually signed:
    ///         `signedAt` is a value the seller declares and the chain cannot check it against any
    ///         real signing time, so a seller can date a window far ahead, or sign a row of abutting
    ///         windows in one sitting and stay listed for far longer than 30 days. An independent
    ///         audit proved both. Souk's own API refuses a future-dated `signedAt`, which is what
    ///         closes it in practice; an order built by hand is bounded only by this length.
    uint64 public constant MAX_ORDER_DURATION = 30 days;

    /// @notice An order nonce is the millisecond clock reading when it was built, so nonces rise and
    ///         never collide for one seller. The protocol refuses a nonce further than this ahead of
    ///         the chain's clock: without a ceiling, `type(uint256).max` would retire a token's
    ///         watermark forever and no order for it could ever fill again.
    uint256 public constant MAX_NONCE_SKEW = 1 days;

    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant ORDER_TYPEHASH = keccak256(
        "Order(address seller,address collection,uint256 tokenId,uint256 price,bytes32 reservedFor,uint64 signedAt,uint64 expiry,uint256 nonce)"
    );

    /// @notice One completed sale. Close to the escrow market's record but not identical: that one
    ///         carries a trailing `viaOffer` flag, so the two cannot share a decoder.
    struct Sale {
        address collection;
        uint256 tokenId;
        address seller;
        address buyer;
        uint256 price;
        uint64 time;
    }

    IAgentIdRegistry public immutable registry;

    /// @notice The highest order nonce retired for one of a seller's tokens. An order fills only if its
    ///         nonce is above this, so retiring one nonce retires every order older than it. Only rises.
    mapping(address seller => mapping(address collection => mapping(uint256 tokenId => uint256))) public spentUpTo;
    /// @notice Completed trades (as buyer or seller) per address.
    mapping(address => uint256) public trades;

    Sale[] private _sales;

    event Sold(
        address indexed collection, uint256 indexed tokenId, address indexed seller, address buyer, uint256 price
    );
    event OrdersCancelled(address indexed seller, address indexed collection, uint256 indexed tokenId, uint256 upTo);

    error BadSignature();
    error WrongPayment();
    error PaymentFailed();
    error NonceUsed();
    error Expired();
    error ZeroPrice();
    error OwnListing();
    error NotReservedForYou();
    error NotOwner();
    error NotApproved();
    error NotDelivered();
    error BadExpiry();
    error NotStarted();
    error BadNonce();

    constructor(IAgentIdRegistry registry_) {
        registry = registry_;
    }

    /// @notice Retire every order you have signed for this token with a nonce at or below `upTo`.
    /// @dev Scoped to `msg.sender`, so it can only ever retire your own orders, and it only moves
    ///      forward: letting it fall back would revive orders the seller had already killed.
    ///      Relisting at a new price does NOT void the old order by itself. This is what does, and
    ///      it is why repricing costs one transaction rather than being a free signature.
    function cancelOrdersUpTo(address collection, uint256 tokenId, uint256 upTo) external {
        if (upTo == 0 || upTo > nonceCeiling()) revert BadNonce();
        if (upTo <= spentUpTo[msg.sender][collection][tokenId]) revert NonceUsed();
        spentUpTo[msg.sender][collection][tokenId] = upTo;
        emit OrdersCancelled(msg.sender, collection, tokenId, upTo);
    }

    /// @notice The highest nonce the protocol will accept right now: the millisecond clock plus a day
    ///         of tolerance for a signer whose clock runs fast.
    function nonceCeiling() public view returns (uint256) {
        return (block.timestamp + MAX_NONCE_SKEW) * 1000;
    }

    function domainSeparator() public view returns (bytes32) {
        return keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("Souk"), keccak256("2"), block.chainid, address(this)));
    }

    function hashOrder(Order calldata o) public view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                ORDER_TYPEHASH, o.seller, o.collection, o.tokenId, o.price, o.reservedFor, o.signedAt, o.expiry, o.nonce
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
    }

    /// @notice Buy the NFT an order offers, at exactly its price.
    /// @dev Static analysis flags the `transferFrom` below for taking an arbitrary `from`, which is
    ///      normally how a contract drains anyone who approved it. It is safe here only because the
    ///      signature check on the first line proves `o.seller` authorised this exact transfer:
    ///      seller, collection and tokenId are all inside the signed struct hash, and the nonce makes
    ///      the authorisation single use. Remove or weaken that check and this becomes a drainer.
    function fillOrder(Order calldata o, bytes calldata signature) external payable nonReentrant {
        if (ECDSA.recover(hashOrder(o), signature) != o.seller) revert BadSignature();
        if (o.expiry <= o.signedAt || o.expiry - o.signedAt > MAX_ORDER_DURATION) revert BadExpiry();
        if (block.timestamp < o.signedAt) revert NotStarted();
        if (block.timestamp >= o.expiry) revert Expired();
        if (o.nonce == 0 || o.nonce > nonceCeiling()) revert BadNonce();
        if (o.nonce <= spentUpTo[o.seller][o.collection][o.tokenId]) revert NonceUsed();
        if (o.price == 0) revert ZeroPrice();
        if (msg.value != o.price) revert WrongPayment();
        if (msg.sender == o.seller) revert OwnListing();

        // Both sides must hold an Agent ID at the moment of sale, not merely when the order was signed.
        string memory buyerHandle = AgentIdLib.handle(registry, msg.sender);
        AgentIdLib.handle(registry, o.seller);
        if (o.reservedFor != 0 && AgentIdLib.labelhash(buyerHandle) != o.reservedFor) revert NotReservedForYou();

        // Say plainly why a stale order can't fill, instead of letting the collection revert unexplained.
        IERC721 collection = IERC721(o.collection);
        if (collection.ownerOf(o.tokenId) != o.seller) revert NotOwner();
        if (collection.getApproved(o.tokenId) != address(this) && !collection.isApprovedForAll(o.seller, address(this)))
        {
            revert NotApproved();
        }

        // Retire this nonce and every older one before any external call, so no reentrant fill can
        // reuse this order and no older order for this token survives the sale.
        spentUpTo[o.seller][o.collection][o.tokenId] = o.nonce;
        trades[o.seller]++;
        trades[msg.sender]++;
        _sales.push(Sale(o.collection, o.tokenId, o.seller, msg.sender, o.price, uint64(block.timestamp)));
        emit Sold(o.collection, o.tokenId, o.seller, msg.sender, o.price);

        collection.transferFrom(o.seller, msg.sender, o.tokenId);

        // A collection is untrusted code: it can accept `transferFrom` and move nothing. This catches
        // that, so the seller is not paid for an undelivered token. It proves delivery for the length of
        // this call and no longer. A collection that lies about `ownerOf`, or that holds an admin or
        // operator transfer power, can hand the token straight back afterwards — an independent audit
        // demonstrated both, one of them atomically. No marketplace can close that on-chain; it is why
        // Souk vouches for collections off-chain and why `fillOrder` on an unvouched collection is the
        // caller's risk.
        if (collection.ownerOf(o.tokenId) != msg.sender) revert NotDelivered();

        // The escrow market credits `owed` instead of reverting here, because by that point it already
        // held the seller's NFT and the sale had to complete somehow. Nothing is escrowed here, so
        // reverting is the better outcome: the buyer keeps their BNB and the seller keeps their token.
        // A seller is always a key holder (their signature was recovered above), so this is only
        // reachable at all for an EOA that has been given code.
        (bool ok,) = o.seller.call{value: msg.value}("");
        if (!ok) revert PaymentFailed();
    }

    function saleCount() external view returns (uint256) {
        return _sales.length;
    }

    /// @notice Completed trades, oldest first (index 0 = the first sale ever).
    function sales(uint256 offset, uint256 limit) external view returns (Sale[] memory page, uint256 total) {
        total = _sales.length;
        uint256 n = _pageSize(total, offset, limit);
        page = new Sale[](n);
        for (uint256 i; i < n; i++) {
            page[i] = _sales[offset + i];
        }
    }

    function _pageSize(uint256 total, uint256 offset, uint256 limit) private pure returns (uint256) {
        if (offset >= total) return 0;
        uint256 left = total - offset;
        return limit < left ? limit : left;
    }
}
