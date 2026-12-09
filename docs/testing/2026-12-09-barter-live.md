# Souk Barter live tests, 2026-12-09 (BSC mainnet)

Both wallets are builder wallets: `airr` `0x9D3adf2Fbda2e16F7fF22f47E69f05f0250A2010` and `washed`
`0xd4E4531dd5bef5aADaAf9acFF16Bf3b33C947B70`. Both are in `SOUK_OWN_WALLETS`, so none of this counts in /stats
[verified: /stats lists "airr.ai, washed.ai" as own wallets and still shows "and 0 swaps" after the fills]. The
/barter activity table marks these rows "team test". Every plan came from the live `soukagent.xyz/api/plan/...`.
All receipts were checked with `cast receipt`, and NFT owners with `ownerOf` [verified].

| Offer | What | Txs | Result |
|---|---|---|---|
| #1 | airr gives Souk Test v2 #1, wants Souk Chests #100 | approve `0x7d85b871…1690c`, create `0x3804ccc0…f0e00` (357,117 gas) | washed's fill preview refused with `351803`; airr cancelled: `0xe4303828…7aa72` |
| #2 | washed gives Chests #100, wants airr's Chests #3, taker airr | airr approve `0xedf6b71e…fde39`, fill `0x7bbbe08d…7f50` | Filled after airr approved in the Binance App (`PENDING_CONFIRMATION`, "High-risk transaction") |
| #3 | airr gives Souk Test v3 #1 + 0.001 WBNB, wants Chests #3, open taker | approve `0x32b0397e…4b80`, wrap `0xe84890ae…9399`, WBNB approve (exactly 0.001) `0x73f549ea…1f74`, create `0x86f36d46…681a` | Filled by washed: Test v3 #1 now owned by washed, Chests #3 by airr |

## Findings

- Binance's risk check flags a Barter `fill` (an NFT leaves the signer's wallet). With `abnormalTxnHandling:
  NeedConfirmation` it becomes an App approval; washed's refusal matches the wallet's `AutoReject` setting (`abnormalTxnHandling`)
  [inference: washed's setting was not read]. The swap steps in llms.txt/skill.md now explain both.
- Approve, wrap, WBNB approve, create and cancel previews were clean (simulation `000000000`, no risks).
- Barter plans flagged Souk's own collections as "not verified by Souk". Fixed in `a736e76`: plans name Souk Chests
  and Souk drops themselves.
