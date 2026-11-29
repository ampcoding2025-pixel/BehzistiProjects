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

const trId = Number(process.argv[2] || 10841);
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
  requestTimeout: 180000,
});

const h = await pool.request().input("id", sql.Int, trId).query(`
  SELECT Id, Ky, Year, AcceptanceDateTime, AcceptorUserId, Description, FileName
  FROM dbo.PayedTransaction WITH (NOLOCK) WHERE Id = @id
`);
console.log("header", h.recordset[0]);

for (const table of [
  "dbo.PayedContinusPayment",
  "dbo.PayedContinusPayment_Draft",
]) {
  const t0 = Date.now();
  const rs = await pool
    .request()
    .input("id", sql.Int, trId)
    .query(
      `SELECT COUNT_BIG(*) AS cnt FROM ${table} WITH (NOLOCK) WHERE TransactionId = @id`,
    );
  console.log(table, Number(rs.recordset[0].cnt), `${Date.now() - t0}ms`);
}

const idx = await pool.request().query(`
  SELECT i.name, i.type_desc, i.is_unique,
         STUFF((
           SELECT N', ' + c.name
           FROM sys.index_columns ic
           JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
           WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 0
           ORDER BY ic.key_ordinal
           FOR XML PATH('')
         ), 1, 2, N'') AS key_cols
  FROM sys.indexes i
  WHERE i.object_id = OBJECT_ID(N'dbo.PayedContinusPayment') AND i.index_id > 0
  ORDER BY i.index_id
`);
console.log("\nindexes:");
console.table(idx.recordset);

const sess = await pool.request().query(`
  SELECT TOP 15 s.session_id, r.status, r.command, r.wait_type,
         CAST(r.wait_time/1000.0 AS decimal(12,1)) AS wait_s,
         CAST(r.total_elapsed_time/1000.0 AS decimal(12,1)) AS elapsed_s,
         r.blocking_session_id,
         LEFT(REPLACE(REPLACE(ISNULL(t.text,N''), CHAR(13), N' '), CHAR(10), N' '), 180) AS text
  FROM sys.dm_exec_requests r
  JOIN sys.dm_exec_sessions s ON s.session_id = r.session_id
  OUTER APPLY sys.dm_exec_sql_text(r.sql_handle) t
  WHERE s.is_user_process = 1 AND r.session_id <> @@SPID
  ORDER BY r.total_elapsed_time DESC
`);
console.log("\nactive requests:", sess.recordset.length);
for (const row of sess.recordset) console.log(JSON.stringify(row));

await pool.close();
