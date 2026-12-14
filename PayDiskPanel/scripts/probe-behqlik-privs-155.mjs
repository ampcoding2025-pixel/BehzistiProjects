/**
 * Report who we are on 155 and whether CREATE PROCEDURE is allowed.
 * Does not print passwords.
 */
import { createRequire } from "module";
import { loadEnvLocal } from "./_load-env-local.mjs";

const require = createRequire(process.cwd() + "/package.json");
const env = loadEnvLocal(import.meta.url);
const sql = require("mssql/msnodesqlv8");

const host = env.PAYDISK_SQL_HOST || "10.1.0.155";
const db = env.PAYDISK_SQL_PROD_DATABASE || env.PAYDISK_SQL_DATABASE || "DB_Mostamary";
const user = env.PAYDISK_SQL_WRITE_USER || env.PAYDISK_SQL_USER || "";
const pass =
  env.PAYDISK_SQL_WRITE_PASSWORD ||
  env.PAYDISK_SQL_PASSWORD ||
  (env.PAYDISK_SQL_WRITE_PASSWORD_B64
    ? Buffer.from(env.PAYDISK_SQL_WRITE_PASSWORD_B64, "base64").toString("utf8")
    : env.PAYDISK_SQL_PASSWORD_B64
      ? Buffer.from(env.PAYDISK_SQL_PASSWORD_B64, "base64").toString("utf8")
      : "");

if (!user || !pass) {
  console.error("Missing PAYDISK_SQL_WRITE_USER/PASSWORD");
  process.exit(1);
}

const cs = `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Uid=${user};Pwd=${pass};Encrypt=yes;TrustServerCertificate=yes;`;
const pool = await new sql.ConnectionPool({
  connectionString: cs,
  connectionTimeout: 20000,
  requestTimeout: 60000,
}).connect();

try {
  const who = await pool.request().query(`
    SELECT
      SUSER_SNAME() AS login_name,
      USER_NAME() AS db_user,
      IS_SRVROLEMEMBER(N'sysadmin') AS is_sysadmin,
      IS_MEMBER(N'db_owner') AS is_db_owner,
      IS_MEMBER(N'db_ddladmin') AS is_db_ddladmin,
      HAS_PERMS_BY_NAME(N'dbo', N'SCHEMA', N'CREATE PROCEDURE') AS can_create_proc,
      HAS_PERMS_BY_NAME(N'dbo', N'SCHEMA', N'ALTER') AS can_alter_schema
  `);
  console.log("connected", { host, db, configuredUser: user });
  console.log(who.recordset[0]);

  const tables = await pool.request().query(`
    SELECT name FROM sys.tables WITH (NOLOCK)
    WHERE name IN (N'PayedContinusPayment_Draft', N'PayedContinusPayment', N'ContinusPayment')
    ORDER BY name
  `);
  console.log(
    "tables",
    tables.recordset.map((r) => r.name),
  );

  const procs = await pool.request().query(`
    SELECT name FROM sys.procedures WITH (NOLOCK)
    WHERE name LIKE N'CalculateNegahdari%'
    ORDER BY name
  `);
  console.log(
    "negahdari_procs_before",
    procs.recordset.map((r) => r.name),
  );
} finally {
  await pool.close();
}
