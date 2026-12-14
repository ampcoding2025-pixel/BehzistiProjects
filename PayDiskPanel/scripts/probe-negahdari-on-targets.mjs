import { createRequire } from "module";
import { loadEnvLocal } from "./_load-env-local.mjs";

const require = createRequire(process.cwd() + "/package.json");
const env = loadEnvLocal(import.meta.url);
const sql = require("mssql/msnodesqlv8");

async function check(label, cs) {
  console.log("\n====", label, "====");
  try {
    const pool = await new sql.ConnectionPool({
      connectionString: cs,
      connectionTimeout: 20000,
      requestTimeout: 60000,
    }).connect();
    const r = await pool.request().query(`
      SELECT name FROM sys.procedures WITH (NOLOCK)
      WHERE name LIKE N'CalculateNegahdari%'
      ORDER BY name
    `);
    console.log(r.recordset.map((x) => x.name));
    await pool.close();
  } catch (e) {
    console.log("FAIL", e.message || e);
  }
}

const labCs =
  "Driver={ODBC Driver 18 for SQL Server};Server=10.0.28.10;Database=DB_Mostamary;Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;";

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

await check("lab 10.0.28.10", labCs);
if (user && pass) {
  const prodCs = `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Uid=${user};Pwd=${pass};Encrypt=yes;TrustServerCertificate=yes;`;
  await check(`prod ${host}/${db}`, prodCs);
} else {
  console.log("skip prod — no sql auth");
}
