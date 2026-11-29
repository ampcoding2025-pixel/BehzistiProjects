import sql from "mssql";
import { loadEnvLocal } from "./_load-env-local.mjs";

const env = loadEnvLocal(import.meta.url);
function sqlPassword() {
  const b64 = (env.PAYDISK_SQL_PASSWORD_B64 || "").trim();
  if (b64) {
    try {
      return Buffer.from(b64, "base64").toString("utf8");
    } catch {
      /* */
    }
  }
  return (env.PAYDISK_SQL_PASSWORD || "").trim();
}

const pool = await sql.connect({
  server: env.PAYDISK_SQL_HOST || "10.1.0.155",
  port: Number(env.PAYDISK_SQL_PORT || 1433),
  database: env.PAYDISK_SQL_PROD_DATABASE || "DB_Mostamary",
  user: env.PAYDISK_SQL_USER,
  password: sqlPassword(),
  options: {
    encrypt: env.PAYDISK_SQL_PROD_ENCRYPT === "true",
    trustServerCertificate: env.PAYDISK_SQL_TRUST_CERT !== "false",
  },
  requestTimeout: 60000,
});

const idx = await pool.request().query(`
  SELECT OBJECT_NAME(i.object_id) AS tbl, i.name, i.type_desc,
         STUFF((
           SELECT N', ' + c.name FROM sys.index_columns ic
           JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
           WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 0
           ORDER BY ic.key_ordinal FOR XML PATH('')
         ),1,2,N'') AS key_cols
  FROM sys.indexes i
  WHERE i.object_id IN (
      OBJECT_ID(N'dbo.PayedContinusPayment_Draft'),
      OBJECT_ID(N'dbo.PayedContinusPayment')
    )
    AND i.index_id > 0
  ORDER BY tbl, i.index_id
`);
console.table(idx.recordset);

const def = await pool.request().query(`
  SELECT OBJECT_DEFINITION(OBJECT_ID(N'dbo.PromoteMostamariDraft')) AS def
`);
const text = String(def.recordset[0]?.def || "");
console.log("\nPromoteMostamariDraft length:", text.length);
console.log(text.slice(0, 800));
console.log("...");
console.log("has TABLOCK:", /TABLOCK/i.test(text));
console.log("has SyncIt:", /SyncIt/i.test(text));
console.log("keeps draft (no delete draft):", !/DELETE FROM dbo\.PayedContinusPayment_Draft/i.test(text));

await pool.close();
