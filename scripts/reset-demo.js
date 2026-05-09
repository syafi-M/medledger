import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const dbBase = path.join(rootDir, "database", "medledger.sqlite");
const dbFiles = [dbBase, `${dbBase}-shm`, `${dbBase}-wal`];
const contractMetadata = path.join(rootDir, "data", "contracts", "localhost.json");
const dbOnly = process.argv.includes("--db-only");

function removeIfExists(filePath) {
  if (fs.existsSync(filePath)) {
    fs.rmSync(filePath, { force: true });
    console.log(`Removed ${path.relative(rootDir, filePath)}`);
  }
}

for (const filePath of dbFiles) {
  removeIfExists(filePath);
}

if (!dbOnly) {
  removeIfExists(contractMetadata);
}

console.log("");
console.log(dbOnly ? "Database reset complete." : "Full local demo reset complete.");
console.log("Next steps:");
console.log("1. npm run db:init");
console.log("2. npm run data:import");
if (!dbOnly) {
  console.log("3. Restart hardhat node if it is running");
  console.log("4. npm run chain:deploy");
}
