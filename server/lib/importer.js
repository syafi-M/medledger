import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { ethers } from "ethers";
import {
  CMS_WIDE_DATASET_FILE,
  CMS_WIDE_DATASET_URL,
  HARDHAT_MNEMONIC,
  MED_USD_RATE,
} from "./constants.js";
import { getDb } from "./db.js";

const demoPatients = [
  { fullName: "Nadia Prameswari", insurancePlan: "Platform Health Insurance PPO", riskTier: "medium", birthYear: 1988 },
  { fullName: "Raka Mahendra", insurancePlan: "Region Health Insurance HMO", riskTier: "high", birthYear: 1979 },
  { fullName: "Sinta Larasati", insurancePlan: "Platform Health Insurance PPO", riskTier: "low", birthYear: 1995 },
  { fullName: "Dion Pratama", insurancePlan: "Region Health Insurance HMO", riskTier: "medium", birthYear: 1984 },
];

function isoDate(offsetDays = 0) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function generateCode(prefix, value) {
  return `${prefix}-${String(value).padStart(4, "0")}`;
}

function roundTo(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

async function ensureDatasetFile() {
  if (fs.existsSync(CMS_WIDE_DATASET_FILE)) {
    return CMS_WIDE_DATASET_FILE;
  }

  fs.mkdirSync(path.dirname(CMS_WIDE_DATASET_FILE), { recursive: true });

  const response = await fetch(CMS_WIDE_DATASET_URL);
  if (!response.ok) {
    throw new Error(`Failed to download public dataset: ${response.status}`);
  }

  const content = await response.text();
  fs.writeFileSync(CMS_WIDE_DATASET_FILE, content, "utf8");
  return CMS_WIDE_DATASET_FILE;
}

function parseDatasetRows(filePath) {
  const content = fs.readFileSync(filePath, "utf8");
  const rows = parse(content, {
    bom: true,
    relax_column_count: true,
    skip_empty_lines: true,
  });

  const metadataHeaders = rows[0];
  const metadataValues = rows[1];
  const serviceHeaders = rows[2];
  const serviceRows = rows.slice(3).map((row, index) => {
    const record = {};
    for (let i = 0; i < serviceHeaders.length; i += 1) {
      record[serviceHeaders[i]] = row[i] ?? "";
    }
    return { rowNumber: index + 4, record };
  });

  const metadata = {};
  for (let i = 0; i < metadataHeaders.length; i += 1) {
    const key = metadataHeaders[i];
    if (key) {
      metadata[key] = metadataValues[i] ?? "";
    }
  }

  return { metadata, serviceRows };
}

function selectNegotiatedRate(record) {
  const negotiatedKeys = Object.keys(record).filter((key) => key.includes("negotiated_dollar"));
  for (const key of negotiatedKeys) {
    const value = Number.parseFloat(record[key] || "0");
    if (Number.isFinite(value) && value > 0) {
      const parts = key.split("|");
      return {
        negotiatedRate: value,
        payerName: parts[1] || "Unknown Payer",
        payerPlan: parts[2] || "Unknown Plan",
      };
    }
  }

  return {
    negotiatedRate: Number.parseFloat(record["standard_charge|min"] || "0"),
    payerName: "Default Payer",
    payerPlan: "Default Plan",
  };
}

function resetOperationalData(db) {
  db.exec(`
    DELETE FROM smart_contract_events;
    DELETE FROM chain_transactions;
    DELETE FROM payment_sessions;
    DELETE FROM invoice_items;
    DELETE FROM invoices;
    DELETE FROM encounters;
    DELETE FROM service_items;
    DELETE FROM providers;
    DELETE FROM patients;
    DELETE FROM medical_source_records;
    DELETE FROM dataset_imports;
    DELETE FROM wallet_transactions;
    DELETE FROM wallets;
    UPDATE chain_sync_state SET last_synced_block = 0, updated_at = CURRENT_TIMESTAMP WHERE id = 1;
  `);
}

function createWallet(db, { role, ownerName, ownerType, ownerId, derivationIndex }) {
  const walletCode = `${role.toUpperCase()}-${String(derivationIndex).padStart(4, "0")}`;
  const pathSegment = `m/44'/60'/0'/0/${derivationIndex}`;
  const wallet = ethers.HDNodeWallet.fromPhrase(HARDHAT_MNEMONIC, undefined, pathSegment);
  return db
    .prepare(
      `INSERT INTO wallets (
        wallet_code, role, owner_name, owner_type, owner_id, chain_address, derivation_index
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(walletCode, role, ownerName, ownerType, ownerId ?? null, wallet.address, derivationIndex).lastInsertRowid;
}

function buildInvoiceFromEncounter(db, encounterId, patientId, providerId, payerWalletId, receiverWalletId) {
  const encounterItems = db
    .prepare(
      `SELECT esi.service_item_id, esi.quantity, si.negotiated_rate
       FROM encounter_service_items esi
       JOIN service_items si ON si.id = esi.service_item_id
       WHERE esi.encounter_id = ?
       ORDER BY esi.id`
    )
    .all(encounterId);

  const totalUsd = encounterItems.reduce(
    (sum, item) => sum + Number(item.negotiated_rate || 0) * Number(item.quantity || 1),
    0
  );
  const totalMed = roundTo(totalUsd / MED_USD_RATE, 4);
  const invoiceCode = generateCode("INV", Number(encounterId));

  const invoiceId = db
    .prepare(
      `INSERT INTO invoices (
        invoice_code, encounter_id, patient_id, provider_id, payer_wallet_id, receiver_wallet_id, total_usd, total_med
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(invoiceCode, encounterId, patientId, providerId, payerWalletId, receiverWalletId, totalUsd, totalMed).lastInsertRowid;

  const insertItem = db.prepare(
    `INSERT INTO invoice_items (invoice_id, service_item_id, quantity, unit_price_usd, total_price_usd)
     VALUES (?, ?, ?, ?, ?)`
  );

  for (const item of encounterItems) {
    const unitPrice = Number(item.negotiated_rate || 0);
    const quantity = Number(item.quantity || 1);
    insertItem.run(invoiceId, item.service_item_id, quantity, unitPrice, roundTo(unitPrice * quantity));
  }

  return Number(invoiceId);
}

export async function importPublicDataset() {
  const db = getDb();

  const filePath = await ensureDatasetFile();
  const { metadata, serviceRows } = parseDatasetRows(filePath);

  const transaction = db.transaction(() => {
    resetOperationalData(db);

    const importId = db
      .prepare(
        `INSERT INTO dataset_imports (source_name, source_url, source_file, status)
         VALUES (?, ?, ?, ?)`
      )
      .run("CMS Hospital Price Transparency Example", CMS_WIDE_DATASET_URL, filePath, "importing").lastInsertRowid;

    const providerId = db
      .prepare(
        `INSERT INTO providers (name, location_name, address, license_number, npi, source_import_id)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        metadata.hospital_name || "West Mercy Hospital",
        metadata.location_name || "West Mercy Surgical Center",
        metadata.hospital_address || "Unknown Address",
        metadata["license_number|CA"] || "N/A",
        metadata.type_2_npi || "N/A",
        importId
      ).lastInsertRowid;

    const insertSourceRecord = db.prepare(
      `INSERT INTO medical_source_records (import_id, source_row_number, payload_json, normalized)
       VALUES (?, ?, ?, ?)`
    );
    const insertService = db.prepare(
      `INSERT INTO service_items (
        description, code_primary, code_primary_type, code_secondary, code_secondary_type,
        setting, charge_gross, charge_cash, negotiated_rate, charge_min, charge_max,
        methodology, payer_name, payer_plan, source_import_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const serviceItemIds = [];
    for (const { rowNumber, record } of serviceRows.slice(0, 10)) {
      insertSourceRecord.run(importId, rowNumber, JSON.stringify(record), 1);
      const { negotiatedRate, payerName, payerPlan } = selectNegotiatedRate(record);
      const serviceItemId = insertService.run(
        record.description || "Unnamed Service",
        record["code|1"] || "",
        record["code|1|type"] || "",
        record["code|2"] || "",
        record["code|2|type"] || "",
        record.setting || "outpatient",
        Number.parseFloat(record["standard_charge|gross"] || "0") || 0,
        Number.parseFloat(record["standard_charge|discounted_cash"] || "0") || 0,
        negotiatedRate || 0,
        Number.parseFloat(record["standard_charge|min"] || "0") || negotiatedRate || 0,
        Number.parseFloat(record["standard_charge|max"] || "0") || negotiatedRate || 0,
        record[`standard_charge|${payerName}|${payerPlan}|methodology`] || "",
        payerName,
        payerPlan,
        importId
      ).lastInsertRowid;
      serviceItemIds.push(Number(serviceItemId));
    }

    const patientInsert = db.prepare(
      `INSERT INTO patients (patient_code, full_name, insurance_plan, risk_tier, birth_year)
       VALUES (?, ?, ?, ?, ?)`
    );
    const encounterInsert = db.prepare(
      `INSERT INTO encounters (
        encounter_code, patient_id, provider_id, encounter_type, admitted_on, discharge_on, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const encounterItemInsert = db.prepare(
      `INSERT INTO encounter_service_items (encounter_id, service_item_id, quantity) VALUES (?, ?, ?)`
    );

    const adminWalletId = createWallet(db, {
      role: "admin",
      ownerName: "MEDLedger Treasury",
      ownerType: "system",
      derivationIndex: 0,
    });
    const hospitalWalletId = createWallet(db, {
      role: "hospital",
      ownerName: metadata.hospital_name || "West Mercy Hospital",
      ownerType: "provider",
      ownerId: Number(providerId),
      derivationIndex: 1,
    });

    demoPatients.forEach((patient, index) => {
      const patientId = patientInsert.run(
        generateCode("PAT", index + 1),
        patient.fullName,
        patient.insurancePlan,
        patient.riskTier,
        patient.birthYear
      ).lastInsertRowid;

      const patientWalletId = createWallet(db, {
        role: "patient",
        ownerName: patient.fullName,
        ownerType: "patient",
        ownerId: Number(patientId),
        derivationIndex: 10 + index,
      });

      const encounterId = encounterInsert.run(
        generateCode("ENC", index + 1),
        patientId,
        providerId,
        index % 2 === 0 ? "outpatient" : "inpatient",
        isoDate(-6 + index),
        isoDate(-5 + index),
        "closed",
        `Imported from public CMS price transparency data and normalized for billing demo.`
      ).lastInsertRowid;

      const bundle = serviceItemIds.slice(index * 2, index * 2 + 2);
      bundle.forEach((serviceItemId, serviceIndex) => {
        encounterItemInsert.run(encounterId, serviceItemId, serviceIndex === 0 ? 1 : 2);
      });

      buildInvoiceFromEncounter(
        db,
        Number(encounterId),
        Number(patientId),
        Number(providerId),
        Number(patientWalletId),
        Number(hospitalWalletId)
      );
    });

    db.prepare(
      `UPDATE dataset_imports
       SET status = ?, imported_rows = ?, normalized_rows = ?, notes = ?
       WHERE id = ?`
    ).run(
      "completed",
      serviceRows.length,
      serviceItemIds.length,
      `Imported ${serviceItemIds.length} billable service items from CMS public hospital price transparency example.`,
      importId
    );

    return {
      importId: Number(importId),
      providerId: Number(providerId),
      adminWalletId: Number(adminWalletId),
      hospitalWalletId: Number(hospitalWalletId),
      importedRows: serviceRows.length,
      normalizedRows: serviceItemIds.length,
    };
  });

  return transaction();
}
