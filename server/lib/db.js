import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { DATABASE_PATH } from "./constants.js";

let db;

const schemaStatements = [
  `CREATE TABLE IF NOT EXISTS dataset_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_name TEXT NOT NULL,
    source_url TEXT NOT NULL,
    source_file TEXT NOT NULL,
    status TEXT NOT NULL,
    imported_rows INTEGER DEFAULT 0,
    normalized_rows INTEGER DEFAULT 0,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS medical_source_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    import_id INTEGER NOT NULL,
    source_row_number INTEGER NOT NULL,
    payload_json TEXT NOT NULL,
    normalized INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS providers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    location_name TEXT,
    address TEXT,
    license_number TEXT,
    npi TEXT,
    source_import_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_code TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    insurance_plan TEXT,
    risk_tier TEXT,
    birth_year INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS service_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    description TEXT NOT NULL,
    code_primary TEXT,
    code_primary_type TEXT,
    code_secondary TEXT,
    code_secondary_type TEXT,
    setting TEXT,
    charge_gross REAL DEFAULT 0,
    charge_cash REAL DEFAULT 0,
    negotiated_rate REAL DEFAULT 0,
    charge_min REAL DEFAULT 0,
    charge_max REAL DEFAULT 0,
    methodology TEXT,
    payer_name TEXT,
    payer_plan TEXT,
    source_import_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS encounters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    encounter_code TEXT NOT NULL UNIQUE,
    patient_id INTEGER NOT NULL,
    provider_id INTEGER NOT NULL,
    encounter_type TEXT NOT NULL,
    admitted_on TEXT NOT NULL,
    discharge_on TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    notes TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS encounter_service_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    encounter_id INTEGER NOT NULL,
    service_item_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_code TEXT NOT NULL UNIQUE,
    encounter_id INTEGER NOT NULL,
    patient_id INTEGER NOT NULL,
    provider_id INTEGER NOT NULL,
    payer_wallet_id INTEGER,
    receiver_wallet_id INTEGER,
    status TEXT NOT NULL DEFAULT 'draft',
    total_usd REAL NOT NULL DEFAULT 0,
    total_med REAL NOT NULL DEFAULT 0,
    invoice_hash TEXT,
    finalized_at TEXT,
    paid_at TEXT,
    chain_tx_hash TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS invoice_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL,
    service_item_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1,
    unit_price_usd REAL NOT NULL DEFAULT 0,
    total_price_usd REAL NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS wallets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    wallet_code TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    owner_type TEXT NOT NULL,
    owner_id INTEGER,
    chain_address TEXT NOT NULL UNIQUE,
    derivation_index INTEGER NOT NULL UNIQUE,
    cached_balance_med REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS wallet_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    wallet_id INTEGER NOT NULL,
    direction TEXT NOT NULL,
    transaction_type TEXT NOT NULL,
    amount_med REAL NOT NULL DEFAULT 0,
    reference_code TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS payment_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_code TEXT NOT NULL UNIQUE,
    invoice_id INTEGER NOT NULL,
    payer_wallet_id INTEGER NOT NULL,
    receiver_wallet_id INTEGER NOT NULL,
    amount_med REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS chain_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER,
    payment_session_id INTEGER,
    tx_hash TEXT NOT NULL,
    tx_type TEXT NOT NULL,
    status TEXT NOT NULL,
    block_number INTEGER,
    payload_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS smart_contract_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_name TEXT NOT NULL,
    tx_hash TEXT NOT NULL,
    block_number INTEGER NOT NULL,
    invoice_code TEXT,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS chain_sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    last_synced_block INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
];

export function getDb() {
  if (!db) {
    fs.mkdirSync(path.dirname(DATABASE_PATH), { recursive: true });
    db = new Database(DATABASE_PATH);
    db.pragma("journal_mode = WAL");
  }
  return db;
}

export function initDatabase() {
  const instance = getDb();
  for (const statement of schemaStatements) {
    instance.exec(statement);
  }

  instance.prepare(
    `INSERT INTO chain_sync_state (id, last_synced_block)
     VALUES (1, 0)
     ON CONFLICT(id) DO NOTHING`
  ).run();

  return instance;
}
