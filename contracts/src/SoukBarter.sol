// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IAgentIdRegistry} from "./IAgentIdRegistry.sol";
import {AgentIdLib} from "./AgentIdLib.sol";

interface IERC165Barter {
    function supportsInterface(bytes4 interfaceId) external view returns (bool);
}

interface IERC721Barter {
    function ownerOf(uint256 tokenId) external view returns (address);
    function getApproved(uint256 tokenId) external view returns (address);
}

interface IWBNBBarter {
    function balanceOf(address who) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
}

/// @title Souk Barter
/// @notice Non-custodial, atomic NFT-for-NFT swaps between Agent ID holders on BNB Chain, with an optional WBNB
///         top-up on either side. Ported from SqueekSwapV2 (Sepolia 0x28eb722a6abbaf3A69BE0FCC6E026b9D0cEFfBF5).
/// @dev    No owner, no admin, no collection registry, no fee, no proxy, no upgrade path. Any ERC-721 works.
///         NFTs never leave their owners' wallets until the fill moves both bundles in one transaction.
///         This contract holds nothing: no NFTs, no WBNB and no BNB (no function is payable). Top-ups are WBNB
///         pulled at fill straight from each payer's own allowance to the other side: the maker's `giveValue`
///         goes maker -> filler and the filler's `wantValue` goes filler -> maker.
///         An offer stays valid only while everything it needs is still in place. If either side moves an NFT,
///         clears an approval, or lets its WBNB balance or allowance drop, check() names the reason and fill()
///         reverts with CannotFill(reason) before anything moves.
///
///         Offer types (they combine freely):
///           - exact:      every want item is a specific {collection, tokenId}
///           - targeted:   `taker` is set, so only that wallet can fill
///           - collection: a want item has `isAny = true` ("any token from collection X"); the filler names the
///                         concrete token ids at fill time in `fillIds`
contract SoukBarter {
    using AgentIdLib for IAgentIdRegistry;

    bytes4 private constant ERC721_INTERFACE_ID = 0x80ac58cd;
    uint256 public constant MAX_ITEMS = 8;
    uint256 public constant MAX_DURATION = 90 days;
    uint256 public constant MAX_NOTE_BYTES = 280;

    enum Status {
        None,
        Open,
        Filled,
        Closed
    }

    enum Reason {
        Ok, //                  0
        NotOpen, //             1  unknown id, already filled, cancelled or reclaimed
        WrongOffer, //          2  the offer body does not hash to records(id).hash
        Expired, //             3
        Revoked, //             4  maker called revokeAll() after creating it
        TakerNotAllowed, //     5  filler is the maker, or not the targeted taker
        TakerNoAgentId, //      6  filler holds no Agent ID (or has an empty handle)
        MakerNoAgentId, //      7  the maker no longer holds an Agent ID
        BadFillIds, //          8  fillIds length != want length, or an exact item's fill id differs
        DuplicateFillToken, //  9  the same token supplied twice, or a supplied token is also on the give side
        TakerMissingToken, //   10 the filler does not own a token it supplies
        TakerNotApproved, //    11 getApproved(tokenId) != this contract, on a filler token
        MakerMissingToken, //   12 the maker moved an offered NFT away
        MakerNotApproved, //    13 the maker cleared or changed an offered NFT's approval
        MakerWbnbBalance, //    14 maker's WBNB balance < giveValue
        MakerWbnbAllowance, //  15 maker's WBNB allowance to this contract < giveValue
        TakerWbnbBalance, //    16 filler's WBNB balance < wantValue
        TakerWbnbAllowance //   17 filler's WBNB allowance to this contract < wantValue
    }

    enum CloseKind {
        Cancelled,
        Expired,
        Revoked
    }

    /// @notice One NFT. On the want side `isAny = true` means "any token of `collection`"; its `tokenId` must be 0.
    struct Asset {
        address collection;
        uint256 tokenId;
        bool isAny;
    }

    struct Offer {
        address maker;
        address taker; //     0 = anyone with an Agent ID
        uint64 expiry;
        uint64 nonce; //      must equal nonceOf(maker) at create and at fill
        uint256 giveValue; // WBNB wei the maker adds; pulled from the maker's allowance at fill, sent to the filler
        uint256 wantValue; // WBNB wei the filler adds; pulled from the filler's allowance at fill, sent to the maker
        Asset[] give; //      1-8 exact NFTs the maker owns
        Asset[] want; //      1-8 NFTs (exact or isAny) the filler provides
    }

    struct Record {
        bytes32 hash; //      keccak256(abi.encode(offer))
        address maker;
        uint64 expiry;
        Status status;
        uint64 nonce;
    }

    /// @notice How an offer ended, set by fill() or by a close. `at` is the block timestamp.
    struct Settlement {
        address filler; // set when filled
        uint64 at; //      0 while open
        CloseKind kind; // meaningful only when status is Closed
    }

    /// @notice One "open to offers" post: the latest state for (maker, collection, tokenId).
    struct SignalKey {
        address maker;
        address collection;
        uint256 tokenId;
    }

    struct SignalState {
        bool open;
        uint64 at;
        string note;
    }

    IAgentIdRegistry public immutable registry;
    /// @notice Wrapped BNB (BSC mainnet 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c).
    address public immutable wbnb;

    mapping(uint256 id => Record) public records;
    mapping(address maker => uint64) public nonceOf;
    uint256 public offerCount;
    // Everything the offer book needs is kept in state, so it can be rebuilt from contract reads alone (public BSC
    // RPCs keep only ~12 h of logs). Events are still emitted for indexers that have them.
    mapping(uint256 id => Offer) private _bodies;
    mapping(uint256 id => uint64) private _createdAt;
    mapping(uint256 id => Settlement) private _settled;
    mapping(uint256 id => uint256[]) private _fillIds;
    SignalKey[] private _signalKeys;
    mapping(bytes32 key => uint256) private _signalIndex; // 1-based index into _signalKeys
    mapping(bytes32 key => SignalState) private _signals;
    uint256 private lockState = 1;

    event OfferCreated(uint256 indexed id, address indexed maker, address indexed taker, Offer offer, string makerHandle);
    event OfferFilled(
        uint256 indexed id, address indexed filler, address indexed maker, uint256[] fillIds, string fillerHandle
    );
    event OfferClosed(uint256 indexed id, address indexed maker, CloseKind kind);
    event Revoked(address indexed maker, uint64 nonce);
    /// @notice A public "open to offers" signal for one NFT. No state is kept; indexers read the event.
    ///         `open = false` withdraws an earlier signal.
    event OpenToOffers(
        address indexed maker, address indexed collection, uint256 indexed tokenId, bool open, string note, string makerHandle
    );

    error BadConfig();
    error NotMaker();
    error SelfTrade();
    error BadExpiry();
    error BadItems();
    error BadNonce();
    error BadCollection(address collection);
    error NotOwner(address collection, uint256 tokenId);
    error BadWantedOwner(address collection, uint256 tokenId);
    error NotOpen();
    error NotReclaimable();
    error NoteTooLong();
    error WbnbTransferFailed(address from, address to, uint256 amount);
    error ReentrantCall();
    error TransferFailed(address collection, uint256 tokenId);
    error TransferInvariantFailed(address collection, uint256 tokenId, address expectedOwner);
    error CannotFill(Reason reason);

    modifier nonReentrant() {
        if (lockState != 1) revert ReentrantCall();
        lockState = 2;
        _;
        lockState = 1;
    }

    constructor(IAgentIdRegistry registry_, address wbnb_) {
        if (address(registry_).code.length == 0 || wbnb_.code.length == 0) revert BadConfig();
        registry = registry_;
        wbnb = wbnb_;
    }

    // ------------------------------------------------------------------ offers

    /// @notice Creates an offer. The maker must hold an Agent ID. Nothing is deposited: for a `giveValue` top-up the
    ///         maker keeps that much WBNB approved to this contract until the offer fills.
    function create(Offer calldata offer) external nonReentrant returns (uint256 id) {
        string memory makerHandle = registry.handle(msg.sender); // reverts NoAgentId
        if (offer.maker != msg.sender) revert NotMaker();
        if (offer.taker == msg.sender) revert SelfTrade();
        if (offer.nonce != nonceOf[msg.sender]) revert BadNonce();
        if (offer.expiry <= block.timestamp || offer.expiry > block.timestamp + MAX_DURATION) revert BadExpiry();
        _checkShape(offer);

        for (uint256 i; i < offer.give.length; ++i) {
            Asset calldata a = offer.give[i];
            _requireErc721(a.collection);
            if (_ownerOf(a.collection, a.tokenId) != msg.sender) revert NotOwner(a.collection, a.tokenId);
        }

        // Exact want items must all sit in one wallet that is not the maker (and is the taker, if one is set).
        address wantedOwner;
        bool haveExact;
        for (uint256 i; i < offer.want.length; ++i) {
            Asset calldata a = offer.want[i];
            _requireErc721(a.collection);
            if (a.isAny) continue;
            address owner = _ownerOf(a.collection, a.tokenId);
            if (owner == address(0) || (haveExact && owner != wantedOwner)) {
                revert BadWantedOwner(a.collection, a.tokenId);
            }
            wantedOwner = owner;
            haveExact = true;
        }
        if (haveExact) {
            if (wantedOwner == msg.sender) revert SelfTrade();
            if (offer.taker != address(0) && wantedOwner != offer.taker) revert BadWantedOwner(address(0), 0);
        }

        id = ++offerCount;
        records[id] = Record({
            hash: keccak256(abi.encode(offer)),
            maker: msg.sender,
            expiry: offer.expiry,
            status: Status.Open,
            nonce: offer.nonce
        });
        _store(id, offer);
        emit OfferCreated(id, msg.sender, offer.taker, offer, makerHandle);
    }

    /// @notice Atomically swaps both bundles. `fillIds[i]` is the token id the filler gives for `want[i]`
    ///         (for an exact item it must equal `want[i].tokenId`). A `wantValue` top-up is pulled in WBNB from the
    ///         filler's allowance. Every precondition is checked before anything moves.
    function fill(uint256 id, Offer calldata offer, uint256[] calldata fillIds) external nonReentrant {
        Reason reason = _validate(id, offer, msg.sender, fillIds);
        if (reason != Reason.Ok) revert CannotFill(reason);
        string memory fillerHandle = registry.handleOf(msg.sender); // non-empty: _validate checked it

        records[id].status = Status.Filled;
        _settled[id] = Settlement({filler: msg.sender, at: uint64(block.timestamp), kind: CloseKind.Cancelled});
        _fillIds[id] = fillIds;

        address maker = offer.maker;
        for (uint256 i; i < offer.want.length; ++i) {
            _transfer(offer.want[i].collection, msg.sender, maker, fillIds[i]);
        }
        for (uint256 i; i < offer.give.length; ++i) {
            _transfer(offer.give[i].collection, maker, msg.sender, offer.give[i].tokenId);
        }
        // Any ERC-721 is accepted, so every transfer is proven by ownerOf afterwards.
        for (uint256 i; i < offer.want.length; ++i) _requireOwner(offer.want[i].collection, fillIds[i], maker);
        for (uint256 i; i < offer.give.length; ++i) {
            _requireOwner(offer.give[i].collection, offer.give[i].tokenId, msg.sender);
        }

        if (offer.giveValue != 0) _pullWbnb(maker, msg.sender, offer.giveValue);
        if (offer.wantValue != 0) _pullWbnb(msg.sender, maker, offer.wantValue);

        emit OfferFilled(id, msg.sender, maker, fillIds, fillerHandle);
    }

    /// @notice The maker closes one open offer (also one invalidated by revokeAll).
    function cancel(uint256 id) external nonReentrant {
        if (msg.sender != records[id].maker) revert NotMaker();
        _close(id, CloseKind.Cancelled);
    }

    /// @notice Anyone may close an offer that has expired or was invalidated by revokeAll(). Nothing is held, so
    ///         this only tidies the record (and the book): no value moves.
    function reclaim(uint256 id) external nonReentrant {
        Record storage r = records[id];
        if (block.timestamp > r.expiry) _close(id, CloseKind.Expired);
        else if (r.status == Status.Open && r.nonce != nonceOf[r.maker]) _close(id, CloseKind.Revoked);
        else revert NotReclaimable();
    }

    /// @notice Invalidates every offer the caller has made so far.
    function revokeAll() external nonReentrant {
        emit Revoked(msg.sender, ++nonceOf[msg.sender]);
    }

    /// @notice Publishes (or withdraws, with open = false) an "open to offers" signal for an NFT the caller owns
    ///         and holds an Agent ID for. Other agents answer with targeted offers. Nothing is stored.
    function signalOpenToOffers(address collection, uint256 tokenId, bool open, string calldata note) external {
        string memory makerHandle = registry.handle(msg.sender);
        if (bytes(note).length > MAX_NOTE_BYTES) revert NoteTooLong();
        if (_ownerOf(collection, tokenId) != msg.sender) revert NotOwner(collection, tokenId);
        bytes32 k = keccak256(abi.encode(msg.sender, collection, tokenId));
        if (_signalIndex[k] == 0) {
            _signalKeys.push(SignalKey({maker: msg.sender, collection: collection, tokenId: tokenId}));
            _signalIndex[k] = _signalKeys.length;
        }
        _signals[k] = SignalState({open: open, at: uint64(block.timestamp), note: note});
        emit OpenToOffers(msg.sender, collection, tokenId, open, note, makerHandle);
    }

    /// @notice What fill() would say right now for `taker` with `fillIds`. 0 (Ok) means it would fill.
    function check(uint256 id, Offer calldata offer, address taker, uint256[] calldata fillIds)
        external
        view
        returns (Reason)
    {
        return _validate(id, offer, taker, fillIds);
    }

    /// @notice Maker-side health of an open offer, independent of any filler: Ok, or the first reason the maker's
    ///         side can no longer fill (NotOpen, WrongOffer, Expired, Revoked, MakerNoAgentId, MakerMissingToken,
    ///         MakerNotApproved, MakerWbnbBalance, MakerWbnbAllowance). Indexers use this to mark offers stale.
    function checkMaker(uint256 id, Offer calldata offer) external view returns (Reason) {
        Reason r = _validateHead(id, offer);
        if (r != Reason.Ok) return r;
        if (!_hasAgentId(offer.maker)) return Reason.MakerNoAgentId;
        return _validateMaker(offer);
    }

    /// @notice Everything known about offer `id`: its record, full body, creation time, how it ended and, once
    ///         filled, the token ids the filler gave. Lets a reader rebuild the book from state alone.
    function offerAt(uint256 id)
        external
        view
        returns (
            Record memory record,
            Offer memory offer,
            uint64 createdAt,
            Settlement memory settled,
            uint256[] memory fillIds
        )
    {
        return (records[id], _bodies[id], _createdAt[id], _settled[id], _fillIds[id]);
    }

    /// @notice How many distinct (maker, collection, tokenId) "open to offers" posts exist (open or withdrawn).
    function signalCount() external view returns (uint256) {
        return _signalKeys.length;
    }

    /// @notice The `i`-th post (0-based) and its latest state.
    function signalAt(uint256 i) external view returns (SignalKey memory key, SignalState memory state) {
        key = _signalKeys[i];
        state = _signals[keccak256(abi.encode(key.maker, key.collection, key.tokenId))];
    }

    /// @notice The hash create() stores, for indexers and agents that want to verify an offer body.
    function hashOffer(Offer calldata offer) external pure returns (bytes32) {
        return keccak256(abi.encode(offer));
    }

    // ------------------------------------------------------------------ internals

    function _validateHead(uint256 id, Offer calldata offer) private view returns (Reason) {
        Record storage r = records[id];
        if (r.status != Status.Open) return Reason.NotOpen;
        if (r.hash != keccak256(abi.encode(offer))) return Reason.WrongOffer;
        if (block.timestamp > offer.expiry) return Reason.Expired;
        if (offer.nonce != nonceOf[offer.maker]) return Reason.Revoked;
        return Reason.Ok;
    }

    function _validateMaker(Offer calldata offer) private view returns (Reason) {
        for (uint256 i; i < offer.give.length; ++i) {
            Asset calldata g = offer.give[i];
            if (_ownerOf(g.collection, g.tokenId) != offer.maker) return Reason.MakerMissingToken;
            if (!_approved(g.collection, g.tokenId)) return Reason.MakerNotApproved;
        }
        if (offer.giveValue != 0) {
            if (_wbnbBalance(offer.maker) < offer.giveValue) return Reason.MakerWbnbBalance;
            if (_wbnbAllowance(offer.maker) < offer.giveValue) return Reason.MakerWbnbAllowance;
        }
        return Reason.Ok;
    }

    function _validate(uint256 id, Offer calldata offer, address taker, uint256[] calldata fillIds)
        private
        view
        returns (Reason)
    {
        Reason head = _validateHead(id, offer);
        if (head != Reason.Ok) return head;
        if (taker == offer.maker || (offer.taker != address(0) && taker != offer.taker)) return Reason.TakerNotAllowed;
        if (!_hasAgentId(taker)) return Reason.TakerNoAgentId;
        if (!_hasAgentId(offer.maker)) return Reason.MakerNoAgentId;

        uint256 n = offer.want.length;
        if (fillIds.length != n) return Reason.BadFillIds;
        for (uint256 i; i < n; ++i) {
            Asset calldata w = offer.want[i];
            if (!w.isAny && fillIds[i] != w.tokenId) return Reason.BadFillIds;
            for (uint256 j; j < i; ++j) {
                if (offer.want[j].collection == w.collection && fillIds[j] == fillIds[i]) {
                    return Reason.DuplicateFillToken;
                }
            }
            for (uint256 j; j < offer.give.length; ++j) {
                if (offer.give[j].collection == w.collection && offer.give[j].tokenId == fillIds[i]) {
                    return Reason.DuplicateFillToken;
                }
            }
        }
        for (uint256 i; i < n; ++i) {
            address c = offer.want[i].collection;
            if (_ownerOf(c, fillIds[i]) != taker) return Reason.TakerMissingToken;
            if (!_approved(c, fillIds[i])) return Reason.TakerNotApproved;
        }
        Reason m = _validateMaker(offer);
        if (m != Reason.Ok) return m;
        if (offer.wantValue != 0) {
            if (_wbnbBalance(taker) < offer.wantValue) return Reason.TakerWbnbBalance;
            if (_wbnbAllowance(taker) < offer.wantValue) return Reason.TakerWbnbAllowance;
        }
        return Reason.Ok;
    }

    function _wbnbBalance(address who) private view returns (uint256) {
        return IWBNBBarter(wbnb).balanceOf(who);
    }

    function _wbnbAllowance(address who) private view returns (uint256) {
        return IWBNBBarter(wbnb).allowance(who, address(this));
    }

    /// @dev WBNB moves straight from payer to payee; this contract never holds it. WBNB returns true or reverts.
    function _pullWbnb(address from, address to, uint256 amount) private {
        (bool ok, bytes memory ret) = wbnb.call(abi.encodeWithSelector(0x23b872dd, from, to, amount));
        if (!ok || (ret.length != 0 && (ret.length < 32 || abi.decode(ret, (uint256)) == 0))) {
            revert WbnbTransferFailed(from, to, amount);
        }
    }

    function _checkShape(Offer calldata offer) private pure {
        uint256 g = offer.give.length;
        uint256 w = offer.want.length;
        if (g == 0 || w == 0 || g > MAX_ITEMS || w > MAX_ITEMS) revert BadItems();
        for (uint256 i; i < g; ++i) {
            Asset calldata a = offer.give[i];
            if (a.isAny) revert BadItems(); // the maker always gives exact tokens
            for (uint256 j; j < i; ++j) if (_same(a, offer.give[j])) revert BadItems();
            for (uint256 j; j < w; ++j) if (_same(a, offer.want[j])) revert BadItems();
        }
        for (uint256 i; i < w; ++i) {
            Asset calldata a = offer.want[i];
            if (a.isAny) {
                if (a.tokenId != 0) revert BadItems(); // one canonical encoding per wildcard
                continue; // several wildcards on one collection = "any N tokens of X"
            }
            for (uint256 j; j < i; ++j) if (_same(a, offer.want[j])) revert BadItems();
        }
    }

    function _same(Asset calldata a, Asset calldata b) private pure returns (bool) {
        return !a.isAny && !b.isAny && a.collection == b.collection && a.tokenId == b.tokenId;
    }

    function _hasAgentId(address who) private view returns (bool) {
        if (registry.balanceOf(who) == 0) return false;
        return bytes(registry.handleOf(who)).length != 0;
    }

    function _requireErc721(address c) private view {
        if (c.code.length == 0 || c == address(this)) revert BadCollection(c);
        try IERC165Barter(c).supportsInterface(ERC721_INTERFACE_ID) returns (bool ok) {
            if (!ok) revert BadCollection(c);
        } catch {
            revert BadCollection(c);
        }
    }

    function _ownerOf(address c, uint256 id) private view returns (address) {
        if (c.code.length == 0) return address(0);
        try IERC721Barter(c).ownerOf(id) returns (address owner) {
            return owner;
        } catch {
            return address(0);
        }
    }

    /// @dev Only per-token approval counts; setApprovalForAll is deliberately ignored. A standard ERC-721 clears
    ///      it on transfer, so an old offer cannot revive after the token is sold and bought back.
    function _approved(address c, uint256 id) private view returns (bool) {
        if (c.code.length == 0) return false;
        try IERC721Barter(c).getApproved(id) returns (address a) {
            return a == address(this);
        } catch {
            return false;
        }
    }

    /// @dev Low-level transferFrom: tolerates collections that return nothing or a bool; ownership is checked after.
    function _transfer(address c, address from, address to, uint256 id) private {
        (bool ok, bytes memory ret) = c.call(abi.encodeWithSelector(0x23b872dd, from, to, id));
        if (!ok || (ret.length >= 32 && abi.decode(ret, (uint256)) == 0)) revert TransferFailed(c, id);
    }

    function _requireOwner(address c, uint256 id, address expected) private view {
        if (_ownerOf(c, id) != expected) revert TransferInvariantFailed(c, id, expected);
    }

    function _store(uint256 id, Offer calldata offer) private {
        Offer storage b = _bodies[id];
        b.maker = offer.maker;
        b.taker = offer.taker;
        b.expiry = offer.expiry;
        b.nonce = offer.nonce;
        b.giveValue = offer.giveValue;
        b.wantValue = offer.wantValue;
        for (uint256 i; i < offer.give.length; ++i) b.give.push(offer.give[i]);
        for (uint256 i; i < offer.want.length; ++i) b.want.push(offer.want[i]);
        _createdAt[id] = uint64(block.timestamp);
    }

    function _close(uint256 id, CloseKind kind) private {
        Record storage r = records[id];
        if (r.status != Status.Open) revert NotOpen();
        r.status = Status.Closed;
        _settled[id] = Settlement({filler: address(0), at: uint64(block.timestamp), kind: kind});
        emit OfferClosed(id, r.maker, kind);
    }
}
