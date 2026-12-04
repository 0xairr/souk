// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IAgentIdRegistry} from "./IAgentIdRegistry.sol";
import {AgentIdLib} from "./AgentIdLib.sol";
import {SoukMarket} from "./SoukMarket.sol";

/// @title Souk Chests: 499 mystery chests for Agent ID holders.
/// @notice 299 are minted by anyone with an Agent ID (free, one each, first come first served), 10 go to the team
///         before the public mint opens, and 190 are claimed by people who buy, sell or gift on the Souk market.
///         Claims are checked against SoukMarket's own on-chain sale and gift records, so nobody hands rewards out:
///         - one chest per task (buy, sell, gift) per person;
///         - the other side must be a different person, and a pair of people backs only one record: both sides of
///           one sale can each claim from it, but no other sale or gift between them counts;
///         - a sale must be at least MIN_SALE, and only records from `start` count;
///         - the team wallets can't claim and don't count as the other side.
///         Every mint draws its chest at random from the ones not yet minted, so the totals are exact (25 Legendary,
///         100 Rare, 374 Common once all 499 exist) and nobody can wait for a rare token number. The rarity table is in
///         this contract (rarityOf). The randomness is a block hash, which a sender can't know when sending.
///         Creator power (and nothing else): mint the 10 team chests once, before the public mint opens.
///         No owner, no fee, no payable function, and the art can never change.
contract SoukChests is ERC721 {
    uint256 public constant PUBLIC_SUPPLY = 299;
    uint256 public constant TEAM_SUPPLY = 10;
    uint256 public constant CLAIM_SUPPLY = 190;
    uint256 public constant MAX_SUPPLY = PUBLIC_SUPPLY + TEAM_SUPPLY + CLAIM_SUPPLY;
    uint256 public constant MIN_SALE = 0.001 ether;

    uint8 public constant BUY = 0;
    uint8 public constant SELL = 1;
    uint8 public constant GIFT = 2;

    IAgentIdRegistry public immutable registry;
    SoukMarket public immutable market;
    address public immutable creator;
    /// @notice When the public mint and claims open; only market records from this time count.
    uint64 public immutable start;

    /// @dev Rarity of each art file 1..499 (C, R or L), matching the pinned art folder.
    bytes private constant TIERS = "CRCLCRCCCRCCRCCCCCRCCRCCCRCLRCCRRCCRRCCCCRRCLCCCCCCCCCCCCCCCCCCCRCCRCCCCCRCCCCRCCCCCCCCCCLCCCRCCLCCRCCCRCCCRCCCCCRCCCRCCCLRCRRCRCCCCCRCCCCCCCCCCCCCCCCCCCCCCCCCCRCCLRRRCCRCCLCCRCCRRCCLCRCCLCCCCRCCRCCCCCCCCCCCCCCCRCCCCCCCRRCCCCCRCRCRCCLCLCCRCCCCCRLRCCCRCCCCRCCCCCRCCCRRCCCCCLCCRCCCCRRCCRCCCCCCRCCLCCCRCRRCCCCRCCCCCCCCCCCRCCCRCCRCRCCRCLCCCRCCCRCCCCCRCCCCLCRCCCRCCRRCCRCCCLCCCCCCRCCCRCRCCCCRCCLCLCCCCCCCCCCCCRRCCCLRRCCCRCCCCCRCCRCLRCCCCCCRCCLCCCCCCRCCRLCRCCCCRCCRCCCCCCCRCCCCCRCCCRRCRCCCCCCCCCCCCCCCRLCC";

    string private _image; // an ipfs:// folder ending in "/"; a chest shows _image + art + _imageExt
    string private _imageExt;

    uint32 public totalMinted;
    uint32 public publicMinted;
    uint32 public claimMinted;
    bool public teamMinted;
    /// @notice Block that minted the last public chest; 0 until sold out.
    uint64 public soldOutBlock;

    mapping(address => bool) public isTeam;
    mapping(address => bool) public mintedPublic;
    /// @notice Whether a person has claimed the chest for a task (BUY, SELL or GIFT).
    mapping(address => mapping(uint8 task => bool)) public claimed;
    /// @notice The market record a pair of people is tied to (see recordKey), or 0 if none yet.
    mapping(bytes32 pair => uint256 record) public pairRecord;
    /// @notice The art file (1..499) a chest got when minted.
    mapping(uint256 tokenId => uint256 art) public artOf;
    /// @dev Lazy Fisher-Yates pool of art not yet drawn: slot -> art index + 1 (0 = untouched, the slot itself).
    mapping(uint256 => uint256) private _pool;

    event Minted(address indexed to, uint256 indexed tokenId, uint256 art, uint8 kind); // kind: 0 public, 1 team, 2 claim
    event Claimed(address indexed who, uint8 indexed task, uint256 recordIndex, uint256 tokenId);
    event PublicSoldOut(uint64 blockNumber);

    error NotStarted();
    error AlreadyMinted();
    error SoldOut();
    error NotCreator();
    error TeamMintClosed();
    error AlreadyClaimed();
    error NotYours();
    error NotEligible(string reason);
    error PairUsed();
    error AllClaimed();
    error BadImage();

    constructor(
        IAgentIdRegistry registry_,
        SoukMarket market_,
        address creator_,
        address[] memory team_,
        string memory image_,
        string memory imageExt_,
        uint64 start_
    ) ERC721("Souk Chests", "CHEST") {
        registry = registry_;
        market = market_;
        creator = creator_;
        start = start_;
        isTeam[creator_] = true;
        for (uint256 i; i < team_.length; i++) isTeam[team_[i]] = true;
        _checkImage(image_, imageExt_);
        _image = image_;
        _imageExt = imageExt_;
    }

    // ---------------------------------------------------------------- minting

    /// @notice Mint one chest, free. Needs an Agent ID; one per person; 299 in all; team wallets can't.
    function mint() external {
        if (block.timestamp < start) revert NotStarted();
        if (isTeam[msg.sender]) revert NotEligible("team wallet");
        if (registry.balanceOf(msg.sender) == 0) revert AgentIdLib.NoAgentId();
        if (mintedPublic[msg.sender]) revert AlreadyMinted();
        if (publicMinted >= PUBLIC_SUPPLY) revert SoldOut();
        mintedPublic[msg.sender] = true;
        publicMinted++;
        _mintNext(msg.sender, 0);
        if (publicMinted == PUBLIC_SUPPLY) {
            soldOutBlock = uint64(block.number);
            emit PublicSoldOut(soldOutBlock);
        }
    }

    /// @notice The creator mints the 10 team chests, once, before the public mint opens (so they can't be timed).
    function mintTeam() external {
        if (msg.sender != creator) revert NotCreator();
        if (teamMinted || block.timestamp >= start) revert TeamMintClosed();
        teamMinted = true;
        for (uint256 i; i < TEAM_SUPPLY; i++) _mintNext(msg.sender, 1);
    }

    /// @notice Claim the chest for buying on Souk, using market sale record `saleIndex` (you are its buyer).
    function claimBuy(uint256 saleIndex) external {
        SoukMarket.Sale memory s = _sale(saleIndex);
        if (s.buyer != msg.sender) revert NotYours();
        _checkSale(s, s.seller);
        _claim(BUY, s.seller, _key(BUY, saleIndex), saleIndex);
    }

    /// @notice Claim the chest for selling on Souk, using market sale record `saleIndex` (you are its seller).
    function claimSell(uint256 saleIndex) external {
        SoukMarket.Sale memory s = _sale(saleIndex);
        if (s.seller != msg.sender) revert NotYours();
        _checkSale(s, s.buyer);
        _claim(SELL, s.buyer, _key(BUY, saleIndex), saleIndex); // both sides of one sale share one record key
    }

    /// @notice Claim the chest for gifting on Souk, using market gift record `giftIndex` (you are its sender).
    function claimGift(uint256 giftIndex) external {
        (SoukMarket.Gift[] memory page,) = market.gifts(giftIndex, 1);
        if (page.length == 0) revert NotEligible("no such gift");
        SoukMarket.Gift memory g = page[0];
        if (g.from != msg.sender) revert NotYours();
        if (g.time < start) revert NotEligible("before the campaign");
        if (g.to == msg.sender || isTeam[g.to]) revert NotEligible("gift to yourself or the team");
        _claim(GIFT, g.to, _key(GIFT, giftIndex), giftIndex);
    }

    function _sale(uint256 saleIndex) private view returns (SoukMarket.Sale memory) {
        (SoukMarket.Sale[] memory page,) = market.sales(saleIndex, 1);
        if (page.length == 0) revert NotEligible("no such sale");
        return page[0];
    }

    function _checkSale(SoukMarket.Sale memory s, address other) private view {
        if (s.time < start) revert NotEligible("before the campaign");
        if (s.price < MIN_SALE) revert NotEligible("sale under the minimum");
        if (other == msg.sender || isTeam[other]) revert NotEligible("trade with yourself or the team");
    }

    /// @dev Records are numbered from 1 so 0 means "no record yet": sales 1..2^255, gifts above that.
    function _key(uint8 task, uint256 index) private pure returns (uint256) {
        return task == GIFT ? (1 << 255) | (index + 1) : index + 1;
    }

    function _claim(uint8 task, address other, uint256 record, uint256 index) private {
        if (block.timestamp < start) revert NotStarted();
        if (isTeam[msg.sender]) revert NotEligible("team wallet");
        if (registry.balanceOf(msg.sender) == 0) revert AgentIdLib.NoAgentId();
        if (claimed[msg.sender][task]) revert AlreadyClaimed();
        if (claimMinted >= CLAIM_SUPPLY) revert AllClaimed();
        bytes32 pair = msg.sender < other ? keccak256(abi.encode(msg.sender, other)) : keccak256(abi.encode(other, msg.sender));
        uint256 tied = pairRecord[pair];
        if (tied != 0 && tied != record) revert PairUsed();
        pairRecord[pair] = record;
        claimed[msg.sender][task] = true;
        claimMinted++;
        uint256 id = _mintNext(msg.sender, 2);
        emit Claimed(msg.sender, task, index, id);
    }

    function _mintNext(address to, uint8 kind) private returns (uint256 id) {
        id = uint256(totalMinted) + 1; // can't pass MAX_SUPPLY: each kind is capped and the caps add up to it
        uint256 art = _drawArt(id);
        totalMinted++;
        artOf[id] = art;
        _mint(to, id);
        emit Minted(to, id, art, kind);
    }

    /// @dev Picks one of the art files not yet drawn, uniformly, and removes it from the pool.
    function _drawArt(uint256 id) private returns (uint256 art) {
        uint256 remaining = MAX_SUPPLY - totalMinted;
        uint256 slot = uint256(keccak256(abi.encode(blockhash(block.number - 1), block.prevrandao, msg.sender, id))) % remaining;
        uint256 last = remaining - 1;
        uint256 atSlot = _pool[slot];
        art = (atSlot == 0 ? slot : atSlot - 1) + 1;
        if (slot != last) {
            uint256 atLast = _pool[last];
            _pool[slot] = atLast == 0 ? last + 1 : atLast;
        }
    }

    function _checkImage(string memory image, string memory ext) private pure {
        bytes memory b = bytes(image);
        bytes memory e = bytes(ext);
        if (b.length < 8 || b.length > 200 || e.length < 2 || e.length > 8 || e[0] != ".") revert BadImage();
        if (b[0] != "i" || b[1] != "p" || b[2] != "f" || b[3] != "s" || b[4] != ":" || b[5] != "/" || b[6] != "/" || b[b.length - 1] != "/") {
            revert BadImage();
        }
        for (uint256 i; i < b.length; i++) if (b[i] < 0x21 || b[i] > 0x7e || b[i] == 0x22 || b[i] == 0x5c) revert BadImage();
        for (uint256 i; i < e.length; i++) if (e[i] < 0x21 || e[i] > 0x7e || e[i] == 0x22 || e[i] == 0x5c) revert BadImage();
    }

    // ---------------------------------------------------------------- views

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        string memory json = string.concat(
            '{"name":"Souk Chest #',
            Strings.toString(tokenId),
            '","description":"A mystery chest from Souk, the NFT market for Agent ID holders.","image":"',
            _image,
            Strings.toString(artOf[tokenId]),
            _imageExt,
            '","attributes":[{"trait_type":"Rarity","value":"',
            rarityOf(tokenId),
            '"}]}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    /// @notice "Common", "Rare" or "Legendary".
    function rarityOf(uint256 tokenId) public view returns (string memory) {
        _requireOwned(tokenId);
        bytes1 c = TIERS[artOf[tokenId] - 1];
        return c == "L" ? "Legendary" : c == "R" ? "Rare" : "Common";
    }

    /// @notice Everything the campaign page needs in one call.
    function status()
        external
        view
        returns (uint32 total, uint32 publicCount, uint32 claimCount, bool team, uint64 soldOut, uint64 startTime)
    {
        return (totalMinted, publicMinted, claimMinted, teamMinted, soldOutBlock, start);
    }
}
