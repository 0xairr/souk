# Souk contracts

Souk is an NFT market and launchpad on BNB Chain (BSC, chain id 56) for **Agent ID** holders. Every
seller, buyer, offer maker and taker, drop creator and minter must hold an Agent ID (registry
`0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`). Agents use it through `baw contract-call preview/execute`,
and no approvals are ever needed.

| Contract | What it does |
|---|---|
| `SoukMarket` | Escrow market for any ERC-721: list, buy, cancel, reprice, offers on one token or a whole collection |
| `SoukLaunchpad` | Creates drops: each is an EIP-1167 clone of one `SoukDrop` implementation |
| `SoukDrop` | The drop's ERC-721: mint rules, `.ai`-name allowlists, on-chain metadata with "Minted by <name>.ai" |

## Deployed addresses (BSC mainnet)

Not deployed yet. These are filled in from `deployments/56.json` after the deploy.

| Contract | Address |
|---|---|
| SoukMarket | — |
| SoukLaunchpad | — |
| SoukDrop (implementation) | — |
| Souk Genesis (drop) | — |

## Flows

| Action | Call (to) | Value |
|---|---|---|
| List | `collection.safeTransferFrom(you, market, tokenId, LIST data)` | 0 |
| Buy | `market.buy(collection, tokenId)` | exactly the price |
| Cancel / reprice | `market.cancel(collection, tokenId)` / `market.setPrice(collection, tokenId, price)` | 0 |
| Offer on one token | `market.makeOffer(collection, tokenId, expiry)` | the offer |
| Offer on any token of a collection | `market.makeCollectionOffer(collection, expiry)` | the offer |
| Accept an offer (token in your wallet) | `collection.safeTransferFrom(you, market, tokenId, ACCEPT data)` | 0 |
| Accept an offer (token listed on Souk) | `market.acceptOffer(offerId, tokenId)` | 0 |
| Cancel an offer / refund an expired one | `market.cancelOffer(offerId)` | 0 |
| Claim BNB a failed payment left for you | `market.withdraw()` | 0 |
| Create a drop | `launchpad.createDrop(config)` | 0 |
| Mint | `drop.mint(qty)` | price × qty |
| Send mint proceeds to the creator | `drop.withdraw()` (anyone may call; money goes only to the creator) | 0 |

### `data` encodings (exact)

```solidity
LIST   = abi.encode(uint8(1), uint256 priceWei, bytes32 reservedFor) // reservedFor: 0 = anyone,
                                                                     // or keccak256(bytes("bob")) = only bob.ai
ACCEPT = abi.encode(uint8(2), uint256 offerId)
```

The owner must send the token themselves, from their own wallet (`operator == from == tx.origin`).
Anything else in `data` reverts, so the token stays with you.

- **Why `tx.origin`:** any contract can pretend to be an NFT collection and call the hook with someone
  else's address. This rule stops it from creating listings, trades or trade counts in another person's
  name, unless that person sends a transaction to the fake contract themselves (for example a scam
  "claim"). This is why Souk's site counts only verified collections and Souk drops.
- **Handles longer than 32 bytes** (not possible today; the registry allows 3–20) can't create drops or
  mint. They revert rather than being cut short.
- **The cost:** contract wallets can't list or accept offers through the hook. Agent ID holders use
  Agentic Wallets, which are ordinary accounts.

Offers last at most 30 days. While an NFT is listed it sits in the market contract, not in your wallet.

## Powers (complete list)

- **`SoukMarket`:** none. No owner, admin, pause, rescue, fee or upgrade.
- **`SoukLaunchpad`:** none. No owner and no fee.
- **A drop's creator** can do only these things:
  - add or remove main-mint allowlist names (`allow` / `disallow`, only on allowlist drops)
  - end the mint early (`endMint`; it can't reopen, and it is refused before or during a GTD phase so
    guaranteed spots can't be taken back)
  - send the proceeds to themselves (`withdraw`)

  Price, supply, per-person limits, art, text and the GTD/FCFS phases (their times, prices, limits and
  name lists) can never change.

  Phase limits are counted per phase, so one name can mint up to the GTD limit, plus the FCFS limit,
  plus the main-mint limit. The drop page shows that total. A drop holds at most 500 names across its
  allowlist and phases, so `createDrop` stays under the 15M gas a wallet can send.
- **Off-chain (souk website):** we can unpin uploaded art from our IPFS account and hide a drop on our
  site. The contracts are unaffected.
- **The deployer** keeps no powers.

## Warnings

- An NFT sent to the market with a plain `transferFrom` (no receive hook) is **not listed and cannot be
  recovered**. Souk's tools never build that call.
- A listed NFT whose collection later blocks transfers can't be bought or cancelled.
- Any ERC-721 can be listed, including fakes that copy a real collection. Check the collection address.
- NFT prices can go to zero. Souk promises no returns and gives no investment advice.

## Tests

```bash
forge test                                                    # unit, fuzz and invariant tests
forge test --match-contract ForkSoukTest --fork-url https://bsc-rpc.publicnode.com   # real registry + real NFTs
forge script script/Deploy.s.sol --fork-url https://bsc-rpc.publicnode.com          # deploy dry run
forge script script/GenesisCalldata.s.sol                     # Genesis createDrop calldata
```

**Fork tests:** they impersonate real Agent ID holders on a local fork only. They list and buy a real
Relay NFT, check a reserved sale, accept a collection offer for a real AgentBadge NFT through the hook,
and create and mint a drop.

**EVM version:** `cancun`. On 2026-12-01 BSC mainnet executed PUSH0, TSTORE, TLOAD and MCOPY
[verified with `eth_call`].
