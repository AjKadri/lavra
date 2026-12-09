# Scan 3 -> scan 5 (testnet; scan 3 finished 2026-12-08 13:19 UTC, scan 5 finished 2026-12-09 09:04 UTC)

Source: https://lavra.ajkadri.dev/scan.json. 2,027 -> 2,102 agents. Scan 5: 801 pass, 1,239 fail, 62 unknown.

## Card changed (11; 1570 is our own Drift Seal, so 10 outside agents)
| agent | verdict | card hash before -> after | check | registry history |
|---|---|---|---|---|
| 16 | fail -> fail | b2db9985 -> fd721abe | https://lavra.ajkadri.dev/check/16 | https://agent-registry-indexer.concordium.com/agents/16/history?network=testnet |
| 1387 | fail -> fail | d674c170 -> dc7a62e2 | https://lavra.ajkadri.dev/check/1387 | https://agent-registry-indexer.concordium.com/agents/1387/history?network=testnet |
| 1476 | pass -> pass | 6da6ad83 -> ed158dbd | https://lavra.ajkadri.dev/check/1476 | https://agent-registry-indexer.concordium.com/agents/1476/history?network=testnet |
| 1488 | pass -> pass | ca7ece8a -> f825926c | https://lavra.ajkadri.dev/check/1488 | https://agent-registry-indexer.concordium.com/agents/1488/history?network=testnet |
| 1506 | pass -> pass | 40309dd5 -> d2e8b588 | https://lavra.ajkadri.dev/check/1506 | https://agent-registry-indexer.concordium.com/agents/1506/history?network=testnet |
| 1570 | pass -> pass | 1c7f3c8f -> 82a34a6b | https://lavra.ajkadri.dev/check/1570 | https://agent-registry-indexer.concordium.com/agents/1570/history?network=testnet |
| 1683 | fail -> fail | c37d7767 -> fd2c079e | https://lavra.ajkadri.dev/check/1683 | https://agent-registry-indexer.concordium.com/agents/1683/history?network=testnet |
| 1714 | pass -> pass | 5d7672e4 -> faf7599e | https://lavra.ajkadri.dev/check/1714 | https://agent-registry-indexer.concordium.com/agents/1714/history?network=testnet |
| 1843 | pass -> pass | 283ef4c0 -> 06b70f9a | https://lavra.ajkadri.dev/check/1843 | https://agent-registry-indexer.concordium.com/agents/1843/history?network=testnet |
| 1978 | fail -> pass | 3275fcde -> 6e2faf31 | https://lavra.ajkadri.dev/check/1978 | https://agent-registry-indexer.concordium.com/agents/1978/history?network=testnet |
| 1988 | pass -> pass | 67a167e4 -> 0d84f191 | https://lavra.ajkadri.dev/check/1988 | https://agent-registry-indexer.concordium.com/agents/1988/history?network=testnet |

## Newly registered: 75 (agents 2027-2101); 2033 is our Watchtower link target.

## Not captured by the diff
Status changes (e.g. Active -> Revoked): none listed.

**Agent 1549: card disappeared.** 1549 passed Lavra's checks on 29 Nov. Its card URL now returns HTTP 404, so [/check/1549](https://lavra.ajkadri.dev/check/1549) fails on `card_integrity`. The scan diff tracks hash changes only, so it did not list this one; it was added by hand. Going from reachable to 404 is a real observed change and the diff should count it (roadmap).

## Scan 5 fails by main reason (sum 1,239)
- revoked: 407
- legacy or incomplete badge: 304
- card missing or not public: 187
- no card hash anchored on chain: 178
- no Concordium badge: 79
- no card URL on chain: 46
- card changed since anchoring (hash mismatch): 34
- badge names a different token address: 4
