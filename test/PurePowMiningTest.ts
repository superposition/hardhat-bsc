import { ethers } from 'hardhat';
import { solidity } from 'ethereum-waffle';
import chai from 'chai';
import { BigNumber, ContractFactory } from 'ethers';

import { ZapTokenBSC } from '../typechain/ZapTokenBSC';
import { ZapLibrary } from '../typechain/ZapLibrary';
import { ZapDispute } from '../typechain/ZapDispute';
import { ZapStake } from '../typechain/ZapStake';
import { ZapMaster } from '../typechain/ZapMaster';
import { Zap } from '../typechain/Zap';
import { Vault } from '../typechain/Vault';

const { expect } = chai;

chai.use(solidity);

describe('Pure PoW Mining Mode', () => {
  let zapTokenBsc: ZapTokenBSC;
  let zapMaster: ZapMaster;
  let zap: Zap;
  let vault: Vault;
  let signers: any;

  const miningModeKey = ethers.utils.keccak256(
    ethers.utils.toUtf8Bytes('miningMode')
  );

  beforeEach(async () => {
    signers = await ethers.getSigners();

    const zapTokenFactory: ContractFactory = await ethers.getContractFactory(
      'ZapTokenBSC',
      signers[0]
    );
    zapTokenBsc = (await zapTokenFactory.deploy()) as ZapTokenBSC;
    await zapTokenBsc.deployed();

    const zapLibraryFactory: ContractFactory = await ethers.getContractFactory(
      'ZapLibrary',
      { signer: signers[0] }
    );
    const zapLibrary = (await zapLibraryFactory.deploy()) as ZapLibrary;
    await zapLibrary.deployed();

    const zapDisputeFactory: ContractFactory = await ethers.getContractFactory(
      'ZapDispute',
      { signer: signers[0] }
    );
    const zapDispute = (await zapDisputeFactory.deploy()) as ZapDispute;
    await zapDispute.deployed();

    const zapStakeFactory: ContractFactory = await ethers.getContractFactory(
      'ZapStake',
      {
        libraries: {
          ZapDispute: zapDispute.address
        },
        signer: signers[0]
      }
    );
    const zapStake = (await zapStakeFactory.deploy()) as ZapStake;
    await zapStake.deployed();

    const zapFactory: ContractFactory = await ethers.getContractFactory('Zap', {
      libraries: {
        ZapStake: zapStake.address,
        ZapDispute: zapDispute.address,
        ZapLibrary: zapLibrary.address
      },
      signer: signers[0]
    });
    zap = (await zapFactory.deploy(zapTokenBsc.address)) as Zap;
    await zap.deployed();

    const zapMasterFactory: ContractFactory = await ethers.getContractFactory(
      'ZapMaster',
      {
        libraries: {
          ZapStake: zapStake.address
        },
        signer: signers[0]
      }
    );
    zapMaster = (await zapMasterFactory.deploy(
      zap.address,
      zapTokenBsc.address
    )) as ZapMaster;
    await zapMaster.deployed();

    const vaultFactory: ContractFactory = await ethers.getContractFactory(
      'Vault',
      { signer: signers[0] }
    );
    vault = (await vaultFactory.deploy(
      zapTokenBsc.address,
      zapMaster.address
    )) as Vault;
    await vault.deployed();

    await zapMaster.functions.changeVaultContract(vault.address);

    zap = zap.attach(zapMaster.address);

    await zapTokenBsc.allocate(
      zapMaster.address,
      BigNumber.from('500000000000000000000000')
    );
  });

  async function requestCurrentData() {
    await zap.requestData(
      'json(https://example.local).price',
      'LOCAL/USD',
      1000,
      0
    );
  }

  it('keeps hybrid stake+PoW as the default mining mode', async () => {
    expect(await zapMaster.getUintVar(miningModeKey)).to.equal(0);

    await requestCurrentData();

    await expect(
      zap.connect(signers[1]).submitMiningSolution('nonce', 1, 1200)
    ).to.be.revertedWith('Miner is not staked');
  });

  it('allows only the owner to enable pure PoW mode', async () => {
    await expect(zap.connect(signers[1]).setMiningMode(1)).to.be.reverted;

    await expect(zap.setMiningMode(2)).to.be.revertedWith(
      'Invalid mining mode'
    );

    await zap.setMiningMode(1);
    expect(await zapMaster.getUintVar(miningModeKey)).to.equal(1);
  });

  it('lets unstaked miners complete a pure PoW round and receive ZAP rewards', async () => {
    await zap.setMiningMode(1);
    await requestCurrentData();

    for (let i = 1; i <= 5; i++) {
      await zap.connect(signers[i]).submitMiningSolution(`nonce-${i}`, 1, 1200 + i);
    }

    for (let i = 1; i <= 5; i++) {
      expect(await vault.userBalance(signers[i].address)).to.equal(
        BigNumber.from('5000000000000000000')
      );
    }

    const [lastValue, hasValue] = await zapMaster.getLastNewValueById(1);
    expect(hasValue).to.equal(true);
    expect(lastValue).to.equal(1203);
  });
});
