import postgres from "postgres";
import { PGlite } from "@electric-sql/pglite";
import { readFile, readdir, mkdir } from "node:fs/promises";

type Query = ((
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<any[]>) & {
  begin: <T>(fn: (tx: Query) => Promise<T>) => Promise<T>;
  unsafe: (text: string) => Promise<unknown>;
  end: () => Promise<void>;
  json: (value: unknown) => string;
};

let client: ReturnType<typeof postgres> | undefined;
let local: PGlite | undefined;
let localClient: Query | undefined;
let localReady: Promise<unknown> | undefined;

function localDb(): Query {
  if (localClient) return localClient;
  const dataDir = process.env.COMTRUA_DATA_DIR || ".data";
  const databasePath = `${dataDir.replace(/[\\/]$/, "")}/comtrua-365`;
  localReady = mkdir(dataDir, { recursive: true })
    .then(() => {
      local = new PGlite(databasePath);
      return readdir("db").then((files) =>
        files
          .filter((file) => /^\d{3}_.+\.sql$/.test(file))
          .sort()
          .map((file) => `db/${file}`),
      );
    })
    .then(async (files) => {
      for (const file of files) {
        const sql = await readFile(file, "utf8");
        await local!.exec(
          file.endsWith("001_init.sql")
            ? sql.replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", "")
            : sql,
        );
      }
    });
  const run = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const params: any[] = [];
    let text = "";
    strings.forEach((part, index) => {
      text += part;
      if (index < values.length) {
        params.push(values[index]);
        text += `$${params.length}`;
      }
    });
    return localReady!
      .then(() => local!.query(text, params))
      .then((result: any) => result.rows || []);
  };
  const tx = run as Query;
  tx.begin = async (fn) => {
    await run`BEGIN`;
    try {
      const value = await fn(tx);
      await run`COMMIT`;
      return value;
    } catch (error) {
      await run`ROLLBACK`;
      throw error;
    }
  };
  tx.unsafe = async (text) => local!.exec(text);
  tx.end = async () => {
    await local!.close();
  };
  tx.json = (value) => JSON.stringify(value);
  localClient = tx;
  return tx;
}

export function db(): Query {
  if (!process.env.DATABASE_URL) return localDb();
  if (!client)
    client = postgres(process.env.DATABASE_URL, { max: 5, prepare: false });
  const sql = client as any as Query;
  sql.json = (value: unknown) => (client as any).json(value) as any;
  return sql;
}
