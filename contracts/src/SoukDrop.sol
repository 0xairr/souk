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
    bytes32[] allowlist; // keccak256(handle) of allowed minters; empty = open to every Agent ID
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
}

/// @title A Souk launchpad drop: an ERC-721 every Souk drop is an EIP-1167 clone of.
/// @notice Only Agent ID holders can mint. Each token records the `.ai` name that minted it.
///         Creator powers (and nothing else): edit the allowlist, end the mint early, withdraw proceeds
///         to the creator. No platform fee and no owner.
contract SoukDrop is ERC721 {
    uint256 public constant MAX_NAME = 64;
    uint256 public constant MAX_SYMBOL = 16;
    uint256 public constant MAX_DESCRIPTION = 1000;
    uint256 public constant MAX_IMAGE = 16_384;
    uint256 public constant MAX_SUPPLY = 100_000;
    uint256 public constant MAX_PER_PERSON = 100;
    uint256 public constant MAX_ALLOWLIST = 1000;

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

    mapping(bytes32 labelhash => bool) public allowed;
    /// @notice Tokens minted per address. Agent IDs are soulbound, so one address = one person.
    mapping(address => uint256) public mintedBy;
    mapping(uint256 tokenId => bytes32 packedHandle) private _minterHandle;

    event Minted(address indexed minter, uint256 firstId, uint256 qty);
    event AllowlistChanged(bytes32 indexed labelhash, bool allowed);
    event MintEnded(uint64 at);
    event Withdrawn(address indexed to, uint256 amount);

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
    error WithdrawFailed();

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
        for (uint256 i; i < cfg.allowlist.length; i++) allowed[cfg.allowlist[i]] = true;
    }

    // ---------------------------------------------------------------- minting

    /// @notice Mint `qty` tokens for exactly `price * qty`. Agent ID required; limits count per Agent ID.
    function mint(uint256 qty) external payable {
        if (qty == 0) revert ZeroQty();
        string memory handle = AgentIdLib.handle(registry, msg.sender);
        if (block.timestamp < _start) revert NotStarted();
        if (_ended()) revert Ended();
        if (_allowlistOnly && !allowed[AgentIdLib.labelhash(handle)]) revert NotAllowlisted();
        if (mintedBy[msg.sender] + qty > _perPerson) revert OverPerPerson();
        uint256 firstId = uint256(_totalMinted) + 1;
        if (firstId - 1 + qty > _maxSupply) revert SoldOut();
        if (msg.value != _price * qty) revert WrongPayment();

        mintedBy[msg.sender] += qty;
        _totalMinted += uint32(qty);
        bytes32 packed = AgentIdLib.pack(handle);
        for (uint256 i; i < qty; i++) {
            _minterHandle[firstId + i] = packed;
            _mint(msg.sender, firstId + i);
        }
        emit Minted(msg.sender, firstId, qty);
    }

    // ---------------------------------------------------------------- creator powers

    function allow(bytes32[] calldata labelhashes) external onlyCreator {
        _setAllowed(labelhashes, true);
    }

    function disallow(bytes32[] calldata labelhashes) external onlyCreator {
        _setAllowed(labelhashes, false);
    }

    /// @notice End the mint now. It can't be reopened.
    function endMint() external onlyCreator {
        if (_ended()) revert Ended();
        _end = uint64(block.timestamp);
        emit MintEnded(_end);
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
            allowlistOnly: _allowlistOnly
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
        _checkText(cfg.image, 1, MAX_IMAGE, "image");
        bytes calldata img = bytes(cfg.image);
        if (cfg.perTokenImage) {
            if (!_startsWith(img, "ipfs://") || img[img.length - 1] != "/") revert BadConfig("image");
            bytes calldata ext = bytes(cfg.imageExt);
            _checkText(cfg.imageExt, 2, 8, "imageExt");
            if (ext[0] != ".") revert BadConfig("imageExt");
        } else {
            if (!_startsWith(img, "ipfs://") && !_startsWith(img, "data:image/")) revert BadConfig("image");
            if (bytes(cfg.imageExt).length != 0) revert BadConfig("imageExt");
        }
        if (cfg.maxSupply == 0 || cfg.maxSupply > MAX_SUPPLY) revert BadConfig("maxSupply");
        if (cfg.perPerson == 0 || cfg.perPerson > MAX_PER_PERSON || cfg.perPerson > cfg.maxSupply) {
            revert BadConfig("perPerson");
        }
        if (cfg.end != 0 && cfg.end <= start_) revert BadConfig("end");
        if (cfg.allowlist.length > MAX_ALLOWLIST) revert BadConfig("allowlist");
    }

    /// @dev Length bounds plus "clean": no control bytes, no `"`, no `\`, so the on-chain JSON can't break.
    function _checkText(string calldata s, uint256 minLen, uint256 maxLen, string memory field) private pure {
        bytes calldata b = bytes(s);
        if (b.length < minLen || b.length > maxLen) revert BadConfig(field);
        for (uint256 i; i < b.length; i++) {
            bytes1 c = b[i];
            if (c < 0x20 || c == 0x22 || c == 0x5c || c == 0x7f) revert BadConfig(field);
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
