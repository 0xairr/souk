# SoukMarketV2 live test, 2026-12-05

Signed listing orders, run end to end on BNB Chain mainnet through the production site
(soukagent.xyz) with `SOUK_MARKET_V2` switched on. Seller: `airr`
(`0x9D3adf2Fbda2e16F7fF22f47E69f05f0250A2010`, a Souk builder wallet). Token: Souk Test v3 #1
(`0x66e427b02bebc48517319a5481b59d754243f9a4`), an unlisted test drop. Every line below is
**verified** by the method named; nothing is self-reported.

## Deployment

| | |
|---|---|
| Contract | SoukMarketV2 `0xb410bd24dffeBe674a4a375Ccf2B74EECed7bbC9` |
| Tx | `0x502ca32b9758fc148bc85054519837fe37fbafb4ec7b741db00a742d00b31607`, block 137519829, status 1, 1,382,309 gas [verified: `cast receipt`] |
| Address | equals the CREATE2 prediction, so the creation code is byte-identical to the local build [verified: `cast code` non-empty at the predicted address] |
| Runtime | 6,024 bytes, identical to the build apart from the immutable registry slot [verified: masked byte comparison against `out/`] |
| BscScan | Pass - Verified; 0.8.28, optimiser 200, Cancun, not a proxy [verified: `forge verify-contract`, then the BscScan `getsourcecode` API] |
| State | `registry()` = the Agent ID registry, 30-day cap, 1-day nonce skew, 0 sales, 0 BNB [verified: `cast call`] |

## Signing with baw (no funds at risk)

An order reserved for `souk-signing-test` - not a valid handle (`[a-z0-9]` only), so no Agent ID can
ever fill it - was signed with `baw sign-message`.

- baw returns `signature` as r||s with no `0x` and `signatureRecovery` "00"/"01" separately. The API
  was changed to accept that as returned. [verified: real baw output]
- The deployed contract's `hashOrder` recovered the signature (v = 27 + recovery id) to airr.
  [verified: `cast call hashOrder` + viem `recoverAddress`]
- A real Agent ID holder's simulated purchase passed the signature, bounds, nonce, payment and both
  live registry checks, and reverted only at `NotReservedForYou` (`0x640649a3`). [verified: `cast call
  fillOrder` from a real Agent ID holder, eth_call only]
- baw's raw recovery byte used directly as v reverts `ECDSAInvalidSignature` (`0xf645eedf`), which is
  why the API normalises it. [verified: same eth_call]

## List, attack, cancel (through the production API)

| Step | Result |
|---|---|
| `GET /api/plan/list` (1000 BNB) | `approve(SoukMarketV2, 1)`: one token, not `setApprovalForAll` [verified: `cast decode-calldata`] |
| Approve | tx `0xf601821be3c9994ac93a71130f7b177b34a4efe90a00722eea53e644348c57a0`, status 1; `getApproved(1)` = SoukMarketV2 |
| Sign | the plan's `signCommand` run verbatim through baw; no risks |
| `POST /api/orders` | `{"ok":true}` - stored in the real Pinata index |
| Feed | shown on `/api/orders`, `/api/listings` and the token page with an agent buy prompt; kept off `/market` because the drop is unlisted (by design) |
| `buy` routing | `INSUFFICIENT_FUNDS` from the `fillOrder` simulation - the escrow path would have said `NotListed` |
| Re-post same order | 409 "already listed" |
| Second order, same token | 409 "you already have a live listing" |
| High-s twin of the signature | 400 canonical-only |
| Another order's signature | 400 "isn't from the order's seller" |
| Same order as a Souk Chest | 400 "chests are on the escrow market" |
| Cancel | `cancelOrdersUpTo(Souk Test v3, 1, 1796466509264)`, above the order's nonce; tx `0x778753b85f32d1fee8254307272d9324da96ce9f62030d42ba1ef7b49b1a375a`, status 1, 47,213 gas |
| After cancel | on-chain fill reverts `NonceUsed`; re-post refused; gone from `/api/orders` (~6 s) and the token page (~12 s) |
| Dead pin | deleted from Pinata by the feed: "orders: pruned 1 pin(s) that can never fill again" [verified: Vercel runtime logs] |
| Errors | none at error, fatal or warning level in production over the 50 minutes covering all of the above [verified: Vercel runtime logs] |

## Completed sale with a second person (2026-12-05, checked 2026-12-06)

An outside tester, `shinomiya` (`0x08b5b31A75349364A9750CE7281D4a67B4f0Bfe9`), ran the seller side from their own
Agentic Wallet; the buyer was `airr` (a builder wallet, so this sale stays out of the public Trades figure).

| Step | Result |
|---|---|
| List Souk Test v3 #2 at 0.002 BNB | approve, sign, POST through the production API [self-reported by the tester] |
| Reprice to 0.001 BNB | `cancelOrdersUpTo` by the tester, tx `0x2831d1c5a81841362d0fa71dfe4563553dc601b5d2ef16ff52a7c3ba28c4d806`, status 1, `OrdersCancelled` emitted; new order signed [verified: `cast receipt`] |
| Buy | `fillOrder` from airr with 0.001 BNB, tx `0xbf8fad6510c41796bffc860964ab632a524ee484317d517266167beef252baed`, status 1: `Sold` event and the token moved straight from the tester's wallet to airr's [verified: `cast receipt` logs] |
| Contract state | `saleCount()` = 1; `sales(0,10)` = Souk Test v3 #2, seller shinomiya, buyer airr, 0.001 BNB [verified: `cast call`] |
| Site | the sale was missing from every page list (only the totals read V2). Fixed 2026-12-06: token page, collection, home, /stats and the shop's trade count now read both markets [verified on soukagent.xyz after deploy] |
| Stale read | after the reprice, `/api/orders` and the token page showed 0.002 for about a minute. Fixed 2026-12-06 (no stale-while-revalidate, a saved order clears the server cache) |

## Not tested live

- **A reserved listing filled by the right `.ai` name.** Only the refusal was run live (simulation above); the
  successful fill is covered by `ForkSouk.t.sol` (escrow) and the V2 unit tests.
- **Order expiry on mainnet.** Covered by unit tests only.
- The site's fork suite (`web/test/*.fork.test.ts`) deploys no SoukMarketV2, so the plan API's V2 path is
  covered by unit tests on a mocked chain (`planRouting`, `orders`) and the live runs above.
- The one-token approval of Souk Test v3 #1 to SoukMarketV2 was left in place. With every order for
  that token retired it can move nothing.

Contract coverage [verified 2026-12-06]: `forge test` 157 passed, 0 failed (11 fork tests skip without a fork
URL); with `--fork-url https://bsc-rpc.publicnode.com` all 13 fork tests pass, including `ForkMarketV2` 3/3
against the deployed contract (list, reprice, a real Agent ID holder buys; a wallet without one is refused).
