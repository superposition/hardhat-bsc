import 'dotenv/config';

import fs from 'fs';
import express from 'express';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { z } from 'zod';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  getContract,
  http,
  parseUnits
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const zapAbi = [
  {
    type: 'function',
    name: 'requestData',
    stateMutability: 'nonpayable',
    inputs: [
      { name: '_c_sapi', type: 'string' },
      { name: '_c_symbol', type: 'string' },
      { name: '_granularity', type: 'uint256' },
      { name: '_tip', type: 'uint256' }
    ],
    outputs: []
  },
  {
    type: 'function',
    name: 'addTip',
    stateMutability: 'nonpayable',
    inputs: [
      { name: '_requestId', type: 'uint256' },
      { name: '_tip', type: 'uint256' }
    ],
    outputs: []
  },
  {
    type: 'function',
    name: 'getRequestIdByQueryHash',
    stateMutability: 'view',
    inputs: [{ name: '_request', type: 'bytes32' }],
    outputs: [{ name: '', type: 'uint256' }]
  }
];

const requestDataSchema = z.object({
  query: z.string().min(1),
  symbol: z.string().min(1).max(63),
  granularity: z.coerce.bigint().positive(),
  tipZap: z.union([z.string(), z.number()]).optional()
});

const addTipSchema = z.object({
  requestId: z.coerce.bigint().positive(),
  tipZap: z.union([z.string(), z.number()])
});

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

let cachedDeployment;

function readDeployment() {
  if (cachedDeployment !== undefined) {
    return cachedDeployment;
  }

  const file = process.env.ZAP_DEPLOYMENT_FILE;
  if (!file || !fs.existsSync(file)) {
    cachedDeployment = {};
    return cachedDeployment;
  }

  cachedDeployment = JSON.parse(fs.readFileSync(file, 'utf8'));
  return cachedDeployment;
}

function configValue(envName, deploymentKey, fallback) {
  const envValue = process.env[envName];
  if (envValue !== undefined && envValue !== '') {
    return envValue;
  }

  const deployment = readDeployment();
  const deploymentValue = deployment[deploymentKey];
  if (deploymentValue !== undefined && deploymentValue !== '') {
    return String(deploymentValue);
  }

  return fallback;
}

function requiredConfig(envName, deploymentKey) {
  const value = configValue(envName, deploymentKey);
  if (!value) {
    throw new Error(`Missing required config: ${envName} or deployment.${deploymentKey}`);
  }
  return value;
}

function createChain() {
  const chainId = Number(configValue('ZAP_CHAIN_ID', 'chainId', '0'));
  if (!chainId) {
    return undefined;
  }

  const rpcUrl = configValue('ZAP_RPC_URL', 'rpcUrl', 'http://127.0.0.1:8545');
  return defineChain({
    id: chainId,
    name: `Zap Local ${chainId}`,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } }
  });
}

function parseZapAmount(value) {
  if (value === undefined || value === null || value === '') {
    return parseUnits(process.env.ZAP_DEFAULT_TIP || '0', 18);
  }
  return parseUnits(String(value), 18);
}

function createZapContract() {
  const account = privateKeyToAccount(
    requiredConfig('ZAP_GATEWAY_PRIVATE_KEY', 'gatewayPrivateKey')
  );
  const chain = createChain();
  const transport = http(requiredConfig('ZAP_RPC_URL', 'rpcUrl'));
  const publicClient = createPublicClient({ chain, transport });
  const walletClient = createWalletClient({ account, chain, transport });

  return getContract({
    address: requiredConfig('ZAP_MASTER_ADDRESS', 'zapMaster'),
    abi: zapAbi,
    client: { public: publicClient, wallet: walletClient }
  });
}

function createPrice() {
  const asset = configValue('X402_ASSET_ADDRESS', 'paymentToken');
  const amount = configValue('X402_AMOUNT', 'paymentAmount');

  if (asset && amount) {
    return {
      amount,
      asset,
      extra: {
        name: configValue('X402_ASSET_NAME', 'paymentTokenName', 'Local USDC'),
        version: configValue('X402_ASSET_VERSION', 'paymentTokenVersion', '2'),
        assetTransferMethod: 'eip3009'
      }
    };
  }

  return requiredEnv('X402_PRICE');
}

function createPaymentOption() {
  return {
    scheme: 'exact',
    price: createPrice(),
    network: requiredConfig('X402_NETWORK', 'network'),
    payTo: requiredConfig('X402_PAY_TO', 'payTo')
  };
}

function createX402Middleware() {
  const facilitatorClient = new HTTPFacilitatorClient({
    url: process.env.X402_FACILITATOR_URL || 'https://x402.org/facilitator'
  });
  const resourceServer = new x402ResourceServer(facilitatorClient).register(
    requiredConfig('X402_NETWORK', 'network'),
    new ExactEvmScheme()
  );
  const paymentOption = createPaymentOption();

  return paymentMiddleware(
    {
      'POST /request-data': {
        accepts: paymentOption,
        description: 'Submit a Zap oracle data request'
      },
      'POST /add-tip': {
        accepts: paymentOption,
        description: 'Add a Zap oracle request tip'
      }
    },
    resourceServer
  );
}

export function createApp() {
  const app = express();
  const zap = createZapContract();

  app.use(express.json());
  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'zap-x402-gateway',
      x402Network: configValue('X402_NETWORK', 'network'),
      zapMaster: configValue('ZAP_MASTER_ADDRESS', 'zapMaster'),
      paymentAsset: configValue('X402_ASSET_ADDRESS', 'paymentToken'),
      deploymentFile: process.env.ZAP_DEPLOYMENT_FILE
    });
  });

  app.use(createX402Middleware());

  app.post('/request-data', async (req, res, next) => {
    try {
      const body = requestDataSchema.parse(req.body);
      const tip = parseZapAmount(body.tipZap);
      const txHash = await zap.write.requestData([
        body.query,
        body.symbol,
        body.granularity,
        tip
      ]);

      res.status(202).json({
        ok: true,
        action: 'requestData',
        txHash
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/add-tip', async (req, res, next) => {
    try {
      const body = addTipSchema.parse(req.body);
      const tip = parseZapAmount(body.tipZap);
      const txHash = await zap.write.addTip([body.requestId, tip]);

      res.status(202).json({
        ok: true,
        action: 'addTip',
        txHash
      });
    } catch (error) {
      next(error);
    }
  });

  app.use((error, _req, res, _next) => {
    const status = error instanceof z.ZodError ? 400 : 500;
    res.status(status).json({
      ok: false,
      error: error.message,
      details: error instanceof z.ZodError ? error.issues : undefined
    });
  });

  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT || 4020);
  createApp().listen(port, () => {
    console.log(`Zap x402 gateway listening on :${port}`);
  });
}
