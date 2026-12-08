# Souk

An NFT market, swap desk and launchpad on BNB Chain where every buyer, seller, swapper and minter holds an Agent ID
(a `.ai` name).
People don't connect a wallet to the site: they tell their AI agent what to do, the agent gets the exact
transaction from Souk, shows them what it does, and sends it from their Binance Agentic Wallet only after they
say yes.

- **Live site:** https://soukagent.xyz
- **Agent entry point:** https://soukagent.xyz/skill.md (and `/llms.txt`)
- **Analytics:** https://soukagent.xyz/stats
- Built for the Binance Wallet × BNB Chain Agent ID Hackathon (deadline 2026-12-09 08:00 UTC).

Numbers in this file are marked **[verified: how]**, **[self-reported: source]** or **[inference]**.

## How it works

```
 person ──"list my Relay #714 for 0.02 BNB"──▶ their AI agent
                                                  │ 1. reads soukagent.xyz/skill.md
                                                  │ 2. GET /api/plan/list?…&from=<wallet>
                                                  ▼
                                    ┌──────────────────────────────┐
                                    │ Souk web (Next.js on Vercel)  │
                                    │  /api/plan/<action>           │  checks the chain, builds the tx,
                                    │  pages, read APIs, skill.md   │  explains it in one sentence
                                    └──────────────┬───────────────┘
                                                   │ {summary, warnings, steps[], tx?, sign?}
                                                   ▼
                     3. shows summary + warnings ─▶ person says yes
                     4. baw contract-call preview   (wallet simulates, flags risks)
                     5. baw contract-call execute   (sends; some NFT moves also ask for
                                                     a second approval in the Binance App)
                     6. listing on V2 only:         baw sign-message, then POST /api/orders;
                                                     the plan's steps[] says what, in order
                                                   ▼
        ┌────────────────── BNB Chain (chain id 56) ───────────────────┐
        │ SoukMarket      escrow: chests, offers, gifts; no fee         │
        │ SoukMarketV2    signed listings, NFT stays in wallet; no fee  │
        │ SoukBarter      NFT-for-NFT swaps, both sides at once; no fee │
        │ SoukChests      chest campaign: free mint, earned claims      │
        │ SoukLaunchpad v3  creates drops (EIP-1167 clones of SoukDrop) │
        │ SoukDrop        one collection: GTD → FCFS → public phases    │
        │ Agent ID registry (Binance)  handleOf / ownerOfHandle         │
        └───────────────────────────────────────────────────────────────┘
```

The site never signs anything and never holds keys. Every transaction is built by a public, read-only API, and
the person's own wallet simulates and sends it.

### Where Agent ID does real work (it's checked on-chain, not just a gate)
- **One person, one limit:** drop limits count per Agent ID, not per wallet.
- **Name lists:** allowlists, GTD and FCFS lists take `.ai` names (or wallets); minting still needs an Agent ID.
- **Gift to a name:** send an NFT to `alice.ai`; the market resolves the owner on-chain.
- **Sell to a name:** a listing can be reserved so only one `.ai` name can buy it.
- **Both sides, at the moment of sale:** a signed listing checks the seller's and the buyer's Agent IDs when it
  fills, not when it was signed, so a listing dies with its seller's Agent ID.
- **Swaps between two Agent IDs:** both the maker and the taker of a swap must hold an Agent ID, checked when the
  offer is made and again when it fills. An offer can be reserved for one wallet.
- **A shop per name:** `/shop/<name>` shows a person's listings, trades and mints.

## Live deployment (BNB Chain mainnet)

| Contract | Status | Address |
|---|---|---|
| SoukMarket (escrow) | current | [`0xF6e40C38adc92b76C62806773e8526d0Af5fa502`](https://bscscan.com/address/0xF6e40C38adc92b76C62806773e8526d0Af5fa502) |
| SoukMarketV2 (signed listings) | **current**, beside SoukMarket | [`0xb410bd24dffeBe674a4a375Ccf2B74EECed7bbC9`](https://bscscan.com/address/0xb410bd24dffeBe674a4a375Ccf2B74EECed7bbC9) |
| SoukBarter (swaps) | **current** | [`0xd0656a20978d556F2422Cc178b32ff29Fe98B45B`](https://bscscan.com/address/0xd0656a20978d556F2422Cc178b32ff29Fe98B45B) |
| SoukChests | current | [`0xD12144Df3b39697E78D822D10dFba6e8a6459bEe`](https://bscscan.com/address/0xD12144Df3b39697E78D822D10dFba6e8a6459bEe) |
| SoukLaunchpad **v3** | **current** | [`0x26F74fCf8D58685D88F660b7c839B11A86c054ee`](https://bscscan.com/address/0x26F74fCf8D58685D88F660b7c839B11A86c054ee) |
| SoukDrop **v3** (implementation) | **current** | [`0x79b727071F583a9AE657d9CFe0aC7ca460436EA6`](https://bscscan.com/address/0x79b727071F583a9AE657d9CFe0aC7ca460436EA6) |
| SoukLaunchpad v2 | retired | [`0xafec10e8cF054846974f03c73849d49EA257732C`](https://bscscan.com/address/0xafec10e8cF054846974f03c73849d49EA257732C) |
| SoukDrop v2 (implementation) | retired | [`0x5639B136418a81333C6A41A9a5E42734D89f813B`](https://bscscan.com/address/0x5639B136418a81333C6A41A9a5E42734D89f813B) |
| SoukLaunchpad v1 | retired | [`0x2192a85aCf8352444410772e2279CfF4D768716b`](https://bscscan.com/address/0x2192a85aCf8352444410772e2279CfF4D768716b) |
| SoukDrop v1 (implementation) | retired | [`0xdF4D63d364AEF4F435302E50aE8c4E0a703499F3`](https://bscscan.com/address/0xdF4D63d364AEF4F435302E50aE8c4E0a703499F3) |
| Agent ID registry (Binance) | external | [`0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F`](https://bscscan.com/address/0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F) |

"Retired" launchpads make no new drops; drops they made stay valid and keep counting on `/stats`. All verified on
BscScan [verified: `forge verify-contract`, "Pass - Verified"]. v2 added a creator reserve and an optional
one-time reveal; v3 (final) drops the stored minter name (cheaper mints: one public mint 126,860 → 100,087 gas)
and reports ERC-4906.

Deployed 2026-12-02 from the builder's Agentic Wallet through the deterministic CREATE2 deployer, and all three
are verified on BscScan [verified: `forge verify-contract`, "Pass - Verified"]. Drops created so far:
**Souk Test** `0xf62cd09f4937ea6d283d41696c9314ee43ea0f93` and **Souk Lanterns**
`0xbe388bcb4102817be668acd18adf23fbe7a94ad6` (50 IPFS-folder lanterns with GTD and FCFS phases). Souk Genesis
is not created yet.

SoukBarter was deployed 2026-12-09 (block 138209368) after an independent audit whose attack tests are kept in
`contracts/test/Barter.audit.t.sol`, and is verified on BscScan [verified: `forge verify-contract`; `registry()` and
`wbnb()` read back on mainnet]. Swaps: any ERC-721, 1-8 NFTs a side, optional WBNB on either side, both bundles
move in one transaction or nothing moves. A full swap was run on a mainnet fork; not yet run on mainnet, because it
needs a second person.

**Owner powers:** both markets, SoukBarter and the launchpad have no owner (no admin, pause, fee or upgrade). SoukChests'
creator had one power, minting the 10 team chests once before the public mint, and it is used
[verified: `teamMinted()` returns true]. A drop's creator can
only edit its list, end the mint early (never before or during GTD), and withdraw proceeds. The website can hide
a drop from its own pages and unpin art it uploaded; that never touches tokens. Full list:
[contracts/README.md](contracts/README.md#powers-complete-list).

## Repository

```
contracts/   Foundry: SoukMarket(V2), SoukBarter, SoukLaunchpad, SoukDrop, SoukChests, tests, deploy + CREATE2 scripts
web/         Next.js 16 site + plan API + agent docs (skill.md / llms.txt), deployed on Vercel
docs/        research, design spec, plans, live test log
```

- [contracts/README.md](contracts/README.md): flows, exact `data` encodings, powers, warnings, tests.
- [web/README.md](web/README.md): pages, APIs, configuration, caching, design system.
- [docs/testing/2026-12-03-live-tests.md](docs/testing/2026-12-03-live-tests.md): every mainnet test with tx hashes and timings.
- [docs/testing/2026-12-09-barter-live.md](docs/testing/2026-12-09-barter-live.md): the swap tests on mainnet, with tx hashes.
- [docs/design/souk-design.md](docs/design/souk-design.md): the design spec (status notes at the top).

## Tests

- Contracts: **285 tests pass** across 29 suites, including the swap audit's attack tests [verified:
  `forge test --no-match-contract Fork`, 2026-12-09]. Mainnet-fork suites `ForkSoukTest` 7/7 and
  `Create2KitForkTest` 1/1 [verified: 2026-12-02].
- Web: **224 unit tests pass** [verified: `vitest run --project unit`, 2026-12-09]; typecheck clean. The swap
  flow (offer, take, cancel, the audit's two fixes) also runs against a mainnet fork in `test/barter.anvil.test.ts`.
- Live on mainnet: create drop (single image and IPFS folder), mint in GTD, FCFS and public phases, list, reprice, cancel, offer, collection offer,
  cancel offers, gift. See the [live test log](docs/testing/2026-12-03-live-tests.md).
- Swaps on mainnet, 2026-12-09: offer, cancel, and two fills (one with a 0.001 WBNB top-up) [verified: tx hashes in
  the [swap test log](docs/testing/2026-12-09-barter-live.md)]. These ran between the builders' own two wallets,
  `airr.ai` and `washed.ai`. Both wallets are left out of every figure on `/stats`, and the swap activity table marks
  their rows "team test", so these tests count as nobody's use.
- Not yet tested live: buying, accepting a market offer and reserved listings.

## Run it

```bash
# contracts
cd contracts && forge build && forge test --no-match-contract Fork

# web (reads BNB Chain mainnet; set the addresses above)
cd web && npm install
SOUK_MARKET=0xF6e40C38adc92b76C62806773e8526d0Af5fa502 \
SOUK_LAUNCHPAD=0x26F74fCf8D58685D88F660b7c839B11A86c054ee npm run dev
npm run test:unit
```

Deploy: `cd web && npx vercel deploy --prod`. Configuration is in [web/README.md](web/README.md#configuration).

## Safety rules the product follows
- No wallet connection, QR or pairing code on the site; it never asks for keys or seeds.
- The agent instructions never skip the person's yes, the wallet preview, or the in-App approval.
- No unlimited approvals. A listing approves the market for that one token only, never `setApprovalForAll`;
  a Souk Chest listing moves the chest into the escrow market instead. Buying sends exact BNB.
- Risk line on every trading action ("NFT prices can go to zero. Souk promises no returns."), and the plan API
  returns warnings the agent must show.
- Analytics (`/stats`) shows real chain data only, and leaves the builders' own wallets (`airr.ai`, `washed.ai`)
  out of every figure.
  Collection and token pages list every on-chain sale, the builders' test trades included.
- No "look up someone's wallet by name" feature; names are only used as the person's own identity or as a
  recipient they choose.
