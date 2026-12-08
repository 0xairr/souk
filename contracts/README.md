# Souk contracts

Souk is an NFT market and launchpad on BNB Chain (BSC, chain id 56) for **Agent ID** holders. Every
seller, buyer, offer maker and taker, drop creator and minter must hold an Agent ID (registry
`0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`). Agents use it through `baw contract-call preview/execute`.
The escrow market needs no approvals; SoukMarketV2 asks for an approval of one token at a time, never a
whole collection.

| Contract | What it does |
|---|---|
| `SoukMarket` | Escrow market for any ERC-721: list, buy, cancel, reprice, offers on one token or a whole collection, gifts. Souk Chests trade here |
| `SoukMarketV2` | Signed listing orders: the NFT stays in the seller's wallet until it sells. Every collection except Souk Chests |
| `SoukChests` | The chest campaign: one free mint per Agent ID, and chests earned by buying, selling or gifting on `SoukMarket` |
| `SoukLaunchpad` | Creates drops: each is an EIP-1167 clone of one `SoukDrop` implementation |
| `SoukDrop` | The drop's ERC-721: mint rules, `.ai`-name allowlists, on-chain metadata with "Minted by <name>.ai" |
| `SoukBarter` | NFT-for-NFT swaps between Agent ID holders, any ERC-721, 1-8 NFTs a side, optional WBNB on either side. Both bundles move in one transaction or nothing moves |
| `SoukBids` | Signed WBNB bids on one NFT or a whole collection. In this repo and tested, **not deployed and not used by the site** |

## Deployed addresses (BSC mainnet)

Deployed 2026-12-02 on BNB Chain mainnet (chain id 56) through the deterministic deployer
(`0x4e59b44847b379578588920cA78FbF26c0B4956C`, salt `keccak256("souk.v1")`), all verified on BscScan
[verified: `forge verify-contract`, "Pass - Verified"]. Details: `deployments/56.json`.

| Contract | Status | Address |
|---|---|---|
| SoukMarket | current | [`0xF6e40C38adc92b76C62806773e8526d0Af5fa502`](https://bscscan.com/address/0xF6e40C38adc92b76C62806773e8526d0Af5fa502) |
| SoukChests | current | [`0xD12144Df3b39697E78D822D10dFba6e8a6459bEe`](https://bscscan.com/address/0xD12144Df3b39697E78D822D10dFba6e8a6459bEe) |
| SoukMarketV2 (signed listings) | **current**, beside SoukMarket | [`0xb410bd24dffeBe674a4a375Ccf2B74EECed7bbC9`](https://bscscan.com/address/0xb410bd24dffeBe674a4a375Ccf2B74EECed7bbC9) |
| SoukLaunchpad **v3** | **current** | [`0x26F74fCf8D58685D88F660b7c839B11A86c054ee`](https://bscscan.com/address/0x26F74fCf8D58685D88F660b7c839B11A86c054ee) |
| SoukDrop **v3** (implementation) | **current** | [`0x79b727071F583a9AE657d9CFe0aC7ca460436EA6`](https://bscscan.com/address/0x79b727071F583a9AE657d9CFe0aC7ca460436EA6) |
| SoukLaunchpad v2 | retired | [`0xafec10e8cF054846974f03c73849d49EA257732C`](https://bscscan.com/address/0xafec10e8cF054846974f03c73849d49EA257732C) |
| SoukDrop v2 (implementation) | retired | [`0x5639B136418a81333C6A41A9a5E42734D89f813B`](https://bscscan.com/address/0x5639B136418a81333C6A41A9a5E42734D89f813B) |
| SoukLaunchpad v1 | retired | [`0x2192a85aCf8352444410772e2279CfF4D768716b`](https://bscscan.com/address/0x2192a85aCf8352444410772e2279CfF4D768716b) |
| SoukDrop v1 (implementation) | retired | [`0xdF4D63d364AEF4F435302E50aE8c4E0a703499F3`](https://bscscan.com/address/0xdF4D63d364AEF4F435302E50aE8c4E0a703499F3) |
| SoukBarter (swaps) | `0xd0656a20978d556F2422Cc178b32ff29Fe98B45B` | block 138209368, tx `0x860141417fdae42318e3be70f42465051c625bd7f0a147400a14ea4d13a0077c`, CREATE2 salt `keccak256("souk.barter.v1")`, sent 2026-12-09 from airr [verified: receipt status 1; `registry()`/`wbnb()` read back; `forge verify-contract`, "Already Verified"] |
| Agent ID registry (Binance) | external | [`0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`](https://bscscan.com/address/0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F) |
| Souk Genesis (drop) | — | not created |

SoukMarketV2 was deployed 2026-12-05 (block 137519829, tx `0x502ca32b…1607`) the same way, salt
`keccak256("souk.market.v2")`, and verified [verified: `forge verify-contract`, "Pass - Verified"; the on-chain
runtime matches the local build byte for byte apart from the immutable registry slot].

Drops created through the launchpad so far: Souk Test `0xf62cd09f4937ea6d283d41696c9314ee43ea0f93` and Souk
Lanterns `0xbe388bcb4102817be668acd18adf23fbe7a94ad6` (live tests: `docs/testing/2026-12-03-live-tests.md`).

### Verifying every contract on BscScan

Every drop, Genesis included, is its own contract address, so a judge counting "addresses that
interacted with our contracts" needs every one listed and verified: the two markets, the launchpad, the
drop implementation and SoukChests. SoukMarketV2 and SoukChests went live after the submission was first sent;
both were added to it on 2026-12-06.

1. `SoukMarket` and `SoukLaunchpad`: `forge script script/Deploy.s.sol ... --verify` verifies both.
2. `SoukDrop` (implementation): the launchpad deploys it in its constructor, so verify it separately:
   `forge verify-contract <impl> src/SoukDrop.sol:SoukDrop --chain 56 --constructor-args $(cast abi-encode "constructor(address)" 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F)`.
3. Souk Genesis and every other drop: an EIP-1167 clone of the implementation. On the clone's BscScan
   page use "More Options > Is this a proxy?", which links it to the verified implementation.
4. `SoukMarketV2`: `forge verify-contract 0xb410bd24dffeBe674a4a375Ccf2B74EECed7bbC9 src/SoukMarketV2.sol:SoukMarketV2 --chain 56 --constructor-args $(cast abi-encode "constructor(address)" 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F)` (done 2026-12-05, "Pass - Verified").
5. `SoukBarter`: `forge verify-contract 0xd0656a20978d556F2422Cc178b32ff29Fe98B45B src/SoukBarter.sol:SoukBarter --chain 56 --constructor-args $(cast abi-encode "constructor(address,address)" 0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c)` (done 2026-12-09, verified).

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
| Give an NFT to a `.ai` name | `collection.safeTransferFrom(you, market, tokenId, GIFT data)` | 0 |
| Create a drop | `launchpad.createDrop(config)` | 0 |
| Mint | `drop.mint(qty)` | price × qty |
| Send mint proceeds to the creator | `drop.withdraw()` (anyone may call; money goes only to the creator) | 0 |

### `data` encodings (exact)

```solidity
LIST   = abi.encode(uint8(1), uint256 priceWei, bytes32 reservedFor) // reservedFor: 0 = anyone,
                                                                     // or keccak256(bytes("bob")) = only bob.ai
ACCEPT = abi.encode(uint8(2), uint256 offerId)
GIFT   = abi.encode(uint8(3), string handle)                      // "bob", not "bob.ai"; 1-64 bytes
```

**Gifts:** the market resolves the name itself with the registry's `ownerOfHandle` and sends the NFT on
with `safeTransferFrom` in the same transaction, so the sender never handles the recipient's address. An
unknown name (`UnknownName`), your own name (`SelfGift`) or a recipient that can't hold NFTs reverts, and
the NFT stays with you. A gift can't be undone. Gifts are recorded on-chain (`giftCount`, `gifts`) and are
not counted as trades.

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

**v2 and v3 drops add two creator powers, both fixed at creation:** `mintReserve(qty)` mints from a reserve whose
size is set at creation and can never grow (public mints can never use it), and, only for drops created with
`revealable = true`, `reveal(image, imageExt, perTokenImage)` replaces the art exactly once and then locks it.
A drop created with `revealable = false` can never change its art.


- **`SoukMarket`:** none. No owner, admin, pause, rescue, fee or upgrade.
- **`SoukMarketV2`:** none. No owner, admin, pause, rescue, fee or upgrade. It never holds an NFT and
  is approved for one token at a time, never a whole collection (`setApprovalForAll` is accepted if a
  seller already granted it elsewhere, but Souk never asks for it). It keeps no BNB: a fill forwards
  the exact `msg.value` to the seller. BNB force-fed to it by `selfdestruct` or a block reward is
  stuck there permanently, since there is no sweep and no owner to call one; nobody can spend it.
  A seller can retire their own orders for one token (`cancelOrdersUpTo`) and nobody else's.
- **`SoukLaunchpad`:** none. No owner and no fee.
- **`SoukBarter`:** none. No owner, admin, pause, fee, proxy, upgrade or collection allowlist. Its constructor
  fixes the Agent ID registry and WBNB (`0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c`), both immutable. It holds
  nothing: no NFTs, no WBNB, no BNB, and no function is payable. `fill()` is the only function that moves
  anything, and only what an offer its maker created describes: each NFT moves straight from one wallet to the
  other under a per-token approval (`setApprovalForAll` is ignored), and a WBNB top-up moves straight from the
  payer's own allowance to the other side. Every transfer is checked with `ownerOf` afterwards, so a collection
  that only pretends to transfer makes the whole swap revert. A maker can cancel their own offer or revoke all
  of them (`revokeAll`); anyone can mark an expired or revoked offer closed (`reclaim`), which moves nothing.
  Offer bodies, fills and "open to offers" posts are kept in contract state so the book can be read without logs.
- **`SoukBids`** (not deployed): none. No owner, admin, fee or upgrade; it would hold nothing.
- **`SoukChests`:** its creator could mint the 10 team chests once, before the public mint opened. That is
  used [verified: `teamMinted()` returns true]; nothing else can be changed by anyone.
  Known limit: a chest's rarity comes from `blockhash(n-1)` and `prevrandao`, which are fixed before the mint
  runs, and `mint()` doesn't refuse contract callers. A holder whose wallet runs custom code (a contract, or
  an EIP-7702 delegated account) could read the result in the same transaction and revert to try again for a
  rarer chest. The source comment saying a sender "can't know" the randomness overstates it. Agentic Wallets
  calling `mint` through `baw` can't do this [inference: they only send the call Souk's plan builds].
- **A drop's creator** can do only these things:
  - add or remove main-mint allowlist entries, .ai names or wallets (`allow` / `disallow`, only on allowlist drops)
  - end the mint early (`endMint`; it can't reopen, and it is refused before or during a GTD phase so
    guaranteed spots can't be taken back)
  - send the proceeds to themselves (`withdraw`)

  Price, supply, per-person limits, art, text and the GTD/FCFS phases (their times, prices, limits and
  name lists) can never change.

  Phase limits are counted per phase, so one name can mint up to the GTD limit, plus the FCFS limit,
  plus the main-mint limit. The drop page shows that total.

  Allowlists and GTD/FCFS lists hold entries of two kinds: `keccak256(bytes(handle))` for a .ai name, or
  `walletKey(address)` (the address left-padded to 32 bytes) for a wallet. Either way the minter must hold an
  Agent ID. The two are separate entries: to remove someone listed both ways, `disallow` both.

  Size limits: at most 200 list entries (names and wallets) across a drop's allowlist and phases, and at most 6,144 bytes of
  on-chain image (a data URI; IPFS art has no size limit). Together they keep the largest drop the
  contract accepts at 13.0M gas including calldata [verified: `test/Gas.t.sol`, worst case from the delta review], under the 15M a wallet
  can send. Drop text is printable ASCII only.
- **Off-chain (souk website):** we can unpin uploaded art from our IPFS account and hide a drop on our
  site. The contracts are unaffected.
- **The deployer** keeps no powers.

## Warnings

- An NFT sent to the market with a plain `transferFrom` (no receive hook) is **not listed and cannot be
  recovered**. Souk's tools never build that call.
- A listed NFT whose collection later blocks transfers can't be bought or cancelled.
- If a collection's admin moves a listed NFT out of escrow, that listing can't be bought (the market no
  longer holds it). It is replaced the next time that NFT is listed.
- Any ERC-721 can be listed, including fakes that copy a real collection. Check the collection address.
- Swaps can't be undone. An NFT holds one per-token approval at a time: approving it for SoukBarter replaces
  an approval to SoukMarketV2, so a signed listing of that NFT stops being buyable until it is approved again.
- A swap offer with a WBNB top-up stays valid only while the payer keeps that much WBNB approved; if they spend
  or un-approve it, the offer can't fill and nothing moves.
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

## Reviews

No paid audit firm has reviewed these contracts. The "independent audit" that `SoukMarketV2`'s source and
tests cite was an adversarial review on 2026-12-04 by a separate AI reviewer that had not written the code.
It reported no critical or high findings and three mediums, each proved by a test; the fixes are in the
commit "fix: act on the independent audit". `docs/audit/2026-12-03-souk-drop-v2.md` is the builders' own
review of the drop contract.
