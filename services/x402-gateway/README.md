# Zap x402 Gateway

This service keeps x402 in the same repo without forcing the old Hardhat package to absorb modern x402 dependencies.

It protects these HTTP routes with x402 payment middleware:

- `POST /request-data`
- `POST /add-tip`

After x402 verifies and settles payment, the gateway uses `ZAP_GATEWAY_PRIVATE_KEY` to submit the matching Zap contract call to `ZAP_MASTER_ADDRESS`.

## Setup

```bash
cd services/x402-gateway
npm install
cp .env.example .env
npm start
```

For a first test, use:

- `X402_FACILITATOR_URL=https://x402.org/facilitator`
- `X402_NETWORK=eip155:84532`
- a Base Sepolia payment address for `X402_PAY_TO`
- a local Hardhat or testnet ZapMaster address for `ZAP_MASTER_ADDRESS`

The x402 payment network and the Zap contract execution network are intentionally separate. x402 can collect USDC on a supported chain while the gateway submits Zap calls to the configured Zap chain.

## Local Docker Harness

From the repo root:

```bash
docker compose up --build
```

That starts:

- local Hardhat JSON-RPC on `localhost:8545`
- a deployer that writes `/tmp/zap-local/deployment.json` into a shared Docker volume
- a local x402 facilitator on `localhost:4022`
- this gateway on `localhost:4020`

Run a paid local request through the gateway:

```bash
docker compose exec gateway node src/local-paid-request.js
```

The local flow uses a mock EIP-3009 token named `Local USDC` so x402 can verify and settle payments on the Hardhat chain.

## Request Bodies

`POST /request-data`

```json
{
  "query": "json(https://api.example.com).price",
  "symbol": "EXAMPLE/USD",
  "granularity": "1000000000000000000",
  "tipZap": "0"
}
```

`POST /add-tip`

```json
{
  "requestId": "1",
  "tipZap": "1.5"
}
```

If `tipZap` or `ZAP_DEFAULT_TIP` is non-zero, the gateway wallet must have enough ZAP and allowance for ZapMaster, because the underlying contract uses `transferFrom`.
