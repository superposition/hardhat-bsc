# Local x402 Hardhat Harness

This harness keeps x402 in the same repo and runs the whole flow against a local chain.

## Services

- `hardhat`: local JSON-RPC chain on `localhost:8545`.
- `deployer`: deploys `ZapTokenBSC`, Zap miner libraries, `Zap`, `ZapMaster`, `Vault`, and `MockEIP3009Token`.
- `facilitator`: local x402 exact/EIP-3009 facilitator on `localhost:4022`.
- `gateway`: x402-protected Zap request gateway on `localhost:4020`.

The deployer writes a manifest to `/tmp/zap-local/deployment.json` in a shared Docker volume. The gateway and facilitator read that manifest through env-backed config.

## Run

```bash
docker compose up --build
```

In another terminal:

```bash
docker compose exec gateway node src/local-paid-request.js
```

Expected behavior:

1. The client calls `POST /request-data` without payment and receives `402 Payment Required`.
2. The client signs an x402 EIP-3009 payment using the local payer account.
3. The gateway verifies and settles through the local facilitator.
4. The gateway submits `requestData` to the local `ZapMaster`.

To smoke-test the pure PoW mining mode against the same local chain:

```bash
docker compose exec deployer npx hardhat run --network localhost scripts/local-pure-pow-smoke.ts
```

Expected behavior:

1. The script switches the local `ZapMaster` to pure PoW mode.
2. Five unstaked Hardhat accounts submit mining solutions.
3. Each miner receives `5` ZAP in the local `Vault`.
4. `getLastNewValueById(1)` returns the median submitted value.

## Local Defaults

- x402 network: `eip155:31337`
- x402 amount: `1000` base units of `Local USDC` (`0.001` with 6 decimals)
- Zap request tip: `0` ZAP
- Zap miner treasury: `500000` local ZAP allocated to `ZapMaster`
- payment token: `MockEIP3009Token`

The default Hardhat keys in `scripts/deploy-local-harness.ts` are development-only keys and must never be used outside the local harness.
