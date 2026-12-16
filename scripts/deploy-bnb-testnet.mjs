// Deploy PolicyRegistry to BNB Smart Chain Testnet (chain 97) and anchor a
// sealed-policy commitment + three sample verdicts (ALLOW / REVIEW / BLOCK).
// Only hashes go on-chain. The deployer key is read from the Muse wallet key
// file (0600) and never printed. Requires tBNB for gas in that wallet.
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// Reuse the workspace ethers install; this repo stays dependency-free.
const { JsonRpcProvider, Wallet, ContractFactory, keccak256, toUtf8Bytes, concat } =
  require('/home/hatch/workspace/terminal3-spendproof/node_modules/ethers');

const RPC = process.env.BNB_TESTNET_RPC || 'https://bsc-testnet-dataseed.bnbchain.org';
const KEY_PATH = process.env.MUSE_KEY_PATH || `${homedir()}/.local/share/open-math/muse-agent.key`;

const provider = new JsonRpcProvider(RPC, 97);
const wallet = new Wallet(readFileSync(KEY_PATH, 'utf8').trim(), provider);
console.log('deployer', wallet.address);

const balance = await provider.getBalance(wallet.address);
console.log('tBNB balance', balance.toString());
if (balance === 0n) {
  console.error('NO_GAS: fund the deployer with tBNB (BSC testnet, chain 97) and re-run.');
  process.exit(2);
}

// Compile with the workspace solc install.
const solc = require('/home/hatch/workspace/base-stocks-maxxing/node_modules/solc');
const source = readFileSync(new URL('../contracts/PolicyRegistry.sol', import.meta.url), 'utf8');
const input = {
  language: 'Solidity',
  sources: { 'PolicyRegistry.sol': { content: source } },
  settings: { optimizer: { enabled: true, runs: 200 }, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
};
const out = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (out.errors || []).filter(e => e.severity === 'error');
if (errors.length) { console.error(errors); process.exit(1); }
const artifact = out.contracts['PolicyRegistry.sol'].PolicyRegistry;

// Sealed demo policy — the JSON itself never leaves this machine; only its
// salted hash is registered. Salt is derived deterministically for the demo
// so the commitment is reproducible by anyone reading this script.
const sealedPolicy = JSON.stringify({
  actions: ['transfer', 'swap'], assets: ['nep141:wrap.near'],
  destinations: [{ address: 'vendor.near', confidential: true }, { address: 'data-api.near', confidential: true }],
  perTxLimitUsd: 50, dailyBudgetUsd: 100, reviewAboveUsd: 25, minEvidence: 2, frozen: false,
});
const salt = keccak256(toUtf8Bytes('spendgate-demo-salt-v1'));
const commitment = keccak256(concat([toUtf8Bytes(sealedPolicy), salt]));

const factory = new ContractFactory(artifact.abi, artifact.evm.bytecode.object, wallet);
const registry = await factory.deploy();
const deployTx = registry.deploymentTransaction();
await registry.waitForDeployment();
const address = await registry.getAddress();
console.log('PolicyRegistry deployed', address, 'tx', deployTx.hash);

const txs = [{ label: 'deploy PolicyRegistry', hash: deployTx.hash }];
const regTx = await registry.registerPolicy(wallet.address, commitment);
const regReceipt = await regTx.wait();
txs.push({ label: 'registerPolicy (sealed commitment)', hash: regTx.hash });
console.log('registerPolicy tx', regTx.hash, 'block', regReceipt.blockNumber);

const samples = [
  ['ALLOW', 0, { action: 'transfer', amountUsd: 10, destination: 'vendor.near', evidenceIds: ['invoice-1042', 'delivery-proof-88'] }],
  ['REVIEW', 1, { action: 'transfer', amountUsd: 40, destination: 'vendor.near', evidenceIds: ['invoice-1043', 'contract-7'] }],
  ['BLOCK', 2, { action: 'transfer', amountUsd: 10, destination: 'unknown.near', evidenceIds: ['invoice-9', 'proof-9'] }],
];
for (const [name, decision, intent] of samples) {
  const intentHash = keccak256(toUtf8Bytes(JSON.stringify(intent)));
  const receiptHash = keccak256(toUtf8Bytes(JSON.stringify({ intent, decision: name, paymentExecuted: false })));
  const tx = await registry.recordVerdict(1, intentHash, decision, receiptHash);
  await tx.wait();
  txs.push({ label: `recordVerdict ${name}`, hash: tx.hash });
  console.log(`recordVerdict ${name} tx`, tx.hash);
}

// Read back live state as proof.
const policy = await registry.policies(1);
const verified = await registry.verifyCommitment(1, toUtf8Bytes(sealedPolicy), salt);
console.log('policyCount', (await registry.policyCount()).toString(),
  'verdictCount', policy.verdictCount.toString(), 'commitmentVerified', verified);

const record = {
  network: 'BNB Smart Chain Testnet', chainId: 97, rpc: RPC,
  contract: 'PolicyRegistry', address, deployer: wallet.address,
  explorer: `https://testnet.bscscan.com/address/${address}`,
  policyId: 1, commitment, verdictCount: Number(policy.verdictCount),
  commitmentVerified: verified, transactions: txs,
  deployedAt: new Date().toISOString(),
};
writeFileSync(new URL('../deployments/bsc-testnet.json', import.meta.url), JSON.stringify(record, null, 2) + '\n');
console.log(JSON.stringify(record, null, 2));
