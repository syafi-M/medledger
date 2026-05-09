import fs from "node:fs";
import path from "node:path";
import { ethers } from "ethers";
import { CONTRACT_OUTPUT_PATH, HARDHAT_MNEMONIC, HARDHAT_RPC_URL } from "./constants.js";

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function artifactPath(name) {
  return path.join(process.cwd(), "artifacts", "contracts", `${name}.sol`, `${name}.json`);
}

function getArtifact(name) {
  const filePath = artifactPath(name);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing artifact for ${name}. Run npm run contracts:compile first.`);
  }

  return readJson(filePath);
}

export function isChainConfigured() {
  return fs.existsSync(CONTRACT_OUTPUT_PATH);
}

export function getProvider() {
  return new ethers.JsonRpcProvider(HARDHAT_RPC_URL);
}

export function deriveWallet(derivationIndex) {
  const pathSegment = `m/44'/60'/0'/0/${derivationIndex}`;
  return ethers.HDNodeWallet.fromPhrase(HARDHAT_MNEMONIC, undefined, pathSegment).connect(getProvider());
}

export function getContractBundle() {
  if (!isChainConfigured()) {
    throw new Error("Contracts are not deployed. Run npm run chain:deploy.");
  }

  const deployed = readJson(CONTRACT_OUTPUT_PATH);
  const provider = getProvider();
  const tokenArtifact = getArtifact("MEDToken");
  const settlementArtifact = getArtifact("HospitalBillingSettlement");
  const adminWallet = deriveWallet(0);

  return {
    deployed,
    provider,
    adminWallet,
    token: new ethers.Contract(deployed.medTokenAddress, tokenArtifact.abi, adminWallet),
    settlement: new ethers.Contract(
      deployed.settlementAddress,
      settlementArtifact.abi,
      adminWallet
    ),
    settlementArtifact,
  };
}

export async function readMedBalance(address) {
  const { token } = getContractBundle();
  const balance = await token.balanceOf(address);
  return Number(ethers.formatUnits(balance, 18));
}

export async function faucetMed({ address, amount }) {
  const { token } = getContractBundle();
  const tx = await token.mint(address, ethers.parseUnits(String(amount), 18));
  const receipt = await tx.wait();
  return {
    txHash: tx.hash,
    blockNumber: Number(receipt.blockNumber),
  };
}

export async function registerInvoiceOnChain({ invoiceCode, invoiceHash, payerAddress, receiverAddress, amountMed }) {
  const { settlement } = getContractBundle();
  const tx = await settlement.registerInvoice(
    invoiceCode,
    invoiceHash,
    payerAddress,
    receiverAddress,
    ethers.parseUnits(String(amountMed), 18)
  );
  const receipt = await tx.wait();
  return {
    txHash: tx.hash,
    blockNumber: Number(receipt.blockNumber),
  };
}

export async function payInvoiceOnChain({ invoiceCode, payerDerivationIndex, amountMed }) {
  const { token, settlement, deployed, settlementArtifact } = getContractBundle();
  const payerWallet = deriveWallet(payerDerivationIndex);
  const payerToken = new ethers.Contract(deployed.medTokenAddress, token.interface.fragments, payerWallet);
  const payerSettlement = new ethers.Contract(
    deployed.settlementAddress,
    settlementArtifact.abi,
    payerWallet
  );
  const currentNonce = await payerWallet.getNonce();

  const approvalTx = await payerToken.approve(
    settlement.target,
    ethers.parseUnits(String(amountMed), 18),
    { nonce: currentNonce }
  );
  await approvalTx.wait();

  const paymentTx = await payerSettlement.payInvoice(invoiceCode, {
    nonce: currentNonce + 1,
  });
  const receipt = await paymentTx.wait();
  return {
    txHash: paymentTx.hash,
    approvalHash: approvalTx.hash,
    blockNumber: Number(receipt.blockNumber),
  };
}

export async function syncChainEvents(lastSyncedBlock) {
  const { settlement } = getContractBundle();
  const fromBlock = Number(lastSyncedBlock || 0);
  const latestBlock = Number(await settlement.runner.provider.getBlockNumber());
  const registeredFilter = settlement.filters.InvoiceRegistered();
  const paidFilter = settlement.filters.InvoicePaid();

  const registeredEvents = await settlement.queryFilter(registeredFilter, fromBlock + 1, latestBlock);
  const paidEvents = await settlement.queryFilter(paidFilter, fromBlock + 1, latestBlock);

  return {
    latestBlock,
    events: [...registeredEvents, ...paidEvents].map((event) => ({
      eventName: event.fragment.name,
      txHash: event.transactionHash,
      blockNumber: Number(event.blockNumber),
      invoiceCode: event.args?.invoiceId || null,
      payload: Object.fromEntries(
        event.fragment.inputs.map((input, index) => [input.name, event.args[index]?.toString?.() ?? event.args[index]])
      ),
    })),
  };
}
