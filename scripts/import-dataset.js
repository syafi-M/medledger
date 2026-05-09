import { initDatabase } from "../server/lib/db.js";
import { importPublicDataset } from "../server/lib/importer.js";

initDatabase();
const result = await importPublicDataset();
console.log("Public dataset imported:", result);
