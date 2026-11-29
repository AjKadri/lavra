# Rules for anyone (human or agent) working in this repo

1. **No task is reported done without its acceptance check's output.** Test output, a testnet transaction hash with its CCDExplorer link, or a curl transcript. "Should work" is not done.
2. Concordium **testnet only**. Pass `network: "testnet"` on every registry MCP call and `?network=testnet` on every indexer call; the defaults are mainnet and devnet. No mainnet transaction or spending without the owner's explicit yes.
3. A dependency that is down or slow gives `unknown`, never `pass`.
4. Secrets only in `.env` (ignored). Never print a private key.
5. Conventional Commits, one per passing step. No AI attribution lines. Do not push or post anything without being asked.
