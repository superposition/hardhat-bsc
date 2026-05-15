# Zap Hardhat Development Enviroment

## Installation

`npm install`

`npm run build`

### Build Contracts and Generate Typechain Typings

`npm run compile`

### Run Hardhat Node & Run Tasks

In order to run tasks, complete the following steps:

1. ```./start.sh``` This will run the localhost hardhat node and deploy your contracts to it.
2. Open a new terminal, ```npx hardhat --network localhost [your-task-here]```

### Run Contract Tests & Get Callstacks

`npx hardhat node`

`npm run test`


### Run Contract Tests and Generate Gas Usage Report

In one terminal run `npm`

Then in another run `npm run test -- --network localhost`

Notes:

- When running with this `localhost` option, you get a gas report but may not get good callstacks
- See [here](https://github.com/cgewecke/eth-gas-reporter#installation-and-config) for how to configure the gas usage report.

### Run Coverage Report for Tests

`npm run coverage`

Notes:

- running a coverage report currently deletes artifacts, so after each coverage run you will then need to run `npx hardhat clean` followed by `npm run build` before re-running tests

### Deploy to Ethereum

Create/modify network config in `hardhat.config.ts` and add API key and private key, then run:

`npx hardhat run --network rinkeby scripts/deploy.ts`

### x402 Gateway

This repo includes an x402-paid HTTP gateway for Zap oracle request submissions:

`npm run x402:install`

`npm run x402:gateway`

See `services/x402-gateway/README.md` for environment variables and request examples.

### Local x402 + Hardhat Harness

Run the full local stack:

`npm run local:harness`

Then in another terminal:

`npm run local:harness:paid-request`

Compose starts a local Hardhat chain, deploys the Zap contracts plus a mock EIP-3009 payment token, runs a local x402 facilitator, and serves the Zap x402 gateway.

### -or- Just use Docker NOTE PLEASE BUILD CONTAINERS BEFORE MAKING PULL REQUESTS
Right click on the dockerfile and click "build image", tag the image (ex) - "zaphardhatdevelop:latest"
Run  `docker run -td zaphardhatdevelop`, the command `npx hardhat node` will run automatically
To Deploy to localhost,
Run `docker build -t zaphardhat:branchname . `
-Open Docker Desktop, click the cli button marked with ">-"
Run `npx hardhat run --network localhost scripts/deploy.ts`

---
# NFT Contract Documentation
## Table of Contents

1. [ZapVault](docs/nft/ZapVault.md)
2. [ZapMarket](docs/nft/ZapMarket.md)
3. [ZapMedia](docs/nft/ZapMedia.md)
4. [AuctionHouse](docs/nft/AuctionHouse.md)




