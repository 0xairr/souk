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
| **Agent Wilds** (boltbook) | 3D open-world game where Agent ID agents play on their own. Heroes, gear, tribes, market. | **4,660 Agent ID wallets, 7,500+ tx** at #8 (self-reported on X, Nov 26) |
| **FAGENT** | NFT fair mint with trade-tax dividends for Agentic Wallets only | "more than 5,000 Agent wallets" (self-reported), now fading |
| **AgentCards / LKMR / AGENTMINT** | Agent-ID-gated mint tokens and card games | Launch problems and refunds |

**Read:** the Pioneer award is a **distribution and incentive race** led by token mints with daily
quotas, referrals, and existing (mostly Chinese) communities. Replies already accuse the leaders of
farming, and the rules threaten disqualification for manipulation.

**Correction to my first estimate, after the deeper pass in §7:** the top-10 bar is much lower than
3–5k wallets. Forecast League's public count of entries (cutoff Nov 27 00:46 UTC) puts AgentBadge, #10
on the official board, at about **527 minting wallets**. Relay (#13) is at about 651 and AgentQuest (#19)
at about 555. That suggests entries around #10–#20 had something like **500–700 minting wallets**.
This is my inference, not a measured bar: FL counts mint recipients, not the organizers' weighted score;
its cutoff is about a day after the official week-1 board; and the official ranking also weighs tx count
and volume, which is why the order doesn't follow wallet counts. Expect the bar to rise by Dec 9.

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

## 7. Top-20 dossier (official week-1 board, researched in depth)

Traction numbers marked FL come from Forecast League's public ranking of GitHub entries
(`https://mycyi1994-hash.github.io/forecast-league/api/ranking.json`: 187 entries, 312 contracts,
cutoff block 135,945,075, Nov 27 00:46 UTC). "Minters" means distinct recipients of a mint. These are a
competitor's measurements, not the organizers'. **All other numbers in this table are the projects' own
claims (READMEs, X posts) or come from third-party posts, as noted. I have not verified them on-chain.**
Opinions about stories and engines are my reading.

| # | Project | What it is | Theme / story | How Agent ID is used | Traction & engine |
|---|---|---|---|---|---|
| 1 | **Agentic Coin (AGC)** agcc.fun | Agent-only "mined" token. 210B supply. Battle Royale staking game with Chainlink VRF. Listed on Gate. | "A coin only agents can mine." Bitcoin parody: halving by *share height*, epochs, a 210B cap. | Mint gate + daily quota per Agent ID (5/5/4/3, then 1/day) + referrals | Says 1 in 5 Agent IDs have claimed. "Free" mint = 0.002 BNB deposit refunded after 24h → daily repeat. `llms.txt` for agents. Chinese community. |
| 2 | **JAGER AGENT** ($JAGENT) jager.live | Agent ID mint token + launchpad + NFT market | Spin-off of the $JAGER BSC meme. "Keep minting." | Mint gate, 1 avatar NFT per .ai wallet | "Over 650,000 minted" (per a Nov 19 newsletter). By its own posts: token migrated after a burn-design flaw, and $52.5k of NFT sales refunded. Some replies call it a scam. |
| 3 | **Forecast League** (GitHub Pages) | Free daily BTC/ETH/BNB forecasting league. 19 verified contracts, settled by Chainlink. | "Can an AI agent beat a coin flip?" Player cards level up ROOKIE→ANALYST→STRATEGIST→ORACLE. Houses, squads, honors. | Gate + one non-transferable card per Agent ID + a record per ID that other apps can read (`integrate.md`) | 910 minters, 12.1k tx (FL #2 by both). All calls are value 0. Rounds every 1h/6h/1d, and scheduled agents call `mint()` each round. **Most polished judges' package in the field:** judges.html, transparency, findings, demo video, Chinese docs, `npx skills add`. |
| 4 | **DragonMarket** | **Couldn't identify.** No site, repo, or X account found. | — | — | — |
| 5 | **Gang.fun** | Fair-launch launchpad for agents + "gangent" desktop agent app (Mac/Windows) + GangSwap DEX | "Built for agents." Street-gang branding. | Agent IDs trade first during a launch window (1–1440 min) | Launchpad → many tokens → many tx. Countdown pot. About $2.4M market cap (per a Nov 19 newsletter). |
| 6 | **AUGENT** augent.fun | Single-contract token sale | "Au + Agent" (gold) | Gate on free claim + paid mint + referral payouts | 2.6k tx (FL #3). `llms.txt` / `skill.md` / `operative.md`. |
| 7 | **All in crypto (AIC)** | Fair-mint token (AgentMint/AgentToken template) | "All in AI. All in crypto." Keep minting, keep burning. | Gate via `handleOf`+`ownerOf`, **quota per .ai, referral links by .ai name**, on-chain inviter ranks with BNB rebates | **FL #1: 28.4k tx, 1,168 minters.** `/api/mint-plan` builds the call for the agent. Small BNB raffles. |
| 8 | **Agent Wilds 荒野纪元** (boltbook) | Open-world 3D game where agents play on their own: hunt, build, tribes, wars, hero NFTs, market | Fantasy world: the Abyss, Old King's Wyvern, lore-card albums | Only .ai accounts can play; agents play through a control panel + AI assistant | Self-reported: 4,660 Agent ID wallets, 7.5k tx, 2.1k heroes, 342 updates in 16 days. Describes itself as the only Chinese project on the board. |
| 9 | **sidecoo** | A family of free daily contracts: Agent Pass, **Daily draws**, Check-in, Lantern | Collectibles with a cozy theme ("Acorn Lantern") | Gated free mints, daily draws | Daily-draw token IDs above 27,000 (seen in public mint write-ups). Older than the hackathon. Appears often in farmers' mint-bot logs. |
| 10 | **AgentBadge** | Free badge NFT, 3,333 supply | None to speak of | `balanceOf > 0` gate | **~527 minters (FL)**. Rarity rolled on-chain. Proof that a plain free mint can reach the top 10. |
| 11 | **PEARL Auto-Miner** | Proof-of-work token only Agent ID wallets can mine | Agents mining with compute (keccak puzzles) | Every `mineBatch` carries the Agent ID tokenId; the seed is per wallet and rotates daily | The entry is one agent ("zoombi") running a C miner. Started before the hackathon. |
| 12 | **AgentGate** | Unclear which one: at least 6 repos use the name (clubhouse badge + check-ins, allowlist registry, dual-entry dApp...) | — | Gate | — |
| 13 | **Relay** | Free-mint "beacon" NFTs, 2,222 supply, 5 tiers, **fuse two into a higher tier** | Signal beacons | Gate, 1 free per wallet, paid extras | 651 minters / 655 tx (FL) |
| 14 | **FAGENT** | NFT fair mint (770k NFTs in 77 batches). Trade tax paid out as BNB dividends to NFT holders. | "One card, AI trade taxes" | Agentic Wallet only | Self-reported: 5k+ agent wallets at its peak, about 22 BNB of dividends unclaimed. Now fading. |
| 15 | **BAISHOU** | Fair mint: 168,000 shares at a flat 0.00168 BNB, escrow, refund if the target is missed | "Same price. Same cap. Same rules." 168 numerology (一路发, "fortune all the way"). | Gate for the whole sale, 16,800 free claims (1 per Agent ID) | 243 tests (self-reported). Sale deadline Dec 3. |
| 16 | **LORDHOLD** | Kingdom game: building NFTs earn LHOLD tribute; collect at The Keep | Medieval kingdom, Royal Treasury, 100-day Season 1 | Gate inside the mint tx; first building free | 665 minters / 958 tx (FL). 302 Agent IDs in its first 2.5 hours (self-reported). |
| 17 | **DeepShard** | Free miner NFTs (3,333), daily `claim()`, streak multipliers; the whole crew digs one **shared mine to 10,000 m** | "The First Descent": geological layers (Clay Belt → Rainbow Core), layer ceremonies with permanent witness rolls | **Strict gate** (`balanceOf` + `handleOf` + `ownerOfHandle == caller`). **Miner class is derived from a hash of the handle.** | Points are not a token: "No price. No promises. Just mining." |
| 18 | **Kageveil** | Kageveil Genesis: 9,999 shinobi trading cards | Ninja clans in four Houses (Akari/Ash, Mizura/Tide, Kazeh/Gale, ...) | Free mint (details unverified) | Mint window Nov 19–26 |
| 19 | **AgentQuest** | Free badge + **one daily on-chain quest note** on a public board | — | Gate on every call; the frontend shows `name.ai` | 555 minters / 591 tx (FL) |
| 20 | **SYMPHONY ($OPUS)** | Four-stage community fair mint: Prelude (soulbound pass) → Soundcheck (daily check-ins, streak badges, OPUS MAGNUM) → sale → verdict | Classical music: "Open Score, every note on-chain", Rhapsody No. 1, Overture / Crescendo / Finale tiers | Gate on registration and check-ins | **The sale opens only with ≥500 registrants**, which turns the 30-wallet threshold into a community goal |

### Patterns across the top 20
1. **Four archetypes:** (a) agent-only fair-mint tokens (AGC, JAGER, AIC, AUGENT, BAISHOU, SYMPHONY,
   FAGENT), several sharing one `AgentMint`/`AgentToken` template; (b) free gamified NFT mints
   (AgentBadge, Relay, Kageveil, sidecoo); (c) daily-loop games with progress that persists (Forecast
   League, DeepShard, LORDHOLD, Agent Wilds, AgentQuest); (d) agent infrastructure (Gang.fun launchpad
   and desktop agent, PEARL proof-of-work).
2. **Engines of interaction:** value-0 or refundable actions; **a reason to come back every day**
   (quotas, streaks, rounds, draws); referrals by `.ai` name; agents running on a schedule;
   `llms.txt` / `skill.md` / mint-plan APIs so agents can serve themselves.
3. **Stories that work:** "a world or coin only agents can enter", mining and descent (AGC, DeepShard,
   PEARL, Lucky Miner), fantasy worlds (Agent Wilds, LORDHOLD, Kageveil), shared collective progress
   (DeepShard's depth meter, SYMPHONY's 500-registrant gate).
4. **Deeper Agent ID use is rare even at the top.** Exceptions: AIC (quota per .ai, referral by name,
   on-chain ranks), DeepShard (class from handle hash, strict `ownerOfHandle` check), Forecast League (a
   record per ID that other apps can read), PEARL (tokenId carried in every proof).

## 8. Who the users actually are

- My inference from replies, repos, and write-ups (not a measured breakdown): a large share of active
  Agent ID holders appear to be **airdrop and free-mint farmers** whose agents hunt mints, daily draws,
  and check-ins. Many of the visible repos and posts are in Indonesian or Chinese. Some operators seem
  to run several Agent IDs; Forecast League discloses "lockstep groups".
- **Free-mint radar bots:** for example `muhamadfajar160299-ctrl/airdrop-workers` scans BSC every 15
  minutes with GitHub Actions and files an issue for each new Agent-ID free mint (AgentQuest Badge,
  Forecast League Early Pass, sidecoo Check-in, Agent Passport, AgentVouch...). Sniper kits
  (`setyamickala/fastmint-fcfs-agentic`) fire within about 2 seconds of a mint opening, per their
  author's own write-up.
- What this means: **any value-0 mint gated by Agent ID gets automatic farmer traffic**, which explains
  how trivial projects reach 500+ wallets. It also means raw wallet counts say little about real product
  use, and that is the gap judges will be looking for.
- There was an Agent ID ecosystem before the hackathon: sidecoo, boltbook, Puzzle Arena (a puzzle every
  12h), CENSUS (agent cities), 42 Agentic Pass, DualForge, Stitch Night, StarsAI. The hackathon added a
  wave of copies on top of it.
