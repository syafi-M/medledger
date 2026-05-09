import { ethers } from "ethers";
import { HARDHAT_MNEMONIC, MED_USD_RATE } from "./constants.js";
import { getDb, initDatabase } from "./db.js";
import { importPublicDataset } from "./importer.js";
import {
  faucetMed,
  isChainConfigured,
  payInvoiceOnChain,
  readMedBalance,
  registerInvoiceOnChain,
  syncChainEvents,
} from "./blockchain.js";

function roundTo(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function generateCode(prefix, value) {
  return `${prefix}-${String(value).padStart(4, "0")}`;
}

function addHours(hours) {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

function computeInvoiceHash(invoice, items) {
  const canonicalPayload = {
    invoiceCode: invoice.invoice_code,
    patientId: invoice.patient_id,
    providerId: invoice.provider_id,
    finalizedAt: invoice.finalized_at,
    totalMed: Number(invoice.total_med),
    items: items
      .map((item) => ({
        serviceItemId: item.service_item_id,
        quantity: Number(item.quantity),
        unitPriceUsd: Number(item.unit_price_usd),
        totalPriceUsd: Number(item.total_price_usd),
      }))
      .sort((left, right) => left.serviceItemId - right.serviceItemId),
  };

  return ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(canonicalPayload)));
}

function syncWalletBalanceInDb(db, walletId, balanceMed) {
  db.prepare(`UPDATE wallets SET cached_balance_med = ? WHERE id = ?`).run(balanceMed, walletId);
}

export async function setupSystem() {
  initDatabase();
}

export async function runDatasetImport() {
  initDatabase();
  return importPublicDataset();
}

export async function getDashboard() {
  const db = getDb();
  const invoiceStats = db
    .prepare(
      `SELECT
        COUNT(*) AS invoiceCount,
        SUM(total_med) AS totalMed,
        SUM(CASE WHEN status = 'paid' THEN total_med ELSE 0 END) AS paidMed
       FROM invoices`
    )
    .get();
  const walletCount = db.prepare(`SELECT COUNT(*) AS count FROM wallets`).get();
  const importInfo = db
    .prepare(
      `SELECT source_name, status, imported_rows, normalized_rows, created_at
       FROM dataset_imports
       ORDER BY id DESC
       LIMIT 1`
    )
    .get();
  const chainState = db.prepare(`SELECT last_synced_block FROM chain_sync_state WHERE id = 1`).get();

  return {
    medUsdRate: MED_USD_RATE,
    chainConfigured: isChainConfigured(),
    invoiceCount: Number(invoiceStats.invoiceCount || 0),
    totalMed: roundTo(Number(invoiceStats.totalMed || 0), 4),
    paidMed: roundTo(Number(invoiceStats.paidMed || 0), 4),
    walletCount: Number(walletCount.count || 0),
    lastImport: importInfo || null,
    chainState,
  };
}

export function listPatients() {
  const db = getDb();
  return db
    .prepare(
      `SELECT p.*, w.wallet_code, w.chain_address, w.cached_balance_med
       FROM patients p
       LEFT JOIN wallets w ON w.owner_type = 'patient' AND w.owner_id = p.id
       ORDER BY p.id`
    )
    .all();
}

export function listEncounters() {
  const db = getDb();
  return db
    .prepare(
      `SELECT e.*, p.full_name AS patient_name, pr.name AS provider_name,
              GROUP_CONCAT(si.description, ' | ') AS service_summary
       FROM encounters e
       JOIN patients p ON p.id = e.patient_id
       JOIN providers pr ON pr.id = e.provider_id
       LEFT JOIN encounter_service_items esi ON esi.encounter_id = e.id
       LEFT JOIN service_items si ON si.id = esi.service_item_id
       GROUP BY e.id
       ORDER BY e.id`
    )
    .all();
}

export function listInvoices() {
  const db = getDb();
  return db
    .prepare(
      `SELECT i.*, p.full_name AS patient_name, pr.name AS provider_name,
              pw.wallet_code AS payer_wallet_code, rw.wallet_code AS receiver_wallet_code
       FROM invoices i
       JOIN patients p ON p.id = i.patient_id
       JOIN providers pr ON pr.id = i.provider_id
       LEFT JOIN wallets pw ON pw.id = i.payer_wallet_id
       LEFT JOIN wallets rw ON rw.id = i.receiver_wallet_id
       ORDER BY i.id`
    )
    .all()
    .map((invoice) => ({
      ...invoice,
      items: db
        .prepare(
          `SELECT ii.*, si.description, si.code_primary, si.setting
           FROM invoice_items ii
           JOIN service_items si ON si.id = ii.service_item_id
           WHERE ii.invoice_id = ?
           ORDER BY ii.id`
        )
        .all(invoice.id),
    }));
}

export async function listWallets() {
  const db = getDb();
  const wallets = db
    .prepare(
      `SELECT w.*,
              COALESCE(SUM(CASE WHEN wt.direction = 'credit' THEN wt.amount_med ELSE 0 END), 0) AS incoming_med,
              COALESCE(SUM(CASE WHEN wt.direction = 'debit' THEN wt.amount_med ELSE 0 END), 0) AS outgoing_med
       FROM wallets w
       LEFT JOIN wallet_transactions wt ON wt.wallet_id = w.id
       GROUP BY w.id
       ORDER BY w.derivation_index`
    )
    .all();

  if (!isChainConfigured()) {
    return wallets;
  }

  for (const wallet of wallets) {
    const balance = await readMedBalance(wallet.chain_address);
    syncWalletBalanceInDb(db, wallet.id, balance);
    wallet.cached_balance_med = balance;
  }

  return wallets;
}

export async function listPaymentSessions() {
  const db = getDb();
  const sessions = db
    .prepare(
      `SELECT ps.*, i.invoice_code,
              pw.owner_name AS payer_name,
              pw.chain_address AS payer_chain_address,
              pw.cached_balance_med AS payer_balance_med,
              rw.owner_name AS receiver_name,
              rw.chain_address AS receiver_chain_address,
              rw.cached_balance_med AS receiver_balance_med
       FROM payment_sessions ps
       JOIN invoices i ON i.id = ps.invoice_id
       JOIN wallets pw ON pw.id = ps.payer_wallet_id
       JOIN wallets rw ON rw.id = ps.receiver_wallet_id
       ORDER BY ps.id DESC`
    )
    .all();

  if (!isChainConfigured()) {
    return sessions;
  }

  for (const session of sessions) {
    const payerBalance = await readMedBalance(session.payer_chain_address);
    const receiverBalance = await readMedBalance(session.receiver_chain_address);

    syncWalletBalanceInDb(db, session.payer_wallet_id, payerBalance);
    syncWalletBalanceInDb(db, session.receiver_wallet_id, receiverBalance);

    session.payer_balance_med = payerBalance;
    session.receiver_balance_med = receiverBalance;
  }

  return sessions;
}

export function listChainTransactions() {
  const db = getDb();
  return db.prepare(`SELECT * FROM chain_transactions ORDER BY id DESC`).all();
}

export function createWallet({ role, ownerName, ownerType, ownerId = null }) {
  const db = getDb();
  const maxIndexRow = db.prepare(`SELECT MAX(derivation_index) AS maxIndex FROM wallets`).get();
  const derivationIndex = Number(maxIndexRow.maxIndex || 9) + 1;
  const walletCode = `${role.toUpperCase()}-${String(derivationIndex).padStart(4, "0")}`;
  const pathSegment = `m/44'/60'/0'/0/${derivationIndex}`;
  const wallet = ethers.HDNodeWallet.fromPhrase(HARDHAT_MNEMONIC, undefined, pathSegment);

  const walletId = db
    .prepare(
      `INSERT INTO wallets (
        wallet_code, role, owner_name, owner_type, owner_id, chain_address, derivation_index
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(walletCode, role, ownerName, ownerType, ownerId, wallet.address, derivationIndex).lastInsertRowid;

  return db.prepare(`SELECT * FROM wallets WHERE id = ?`).get(walletId);
}

export async function faucetWallet(walletId, amountMed) {
  const db = getDb();
  const wallet = db.prepare(`SELECT * FROM wallets WHERE id = ?`).get(walletId);
  if (!wallet) {
    throw new Error("Wallet not found");
  }

  const tx = await faucetMed({ address: wallet.chain_address, amount: amountMed });
  db.prepare(
    `INSERT INTO wallet_transactions (wallet_id, direction, transaction_type, amount_med, reference_code, notes)
     VALUES (?, 'credit', 'faucet', ?, ?, ?)`
  ).run(wallet.id, amountMed, tx.txHash, "Demo MED faucet funding");
  const freshBalance = await readMedBalance(wallet.chain_address);
  syncWalletBalanceInDb(db, wallet.id, freshBalance);

  return {
    ...tx,
    balanceMed: freshBalance,
  };
}

export function createDraftInvoice(encounterId) {
  const db = getDb();
  const encounter = db.prepare(`SELECT * FROM encounters WHERE id = ?`).get(encounterId);
  if (!encounter) {
    throw new Error("Encounter not found");
  }

  const existing = db.prepare(`SELECT * FROM invoices WHERE encounter_id = ?`).get(encounterId);
  if (existing) {
    return existing;
  }

  const payerWallet = db
    .prepare(`SELECT * FROM wallets WHERE owner_type = 'patient' AND owner_id = ?`)
    .get(encounter.patient_id);
  const receiverWallet = db.prepare(`SELECT * FROM wallets WHERE role = 'hospital' LIMIT 1`).get();
  if (!payerWallet || !receiverWallet) {
    throw new Error("Required wallets are missing");
  }

  const items = db
    .prepare(
      `SELECT esi.service_item_id, esi.quantity, si.negotiated_rate
       FROM encounter_service_items esi
       JOIN service_items si ON si.id = esi.service_item_id
       WHERE esi.encounter_id = ?`
    )
    .all(encounterId);
  if (!items.length) {
    throw new Error("Encounter has no billable items");
  }

  const totalUsd = items.reduce((sum, item) => sum + Number(item.negotiated_rate) * Number(item.quantity), 0);
  const totalMed = roundTo(totalUsd / MED_USD_RATE, 4);
  const invoiceCode = generateCode("INV", encounterId);
  const invoiceId = db
    .prepare(
      `INSERT INTO invoices (
        invoice_code, encounter_id, patient_id, provider_id, payer_wallet_id, receiver_wallet_id, total_usd, total_med
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      invoiceCode,
      encounterId,
      encounter.patient_id,
      encounter.provider_id,
      payerWallet.id,
      receiverWallet.id,
      totalUsd,
      totalMed
    ).lastInsertRowid;

  const insertInvoiceItem = db.prepare(
    `INSERT INTO invoice_items (invoice_id, service_item_id, quantity, unit_price_usd, total_price_usd)
     VALUES (?, ?, ?, ?, ?)`
  );

  for (const item of items) {
    insertInvoiceItem.run(
      invoiceId,
      item.service_item_id,
      item.quantity,
      item.negotiated_rate,
      roundTo(Number(item.negotiated_rate) * Number(item.quantity))
    );
  }

  return db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId);
}

export async function finalizeInvoice(invoiceId) {
  const db = getDb();
  const invoice = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId);
  if (!invoice) {
    throw new Error("Invoice not found");
  }
  if (invoice.status !== "draft") {
    throw new Error("Invoice can only be finalized from draft");
  }
  if (!isChainConfigured()) {
    throw new Error("Blockchain is not ready. Start Hardhat and deploy contracts first.");
  }

  const items = db.prepare(`SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id`).all(invoiceId);
  const payerWallet = db.prepare(`SELECT * FROM wallets WHERE id = ?`).get(invoice.payer_wallet_id);
  const receiverWallet = db.prepare(`SELECT * FROM wallets WHERE id = ?`).get(invoice.receiver_wallet_id);
  const finalizedAt = new Date().toISOString();
  db.prepare(`UPDATE invoices SET finalized_at = ? WHERE id = ?`).run(finalizedAt, invoiceId);

  const refreshed = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId);
  const invoiceHash = computeInvoiceHash(
    { ...refreshed, finalized_at: finalizedAt },
    items
  );
  const chainResult = await registerInvoiceOnChain({
    invoiceCode: refreshed.invoice_code,
    invoiceHash,
    payerAddress: payerWallet.chain_address,
    receiverAddress: receiverWallet.chain_address,
    amountMed: refreshed.total_med,
  });

  db.prepare(
    `UPDATE invoices
     SET status = 'finalized', invoice_hash = ?, finalized_at = ?, chain_tx_hash = ?
     WHERE id = ?`
  ).run(invoiceHash, finalizedAt, chainResult.txHash, invoiceId);
  db.prepare(
    `INSERT INTO chain_transactions (invoice_id, tx_hash, tx_type, status, block_number, payload_json)
     VALUES (?, ?, 'register_invoice', 'confirmed', ?, ?)`
  ).run(
    invoiceId,
    chainResult.txHash,
    chainResult.blockNumber,
    JSON.stringify({ invoiceHash, amountMed: refreshed.total_med })
  );

  return db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId);
}

export function createPaymentSession(invoiceId) {
  const db = getDb();
  const invoice = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(invoiceId);
  if (!invoice) {
    throw new Error("Invoice not found");
  }
  if (invoice.status !== "finalized") {
    throw new Error("Invoice must be finalized before checkout");
  }

  const existing = db
    .prepare(`SELECT * FROM payment_sessions WHERE invoice_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1`)
    .get(invoiceId);
  if (existing) {
    return existing;
  }

  const sessionCode = generateCode("PAY", invoiceId);
  const expiresAt = addHours(2);
  const sessionId = db
    .prepare(
      `INSERT INTO payment_sessions (
        session_code, invoice_id, payer_wallet_id, receiver_wallet_id, amount_med, status, expires_at
      ) VALUES (?, ?, ?, ?, ?, 'pending', ?)`
    )
    .run(
      sessionCode,
      invoiceId,
      invoice.payer_wallet_id,
      invoice.receiver_wallet_id,
      invoice.total_med,
      expiresAt
    ).lastInsertRowid;

  return db.prepare(`SELECT * FROM payment_sessions WHERE id = ?`).get(sessionId);
}

export async function confirmPaymentSession(sessionId) {
  const db = getDb();
  const session = db.prepare(`SELECT * FROM payment_sessions WHERE id = ?`).get(sessionId);
  if (!session) {
    throw new Error("Payment session not found");
  }
  if (session.status !== "pending") {
    throw new Error("Payment session is no longer payable");
  }
  if (!isChainConfigured()) {
    throw new Error("Blockchain is not ready. Start Hardhat and deploy contracts first.");
  }

  const invoice = db.prepare(`SELECT * FROM invoices WHERE id = ?`).get(session.invoice_id);
  const payerWallet = db.prepare(`SELECT * FROM wallets WHERE id = ?`).get(session.payer_wallet_id);
  const receiverWallet = db.prepare(`SELECT * FROM wallets WHERE id = ?`).get(session.receiver_wallet_id);
  const payerBalance = await readMedBalance(payerWallet.chain_address);
  syncWalletBalanceInDb(db, payerWallet.id, payerBalance);

  if (payerBalance < Number(session.amount_med)) {
    throw new Error(
      `Insufficient MED balance. Wallet ${payerWallet.wallet_code} has ${payerBalance} MED, requires ${session.amount_med} MED.`
    );
  }

  const result = await payInvoiceOnChain({
    invoiceCode: invoice.invoice_code,
    payerDerivationIndex: payerWallet.derivation_index,
    amountMed: session.amount_med,
  });

  db.prepare(
    `UPDATE payment_sessions SET status = 'confirmed' WHERE id = ?`
  ).run(sessionId);
  db.prepare(
    `UPDATE invoices SET status = 'paid', paid_at = ?, chain_tx_hash = ? WHERE id = ?`
  ).run(new Date().toISOString(), result.txHash, invoice.id);
  db.prepare(
    `INSERT INTO wallet_transactions (wallet_id, direction, transaction_type, amount_med, reference_code, notes)
     VALUES (?, 'debit', 'invoice_payment', ?, ?, ?)`
  ).run(payerWallet.id, session.amount_med, result.txHash, `Payment for ${invoice.invoice_code}`);
  db.prepare(
    `INSERT INTO wallet_transactions (wallet_id, direction, transaction_type, amount_med, reference_code, notes)
     VALUES (?, 'credit', 'invoice_settlement', ?, ?, ?)`
  ).run(receiverWallet.id, session.amount_med, result.txHash, `Settlement for ${invoice.invoice_code}`);
  db.prepare(
    `INSERT INTO chain_transactions (invoice_id, payment_session_id, tx_hash, tx_type, status, block_number, payload_json)
     VALUES (?, ?, ?, 'pay_invoice', 'confirmed', ?, ?)`
  ).run(
    invoice.id,
    session.id,
    result.txHash,
    result.blockNumber,
    JSON.stringify({ approvalHash: result.approvalHash, amountMed: session.amount_med })
  );

  const nextPayerBalance = await readMedBalance(payerWallet.chain_address);
  const receiverBalance = await readMedBalance(receiverWallet.chain_address);
  syncWalletBalanceInDb(db, payerWallet.id, nextPayerBalance);
  syncWalletBalanceInDb(db, receiverWallet.id, receiverBalance);

  return {
    txHash: result.txHash,
    approvalHash: result.approvalHash,
  };
}

export async function syncContractEvents() {
  const db = getDb();
  if (!isChainConfigured()) {
    return { latestBlock: 0, syncedEvents: [] };
  }

  const state = db.prepare(`SELECT last_synced_block FROM chain_sync_state WHERE id = 1`).get();
  const { latestBlock, events } = await syncChainEvents(state.last_synced_block);
  const insertEvent = db.prepare(
    `INSERT INTO smart_contract_events (event_name, tx_hash, block_number, invoice_code, payload_json)
     VALUES (?, ?, ?, ?, ?)`
  );

  const insertMany = db.transaction(() => {
    for (const event of events) {
      const exists = db.prepare(`SELECT 1 FROM smart_contract_events WHERE tx_hash = ? AND event_name = ?`).get(
        event.txHash,
        event.eventName
      );
      if (!exists) {
        insertEvent.run(
          event.eventName,
          event.txHash,
          event.blockNumber,
          event.invoiceCode,
          JSON.stringify(event.payload)
        );
      }
    }

    db.prepare(
      `UPDATE chain_sync_state SET last_synced_block = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1`
    ).run(latestBlock);
  });

  insertMany();
  return { latestBlock, syncedEvents: events };
}
