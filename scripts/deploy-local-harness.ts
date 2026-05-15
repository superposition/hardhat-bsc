import fs from 'fs';
import path from 'path';
import { ethers } from 'hardhat';
import { ContractFactory } from 'ethers';

const hardhatKeys = [
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
  '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6'
];

async function main() {
  const signers = await ethers.getSigners();
  const [deployer, gateway, payer, payTo] = signers;
  const chain = await ethers.provider.getNetwork();

  const ZapTokenBSCFactory: ContractFactory = await ethers.getContractFactory(
    'ZapTokenBSC',
    deployer
  );
  const zapToken = await ZapTokenBSCFactory.deploy();
  await zapToken.deployed();

  const zapDispute = await ethers.getContractFactory('ZapDispute', {
    signer: deployer
  });
  const ZapDispute = await zapDispute.deploy();
  await ZapDispute.deployed();

  const zapStake = await ethers.getContractFactory('ZapStake', {
    libraries: {
      ZapDispute: ZapDispute.address
    },
    signer: deployer
  });
  const ZapStake = await zapStake.deploy();
  await ZapStake.deployed();

  const zapLibrary = await ethers.getContractFactory('ZapLibrary', {
    signer: deployer
  });
  const ZapLibrary = await zapLibrary.deploy();
  await ZapLibrary.deployed();

  const zap = await ethers.getContractFactory('Zap', {
    libraries: {
      ZapStake: ZapStake.address,
      ZapDispute: ZapDispute.address,
      ZapLibrary: ZapLibrary.address
    },
    signer: deployer
  });
  const Zap = await zap.deploy(zapToken.address);
  await Zap.deployed();

  const zapMaster = await ethers.getContractFactory('ZapMaster', {
    libraries: {
      ZapStake: ZapStake.address
    },
    signer: deployer
  });
  const ZapMaster = await zapMaster.deploy(Zap.address, zapToken.address);
  await ZapMaster.deployed();

  const vault = await ethers.getContractFactory('Vault', deployer);
  const Vault = await vault.deploy(zapToken.address, ZapMaster.address);
  await Vault.deployed();
  await (await ZapMaster.changeVaultContract(Vault.address)).wait();

  const tokenFactory = await ethers.getContractFactory('MockEIP3009Token', deployer);
  const paymentToken = await tokenFactory.deploy('Local USDC', 'lUSDC', '2', 6);
  await paymentToken.deployed();
  await (await paymentToken.mint(payer.address, ethers.utils.parseUnits('1000', 6))).wait();

  await (await zapToken.allocate(gateway.address, ethers.utils.parseUnits('1000000', 18))).wait();
  await (await zapToken.allocate(ZapMaster.address, ethers.utils.parseUnits('500000', 18))).wait();

  const deployment = {
    chainId: chain.chainId,
    network: `eip155:${chain.chainId}`,
    rpcUrl: process.env.ZAP_RPC_URL || 'http://hardhat:8545',
    zapToken: zapToken.address,
    zap: Zap.address,
    zapMaster: ZapMaster.address,
    vault: Vault.address,
    paymentToken: paymentToken.address,
    paymentTokenName: 'Local USDC',
    paymentTokenSymbol: 'lUSDC',
    paymentTokenVersion: '2',
    paymentTokenDecimals: 6,
    paymentAmount: '1000',
    deployer: deployer.address,
    gateway: gateway.address,
    payer: payer.address,
    payTo: payTo.address,
    facilitator: deployer.address,
    gatewayPrivateKey: hardhatKeys[1],
    payerPrivateKey: hardhatKeys[2],
    facilitatorPrivateKey: hardhatKeys[0]
  };

  const file =
    process.env.LOCAL_HARNESS_DEPLOYMENT_FILE || '/tmp/zap-local/deployment.json';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(deployment, null, 2)}\n`);

  console.log(`Zap local harness deployment written to ${file}`);
  console.log(JSON.stringify(deployment, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
