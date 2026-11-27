# Agent ID Hackathon — Research & Competitive Analysis

Researched 2026-11-27 (UTC−8). Sources: the two @BinanceWallet posts (via FxTwitter), the official
announcement, the Agent ID contract source on BscScan, Binance Agentic Wallet docs and skill (v1.15.0),
BNB Agent Studio docs, competitor X accounts and websites, and 114 hackathon repos on GitHub.

## 1. The event

- Hosts: Binance Wallet + BNB Chain. Prize pool: 60,000 USDC.
- Announcement: https://www.binance.com/en/support/announcement/detail/95f5dbe0ea674a48a739b59e046648bf
- Submission form: https://app.binance.com/uni-qr/user-survey/fb26d2bd25e04329b1ba77c7b3811d23
- **Submission window: 2026-11-18 08:00 UTC → 2026-12-09 08:00 UTC** (about 11.5 days left from today).
- Internal review: Dec 9–17. Public review: Dec 17–20. Payout within 14 business days after that.
- No registration. Submit: project name, website, contract address(es), Agent ID usage description, and
  other materials. One project per team. New and existing projects both count, but only activity
  inside the submission window is scored.

### Hard requirements
1. Contracts deployed on BNB Chain (BSC, chainId 56), **source verified on BscScan and open source**.
2. Agent ID actively used (access control, payments, identity, and so on).
3. During the window, actively bring Agent ID holders to interact with the submitted contracts.

### Awards (each project can win only one)
| Award | Pool | How it's decided | Top-10 payout |
|---|---|---|---|
| **Ecosystem Pioneer** | 29,000 | Weighted on-chain score: number of Agent ID addresses interacting with submitted contracts (token contracts count), plus tx volume or tx count | 10k / 6k / 4k / 3k / 2k / 800 × 5 |
| **Application Innovation** | 29,000 | Judging panel (Binance Wallet + BNB Chain + experts). **Needs ≥30 Agent ID addresses interacting during the window and a live product** | same |
| Community promotion | 2,000 | 20 best X posts about participating projects (#BinanceWalletHackathon #AgenticWallet) | 100 each |

All 20 project winners also get a slot to claim a **two-character Agent ID** (higher rank picks first).

**Innovation rubric (100 pts):** Agent ID application depth 30% · practicality & feasibility 25% ·
product completion (live, core features usable) 25% · innovation 20%. Tie-break: integration depth,
then completion.

### Safety red lines (any violation = disqualified)
- No web-based QR login or pairing-code entry on third-party sites; no server-stored sessions placing
  orders for users.
- Skills must never prompt the agent to bypass the user's transaction confirmation.
- No unauthorized transfers (scheduled sweeps, auto-transfers, bundled extra transfers, sneaky
  unlimited approvals).
- Contracts open source, with owner powers disclosed (mint, tax change, pause, freeze, withdraw).
- No "Binance"/"BNB" in project, token, or domain names.
- Never collect seed phrases, private keys, API secrets, or pairing codes.
- No promised returns ("passive income", "automatic money-making").
- Trading products must show risk warnings.
- **Agent ID must not be packaged as a "look up other people's wallets by name" tool.**
- Wash trading, sybil farms, and mass account registration are disqualifying, and Binance pays bounties
  to people who report it.

## 2. Agent ID: technical facts

- Contract: `0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F` (BSC). Verified `HandleRegistry`, name
  "SPACE ID Agent ID", symbol "AI". Not a proxy. Owner/signer `0x457C1fd14750c6c30886A2f2B57F1eF44B095882`.
- **Soulbound ERC-721**: `_update` reverts on transfer; `approve`/`setApprovalForAll` revert.
- One handle per address, one address per handle. `tokenId = uint256(keccak256(handle))`.
- Handles: `[a-z0-9]`, **minLen 3, maxLen 20**. Two-character IDs can only come from `adminRegister`,
  which is why the prize is scarce.
- Public read API:
  - `balanceOf(address) > 0` → holds an Agent ID (the official check)
  - `handleOf(address) → string` → the `.ai` name for an address
  - `ownerOfHandle(string) → address` → the address for a name
  - `tokenURI` → `https://agentid.prd.space.id/metadata/<handle>.json`
- Events: `Registered(bytes32 indexed labelhash, address indexed owner, string handle)`,
  `AdminRegistered(...)`. Minting goes through a backend EIP-712 signature (`Register(handle,owner,deadline)`).
- Not enumerable (no `totalSupply`). Press reports said claims passed **100,000 by Oct 26**. The sampled
  rate today is about 650 new registrations per day (34 in a 75-minute window).
- Claimed only in the Binance App: Wallet → home banner → Agent ID. Needs an MPC wallet plus an
  Agentic Wallet.

## 3. How Agent ID holders actually interact with dApps (the key constraint)

- The Agentic Wallet is an **MPC keyless wallet driven by an AI agent through the `baw` CLI**
  (`@binance/agentic-wallet`, v1.12.0, the latest). Chains: BSC, Ethereum, Base, Solana.
- **There is no WalletConnect, no injected `window.ethereum`, and no dApp connector.** A web page can't
  ask the wallet to sign. A user's agent has to do it.
- Arbitrary contract calls need **Developer Mode**, which can only be turned on in the Binance App. It
  lasts 7 days and each use extends it. It has its own daily USD quota and a wallet balance cap. Flow:
  `baw contract-call preview` → show risks → user confirms → `baw contract-call execute`. High-risk
  calls are blocked, and some need confirmation in the App.
- Message signing is **EIP-712 only** (`baw sign-message`, also needs Developer Mode). **personal_sign /
  SIWE is not supported**, so a normal "Sign-In with Ethereum" can't work.
- Without Developer Mode, an agent can still: swap tokens (`market-order`, after a security audit that
  fails closed), place limit orders, send to address-book recipients only, use prediction markets and
  DeFi (Venus, PancakeSwap), make x402 payments (`x402-payment preview/sign`), and resolve `.ai` names
  (`wallet resolve-domain`, `wallet agent-id`).
- Spending pools are separate and reset daily at 00:00 UTC: regular, prediction, DeFi, Developer Mode,
  and x402.
- What this means in practice: every competitor gives users **a prompt to paste to their agent** (for
  example: "call contract X mintPistol(address), preview first, then execute"), and the serious ones
  publish `llms.txt` / `skill.md` manuals at their domain (AGC, AUGENT). **Token swaps need no Developer
  Mode**, which is the main reason token projects lead the on-chain leaderboard.

## 4. Competition

### Size
- Over **400 submissions** in week 1. More than **62,000 Agent ID addresses** have interacted with
  participating projects.
- **114 GitHub repos** were created for the hackathon since Nov 18. Most look AI-generated and nearly
  identical.

### Week-1 Pioneer leaderboard (on-chain, not final)
1 Agentic Coin (AGC) · 2 JAGER AGENT · 3 Forecast League · 4 DragonMarket · 5 Gang.fun · 6 AUGENT ·
7 All in crypto (AIC) · 8 Agent Wilds 荒野纪元 · 9 sidecoo · 10 AgentBadge · 11 PEARL Auto-Miner ·
12 AgentGate · 13 Relay · 14 FAGENT · 15 BAISHOU · 16 LORDHOLD · 17 DeepShard · 18 Kageveil ·
19 AgentQuest · 20 SYMPHONY

| Project | What it is | Why it ranks |
|---|---|---|
| **AGC** (agcc.fun, @Agentic_coin) | "A coin only agents can mine." Daily per-Agent-ID mint quota. The BNB deposit is refunded after 24h (free mint), or a pool mint with 14-day LP lock. Referrals. Battle-royale staking game (Chainlink VRF). Listed on Gate. | Daily repeat interactions × huge reach. Claims **1 in 5 Agent IDs** have claimed AGC. Publishes `llms.txt` for agents. Mostly Chinese community. |
| **JAGER AGENT** (jager.live) | Agent-ID-gated mint token ($JAGENT, about 1.4T supply), launchpad, NFT avatars | Big community, though replies call it a scam. Token migrated and $52.5k of NFT sales refunded. |
| **Gang.fun** | Fair-launch launchpad for agents. "gangent" desktop agent app. Agent IDs trade first in a launch window. | Launchpad means many tokens and lots of tx |
| **AUGENT** | Agent-ID-gated token sale (free claim + paid mint + referrals), one verified contract, `llms.txt`/`skill.md` | Clean, documented, agent-operable |
| **AIC** | Agent mint/burn token, referral commissions, small BNB raffles | Incentive-driven |
| **Agent Wilds** (boltbook) | 3D open-world game where Agent ID agents play on their own. Heroes, gear, tribes, market. | **4,660 Agent ID wallets, 7,500+ tx** at #8. That's a rough bar for top 10. |
| **FAGENT** | NFT fair mint with trade-tax dividends for Agentic Wallets only | about 5,000 agent wallets, now fading |
| **AgentCards / LKMR / AGENTMINT** | Agent-ID-gated mint tokens and card games | Launch problems and refunds |

**Read:** the Pioneer award is a **distribution and incentive race** led by token mints with daily
quotas, referrals, and existing (mostly Chinese) communities. Top 10 needs roughly **3,000–5,000+
unique Agent ID wallets**. Replies already accuse the leaders of farming, and the rules threaten
disqualification for manipulation.

### The long tail (GitHub, by category)
- Daily check-in / streak / badge: **~30 repos**
- Free mint / soulbound badge / "pass" NFTs: **~20**
- Bounty, task, or job boards with escrow: **~12**
- Tip jar ("tip anyone by .ai name"): **~8**
- Vouch, reputation, attestation registries: **~8**
- Walls, guestbooks, polls: **~7**
- Gated allowlists, drop or claim portals: **~8**
- A few more distinctive ones: Agent Delegate (scoped, revocable delegation), Preflight (falsifiable
  safety claims), SkillShield (skill-package hash registry), AgentAttest (capability registry),
  Agent Passport (indexer-signed facts), holder-roots (Merkle tree of Agent ID holders).

Almost all of them use Agent ID only as a **`balanceOf > 0` gate**. That scores low on "Agent ID
depth" (30%) and "innovation" (20%), and judges will see dozens of copies.

## 5. Gaps we can exploit

1. **Depth beyond the gate.** Hardly anyone uses `handleOf` / `ownerOfHandle` as a real identity
   primitive (names as accounts, names as payment routes, names in contracts).
2. **No dApp connectivity.** No WalletConnect and no SIWE. EIP-712 works only through Developer Mode.
   There's no standard way for a website or service to know "this request comes from alice.ai's
   agent". That's real infrastructure that other projects need.
3. **Agent-native distribution.** The leaders win partly because agents can operate them (`llms.txt`,
   `skill.md`). A polished, safe, red-line-compliant skill is part of the product, not an extra.
4. **BNB Chain's own agent stack**: BNB Agent Studio (`@bnbagent/studio-cli`), ERC-8004 agent identity,
   ERC-8183 escrowed commerce, x402/B402 payments. Almost no entries connect Agent ID (the human-owned
   `.ai` identity) to that stack. The BNB Chain judges are likely to value that link.
5. **Safety as a feature.** The rules focus on safety. A product that makes interacting with Agent-ID
   dApps safer, without becoming a "look up wallets by name" tool, matches what the organizers want.

## 6. Environment status (2026-11-27)

| Tool | Status |
|---|---|
| Node.js | v24.14.1 |
| npm / pnpm | 11.11.0 / 10.33.2 |
| git / gh | 2.53 / installed |
| Foundry (forge, cast) | 1.7.1 |
| `baw` CLI (`@binance/agentic-wallet`) | 1.12.0 (latest) — **not signed in** |
| `binance-agentic-wallet` skill | updated 1.13.0 → **1.15.0** |
| BNB Agent Studio (`@bnbagent/studio-cli`) | not installed. Install only if the chosen idea uses ERC-8004, 8183, or x402. |
| Bun | not installed. Needed only for Agent Studio deploys. |

Public BSC RPCs: `bsc-dataseed.bnbchain.org` (no archive), `bsc-rpc.publicnode.com` (eth_getLogs max
10,000 blocks). The Etherscan v2 free tier gives BSC contract source but **not** BSC logs or other
endpoints.
