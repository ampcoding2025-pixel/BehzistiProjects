"use strict";

/**
 * CommonJS bridge so Next/webpack never rewrites native driver requires.
 *
 * mssql keeps ONE process-wide `shared.driver`. Loading both
 * `mssql/tedious` and `mssql/msnodesqlv8` means whichever loaded last wins
 * for `pool.request()` — that caused:
 *   connection.queryRaw is not a function
 * when a Tedious pool was queried with the msnodesqlv8 Request class.
 *
 * Every loadTedious() / loadWindows() call REBINDS shared.driver.
 */

function bindDriver(name) {
  const shared = require("mssql/lib/shared");
  const ConnectionPool = require(`mssql/lib/${name}/connection-pool`);
  const Transaction = require(`mssql/lib/${name}/transaction`);
  const Request = require(`mssql/lib/${name}/request`);
  shared.driver.name = name;
  shared.driver.ConnectionPool = ConnectionPool;
  shared.driver.Transaction = Transaction;
  shared.driver.Request = Request;
}

function assertWindowsDriverSafe() {
  // msnodesqlv8@6 requires Node >= 22. Loading its .node on Node 20
  // hard-crashes the process (ACCESS_VIOLATION) — try/catch cannot catch that.
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 22) {
    throw new Error(
      `درایور lab (msnodesqlv8) روی Node ${process.versions.node} قابل بارگذاری نیست؛ Node 22+ لازم است. هدف‌های prod/replica با Tedious در دسترس‌اند.`,
    );
  }
  if (process.env.PAYDISK_DISABLE_MSNODESQLV8 === "1") {
    throw new Error("درایور lab با PAYDISK_DISABLE_MSNODESQLV8=1 غیرفعال است.");
  }
}

module.exports = {
  loadTedious() {
    bindDriver("tedious");
    return require("mssql/tedious");
  },
  loadWindows() {
    assertWindowsDriverSafe();
    bindDriver("msnodesqlv8");
    return require("mssql/msnodesqlv8");
  },
};
