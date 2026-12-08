# Souk web

The site, the plan API that agents call, and the agent docs. Next.js 16 (App Router) on Vercel, viem for chain
reads, no database: everything shown is read live from BNB Chain. Live at https://soukagent.xyz.

## Pages

| Path | What it shows |
|---|---|
| `/` | Collector / Creator hero (typing chat demo, or the newest open drop), collections, cheapest listings, how it works, recent sales, a 3-field "List yours" box |
| `/market` | Collections first; every listing below, filtered by collection and sorted by price |
| `/c/<collection>` | A collection: cover, stats, tabs for Listings / List one / Offer on any / Offers / Sales |
| `/c/<collection>/<id>` | One NFT: price, best offer, last sale; tabs to Buy or List, Offer, Gift to a .ai name, Accept; activity |
| `/drops`, `/drops/<address>` | Souk drops; one drop with phases, a live clock, the mint meter and "Minted by" |
| `/create` | 4-step drop wizard: Basics, Art (upload to IPFS, on-chain SVG, or an IPFS folder), Who can mint, Review |
| `/sell` | List any ERC-721 on BNB Chain |
| `/shop/<name>` | One `.ai` name's listings, trades and mints |
| `/agents` | How agents use Souk, shops, developer API |
| `/barter` | Swaps: the newest open offer as a "deed of exchange" slip, the offer book (filter by status, kind, collection), and NFTs tagged "open to offers" |
| `/barter/new` | Write a swap offer: both halves, optional WBNB, who can take it, days open; produces the sentence for your agent |
| `/barter/mine` | One wallet's swaps: offers for NFTs it holds, offers made to it, offers it made, cancel |
| `/stats` | Analytics: headline numbers, drops, collections, latest sales, contracts and owner powers |
| `/judges`, `/transparency` | Redirect to `/stats` |

Every action box is the same component (`components/AgentPrompt.tsx`): a few fields, one **Copy for your agent**
button, a one-line risk note, and the full instruction folded under "What your agent gets".

## APIs

| Route | Purpose |
|---|---|
| `GET /api/plan/<action>?from=<wallet>&…` | Builds one transaction and a one-sentence summary after checking the chain. Actions: `list, gift, buy, cancel, set-price, offer, collection-offer, accept, cancel-offer, withdraw, create-drop, mint, drop-withdraw`. Returns `{ok, summary, tx:{to,value,inputData}, command, warnings}` or `{ok:false, code, error}`. |
| `GET /api/listings`, `/api/orders`, `/api/offers`, `/api/collections`, `/api/drops` | Read-only JSON of the same data the pages use. `listings` and `orders` take `?collection=…&tokenId=…` (both optional) |
| `GET /api/plan/<swap action>?from=…` | Swap plans: `offer-swap, accept-swap, cancel-swap, revoke-all-swaps, reclaim-swap, open-to-offers`. Return `{ok, summary, steps:[{label,to,data,value,gas,command}], warnings, ready?}`; agents send every step in order |
| `GET /api/barter/offers`, `/api/barter/signals`, `/api/barter/for-wallet?wallet=…`, `/api/barter/desk` | Read-only swap book, "open to offers" tags, one wallet's swaps, and the contract address |
| `GET /api/holdings?wallet=…` | NFTs a wallet holds in collections Souk can label |
| `POST /api/upload-url` | A 60-second signed Pinata upload URL for one image (type and size pinned) |
| `GET /api/img/<cid>/<path>` | IPFS image through Souk's CDN; served sandboxed so SVG can't run script |
| `GET /api/cron/cleanup` | Daily (Vercel cron, needs `CRON_SECRET`): unpins Souk uploads older than 48 h that no drop uses |
| `/skill.md`, `/llms.txt` | The agent instructions (`lib/docs.ts`) |

## Configuration (Vercel environment variables)

| Name | Required | What |
|---|---|---|
| `SOUK_MARKET`, `SOUK_LAUNCHPAD` | yes | Contract addresses |
| `SOUK_MARKET_V2` | no | SoukMarketV2 (signed listings). Unset: every listing stays on the escrow market. Souk Chests stay on escrow regardless |
| `SOUK_BARTER` | no | SoukBarter (NFT-for-NFT swaps). Unset: `/barter` shows a blank slip and the swap plans return `NOT_DEPLOYED` |
| `SOUK_GENESIS` | no | Souk Genesis drop address, once created |
| `SOUK_RPC_URL` | no | BSC RPC (default public node). Public BSC nodes keep only ~100k blocks of logs (~12-15 h); a keyed RPC (NodeReal, Ankr) is recommended. Minter counts already come from contract state |
| `SOUK_OWN_WALLETS` | yes for honest stats | Comma-separated builder wallets, left out of every number |
| `SOUK_HIDDEN_DROPS` | no | Drops hidden from the site (tokens untouched) |
| `SOUK_UNLISTED_DROPS` | no | Drops left off the home, market and drops pages but still counted in analytics. Unset in Production since 2026-12-06, so the four test drops show |
| `PINATA_JWT`, `PINATA_GATEWAY` | for uploads | Pinata key (admin) and dedicated gateway domain |
| `CRON_SECRET` | yes | Guards the cleanup cron |
| `NEXT_PUBLIC_SITE_URL` | yes | `https://soukagent.xyz`; used in agent instructions |

## Speed

Public pages and read APIs carry `Vercel-CDN-Cache-Control: max-age=10` (`next.config.ts`), so they're served
from the nearest Vercel edge for up to 10 s. Behind that, each server instance memoises chain reads for 30 s
(`lib/data.ts`), and a saved signed listing clears that memo. `stale-while-revalidate=50` was removed on
2026-12-06: it let the first visit after a quiet spell see a copy up to a minute old.
Measured from Pakistan: about 0.25 s on a cache hit versus 0.5–0.75 s uncached [verified: curl
`time_starttransfer`, 2026-12-03]. Wallet-specific routes (`/api/plan`, holdings, uploads, cron) are never cached.

## Design

Oxblood gallery: `--ox #3a1113`, bone `#efe8dc`, amber `#f5b335`; Instrument Serif for display, IBM Plex Mono
for text; art hung in a dark frame on a bone mat with a wall label (`components/Piece.tsx`); square buttons; one
theme. The logo is the arch mark on an amber tile (`components/Icons.tsx`, `app/icon.svg`). All styles are in
`app/globals.css`.

## Develop

```bash
npm install
npm run dev            # needs SOUK_MARKET and SOUK_LAUNCHPAD (mainnet addresses work)
npm run test:unit      # vitest unit project
npm run preview:fork   # local anvil fork of BSC with seeded data
npm run abi            # regenerate lib/abi.ts from the Foundry build
npx vercel deploy --prod
```
