// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IAgentIdRegistry} from "./IAgentIdRegistry.sol";
import {AgentIdLib} from "./AgentIdLib.sol";

interface IERC721Bids {
    function ownerOf(uint256 tokenId) external view returns (address);
    function getApproved(uint256 tokenId) external view returns (address);
    function transferFrom(address from, address to, uint256 tokenId) external;
}

interface IWBNBBids {
    function balanceOf(address who) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
}

/// @notice A WBNB bid an Agent ID holder signed off-chain (EIP-712). Nothing is escrowed: the bidder keeps the WBNB
///         and approves this contract for it, so the bid is only acceptable while balance and allowance both hold.
///         - item bid:       isCollection = false, tokenId = the token, quantity = 1
///         - collection bid: isCollection = true,  tokenId = 0, quantity = how many tokens of `collection` it buys
///         `price` is WBNB wei per token. `expiry` 0 means no expiry. `salt` makes otherwise identical bids distinct.
///         `counter` must equal counterOf(bidder) at accept, so cancelAll() voids every earlier bid at once.
struct Bid {
    address bidder;
    address collection;
    uint256 tokenId;
    bool isCollection;
    uint256 quantity;
    uint256 price;
    uint64 expiry;
    uint256 salt;
    uint256 counter;
}

/// @title Souk Bids: signed WBNB bids for NFTs, between Agent ID holders on BNB Chain.
/// @notice OpenSea-style offers without escrow. A bidder signs a bid; the NFT's owner accepts it in one transaction
///         after `approve(SoukBids, tokenId)` for each token sold. WBNB moves bidder -> seller and each NFT moves
///         seller -> bidder inside that one call, or nothing moves.
/// @dev    No owner, no admin, no fee (SoukMarketV2 takes none either), no proxy, no upgrade path. This contract
///         never holds an NFT, WBNB or BNB: nothing here is payable and every transfer goes wallet to wallet.
contract SoukBids is ReentrancyGuard {
    uint256 public constant MAX_ACCEPT = 20; // tokens per accept() call
    uint256 public constant MAX_QUANTITY = 1000; // tokens per collection bid

    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant BID_TYPEHASH = keccak256(
        "Bid(address bidder,address collection,uint256 tokenId,bool isCollection,uint256 quantity,uint256 price,uint64 expiry,uint256 salt,uint256 counter)"
    );

    enum Reason {
        Ok, //                  0
        BadSignature, //        1  the signature does not recover to `bidder`
        BadBid, //              2  zero or > 2^128 price, zero/oversized quantity, item bid with quantity != 1, or collection bid with tokenId != 0
        Expired, //             3
        Cancelled, //           4  the bidder cancelled this bid
        Revoked, //             5  the bidder called cancelAll() after signing it (counter is stale)
        FullyFilled, //         6  every unit of the bid is already filled
        BidderNoAgentId, //     7
        SellerNoAgentId, //     8
        SelfAccept, //          9  seller == bidder
        BadTokenIds, //         10 none given, too many, more than the bid's remaining quantity, or an item bid's id differs
        DuplicateToken, //      11 the same token twice
        SellerMissingToken, //  12 the seller does not own a token
        NotApproved, //         13 getApproved(tokenId) != this contract
        BidderWbnbBalance, //   14 bidder's WBNB balance < price * count
        BidderWbnbAllowance //  15 bidder's WBNB allowance to this contract < price * count
    }

    IAgentIdRegistry public immutable registry;
    /// @notice Wrapped BNB (BSC mainnet 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c).
    address public immutable wbnb;

    /// @notice Units of a bid already filled, by bid hash (the EIP-712 digest).
    mapping(bytes32 bidHash => uint256) public filled;
    mapping(bytes32 bidHash => bool) public cancelled;
    mapping(address bidder => uint256) public counterOf;
    uint256 public acceptCount;

    /// @notice What one accept() settled: `total` WBNB for `tokenIds`, with both parties' handles at that moment.
    struct Sale {
        address collection;
        uint256[] tokenIds;
        uint256 unitPrice;
        uint256 total;
        string bidderHandle;
        string sellerHandle;
    }

    event BidAccepted(bytes32 indexed bidHash, address indexed bidder, address indexed seller, Sale sale);
    event BidCancelled(bytes32 indexed bidHash, address indexed bidder);
    event AllBidsCancelled(address indexed bidder, uint256 counter);

    error BadConfig();
    error NotBidder();
    error CannotAccept(Reason reason);
    error NotDelivered(address collection, uint256 tokenId);
    error WbnbTransferFailed();

    constructor(IAgentIdRegistry registry_, address wbnb_) {
        if (address(registry_).code.length == 0 || wbnb_.code.length == 0) revert BadConfig();
        registry = registry_;
        wbnb = wbnb_;
    }

    // ------------------------------------------------------------------ accept

    /// @notice Sell `tokenIds` into a signed bid. Each token needs `approve(this, tokenId)` first. Item bids take
    ///         exactly `[bid.tokenId]`; collection bids take 1..remaining tokens of `bid.collection`.
    /// @dev    The arbitrary `from` in the transfers is safe only because the seller is msg.sender and the bidder's
    ///         signature over this exact bid is recovered before anything moves.
    function accept(Bid calldata bid, bytes calldata signature, uint256[] calldata tokenIds) external nonReentrant {
        bytes32 h = hashBid(bid);
        Reason reason = _validate(bid, h, signature, msg.sender, tokenIds);
        if (reason != Reason.Ok) revert CannotAccept(reason);

        // Effects before any external call.
        filled[h] += tokenIds.length;
        acceptCount++;

        IERC721Bids c = IERC721Bids(bid.collection);
        for (uint256 i; i < tokenIds.length; ++i) c.transferFrom(msg.sender, bid.bidder, tokenIds[i]);
        // Any ERC-721 is accepted, so delivery is proven by ownerOf before the seller is paid.
        for (uint256 i; i < tokenIds.length; ++i) {
            if (_ownerOf(bid.collection, tokenIds[i]) != bid.bidder) revert NotDelivered(bid.collection, tokenIds[i]);
        }
        _payAndLog(bid, h, tokenIds);
    }

    function _payAndLog(Bid calldata bid, bytes32 h, uint256[] calldata tokenIds) private {
        uint256 total = bid.price * tokenIds.length;
        (bool ok, bytes memory ret) = wbnb.call(abi.encodeWithSelector(0x23b872dd, bid.bidder, msg.sender, total));
        if (!ok || (ret.length != 0 && (ret.length < 32 || abi.decode(ret, (uint256)) == 0))) {
            revert WbnbTransferFailed();
        }
        Sale memory sale;
        sale.collection = bid.collection;
        sale.tokenIds = tokenIds;
        sale.unitPrice = bid.price;
        sale.total = total;
        sale.bidderHandle = registry.handleOf(bid.bidder);
        sale.sellerHandle = registry.handleOf(msg.sender);
        emit BidAccepted(h, bid.bidder, msg.sender, sale);
    }

    // ------------------------------------------------------------------ cancel

    /// @notice The bidder voids one bid.
    function cancel(Bid calldata bid) external {
        if (msg.sender != bid.bidder) revert NotBidder();
        bytes32 h = hashBid(bid);
        cancelled[h] = true;
        emit BidCancelled(h, msg.sender);
    }

    /// @notice The caller voids every bid signed so far (their counter rises by one).
    function cancelAll() external {
        emit AllBidsCancelled(msg.sender, ++counterOf[msg.sender]);
    }

    // ------------------------------------------------------------------ views

    /// @notice What accept() would say right now for `seller` selling `tokenIds`. 0 (Ok) means it would succeed.
    function check(Bid calldata bid, bytes calldata signature, address seller, uint256[] calldata tokenIds)
        external
        view
        returns (Reason)
    {
        return _validate(bid, hashBid(bid), signature, seller, tokenIds);
    }

    /// @notice Bidder-side health of a bid, independent of any seller: Ok, or the first reason it is dead or
    ///         unfunded for one more unit (BadSignature, BadBid, Expired, Cancelled, Revoked, FullyFilled,
    ///         BidderNoAgentId, BidderWbnbBalance, BidderWbnbAllowance). The read API stores bids with this.
    function checkBid(Bid calldata bid, bytes calldata signature) external view returns (Reason) {
        bytes32 h = hashBid(bid);
        Reason r = _validateBid(bid, h, signature);
        if (r != Reason.Ok) return r;
        return _validateFunds(bid.bidder, bid.price);
    }

    function remaining(Bid calldata bid) external view returns (uint256) {
        uint256 f = filled[hashBid(bid)];
        return f >= bid.quantity ? 0 : bid.quantity - f;
    }

    function domainSeparator() public view returns (bytes32) {
        return keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("Souk Bids"), keccak256("1"), block.chainid, address(this)));
    }

    /// @notice The EIP-712 digest the bidder signs. Also the bid's id for `filled` and `cancelled`.
    function hashBid(Bid calldata b) public view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                BID_TYPEHASH, b.bidder, b.collection, b.tokenId, b.isCollection, b.quantity, b.price, b.expiry, b.salt, b.counter
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
    }

    // ------------------------------------------------------------------ internals

    function _validateBid(Bid calldata bid, bytes32 h, bytes calldata signature) private view returns (Reason) {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(h, signature);
        if (err != ECDSA.RecoverError.NoError || signer != bid.bidder || signer == address(0)) {
            return Reason.BadSignature;
        }
        if (
            bid.price == 0 || bid.price > type(uint128).max || bid.quantity == 0 || bid.quantity > MAX_QUANTITY
                || (bid.isCollection ? bid.tokenId != 0 : bid.quantity != 1)
        ) return Reason.BadBid;
        if (bid.expiry != 0 && block.timestamp >= bid.expiry) return Reason.Expired;
        if (cancelled[h]) return Reason.Cancelled;
        if (bid.counter != counterOf[bid.bidder]) return Reason.Revoked;
        if (filled[h] >= bid.quantity) return Reason.FullyFilled;
        if (!_hasAgentId(bid.bidder)) return Reason.BidderNoAgentId;
        return Reason.Ok;
    }

    function _validateFunds(address bidder, uint256 total) private view returns (Reason) {
        if (IWBNBBids(wbnb).balanceOf(bidder) < total) return Reason.BidderWbnbBalance;
        if (IWBNBBids(wbnb).allowance(bidder, address(this)) < total) return Reason.BidderWbnbAllowance;
        return Reason.Ok;
    }

    function _validate(Bid calldata bid, bytes32 h, bytes calldata signature, address seller, uint256[] calldata ids)
        private
        view
        returns (Reason)
    {
        Reason r = _validateBid(bid, h, signature);
        if (r != Reason.Ok) return r;
        if (!_hasAgentId(seller)) return Reason.SellerNoAgentId;
        if (seller == bid.bidder) return Reason.SelfAccept;
        uint256 n = ids.length;
        if (n == 0 || n > MAX_ACCEPT || n > bid.quantity - filled[h]) return Reason.BadTokenIds;
        if (!bid.isCollection && ids[0] != bid.tokenId) return Reason.BadTokenIds;
        for (uint256 i; i < n; ++i) {
            for (uint256 j; j < i; ++j) if (ids[j] == ids[i]) return Reason.DuplicateToken;
        }
        for (uint256 i; i < n; ++i) {
            if (_ownerOf(bid.collection, ids[i]) != seller) return Reason.SellerMissingToken;
            if (!_approved(bid.collection, ids[i])) return Reason.NotApproved;
        }
        return _validateFunds(bid.bidder, bid.price * n);
    }

    function _hasAgentId(address who) private view returns (bool) {
        if (registry.balanceOf(who) == 0) return false;
        return bytes(registry.handleOf(who)).length != 0;
    }

    function _ownerOf(address c, uint256 id) private view returns (address) {
        if (c.code.length == 0) return address(0);
        try IERC721Bids(c).ownerOf(id) returns (address owner) {
            return owner;
        } catch {
            return address(0);
        }
    }

    /// @dev Per-token approval only; setApprovalForAll is ignored, matching Souk Barter, so a bid accepted with an
    ///      operator approval granted to some other contract can never be used.
    function _approved(address c, uint256 id) private view returns (bool) {
        if (c.code.length == 0) return false;
        try IERC721Bids(c).getApproved(id) returns (address a) {
            return a == address(this);
        } catch {
            return false;
        }
    }
}
