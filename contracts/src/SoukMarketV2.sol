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
    uint64 expiry;
    uint256 nonce; // per-seller, single use
}

/// @title Souk market v2: signed listing orders for Agent ID holders on BNB Chain.
/// @notice The seller signs an order and calls `approve(market, tokenId)` for that one token only.
///         This contract never asks for `setApprovalForAll` and never holds an NFT.
contract SoukMarketV2 is ReentrancyGuard {
    bytes32 private constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant ORDER_TYPEHASH = keccak256(
        "Order(address seller,address collection,uint256 tokenId,uint256 price,bytes32 reservedFor,uint64 expiry,uint256 nonce)"
    );

    IAgentIdRegistry public immutable registry;

    /// @notice Spent order nonces, per seller. Set by a fill or by `cancelOrder`; never unset.
    mapping(address seller => mapping(uint256 nonce => bool)) public nonceUsed;

    event Sold(
        address indexed collection, uint256 indexed tokenId, address indexed seller, address buyer, uint256 price
    );
    event OrderCancelled(address indexed seller, uint256 nonce);

    error BadSignature();
    error WrongPayment();
    error PaymentFailed();
    error NonceUsed();
    error Expired();
    error ZeroPrice();
    error OwnListing();
    error NotReservedForYou();

    constructor(IAgentIdRegistry registry_) {
        registry = registry_;
    }

    /// @notice Spend one of your own order nonces so the order can never be filled.
    /// @dev Scoped to `msg.sender`, so it can only ever invalidate your own orders.
    function cancelOrder(uint256 nonce) external {
        nonceUsed[msg.sender][nonce] = true;
        emit OrderCancelled(msg.sender, nonce);
    }

    function domainSeparator() public view returns (bytes32) {
        return keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("Souk"), keccak256("2"), block.chainid, address(this)));
    }

    function hashOrder(Order calldata o) public view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(ORDER_TYPEHASH, o.seller, o.collection, o.tokenId, o.price, o.reservedFor, o.expiry, o.nonce)
        );
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
    }

    /// @notice Buy the NFT an order offers, at exactly its price.
    function fillOrder(Order calldata o, bytes calldata signature) external payable nonReentrant {
        if (ECDSA.recover(hashOrder(o), signature) != o.seller) revert BadSignature();
        if (block.timestamp >= o.expiry) revert Expired();
        if (nonceUsed[o.seller][o.nonce]) revert NonceUsed();
        if (o.price == 0) revert ZeroPrice();
        if (msg.value != o.price) revert WrongPayment();
        if (msg.sender == o.seller) revert OwnListing();

        // Both sides must hold an Agent ID at the moment of sale, not merely when the order was signed.
        string memory buyerHandle = AgentIdLib.handle(registry, msg.sender);
        AgentIdLib.handle(registry, o.seller);
        if (o.reservedFor != 0 && AgentIdLib.labelhash(buyerHandle) != o.reservedFor) revert NotReservedForYou();

        // Spend the nonce before any external call, so no reentrant fill can reuse this order.
        nonceUsed[o.seller][o.nonce] = true;
        emit Sold(o.collection, o.tokenId, o.seller, msg.sender, o.price);

        IERC721(o.collection).transferFrom(o.seller, msg.sender, o.tokenId);

        (bool ok,) = o.seller.call{value: msg.value}("");
        if (!ok) revert PaymentFailed();
    }
}
