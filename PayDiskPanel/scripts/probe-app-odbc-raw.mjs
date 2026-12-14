/** Raw msnodesqlv8.open — same path mssql uses — find which attr fails. */
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const msnodesql = require("msnodesqlv8");

const host = "10.0.28.10";
const db = "PayDiskPanel";

const strings = [
  `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;LoginTimeout=15;`,
  `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;Encrypt=yes;TrustServerCertificate=yes;`,
  `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;TrustServerCertificate=yes;`,
  `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;Encrypt=yes;`,
  `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;`,
  `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=yes;Encrypt=yes;TrustServerCertificate=yes;`,
  `Driver={ODBC Driver 17 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;`,
  `Driver={ODBC Driver 17 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;TrustServerCertificate=Yes;`,
  `Driver={SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;`,
  `Driver={ODBC Driver 18 for SQL Server};Server=${host};Database=${db};Trusted_Connection=Yes;Encrypt=Optional;TrustServerCertificate=yes;`,
];

function openOnce(conn_str) {
  return new Promise((resolve, reject) => {
    msnodesql.open({ conn_str, conn_timeout: 15 }, (err, conn) => {
      if (err) return reject(err);
      conn.query("SELECT 1 AS ok", (qerr, rows) => {
        try {
          conn.close(() => {});
        } catch {
          /* ignore */
        }
        if (qerr) reject(qerr);
        else resolve(rows);
      });
    });
  });
}

for (const cs of strings) {
  try {
    await openOnce(cs);
    console.log("OK ", cs);
  } catch (e) {
    console.log("FAIL", e.message);
    console.log("   ", cs);
  }
}
