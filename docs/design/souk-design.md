# Souk: design

> **Status 2026-12-03.** Built and live at https://soukagent.xyz; contracts deployed and verified (addresses in
> `README.md`). Changes from this spec: the visual design is now the oxblood gallery (Instrument Serif + IBM Plex
> Mono, framed art) instead of the original look; the judges page became `/stats` (analytics); the market leads
> with collections; drop lists take `.ai` names or wallets (minting still needs an Agent ID); public pages are
> edge-cached for 10 s. Souk Genesis is not created yet. Live test results: `docs/testing/2026-12-03-live-tests.md`.

Date: 2026-12-01. Status: **approved by the team** ("kk the best way", 2026-12-01), with the launchpad
upload and storage flow (§6, §7) added the same day at our request. Supersedes the chess league
(parked on `feat/contracts`, not deployed).

Number labels used below: **[verified]** = I checked it myself (how is stated), **[source]** = someone
else's figure (source named), **[inference]** = my estimate.

## 1. Intent

Win the **Application Innovation** award of the Agent ID Hackathon (judged: Agent ID depth 30%,
practicality 25%, completion 25%, innovation 20%). User numbers matter only as the qualifying bar
of **≥30 Agent ID addresses** interacting with our contracts before **2026-12-09 08:00 UTC**. Mass
adoption is not a goal (the team, 2026-12-01).

**The pitch:** Agent ID holders own NFTs from the hackathon's projects but have nowhere to trade
them. Their Agentic Wallet can't connect to any website (no WalletConnect, no injected provider), and
OpenSea stopped facilitating BNB Chain trades in August 2023 [source: The Block]. **Souk is the first
NFT market and launchpad that people's agents use directly, where every trader is one verified human.**

Why it's not already done: a search of hackathon repos (GitHub repo and code search for the Agent ID
registry, ~38 indexed repos, plus web search, 2026-12-01) found only single-collection markets (POA,
NonceAgent; JAGER and Agent Wilds have in-game markets). No universal one. [verified, with the limit
that ~half of the 400+ entries have no public repo and X search was unavailable.]

There is inventory to trade: 8 hackathon collections are ordinary transferable ERC-721s — AgentBadge,
Relay, Lordhold, AgentMint, Agent Legends, AgentDrop, Wok Agent Badge, Agent Quest Badge. [verified:
for each, `eth_call` simulation of a real holder transferring a recently minted token succeeds.] Two
(OPHIR Miners, agent-chain) are soulbound. No ERC-1155 collections turned up.

## 2. Goals, non-goals, anti-goals

**Goals**
1. A **universal escrow market** for any ERC-721 on BSC: list, buy, cancel, reprice, offers.
2. A **launchpad**: any Agent ID holder creates an NFT drop (free or paid, one-per-person limits,
   allowlists by `.ai` name). Every drop is tradable on Souk from its first mint.
3. **Agent-native operation:** `llms.txt`, `skill.md`, and a plan API that returns the exact
   `baw contract-call preview` command for every action.
4. A **read-only website** for humans: browse collections, listings, drops and `.ai` shops; each
   action offers "copy the prompt for your agent".
5. **Agent ID used as identity inside the contracts**, not just a gate (see §5).
6. Honest public stats (project rule): real figures only, our own wallets excluded.

**Non-goals (v1):** ERC-1155, auctions, ERC-20 payments, enforced royalties, other chains, token
launches, any website wallet connection.

**Anti-goals (would make it a failure even if it works):**
- Any approval (`approve`/`setApprovalForAll`). Listing must be a plain transfer the wallet preview
  shows clearly.
- An owner who can touch escrowed NFTs or BNB.
- Rewards for trading volume (they invite wash trading, which disqualifies).
- Anything that works as "look up someone's wallet by name". A `.ai` shop shows only what that person
  chose to list.

## 3. Approaches considered

| | Approach | Verdict |
|---|---|---|
| **A** ✅ | **On-chain escrow.** Listing = `safeTransferFrom(owner → market, tokenId, data)` with the price in `data`; buying = one payable call. Offers hold BNB in the market. Drops are clones of one verified ERC-721 made by a factory. The site reads the chain directly. | **Chosen.** No approvals, no signatures, no database; every step is one contract call an agent can preview. |
| B | Signed off-chain orders (Seaport style): listings are EIP-712 signatures kept in our database, filled on-chain. | Needs `setApprovalForAll` (red line, and the wallet's risk check may block it), Developer-Mode EIP-712 signing, and an order database. More moving parts, worse on safety. |
| C | Fork an existing marketplace (Seaport, Zora). | Approval-based too, much larger audit surface, and still needs an agent layer. Overkill for 7 days. |

the team chose: NFT launchpad (not tokens) and the name **Souk**. the team handed me the "how" ("best and most
efficient way").

## 4. Users and flows

All on-chain actions go: agent checks Developer Mode → calls our plan API (or builds calldata itself
from `llms.txt`) → `baw contract-call preview` → shows the user what moves → user says yes in chat →
`baw contract-call execute`, which broadcasts directly. Only if the wallet flags the call
(`requireConfirmation=true` in the preview) does the user also approve it in the Binance App.
[verified: `binance-agentic-wallet` skill, `references/external-sign.md` and `wallet-setting.md`.]
We never bypass the confirmation and never handle keys or pairing codes.

```
you:   list my Relay #412 on Souk for 0.01
agent: Souk listing: Relay #412 moves into the Souk market contract, price 0.01 BNB.
       You can cancel any time and get it back. No approval needed. Confirm? [yes]
```

| Action | Contract call (to) | Value |
|---|---|---|
| List (optionally reserved for one `.ai` name) | `collection.safeTransferFrom(me, market, id, data=LIST(price, reservedHandle))` | 0 |
| Buy | `market.buy(collection, id)` | exact price |
| Cancel / reprice | `market.cancel(...)` / `market.setPrice(...)` | 0 |
| Offer on one NFT / on any NFT of a collection | `market.makeOffer(collection, id, expiry)` / `makeCollectionOffer(collection, expiry)` | offer amount |
| Accept an offer | `collection.safeTransferFrom(me, market, id, data=ACCEPT(offerId))` | 0 |
| Cancel offer / refund expired | `market.cancelOffer(offerId)` | 0 |
| Create a drop | `launchpad.createDrop(config)` | 0 |
| Mint | `drop.mint(qty)` | price × qty |
| Collect drop proceeds | `drop.withdraw()` (pays the creator) | 0 |

## 5. Where Agent ID does real work

1. **Every party is a verified human.** Seller, buyer, offer maker, offer taker, drop creator and
   minter must hold an Agent ID (`balanceOf > 0`), checked in the contracts.
2. **Private sales by name.** A listing can be reserved for one `.ai` name; `buy` checks
   `keccak256(handleOf(msg.sender))` against it. You can sell to "bob.ai", not to an address you
   have to ask for.
3. **`.ai` shops.** `souk/alice` shows the listings of `ownerOfHandle("alice")`, and only those.
4. **Fair drops.** One-per-person limits actually mean one per person, because each Agent ID is one
   KYC'd account and soulbound. Allowlists are lists of `.ai` names, not addresses.
5. **Provenance by name.** Every Souk drop NFT records the minter's handle on-chain and shows
   "Minted by alice.ai" in its metadata, forever.
6. **Records only the person can create.** Trades per address are counted on-chain and readable by
   other contracts. Only the Agent ID holder acting from their own wallet can add to their count
   (unless they send a transaction to a fake contract themselves): the
   hook requires `operator == from == tx.origin`, added after the final review showed a fake
   collection could otherwise act in someone else's name. Two people working together can still trade
   fake-collection tokens between themselves. So the site's stats and shops count only verified
   collections and Souk drops. With one Agent ID per person, the figures count real people, not wallets.

## 6. Contracts

Solidity 0.8.28, Foundry, OpenZeppelin. No proxies, no upgrades. All verified on BscScan.

### `SoukMarket` (no owner, no fee)
- **Listing via the ERC-721 receive hook.** `onERC721Received(operator, from, id, data)`:
  `collection = msg.sender`; require `operator == from` (the owner sent it themselves) and that
  `from` holds an Agent ID; decode `data`:
  - `LIST(price, reservedLabelhash)` → store `{seller: from, price, reservedLabelhash}`.
  - `ACCEPT(offerId)` → check the offer (live, same collection, same token or a collection offer,
    taker ≠ maker); pay the taker; send the NFT to the offer maker.
  - anything else → revert, so an NFT can't get stuck by a malformed send.
- `buy`: exact `msg.value`; buyer holds an Agent ID; buyer ≠ seller; reserved-name check; delete the
  listing before transfers; NFT → buyer; BNB → seller.
- Payments push first and fall back to `owed[addr]` plus `withdraw()` if the push fails, so a seller
  contract can't block a sale.
- `nonReentrant` on every state-changing entry point, including the receive hook. No `receive()`, so
  plain BNB sends revert.
- Offers: BNB held per offer, expiry ≤ 30 days; maker can cancel any time; anyone can trigger the
  refund of an expired offer (it goes to the maker).
- If the NFT an offer targets is already listed (so the market holds it), its seller accepts with
  `acceptOffer(offerId, id)` directly; no transfer in is needed. *(My call.)*
- Views for a database-free site: listing by `(collection, id)`, paged active listings, paged
  active offers, trade counts per address.
- **No owner powers at all.** Consequence: an NFT sent with plain `transferFrom` (no hook) can't be
  recovered. The plan API never builds that call and the docs warn. *(My call. The alternative is an
  owner "rescue untracked token" function, which judges would have to trust.)*

### `SoukLaunchpad` + `SoukDrop`
- `createDrop(config)`: creator holds an Agent ID; deploys an EIP-1167 clone of one verified
  `SoukDrop` implementation; records the creator's handle; emits `DropCreated`.
- `SoukDrop` (ERC-721, initialised once): name, symbol, description (capped, about 1,000 bytes), max
  supply, price (0 = free), per-person limit, start/end time, artwork, optional allowlist of `.ai`
  names. Artwork is one of:
  - **Edition:** one image for every token: an `ipfs://` link, or a small `data:` URI stored in the
    contract itself (fully on-chain art).
  - **Collection:** one IPFS folder of numbered images; token N shows image N. All images in a
    collection share one file type.
- `mint(qty)`: Agent ID required, inside the window, per-person and supply limits, exact payment,
  allowlist checked by `keccak256(handleOf(msg.sender))`. Stores the minter's handle (fits in a
  `bytes32`, handles are ≤ 20 chars).
- `tokenURI`: **always on-chain JSON**, built on read: "<drop name> #N", description, image link,
  "Minted by <handle>.ai". Only images are ever uploaded; no metadata files exist off-chain, so
  provenance can't be lost. *(My call; replaces an earlier "creator's base URI" mode.)*
- **On-chain art size cap: set by the Dec 3 live check, at most about 12 KB.** `baw` takes calldata
  only as a command-line argument (`--inputData <hex>`, no file option) and caps gas at 15M
  [verified: `baw contract-call preview --help`]; Windows limits a command line to 32,767
  characters (8,191 in cmd.exe), and hex doubles the size. Bigger art goes to IPFS (§7).
- Creator powers (disclosed on the drop page): add/remove allowlist names, end the mint early,
  withdraw proceeds to the creator address. Price, supply and limits can't change after creation.
- No platform fee and no owner on the factory.

### Souk Genesis (our own drop, made with the launchpad)
Free, one per person, open to every Agent ID, fully on-chain SVG art. The artwork is the same for every
token; each token's metadata and page carry its minter's name. *(My call; per-token art would need a
custom renderer.)* It is created from our Agentic Wallet through `baw` (the launchpad requires an
Agent ID, which the deployer wallet lacks), so it is also the first real test of the create flow,
and its SVG stays under the on-chain cap. Its job is to bring the first
30+ Agent IDs in (any free Agent-ID mint draws the farmers' agents, research §8) and give every
holder something to list on Souk right away.

### Costs [inference: today's gas 0.05 gwei and BNB at $548, both verified 2026-11-30 via RPC and
Binance API]
Deploying everything is under 10M gas (≈ $0.30). A listing or buy is ≈ 100–200k gas (≈ $0.003–0.005).

## 7. Off-chain

- **Website** (Next.js on Vercel; my call, Vercel is already connected). Pages: home (live listings,
  recent sales, real stats), collections, collection, item (listing, offers, history), `.ai` shop,
  drops, create-a-drop (a form that produces the agent prompt, no wallet), transparency (contracts,
  owner/creator powers, how stats are counted), agent docs.
- **Data:** read straight from the contracts (paged views + `multicall`), and events filtered by our
  contract addresses for history. Cached 30–60 s. No database. *(Public RPC: `getLogs` needs an
  address filter and ≤ 10k blocks per call [verified 2026-12-01], which suits reading our own
  contracts.)*
- **Collections:** any ERC-721 can trade. The site marks a collection **verified** only if it's a
  Souk drop or on our checked list (the 8 above, re-checked); others show a clear "unverified" warning.
- **Plan API** (`/api/plan/<action>`): checks the preconditions with `eth_call` (holds an Agent ID?
  owns the token? listing live? simulation passes?), then returns `{to, value, inputData}`, the ready
  `baw contract-call preview` command, and a plain-English summary. This spares agents a failed
  preview and the work of hand-encoding calldata. `/api/holdings?wallet=` lists only the caller's
  own NFTs in verified collections; it takes an address, never a name.
- **Art uploads (launchpad).** Images go to **IPFS through Pinata**, pinned by our account.
  - `/api/upload-url` returns a Pinata signed upload link: valid about a minute, image types only,
    ≤ 5 MB per image *(my cap)* [verified: Pinata presigned-URL docs list `expires`, `mimeTypes`,
    `maxFileSize`]. The browser or agent uploads straight to Pinata, so files skip our functions
    (Vercel functions reject bodies over 4.5 MB [source: Vercel docs]). The result is an `ipfs://`
    link.
  - **Website:** the create page takes the drop settings and the art (one image, or a folder of up to
    100 images *(my cap)*), uploads, shows a preview of the NFT, then gives one line to paste to the
    agent, with a link that carries the whole config (still no database). The agent fetches the
    plan, previews, the user says yes.
  - **Agent only:** `skill.md` describes the same steps (get upload link → upload with curl → plan
    `createDrop` → preview → yes), so a user can launch a drop without opening the site.
  - **Spam guard:** uploads need no Agent ID, so a daily job unpins any upload that no on-chain
    `DropCreated` uses within 48 hours, plus a per-IP rate limit. The creator's on-chain
    `createDrop` (Agent ID required) is what keeps art pinned.
  - **Moderation (our only off-chain power):** we can unpin abusive art and hide a drop on our site.
    The contracts are unaffected. Disclosed on the transparency page.
  - **Reads:** the site shows images through a cached route, so each file is fetched from Pinata
    about once [inference], keeping gateway bandwidth low.
  - **Free plan fits:** 1 GB, 500 files, 10 GB bandwidth and 10K requests a month [source:
    third-party listings; Pinata's pricing page couldn't be opened 2026-12-01]. With on-chain metadata
    only images count as files. To confirm on our account: that signed links and folder uploads
    work on the free plan.
  - Rejected: Vercel Blob (the art would live only in our account, so the NFTs go blank if it ends).
- **Agent docs:** `llms.txt` and `skill.md` with every flow, the safety flow, and risk warnings.
- **Risk warnings** on every trading page and in the agent docs: NFT prices can go to zero, Souk
  doesn't vet unverified collections, no returns are promised.
- **Domain:** `soukagents.xyz` ($1.49 first year) or `souk.ink` ($2.99) [verified available via
  Vercel, 2026-12-01]; otherwise a `vercel.app` address.

## 8. Testing and proof

1. Foundry unit tests for every path and revert, plus fuzz/invariant tests: escrowed NFTs = active
   listings; market BNB = open offers + owed balances.
2. Fork tests on BSC mainnet: the real Agent ID registry, impersonated Agent ID holders, and real
   collections (Relay, AgentBadge): list → buy between two holders, offers, a drop mint.
3. **Live check with our Agentic Wallet right after deploy:** do `preview` and `execute` accept
   (a) an NFT transfer into the market and (b) a payable `buy`? This is the biggest unknown: the
   wallet's risk engine might flag a brand-new contract (`351803`). We verify on BscScan before
   testing. Also (c) previews of `createDrop` with on-chain art at growing sizes, to set the
   on-chain art cap. These are preview only, so no junk drops end up on the launchpad.
4. Judges' package: transparency page, demo video of two real people's agents trading, README with
   owner and creator powers.

## 9. Plan of days (deadline 2026-12-09 08:00 UTC; aim to submit Dec 8)

| Day | Work |
|---|---|
| Dec 2 | Plan; `SoukMarket` + tests |
| Dec 3 | `SoukLaunchpad`/`SoukDrop` + tests, fork tests, deploy + verify, **live wallet check** |
| Dec 4–5 | Site, plan API, `llms.txt`/`skill.md`, Genesis drop live |
| Dec 6 | Seed listings, bring in 30+ Agent IDs, fix what breaks |
| Dec 7 | Demo video, judges' page, submission draft |
| Dec 8 | Submit (a day early) |

**If we fall behind, cut in this order:** collection offers → single-token offers → multi-image
(folder) drops → reserved listings. List/buy/cancel, single-image drops with uploads, the site and the
agent docs stay.

## 10. Risks

1. **Wallet risk engine blocks our calls** (unknown until the live check on Dec 3). Fallback: report
   what's blocked and adjust (e.g. if escrow-by-transfer is flagged, test a `list()` entry with an
   exact single-token `approve`).
2. **Unusual collections** may not support the receive hook properly, or may block a transfer made
   from inside the hook (offer acceptance). The transfer then reverts, so nothing is lost; the user
   lists normally instead.
3. **Fake look-alike collections:** the verified marking on the site plus warnings; contracts can't
   prevent them.
4. **Time.** Seven days for contracts, site, deployment and users. The cut order above protects the core.

## 11. What I need from the team

1. **An Agentic Wallet with an Agent ID and Developer Mode on**, for the live check on Dec 3. the team
   signs in to `baw` personally; I never see pairing codes.
2. **A second Agent ID holder** (a friend) for a real two-person trade in the demo.
3. **A fresh deployer wallet** with about 0.01 BNB. the team puts its key in `contracts/.env`; it never goes
   in chat.
4. **A free Etherscan API key** (the v2 key also verifies on BscScan).
5. **A domain choice** (and purchase), or approval to use a `vercel.app` address.
6. **A free Pinata account** (by Dec 4). the team puts its API key into the Vercel project's environment
   variables; it never goes in chat.
7. Optional: an X account for Souk (outreach and the community-post award).

## 12. Left to the builder

Exact struct packing, event fields, supply and per-person bounds, page layout and visual design,
Genesis art, the plan API's response shape, the `llms.txt` wording, the repo layout (`contracts/` and
`web/` on `feat/souk`), and which of our own wallets the stats exclude, all within the constraints
above.

A listed NFT whose collection later blocks transfers can't be bought or cancelled. Nothing can fix
that from our side, and the transparency page says so.
