import { readdir, readFile } from "node:fs/promises";
import { db } from "../lib/db";

const sql = db();
const files = (await readdir("db"))
  .filter((file) => /^\d{3}_.+\.sql$/.test(file))
  .sort();

try {
  if (process.env.DATABASE_URL) {
    for (const file of files) {
      await sql.unsafe(await readFile(`db/${file}`, "utf8"));
      console.log(`Đã áp dụng ${file}.`);
    }
  } else {
    await sql`SELECT 1`;
    console.log("Đã kiểm tra schema PGlite cục bộ.");
  }
} finally {
  await sql.end();
}
