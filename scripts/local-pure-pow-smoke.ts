import fs from 'fs';
import { ethers } from 'hardhat';

type LocalHarnessDeployment = {
  zapMaster: string;
  vault: string;
};

async function main() {
  const deploymentFile =
    process.env.LOCAL_HARNESS_DEPLOYMENT_FILE || '/tmp/zap-local/deployment.json';
  const deployment = JSON.parse(
    fs.readFileSync(deploymentFile, 'utf8')
  ) as LocalHarnessDeployment;

  const signers = await ethers.getSigners();
  const zap = await ethers.getContractAt('Zap', deployment.zapMaster);
  const zapMaster = await ethers.getContractAt('ZapMaster', deployment.zapMaster);
  const vault = await ethers.getContractAt('Vault', deployment.vault);

  await (await zap.setMiningMode(1)).wait();
  await (
    await zap.requestData(
      'json(https://example.local).price',
      'LOCAL/USD',
      1000,
      0
    )
  ).wait();

  for (let i = 1; i <= 5; i++) {
    await (
      await zap
        .connect(signers[i])
        .submitMiningSolution(`local-pow-${i}`, 1, 1200 + i)
    ).wait();
  }

  const [lastValue, hasValue] = await zapMaster.getLastNewValueById(1);
  const minerBalances = [];
  for (let i = 1; i <= 5; i++) {
    minerBalances.push({
      miner: signers[i].address,
      vaultBalance: (await vault.userBalance(signers[i].address)).toString()
    });
  }

  console.log(
    JSON.stringify(
      {
        miningMode: 'pure-pow',
        requestId: '1',
        hasValue,
        lastValue: lastValue.toString(),
        minerBalances
      },
      null,
      2
    )
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
