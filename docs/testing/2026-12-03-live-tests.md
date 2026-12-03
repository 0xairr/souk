# Souk live tests on BNB Chain mainnet

Run 2026-12-02 and 2026-12-03 from the builder's Agentic Wallet (`airr.ai`). Every step went the way a user's
agent goes: `GET https://soukagent.xyz/api/plan/<action>` → `baw contract-call preview` (only sent if the
simulation passed with no risks, approvals or permission changes) → `baw contract-call execute` → wait for the
receipt. Times are wall clock for that whole step, measured on the builder's machine in Pakistan
[verified: script timestamps]. All hashes are on BscScan. These are the builder's own wallet, so none of this
counts in Souk's public numbers (`SOUK_OWN_WALLETS`).

## Deploy and verify (2026-12-02)

| Step | Result | Tx |
|---|---|---|
| Deploy SoukMarket via CREATE2 | OK, 2,716,629 gas | `0xac9103ad1dce157a0d62827a2fa52ea96b2f340c412157ac8f69ab4bc4795c31` |
| Deploy SoukLaunchpad (+ SoukDrop implementation) | OK, 4,304,646 gas | `0x618c5e0abdeb84aa773f8ec54c8261f119a4d783eff886579e121741722a678b` |
| Verify all three on BscScan | "Pass - Verified" | `forge verify-contract` |

## Market and single-image drop (2026-12-03)

| # | Step | Result | Tx |
|---|---|---|---|
| 1 | Create **Souk Test** (free, 50, 1 per Agent ID, art uploaded to IPFS through Souk) | OK, 530,528 gas | `0x04e397a3555682d4e787ad71194df9af421ed95aaf8bc3b9cbf8f40d4e358656` |
| 2 | Mint 1 | OK; site shows "1 of 50 minted, by airr.ai" | `0x6879371d638d69e4de90295b4a8c80b90d36cac1841de9255d70d5af2df87876` |
| 3 | List #1 | Wallet returned `PENDING_CONFIRMATION` ("High-risk transaction, please confirm in the App"); listed after approval in the Binance App | hash not captured |
| 4 | Change price to 0.5 BNB | OK | `0xae9d967bc8e0476d7218ed3bbfe0d080e8e5441e00ec6e1da3bd33ce479f246f` |
| 5 | Cancel listing | OK, NFT back in the wallet | `0xb211141b118589361189f0ab14a7d4141d4d2ad2065b40a12bef67e84a87b38d` |
| 6 | Offer 0.0001 BNB on Relay #714 | OK | `0xad2440cc8c797e4aac1af48bcbb3466d20a1a559281210a80a8b3f2b24462095` |
| 7 | Cancel offer #0 | OK, BNB returned directly | `0x047764d52c9c6909500523feb894f65c11a979947c7c96c34bba583120b408e5` |
| 8 | Collection offer 0.0001 BNB on Relay | OK | `0x3e45b43e9be279495f4f473f2943e2b6330ca4f750b06772401fa97afef848cc` |
| 9 | Cancel offer #1 | OK, nothing left owed | `0x82b8b3ecf3d38bc6f988032cdeb0fe7b41e3e741dbb5962a1c3a7b1defc2408d` |
| 10 | Gift #1 to `agent.ai` | OK; the market resolved the owner on-chain; `giftCount` = 1; no in-App approval asked this time | `0x6e3b59a2ab6d0dbf2f2cf1e0748e49f1ce2ac879bebc50e56df251e62c8ff514` |

## IPFS folder art with GTD and FCFS phases (2026-12-03)

**Souk Lanterns** `0xbe388bcb4102817be668acd18adf23fbe7a94ad6`: 50 different SVGs in one IPFS folder (token N
shows `N.svg`), free, GTD then FCFS (10 minutes each, list = `airr`), then public for every Agent ID.

| Step | Time | Result | Tx |
|---|---|---|---|
| Upload 50 SVGs to Pinata as one folder | 3.2 s | CID `bafybeiaiy26pxjiz5euqv5p6afthwaxj4kh3k4wipsuj23uljjrako73ba`; `/api/img/<cid>/7.svg` → 200 | n/a |
| Create the drop | 6.0 s | OK, 749,967 gas | `0x1ebc993abf75d49cc695af9dc2e2f327c457106a9e57d8e5dfd05132cfe6b2de` |
| Mint in GTD | 6.6 s | OK, token #1 | `0x4b814e64c30be1281208fdbdb1ce620636567df1d940cbf45d7e4173fc966193` |
| Mint in FCFS | 4.8 s | OK, token #2 | `0x83a298b6674dbc4ee7c5d6a02e033cd9565cdba1ce4bd070fa8bc0f95451fb0b` |
| Mint in public | 6.7 s | OK, token #3; all three phases worked | `0xd3df1ed7a467465070cbbebd7a12457155e545eb2488b572819d30dab3d1b480` |

## Where the time goes

| Part | Time |
|---|---|
| Souk plan API (from Pakistan to Vercel `iad1`) | 0.5–0.8 s |
| Souk public pages, edge-cache hit | ~0.25 s |
| `baw` CLI call (preview or execute) | 1.0–1.3 s each |
| Block confirmation | 1–3 s |

[verified: curl `time_starttransfer` and timed `baw` calls, 2026-12-03]

## Findings and fixes

- **In-App second approval.** Moving an NFT out of the wallet (listing) returned `PENDING_CONFIRMATION` with no
  tx hash. `skill.md` now tells agents to ask the person to approve in the Binance App within 5 minutes.
- **Own wallet counted in stats.** `SOUK_OWN_WALLETS` was empty, so the builder's mints counted. Set it; the
  public numbers now leave the builder out.
- **Pages were uncached** (0.5–0.75 s each). Added a 10-second edge cache for public pages.

## Not tested yet

Buying a listing, accepting an offer (direct and through the transfer hook) and reserved listings need a second
person with their own Agent ID. Testing them between two of the builder's own wallets would be wash trading, so
they wait for a real second participant.
