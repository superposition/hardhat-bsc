import 'dotenv/config';

import express from 'express';
import { x402Facilitator } from '@x402/core/facilitator';
import { ExactEvmScheme } from '@x402/evm/exact/facilitator';
import { toFacilitatorEvmSigner } from '@x402/evm';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  publicActions
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

function createLocalChain() {
  const chainId = Number(process.env.X402_CHAIN_ID || '31337');
  const rpcUrl = process.env.X402_RPC_URL || 'http://127.0.0.1:8545';

  return defineChain({
    id: chainId,
    name: `x402 Local ${chainId}`,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } }
  });
}

function createFacilitator() {
  const account = privateKeyToAccount(requiredEnv('X402_FACILITATOR_PRIVATE_KEY'));
  const chain = createLocalChain();
  const transport = http(process.env.X402_RPC_URL || 'http://127.0.0.1:8545');
  const publicClient = createPublicClient({ chain, transport });
  const walletClient = createWalletClient({ account, chain, transport }).extend(
    publicActions
  );

  const signer = toFacilitatorEvmSigner({
    ...walletClient,
    address: account.address,
    getCode: publicClient.getCode,
    readContract: publicClient.readContract,
    verifyTypedData: publicClient.verifyTypedData,
    waitForTransactionReceipt: publicClient.waitForTransactionReceipt
  });

  return new x402Facilitator().register(
    requiredEnv('X402_NETWORK'),
    new ExactEvmScheme(signer, { simulateInSettle: false })
  );
}

export function createApp() {
  const app = express();
  const facilitator = createFacilitator();

  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'zap-local-x402-facilitator',
      x402Network: process.env.X402_NETWORK
    });
  });

  app.get('/supported', (_req, res) => {
    res.json(facilitator.getSupported());
  });

  app.post('/verify', async (req, res, next) => {
    try {
      const result = await facilitator.verify(
        req.body.paymentPayload,
        req.body.paymentRequirements
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.post('/settle', async (req, res, next) => {
    try {
      const result = await facilitator.settle(
        req.body.paymentPayload,
        req.body.paymentRequirements
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.use((error, _req, res, _next) => {
    res.status(500).json({
      ok: false,
      error: error.message
    });
  });

  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.FACILITATOR_PORT || 4022);
  createApp().listen(port, () => {
    console.log(`Zap local x402 facilitator listening on :${port}`);
  });
}
