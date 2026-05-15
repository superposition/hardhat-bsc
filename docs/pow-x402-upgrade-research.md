# Pure Proof-of-Work and x402 Upgrade Research

## Current System

This repo contains Zap Protocol's BSC-oriented smart-contract suite. The miner/oracle path lives mainly in:

- `contracts/zap-miner/Zap.sol`
- `contracts/zap-miner/ZapMaster.sol`
- `contracts/zap-miner/Vault.sol`
- `contracts/zap-miner/libraries/ZapLibrary.sol`
- `contracts/zap-miner/libraries/ZapStake.sol`
- `contracts/zap-miner/libraries/ZapStorage.sol`

The current miner design is hybrid stake plus proof of work:

- `ZapStake.init` sets `stakeAmount = 500000 * 1e18`, `timeTarget = 600`, and initial `difficulty = 1`.
- `Zap.depositStake` requires the miner to own the stake amount, transfers that ZAP into the `Vault`, and marks the miner as staked.
- `ZapLibrary.submitMiningSolution` rejects miners unless `stakerDetails[msg.sender].currentStatus == 1`.
- The PoW check hashes `currentChallenge`, `msg.sender`, and `_nonce`, then requires `hash % difficulty == 0`.
- Five accepted submissions close a mining round. The contract sorts the five submitted values and records the median as the official value.
- Rewards are credited by transferring ZAP from the ZapMaster/Zap balance into the `Vault`, then recording miner vault balances.

The important point: the existing PoW only proves that an address found a nonce for the current challenge. The staking layer is what currently provides Sybil cost, dispute weight, and slashable collateral.

## Current Reward Mechanics

Rewards are calculated in `ZapLibrary.newBlock`:

- default `currentReward` starts at `6e18`;
- reward decays until it reaches `1e18`;
- `devShare` is set to 50 percent of `currentReward`;
- each miner gets `baseReward + currentTotalTips / 5`;
- internal `total_supply` accounting is incremented for miner reward plus dev share.

But reward payment in `Zap.submitMiningSolution` is not a direct ERC20 mint. It transfers ZAP from the ZapMaster/Zap contract balance to the vault and deposits accounting balances for each miner. That means a pure PoW system that "awards ZAP" must choose one of these reward models:

1. Pre-funded reward pool: keep sending rewards from a funded ZapMaster/Zap balance.
2. Real minting: make the miner contract or reward vault an authorized minter in a new token contract.
3. Emission escrow: mint/fund a fixed emission budget into a reward vault and let PoW claims drain it.

The safest migration path is `3`: a bounded emission vault. It avoids unlimited mint authority in the miner contract while still making rewards explicit.

## What Pure PoW Means Here

Minimal pure PoW change:

- remove the `stakerDetails[msg.sender].currentStatus == 1` gate from `ZapLibrary.submitMiningSolution`;
- remove or bypass `depositStake`, `requestStakingWithdraw`, and `withdrawStake` for miner eligibility;
- keep the `minersByChallenge[currentChallenge][msg.sender]` one-submission-per-address rule;
- keep five submissions and median sorting;
- pay rewards to all five submitted miner addresses.

That is technically easy but economically weak. Without stake, one actor can use five addresses and close every round alone unless the PoW difficulty is high enough to make address fan-out irrelevant. Since the current puzzle includes `msg.sender`, every address gets its own search space. The system needs a stronger pure-PoW identity model if staking is removed.

Recommended pure PoW design:

- Require each winning nonce to satisfy a target based on `uint256(hash) < target`, not modulo. This is clearer and easier to reason about than `hash % difficulty == 0`.
- Track a per-round `target` or `difficultyBits`, with bounded adjustment per round.
- Add a minimum wall-clock or block interval for difficulty adjustment so difficulty cannot be jerked around by a fast burst.
- Require unique miner addresses per round, as today, but do not rely on that for Sybil resistance.
- Consider winner weighting by proof quality: lower hash gets priority if too many submissions arrive.
- Keep five submissions only if this is still an oracle median. If the goal is just token mining, one winning proof per round is much simpler and safer.

## Oracle Risk

Pure PoW alone does not prove data correctness. The current contract uses a median of five values, but without stake the same operator can cheaply submit all five values using five addresses. That makes the oracle corruptible unless the work factor is high enough that controlling five winning submissions is expensive.

If the oracle function matters, pick one:

- Keep staking for oracle reporting, but add pure-PoW mining as a separate reward lane.
- Move oracle verification offchain and only use onchain PoW for reward claims.
- Use pure PoW only for token distribution, not trusted data.

The clean architecture is to split "mine ZAP" from "report oracle data". Trying to make a pure-PoW oracle by only removing the stake gate is the risky path.

## x402 Upgrade Fit

x402 is an HTTP-native payment protocol that uses `402 Payment Required` responses to tell a client what payment is required, then lets the client pay and retry the request. The public x402 docs describe it as an open standard for internet-native payments, and Coinbase's docs describe a facilitator that verifies payment payloads and settles payments onchain.

Relevant current x402 facts:

- x402 can express per-request API payments.
- Facilitators expose verify and settle APIs.
- CDP's hosted facilitator supports EVM payments on Base, Polygon, Arbitrum, World, plus Solana.
- The x402 network format is CAIP-2, like `eip155:8453` for Base and `eip155:137` for Polygon.
- The EVM SDK supports EIP-3009 tokens such as USDC/EURC and generic ERC20s via Permit2.
- BSC is not listed in CDP's hosted facilitator table, so BSC ZAP payments would need a custom/community facilitator or a chain move/wrapped ZAP on a supported EVM chain.

Sources:

- https://www.x402.org/
- https://docs.cdp.coinbase.com/x402/core-concepts/http-402
- https://docs.cdp.coinbase.com/x402/core-concepts/facilitator
- https://docs.cdp.coinbase.com/api-reference/v2/rest-api/x402-facilitator/x402-facilitator
- https://docs.cdp.coinbase.com/x402/network-support

## x402 Design Options

### Option A: Paid Data Requests

Use x402 on an API gateway for `requestData` and `addTip`.

Flow:

1. Client calls `POST /requests`.
2. Server returns `402 Payment Required` with price and network.
3. Client pays via x402 and retries.
4. Gateway verifies/settles payment through facilitator.
5. Gateway calls `requestData` or `addTip` onchain.

This is the best x402 fit. It monetizes oracle/data requests without changing the mining consensus immediately.

Problem: if payment is in USDC but miner tips are in ZAP, the gateway needs a conversion/treasury policy. If payment is in ZAP, current hosted facilitator support probably requires a supported chain or custom facilitator.

### Option B: Paid Mining Submission API

Use x402 before accepting a mining submission through a hosted API.

This is weaker. Miners can bypass the API and call the contract directly unless the contract only accepts submissions from the gateway. Making the gateway mandatory centralizes mining and defeats the point of PoW.

Not recommended unless this is intentionally a managed mining service.

### Option C: x402 Receipt to Reward Claim

Use x402 as a paid access layer for challenge distribution or anti-spam, but keep PoW reward claims onchain.

This can be useful for agents and web clients, but it should not be treated as consensus. It is a UX/payment layer, not a mining-security layer.

## Proposed Contract Migration

Phase 1: isolate miner eligibility.

- Add a `canMine(address miner)` internal function or library function.
- For the current version, return `stakerDetails[miner].currentStatus == 1`.
- Update tests so every mining-gate test goes through this behavior.

Phase 2: introduce mining mode.

- Add `uintVars[keccak256("miningMode")]`:
  - `0 = stakeRequired`
  - `1 = purePow`
- In `canMine`, allow all addresses when mode is `purePow`.
- Keep dispute/tally staking unchanged until oracle governance is redesigned.

Phase 3: replace reward emission plumbing.

- Create a `ZapRewardVault` or explicit reward pool.
- Fund it with a capped ZAP budget.
- Pay miners from the reward pool, not implicit ZapMaster balances.
- Emit `RewardPaid(roundId, miner, amount, requestId, timestamp)`.

Phase 4: harden the PoW primitive.

- Replace `hash % difficulty == 0` with `uint256(hash) < target`.
- Store `target` instead of ambiguous `difficulty`, or keep both but derive one from the other.
- Add max upward/downward retarget clamps.
- Decide whether round close requires 1 winner or 5 winners.

Phase 5: split oracle and mining, if oracle correctness matters.

- Keep median oracle reporting staked.
- Add separate pure-PoW reward mining that only distributes ZAP.
- Or add external verification/challenge logic before oracle values are trusted.

## Tests Needed

Minimum regression set:

- staked mode still rejects unstaked miners;
- pure-PoW mode accepts unstaked miners with valid nonce;
- pure-PoW still rejects duplicate submission for same challenge/address;
- five unique accepted submissions close a round;
- reward vault balance decreases by exactly total miner rewards plus dev share if dev share remains;
- reward fails cleanly if reward vault is underfunded;
- difficulty/target moves within clamp bounds;
- old dispute tests still pass in staked mode;
- pure-PoW mode does not accidentally allow stake withdrawal/dispute paths to break vault accounting.

## Recommended Next Step

Do not start by ripping out staking. Start by adding a mode switch and tests around miner eligibility. That gives a safe bridge from current hybrid behavior to pure PoW while preserving the old behavior for comparison.

For x402, start outside the contracts:

- create a small API gateway;
- protect `POST /request-data` with x402;
- after settlement, call the existing `requestData`;
- use Base Sepolia or Polygon first because hosted/test facilitators support those paths today;
- decide later whether ZAP needs to become a payment token through a wrapper, Permit2 path, or custom facilitator.

