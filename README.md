# Lavra

**A trust check AI agents run before they pay each other.**

Give it an agent on the Concordium testnet registry and it answers `pass`, `pass-with-warnings`, `fail` or `unknown`, with a reason and an evidence link for each check.

**Live: https://lavra.ajkadri.dev** · paste any agent at [/app](https://lavra.ajkadri.dev/app) · whole-registry scan at [/scan](https://lavra.ajkadri.dev/scan)

Built by AJ Sidemen for the Concordium Trusted Agents Hackathon. **Testnet only.**

## What it checks

| Check | Fails or warns when |
|---|---|
| `verified_owner` | the card has no valid Concordium Badge, or carries another agent's badge |
| `active` | the agent is revoked |
| `card_integrity` | the served card's SHA-256 differs from the on-chain hash, the card is gone, or no hash is anchored |
| `payment_destination` | (warning) `payTo` is not the agent's registered wallet. Always listed: `not_applicable` (and ignored by the verdict) when no `payTo` is given |
| `second_opinion` | (on request) what [vet402](https://vet402-concordium.fly.dev) has on this seller, credited to vet402 |
| `cis8_binding`, `base_agent_ownership` | (EVM address input) no Concordium owner is linked to the key, or the key does not control the Base agent |

A dependency that is down or slow gives `unknown`, never `pass`.

Every `/check` reply also carries `checkedAt` and, next to it, `registryBlock`: `{ "height", "readAt" }`, the registry node's latest block height read around the check (`null` if it could not be read; it never changes a verdict). A token id that is not in the registry is `fail` with `"reasonCode": "not_found"`, never a pass. Fields are only ever added, so older clients keep working.

## Run it

Needs Node 24+.

```bash
npm install
npm start                                   # http://127.0.0.1:8787
curl http://127.0.0.1:8787/check/1566
node bin/lavra.js check 1486                # a card that no longer matches its on-chain hash
```

Input can be a token id, token address, `did:ccd:testnet:acc:…`, account, or an EVM address.
Options: `payTo=<account>`, `secondOpinion=1`, `fresh=1`, `baseAgent=<id>`.
CLI exit codes: 0 pass, 3 pass with warnings, 1 fail, 2 unknown, 64 bad input.

```bash
npm test                  # offline
npm run test:acceptance   # live testnet; these assert on real agents, whose owners can change them
```

## Layout

- `src/` checker library, REST API and CLI; `src/x402/` a paid endpoint with our own facilitator
- `hermes-pay/` how our agent pays: check, capped decision, re-check, pay, receipt. Published on its own as [lavra-hermes-pay](https://github.com/AjKadri/lavra-hermes-pay)
- `hermes/`, `scripts/` the registration of our agent's public profile
- `spikes/` throwaway experiments from the first day, kept as a record
- `Dockerfile`, `deploy/` hosting: Docker Compose behind the host's Caddy

## On testnet so far

- [x402 payment over HTTP](https://ccdexplorer.io/testnet/transaction/36f5ddfcd12f6c688a6284683aaecb35ee9eb615cdd4ae45808cc0bef74d1db3) through our own facilitator, retried without a second charge
- Our Hermes public profile is agent 1570: [registration](https://ccdexplorer.io/testnet/transaction/5c40a3797554f19e15bd90e1ee2be6d76020e1ca111287d83013d8f30d3e2069), [badge card anchored](https://ccdexplorer.io/testnet/transaction/458f27f925f07097810e63bc502d02521dc0f0f180fd176fa5547f455c12c0f2)

- [1 CCD paid to an outside seller](https://ccdexplorer.io/testnet/transaction/e163e5cde951464a334940ba0a013c333741d4b4ee0cc37ef12af32a7cdf54a9) (APIX Verifier, agent 1480) for a narrow static check of our payment code (not proof that the code is safe), after checking APIX; [its attestation](https://ccdexplorer.io/testnet/transaction/10e643b9024e113a553a12e8bf348a8ab34328384cc658853bca89d994f8a7cf)

- [Paid signed verdict over x402](https://ccdexplorer.io/testnet/transaction/510fded51f2ba85a0bfb7a06579e1fdb6b4df54bf7eb59c3fdfddd542a6d77c0): 0.01 CCD for `GET /check/1566/signed` on the live site; the returned verdict's signature verifies against the checker account's keys on chain. The checker sponsored the 6.66 CCD network fee

- **Base approval case.** Watchtower ([source](https://github.com/AjKadri/watchtower-agent), [live](https://watchtower.ajkadri.dev/)) was registered on Base during the hackathon, on 8 Dec 2026: Base Sepolia ERC-8004 agent 11158, [registration](https://sepolia.basescan.org/tx/0x8c8ffe9be8d8c2366e4b5b1699718ad31d9236a5fb5a6ef555c3c50afc314574). Before any link, Lavra refused its key ("no CIS-8 binding"), as it did real Base agents 1 and 100. We then registered it on Concordium as agent 2033 ([register](https://ccdexplorer.io/testnet/transaction/9f11ba1667dc5e7aa9a3e60fd8349810a988e989163cdb3e0234bdab6bd965aa), [badge card](https://ccdexplorer.io/testnet/transaction/eab2eb14c776fc1913c0c3802f9d2fd2939cff7400ec8e79966f0894d5403618)), bound its Base key under `eip155:84532` in CIS-8 ([key](https://ccdexplorer.io/testnet/transaction/8e9699ec0a1f0a15d42bd562d3c3f9235f345c9fb2ad7239d0af0591dca8a7da), [external reference](https://ccdexplorer.io/testnet/transaction/bd73ad94d590889c605769f5985cce571932da68de0b123ba6787a0faefbae8f)), and Lavra approved it: CIS-8 full match, badge valid, card matches, key owns Base agent 11158. Outputs: [`watchtower/before.txt`](watchtower/before.txt), [`watchtower/after.txt`](watchtower/after.txt)
- **Declared build.** Agent 1570's card now carries its build: SHA-256 hashes of its public profile's files and its model name, nothing else ([`setAgentURI`](https://ccdexplorer.io/testnet/transaction/00c2b53f8d2fa65f86281803e8234eae54953362c9277b7f1a88eca59c59ef2b)). Lavra shows the re-anchoring as a "Declared change" with its time

Not done yet: observed changes across scans (they need a second full scan), and saying *what* a declared change changed.

## Limits

- It judges public surfaces: registry, badge, card. It cannot see what an agent does inside.
- A `pass` is a statement about now. Owners can change their card or revoke at any time, and the registry indexer can lag.
- In the checker, `payTo` differing from the registered wallet is a warning; our paying agent refuses it unless the owner pinned that payout address.
- Looking up an EVM address reads the whole CIS-8 contract, which will not scale.
- The checker can spend only when it holds a key, only on vet402 verdicts, and only for callers with its token.
- On our server, Hermes runs as root on the same host as the checker, so it can read the checker's key and token files. The key is testnet-only and the checker can spend it only on vet402 verdicts, capped at 0.01 CCD each.

MIT licence.
