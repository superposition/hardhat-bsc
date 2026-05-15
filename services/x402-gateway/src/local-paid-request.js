import 'dotenv/config';

import fs from 'fs';
import { x402Client } from '@x402/core/client';
import {
  decodePaymentRequiredHeader,
  encodePaymentSignatureHeader
} from '@x402/core/http';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import { toClientEvmSigner } from '@x402/evm';
import { createPublicClient, defineChain, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

function readDeployment() {
  const file = process.env.ZAP_DEPLOYMENT_FILE;
  if (!file || !fs.existsSync(file)) {
    return {};
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function configValue(envName, deploymentKey, fallback) {
  const envValue = process.env[envName];
  if (envValue !== undefined && envValue !== '') {
    return envValue;
  }

  const deploymentValue = readDeployment()[deploymentKey];
  if (deploymentValue !== undefined && deploymentValue !== '') {
    return String(deploymentValue);
  }

  return fallback;
}

function createChain() {
  const chainId = Number(configValue('X402_CHAIN_ID', 'chainId', '31337'));
  const rpcUrl = configValue('X402_RPC_URL', 'rpcUrl', 'http://127.0.0.1:8545');

  return defineChain({
    id: chainId,
    name: `x402 Local ${chainId}`,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } }
  });
}

async function main() {
  const gatewayUrl = process.env.ZAP_GATEWAY_URL || 'http://127.0.0.1:4020';
  const body = JSON.stringify({
    query: 'json(https://example.local).price',
    symbol: 'LOCAL/USD',
    granularity: '1000000000000000000',
    tipZap: '0'
  });

  const first = await fetch(`${gatewayUrl}/request-data`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body
  });

  if (first.status !== 402) {
    console.log(await first.text());
    throw new Error(`Expected 402 before payment, got ${first.status}`);
  }

  const requiredHeader = first.headers.get('payment-required');
  if (!requiredHeader) {
    throw new Error('Missing PAYMENT-REQUIRED header');
  }

  const paymentRequired = decodePaymentRequiredHeader(requiredHeader);
  const account = privateKeyToAccount(
    configValue('X402_PAYER_PRIVATE_KEY', 'payerPrivateKey')
  );
  const chain = createChain();
  const publicClient = createPublicClient({
    chain,
    transport: http(configValue('X402_RPC_URL', 'rpcUrl', 'http://127.0.0.1:8545'))
  });
  const client = new x402Client().register(
    configValue('X402_NETWORK', 'network', 'eip155:31337'),
    new ExactEvmScheme(toClientEvmSigner(account, publicClient))
  );

  const paymentPayload = await client.createPaymentPayload(paymentRequired);
  const second = await fetch(`${gatewayUrl}/request-data`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'PAYMENT-SIGNATURE': encodePaymentSignatureHeader(paymentPayload)
    },
    body
  });

  const responseText = await second.text();
  console.log(`status=${second.status}`);
  console.log(`payment-response=${second.headers.get('payment-response') || ''}`);
  console.log(responseText);

  if (!second.ok) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
