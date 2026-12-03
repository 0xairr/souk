// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IAgentIdRegistry} from "./IAgentIdRegistry.sol";
import {AgentIdLib} from "./AgentIdLib.sol";

/// @notice What a creator chooses when launching a drop. Price, supply and limits can never change afterwards.
struct DropConfig {
    string name;
    string symbol;
    string description;
    string image; // edition: the image (ipfs:// or data:image/...); collection: an ipfs:// folder ending in "/"
    string imageExt; // collection only, e.g. ".png" (token N shows image + N + imageExt); "" for editions
    bool perTokenImage; // false = edition (one image), true = collection (one image per token)
    uint32 maxSupply;
    uint16 perPerson; // per Agent ID (one per KYC'd person)
    uint256 price; // wei per token; 0 = free
    uint64 start; // unix seconds; 0 = at creation
    uint64 end; // unix seconds; 0 = no end
    bytes32[] allowlist; // keccak256(handle) or walletKey(address) of allowed minters; empty = open to every Agent ID
    PhaseConfig[] phases; // up to 2 early phases (GTD, FCFS) before `start`; empty = no early phases
    uint32 reserve; // tokens only the creator can mint (free, any time); public mints can never use them
    bool revealable; // true = the creator may replace the art exactly once (reveal); false = the art can never change
}

/// @notice An early mint phase for a list of .ai names and/or wallets. Phases run in order, each until the next starts;
///         the main mint (DropConfig price/perPerson/allowlist) begins at DropConfig.start.
struct PhaseConfig {
    uint8 kind; // 1 = GTD (guaranteed: supply must cover every list entry's allocation; only first), 2 = FCFS
    uint64 start; // unix seconds
    uint256 price; // wei per token in this phase
    uint16 perPerson; // per Agent ID, counted within this phase
    bytes32[] names; // keccak256(handle) or walletKey(address) of who may mint in this phase
}

struct PhaseInfo {
    uint8 kind;
    uint64 start;
    uint256 price;
    uint16 perPerson;
    uint32 names;
}

struct DropInfo {
    address creator;
    string creatorHandle;
    string name;
    string symbol;
    string description;
    string image;
    string imageExt;
    bool perTokenImage;
    uint32 maxSupply;
    uint16 perPerson;
    uint256 price;
    uint64 start;
    uint64 end;
    uint32 totalMinted;
    bool allowlistOnly;
    uint32 reserve;
    uint32 reserveMinted;
    bool revealable;
    bool revealed;
}

/// @title A Souk launchpad drop: an ERC-721 every Souk drop is an EIP-1167 clone of.
/// @notice Only Agent ID holders can mint. Each token records the `.ai` name that minted it.
///         Creator powers (and nothing else): edit the allowlist, end the mint early, withdraw proceeds
///         to the creator, mint the reserve fixed at creation, and (only if the drop was created revealable)
///         replace the art once. No platform fee and no owner.
contract SoukDrop is ERC721 {
    uint256 public constant MAX_NAME = 64;
    uint256 public constant MAX_SYMBOL = 16;
    uint256 public constant MAX_DESCRIPTION = 1000;
    /// @dev MAX_IMAGE and MAX_ALLOWLIST together keep the largest accepted createDrop under 15M gas, calldata
    ///      included (test/Gas.t.sol), so any valid drop can be sent from a wallet that caps gas at 15M.
    uint256 public constant MAX_IMAGE = 6144;
    uint256 public constant MAX_SUPPLY = 100_000;
    uint256 public constant MAX_PER_PERSON = 100;
    uint256 public constant MAX_ALLOWLIST = 200; // all list entries (names and wallets) in a drop together (see MAX_IMAGE)
    uint256 public constant MIN_PHASE = 10 minutes;

    IAgentIdRegistry public immutable registry;
    /// @dev The launchpad that deployed the implementation. Clones share immutables, so only it can initialise one.
    address private immutable _factory;

    bool private _initialized;
    address public launchpad;
    address public creator;
    bytes32 private _creatorHandle;
    string private _dropName;
    string private _dropSymbol;
    string private _description;
    string private _image;
    string private _imageExt;
    bool private _perTokenImage;
    bool private _allowlistOnly;
    uint32 private _maxSupply;
    uint16 private _perPerson;
    uint32 private _totalMinted;
    uint64 private _start;
    uint64 private _end;
    uint256 private _price;
    uint32 private _reserve;
    uint32 private _reserveMinted;
    bool private _revealable;
    bool private _revealed;

    /// @notice Main-mint allowlist: keccak256 of a .ai name, or walletKey(address). Removing a person listed both ways
    ///         takes both entries.
    mapping(bytes32 entry => bool) public allowed;
    /// @notice Tokens minted per address. Agent IDs are soulbound, so one address = one person.
    mapping(address => uint256) public mintedBy;
    mapping(uint256 tokenId => bytes32 packedHandle) private _minterHandle;

    PhaseInfo[] private _phases;
    /// @notice Whether a list entry (keccak256 of a .ai name, or walletKey(address)) may mint in early phase `phase`.
    mapping(uint256 phase => mapping(bytes32 entry => bool)) public onPhaseList;
    /// @notice Tokens minted by an address within a phase (the main mint is phase `phases().length`).
    mapping(uint256 phase => mapping(address => uint256)) public mintedInPhase;

    event Minted(address indexed minter, uint256 firstId, uint256 qty);
    /// @dev `entry` is keccak256 of a .ai name, or walletKey(address) (top 12 bytes zero).
    event AllowlistChanged(bytes32 indexed entry, bool allowed);
    event MintEnded(uint64 at);
    event Withdrawn(address indexed to, uint256 amount);
    event ReserveMinted(uint256 firstId, uint256 qty);
    event Revealed(string image, string imageExt, bool perTokenImage);
    /// @dev ERC-4906: tells marketplaces to refresh every token's metadata after a reveal.
    event BatchMetadataUpdate(uint256 _fromTokenId, uint256 _toTokenId);

    error AlreadyInitialized();
    error NotLaunchpad();
    error BadConfig(string field);
    error ZeroQty();
    error NotStarted();
    error Ended();
    error NotAllowlisted();
    error OverPerPerson();
    error SoldOut();
    error WrongPayment();
    error NotCreator();
    error NotAllowlistDrop();
    error NotOnPhaseList();
    error GtdLocked();
    error WithdrawFailed();
    error OverReserve();
    error NotRevealable();
    error AlreadyRevealed();

    modifier onlyCreator() {
        if (msg.sender != creator) revert NotCreator();
        _;
    }

    /// @dev The implementation is locked at deployment; only clones are initialised (by the launchpad).
    constructor(IAgentIdRegistry registry_) ERC721("", "") {
        registry = registry_;
        _factory = msg.sender;
        _initialized = true;
    }

    function initialize(address creator_, string calldata creatorHandle_, DropConfig calldata cfg) external {
        if (_initialized) revert AlreadyInitialized();
        if (msg.sender != _factory) revert NotLaunchpad();
        _initialized = true;
        uint64 start_ = cfg.start == 0 ? uint64(block.timestamp) : cfg.start;
        _validate(cfg, start_);

        launchpad = msg.sender;
        creator = creator_;
        _creatorHandle = AgentIdLib.pack(creatorHandle_);
        _dropName = cfg.name;
        _dropSymbol = cfg.symbol;
        _description = cfg.description;
        _image = cfg.image;
        _imageExt = cfg.imageExt;
        _perTokenImage = cfg.perTokenImage;
        _maxSupply = cfg.maxSupply;
        _perPerson = cfg.perPerson;
        _price = cfg.price;
        _start = start_;
        _end = cfg.end;
        _allowlistOnly = cfg.allowlist.length > 0;
        _reserve = cfg.reserve;
        _revealable = cfg.revealable;
        for (uint256 i; i < cfg.allowlist.length; i++) {
            allowed[cfg.allowlist[i]] = true;
            emit AllowlistChanged(cfg.allowlist[i], true);
        }
        for (uint256 i; i < cfg.phases.length; i++) {
            PhaseConfig calldata ph = cfg.phases[i];
            _phases.push(PhaseInfo(ph.kind, ph.start, ph.price, ph.perPerson, uint32(ph.names.length)));
            for (uint256 j; j < ph.names.length; j++) onPhaseList[i][ph.names[j]] = true;
        }
    }

    // ---------------------------------------------------------------- minting

    /// @notice Mint `qty` tokens for exactly `price * qty`. Agent ID required; limits count per Agent ID.
    function mint(uint256 qty) external payable {
        if (qty == 0) revert ZeroQty();
        string memory handle = AgentIdLib.handle(registry, msg.sender);
        uint256 phase = _currentPhase();
        if (_ended()) revert Ended();
        bytes32 label = AgentIdLib.labelhash(handle);
        uint256 price;
        uint256 limit;
        if (phase < _phases.length) {
            if (!onPhaseList[phase][label] && !onPhaseList[phase][walletKey(msg.sender)]) revert NotOnPhaseList();
            price = _phases[phase].price;
            limit = _phases[phase].perPerson;
        } else {
            if (_allowlistOnly && !allowed[label] && !allowed[walletKey(msg.sender)]) revert NotAllowlisted();
            price = _price;
            limit = _perPerson;
        }
        if (mintedInPhase[phase][msg.sender] + qty > limit) revert OverPerPerson();
        uint256 firstId = uint256(_totalMinted) + 1;
        if (uint256(_totalMinted) - _reserveMinted + qty > uint256(_maxSupply) - _reserve) revert SoldOut();
        if (msg.value != price * qty) revert WrongPayment();

        mintedInPhase[phase][msg.sender] += qty;
        mintedBy[msg.sender] += qty;
        _totalMinted += uint32(qty);
        bytes32 packed = AgentIdLib.pack(handle);
        for (uint256 i; i < qty; i++) {
            _minterHandle[firstId + i] = packed;
            _mint(msg.sender, firstId + i);
        }
        emit Minted(msg.sender, firstId, qty);
    }

    /// @notice The phase minting is in now: early phases are 0..n-1 (kind 1 GTD, 2 FCFS); the main mint is n (kind 0).
    function currentPhase() external view returns (bool started, uint256 index, uint8 kind) {
        uint256 n = _phases.length;
        if (block.timestamp >= _start) return (true, n, 0);
        for (uint256 i = n; i > 0; i--) {
            if (block.timestamp >= _phases[i - 1].start) return (true, i - 1, _phases[i - 1].kind);
        }
        return (false, 0, 0);
    }

    /// @notice The early phases, in order (the main mint is described by info()).
    function phases() external view returns (PhaseInfo[] memory) {
        return _phases;
    }

    function _currentPhase() private view returns (uint256) {
        uint256 n = _phases.length;
        if (block.timestamp >= _start) return n;
        for (uint256 i = n; i > 0; i--) {
            if (block.timestamp >= _phases[i - 1].start) return i - 1;
        }
        revert NotStarted();
    }

    // ---------------------------------------------------------------- creator powers

    /// @notice How a wallet appears on an allowlist or phase list: its address, left-padded to 32 bytes. A list entry
    ///         is either this or keccak256 of a .ai name. Either way the minter must hold an Agent ID.
    function walletKey(address wallet) public pure returns (bytes32) {
        return bytes32(uint256(uint160(wallet)));
    }

    function allow(bytes32[] calldata labelhashes) external onlyCreator {
        _setAllowed(labelhashes, true);
    }

    function disallow(bytes32[] calldata labelhashes) external onlyCreator {
        _setAllowed(labelhashes, false);
    }

    /// @notice End the mint now. It can't be reopened.
    /// @dev Can't be used before or during a GTD phase, so a guaranteed spot can't be taken back.
    function endMint() external onlyCreator {
        if (_ended()) revert Ended();
        if (_phases.length > 0 && _phases[0].kind == 1 && (_phases.length == 1 ? _start : _phases[1].start) > block.timestamp) {
            revert GtdLocked();
        }
        _end = uint64(block.timestamp);
        emit MintEnded(_end);
    }

    /// @notice Mint `qty` of the reserve to the creator, free. The reserve was fixed at creation and can't grow.
    ///         Works at any time, before, during or after the public mint.
    function mintReserve(uint256 qty) external onlyCreator {
        if (qty == 0) revert ZeroQty();
        if (uint256(_reserveMinted) + qty > _reserve) revert OverReserve();
        uint256 firstId = uint256(_totalMinted) + 1;
        _reserveMinted += uint32(qty);
        _totalMinted += uint32(qty);
        for (uint256 i; i < qty; i++) {
            _minterHandle[firstId + i] = _creatorHandle;
            _mint(msg.sender, firstId + i);
        }
        emit Minted(msg.sender, firstId, qty);
        emit ReserveMinted(firstId, qty);
    }

    /// @notice Replace the art once, for a drop created revealable. After this the art is locked for good.
    function reveal(string calldata image, string calldata imageExt, bool perTokenImage) external onlyCreator {
        if (!_revealable) revert NotRevealable();
        if (_revealed) revert AlreadyRevealed();
        _checkImage(image, imageExt, perTokenImage);
        _revealed = true;
        _image = image;
        _imageExt = imageExt;
        _perTokenImage = perTokenImage;
        emit Revealed(image, imageExt, perTokenImage);
        emit BatchMetadataUpdate(1, type(uint256).max);
    }

    /// @notice Send all mint proceeds to the creator. Anyone may call it; the money only goes to the creator.
    function withdraw() external {
        uint256 amount = address(this).balance;
        (bool ok,) = creator.call{value: amount}("");
        if (!ok) revert WithdrawFailed();
        emit Withdrawn(creator, amount);
    }

    // ---------------------------------------------------------------- views

    /// @notice The `.ai` handle (without ".ai") that minted `tokenId`.
    function minterHandleOf(uint256 tokenId) external view returns (string memory) {
        _requireOwned(tokenId);
        return AgentIdLib.unpack(_minterHandle[tokenId]);
    }

    /// @notice On-chain JSON, built on read. Strings were validated at creation, so no escaping is needed.
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        string memory id = Strings.toString(tokenId);
        string memory img = _perTokenImage ? string.concat(_image, id, _imageExt) : _image;
        string memory json = string.concat(
            '{"name":"',
            _dropName,
            " #",
            id,
            '","description":"',
            _description,
            '","image":"',
            img,
            '","attributes":[{"trait_type":"Minted by","value":"',
            AgentIdLib.unpack(_minterHandle[tokenId]),
            '.ai"},{"trait_type":"Created by","value":"',
            AgentIdLib.unpack(_creatorHandle),
            '.ai"}]}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function name() public view override returns (string memory) {
        return _dropName;
    }

    function symbol() public view override returns (string memory) {
        return _dropSymbol;
    }

    function info() external view returns (DropInfo memory) {
        return DropInfo({
            creator: creator,
            creatorHandle: AgentIdLib.unpack(_creatorHandle),
            name: _dropName,
            symbol: _dropSymbol,
            description: _description,
            image: _image,
            imageExt: _imageExt,
            perTokenImage: _perTokenImage,
            maxSupply: _maxSupply,
            perPerson: _perPerson,
            price: _price,
            start: _start,
            end: _end,
            totalMinted: _totalMinted,
            allowlistOnly: _allowlistOnly,
            reserve: _reserve,
            reserveMinted: _reserveMinted,
            revealable: _revealable,
            revealed: _revealed
        });
    }

    // ---------------------------------------------------------------- internals

    function _ended() private view returns (bool) {
        return _end != 0 && block.timestamp >= _end;
    }

    function _setAllowed(bytes32[] calldata labelhashes, bool value) private {
        if (!_allowlistOnly) revert NotAllowlistDrop();
        for (uint256 i; i < labelhashes.length; i++) {
            allowed[labelhashes[i]] = value;
            emit AllowlistChanged(labelhashes[i], value);
        }
    }

    // ---------------------------------------------------------------- validation

    function _validate(DropConfig calldata cfg, uint64 start_) private pure {
        _checkText(cfg.name, 1, MAX_NAME, "name");
        _checkText(cfg.symbol, 1, MAX_SYMBOL, "symbol");
        _checkText(cfg.description, 0, MAX_DESCRIPTION, "description");
        _checkImage(cfg.image, cfg.imageExt, cfg.perTokenImage);
        if (cfg.maxSupply == 0 || cfg.maxSupply > MAX_SUPPLY) revert BadConfig("maxSupply");
        if (cfg.reserve > cfg.maxSupply) revert BadConfig("reserve");
        if (cfg.perPerson == 0 || cfg.perPerson > MAX_PER_PERSON || cfg.perPerson > cfg.maxSupply) {
            revert BadConfig("perPerson");
        }
        if (cfg.end != 0 && cfg.end <= start_) revert BadConfig("end");
        if (cfg.allowlist.length > MAX_ALLOWLIST) revert BadConfig("allowlist");
        _validatePhases(cfg, start_);
    }

    /// @dev Up to 2 early phases, strictly in order and all before the main start; GTD only first, and its
    ///      allocations must fit in the supply so a listed entry can't be crowded out.
    function _validatePhases(DropConfig calldata cfg, uint64 start_) private pure {
        uint256 n = cfg.phases.length;
        if (n == 0) return;
        if (cfg.start == 0) revert BadConfig("start");
        if (n > 2) revert BadConfig("phases");
        uint256 names = cfg.allowlist.length;
        uint64 prev;
        for (uint256 i; i < n; i++) {
            PhaseConfig calldata ph = cfg.phases[i];
            if (ph.kind != 1 && ph.kind != 2) revert BadConfig("phases");
            if (ph.kind == 1 && i != 0) revert BadConfig("phases");
            if ((i > 0 && ph.start < prev + MIN_PHASE) || uint256(ph.start) + MIN_PHASE > start_) revert BadConfig("phases");
            if (ph.perPerson == 0 || ph.perPerson > MAX_PER_PERSON || ph.perPerson > cfg.maxSupply) revert BadConfig("phases");
            if (ph.names.length == 0) revert BadConfig("phases");
            if (ph.kind == 1 && uint256(ph.names.length) * ph.perPerson > uint256(cfg.maxSupply) - cfg.reserve) revert BadConfig("phases");
            names += ph.names.length;
            prev = ph.start;
        }
        if (names > MAX_ALLOWLIST) revert BadConfig("phases");
    }

    /// @dev Edition: one ipfs:// or data:image/ URI and no extension. Collection: an ipfs:// folder ending in "/" plus
    ///      an extension like ".png".
    function _checkImage(string calldata image, string calldata imageExt, bool perTokenImage) private pure {
        _checkText(image, 1, MAX_IMAGE, "image");
        bytes calldata img = bytes(image);
        if (perTokenImage) {
            if (!_startsWith(img, "ipfs://") || img[img.length - 1] != "/") revert BadConfig("image");
            _checkText(imageExt, 2, 8, "imageExt");
            if (bytes(imageExt)[0] != ".") revert BadConfig("imageExt");
        } else {
            if (!_startsWith(img, "ipfs://") && !_startsWith(img, "data:image/")) revert BadConfig("image");
            if (bytes(imageExt).length != 0) revert BadConfig("imageExt");
        }
    }

    /// @dev Length bounds plus printable ASCII only (0x20-0x7e) without `"` or `\`, so the on-chain JSON can't
    ///      break and names can't hide look-alike or invalid UTF-8 characters.
    function _checkText(string calldata s, uint256 minLen, uint256 maxLen, string memory field) private pure {
        bytes calldata b = bytes(s);
        if (b.length < minLen || b.length > maxLen) revert BadConfig(field);
        for (uint256 i; i < b.length; i++) {
            bytes1 c = b[i];
            if (c < 0x20 || c > 0x7e || c == 0x22 || c == 0x5c) revert BadConfig(field);
        }
    }

    function _startsWith(bytes calldata s, bytes memory prefix) private pure returns (bool) {
        if (s.length < prefix.length) return false;
        for (uint256 i; i < prefix.length; i++) {
            if (s[i] != prefix[i]) return false;
        }
        return true;
    }
}
