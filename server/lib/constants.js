import path from "node:path";

export const ROOT_DIR = process.cwd();
export const DATABASE_PATH = path.join(ROOT_DIR, "database", "medledger.sqlite");
export const CONTRACT_OUTPUT_PATH = path.join(ROOT_DIR, "data", "contracts", "localhost.json");
export const CMS_WIDE_DATASET_URL =
  "https://raw.githubusercontent.com/CMSgov/hospital-price-transparency/master/examples/CSV/Wide%20Format%20Examples/V3.0.0_Wide_CSV_Format_Example.csv";
export const CMS_WIDE_DATASET_FILE = path.join(ROOT_DIR, "data", "raw", "cms_hpt_wide_example.csv");
export const HARDHAT_RPC_URL = process.env.HARDHAT_RPC_URL || "http://127.0.0.1:8545";
export const HARDHAT_MNEMONIC =
  process.env.HARDHAT_MNEMONIC || "test test test test test test test test test test test junk";
export const MED_USD_RATE = Number(process.env.MED_USD_RATE || 10);
