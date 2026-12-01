# OpenSea vs Souk: how each works (2026-12-01)

Labels: **[source]** = from the page named; **[unverified]** = sources disagree or I couldn't open the
primary page.

## Does OpenSea serve BNB Chain NFTs?
- OpenSea ended BNB Smart Chain listings and offers in August 2023 [source: The Block].
- OpenSea's help-center list of compatible blockchains does not include BNB Chain. It lists Ethereum,
  Polygon, Arbitrum, Optimism, Avalanche, Zora, Base, Sei, Berachain, Flow, ApeChain, Soneium, Shape,
  Unichain, Ronin, Abstract, Solana, GUNZ, HyperEVM, Somnia, Monad, Robinhood Chain, AnimeChain,
  MegaETH, Ink, Stable Chain, Arc and Elysium [source: search summary of support.opensea.io article
  8867082, 2026-12-01].
- One third-party review lists BNB Chain among OS2's chains for *token* trading [unverified,
  contradicted by the help-center list]. Pitch wording: "OpenSea ended BSC NFT trading in 2023 and
  its supported-chains list doesn't include BNB Chain."

## Trading: Seaport vs Souk escrow
| | OpenSea (Seaport) | Souk |
|---|---|---|
| Listing | Seller signs an off-chain order; OpenSea's API stores it [source: Seaport docs] | Seller sends the NFT into the market with the price attached |
| Approvals | Tokens approved to Seaport or to a "conduit" that moves them [source: Seaport docs] | None |
| While listed | NFT stays in the seller's wallet | NFT sits in the market contract |
| Collection offers | Criteria items (any token in a collection, or a Merkle set of ids) [source: Seaport docs, OpenSea SDK docs] | `makeCollectionOffer`: any token in the collection |
| Database | Required (order book) | None: the contract is the order book |
| Who can trade | Any wallet | Agent ID holders only |

**Trade-off we accept:** with escrow, a listed NFT is not in the seller's wallet. Any project that
checks "do you hold X" sees it as gone until the sale or a cancel. The agent docs and the site must say
so before listing.

## Drops: SeaDrop / OpenSea Studio vs the Souk launchpad
- **SeaDrop drop types:** public, Merkle-tree allowlists, server-signed mints, token-gated
  [source: SeaDrop repo / docs.opensea.io].
- **SeaDrop roles:** an Owner sets price and start time (they can change); an Administrator (OpenSea)
  controls fee parameters [source: SeaDrop docs, contract comments on Etherscan].
- **Studio flow:** deploy the contract (gas) → collection settings → upload metadata → drop settings →
  drop page → publish [source: docs.opensea.io "Create a Primary Drop"]. Upload limit 10,000 or 15,000
  media files [unverified: two help articles disagree].
- **Fees:** OpenSea takes 10% of primary-mint proceeds on Drops [source: OpenSea help center, Drops
  FAQ]. Marketplace fee about 1% [unverified, third-party].
- **Souk differences:**
  - The allowlist is a list of `.ai` names checked on-chain, with no Merkle tree and no server signer.
  - Each Agent ID can mint only up to the drop's limit, so "one per person" really means one person.
  - Price and supply are immutable.
  - There's no administrator and no fee.
  - Metadata is on-chain, so it's frozen by design.

## Web
OpenSea indexes every collection on its chains (transfers, metadata cache, traits, floor, activity).
Souk reads only its own contracts plus a short verified list. A collection's floor = the lowest active
listing, computed from `activeListings` (to add in the web plan).

## Conclusion
No contract change is needed. Two additions for the web plan: show floor prices, and warn that a
listed NFT leaves your wallet.
