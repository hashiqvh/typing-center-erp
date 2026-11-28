import "dotenv/config";
import { Client } from "pg";
import { readFile } from "node:fs/promises";
async function main() {
  const c = new Client({ connectionString: process.env.DIRECT_DATABASE_URL });
  await c.connect();
  try {
    await c.query(await readFile("scripts/grants.sql", "utf8"));
    console.log("Runtime privileges applied.");
  } finally {
    await c.end();
  }
}
main();
