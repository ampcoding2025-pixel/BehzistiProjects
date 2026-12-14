/**
 * برگشتی / عدم‌پرداخت on the same calc row (155 DB_Mostamary) — no separate hold table.
 * IsNotPaid: 0 = will be paid, 1 = will not be paid (reason in NotPaidReason).
 */
import { getReadPool, getWritePool, sql } from "@/lib/db/pool";
import { targetAllowsWrites } from "@/lib/db/config";

export const IS_NOT_PAID_COL = "IsNotPaid";
export const NOT_PAID_REASON_COL = "NotPaidReason";
export const NOT_PAID_REVIEWED_COL = "NotPaidReviewed";

const MOSTAMARI_TABLES = [
  "dbo.PayedContinusPayment",
  "dbo.PayedContinusPayment_Draft",
] as const;

const YARANE_TABLES = [
  "dbo.PayedMakeOvers",
  "dbo.PayedMakeOvers_Draft",
] as const;

async function tableExists(qualified: string): Promise<boolean> {
  const pool = await getReadPool();
  const req = pool.request();
  req.input("name", sql.NVarChar, qualified.replace(/^dbo\./i, "dbo."));
  const rs = await req.query(`
    SELECT CASE WHEN OBJECT_ID(@name, N'U') IS NOT NULL THEN 1 ELSE 0 END AS ok
  `);
  return Number(rs.recordset[0]?.ok) === 1;
}

async function columnExists(
  qualified: string,
  column: string,
): Promise<boolean> {
  const pool = await getReadPool();
  const bare = qualified.replace(/^dbo\./i, "");
  const req = pool.request();
  req.input("tbl", sql.NVarChar, bare);
  req.input("col", sql.NVarChar, column);
  const rs = await req.query(`
    SELECT CASE WHEN COL_LENGTH(N'dbo.' + @tbl, @col) IS NOT NULL THEN 1 ELSE 0 END AS ok
  `);
  return Number(rs.recordset[0]?.ok) === 1;
}

async function ensureColumnsOnTable(qualified: string): Promise<boolean> {
  if (!(await tableExists(qualified))) return false;
  const needAlter =
    !(await columnExists(qualified, IS_NOT_PAID_COL)) ||
    !(await columnExists(qualified, NOT_PAID_REASON_COL)) ||
    !(await columnExists(qualified, NOT_PAID_REVIEWED_COL));
  if (!needAlter) return true;

  if (!targetAllowsWrites()) {
    throw new Error(
      `ستون ${IS_NOT_PAID_COL} روی ${qualified} نیست — برای ALTER هدف نوشتنی (155 با HQ writes) لازم است`,
    );
  }
  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = 120_000;
  // Idempotent ALTERs — each guarded by COL_LENGTH.
  await req.query(`
    IF COL_LENGTH(N'${qualified}', N'${IS_NOT_PAID_COL}') IS NULL
      ALTER TABLE ${qualified} ADD ${IS_NOT_PAID_COL} bit NOT NULL
        CONSTRAINT DF_${qualified.replace(/\W/g, "_")}_${IS_NOT_PAID_COL} DEFAULT (0);
    IF COL_LENGTH(N'${qualified}', N'${NOT_PAID_REASON_COL}') IS NULL
      ALTER TABLE ${qualified} ADD ${NOT_PAID_REASON_COL} nvarchar(400) NULL;
    IF COL_LENGTH(N'${qualified}', N'${NOT_PAID_REVIEWED_COL}') IS NULL
      ALTER TABLE ${qualified} ADD ${NOT_PAID_REVIEWED_COL} bit NOT NULL
        CONSTRAINT DF_${qualified.replace(/\W/g, "_")}_${NOT_PAID_REVIEWED_COL} DEFAULT (0);
  `);
  return true;
}

let mostamariEnsured = false;
let yaraneEnsured = false;
let mostamariPresent: boolean | null = null;

/**
 * Read-only: true if IsNotPaid exists on live or draft (no ALTER).
 * List/load paths must use this — never DDL. On 155, ALTER hits replication
 * trigger tr_MStran_altertable → "The transaction ended in the trigger".
 */
export async function mostamariNotPaidColumnsPresent(): Promise<boolean> {
  if (mostamariPresent != null) return mostamariPresent;
  for (const t of MOSTAMARI_TABLES) {
    if (!(await tableExists(t))) continue;
    if (await columnExists(t, IS_NOT_PAID_COL)) {
      mostamariPresent = true;
      return true;
    }
  }
  mostamariPresent = false;
  return false;
}

/**
 * Ensure IsNotPaid (+ reason/reviewed) on Mostamari live + draft pay tables.
 * Prefer DBA-applied columns on replicated HQ — app ALTER can be aborted by
 * MStran DDL triggers. Call only from hold write paths, not list load.
 */
export async function ensureMostamariNotPaidColumns(): Promise<void> {
  if (mostamariEnsured) return;
  if (await mostamariNotPaidColumnsPresent()) {
    mostamariEnsured = true;
    return;
  }
  try {
    for (const t of MOSTAMARI_TABLES) {
      await ensureColumnsOnTable(t);
    }
    mostamariEnsured = true;
    mostamariPresent = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Replication / DDL trigger — do not fail read paths; writes must surface this.
    if (/trigger|batch has been aborted|ALTER TABLE|MStran/i.test(msg)) {
      mostamariPresent = false;
      throw new Error(
        `ستون IsNotPaid روی جداول پرداخت اضافه نشد (احتمالاً تریگر replication روی ALTER). ` +
          `از DBA بخواهید ستون‌های IsNotPaid / NotPaidReason / NotPaidReviewed را اضافه کند. ` +
          `جزئیات: ${msg}`,
      );
    }
    throw err;
  }
}

/** Same flags on Yarane pay tables (for future center-level holds). */
export async function ensureYaraneNotPaidColumns(): Promise<void> {
  if (yaraneEnsured) return;
  for (const t of YARANE_TABLES) {
    await ensureColumnsOnTable(t);
  }
  yaraneEnsured = true;
}

/** SQL predicate: row is payable (flag 0 or column absent before migrate). */
export function sqlIsPayable(alias = "p") {
  return `ISNULL(${alias}.${IS_NOT_PAID_COL}, 0) = 0`;
}

/** SQL predicate: row is held / برگشتی. */
export function sqlIsNotPaid(alias = "p") {
  return `ISNULL(${alias}.${IS_NOT_PAID_COL}, 0) = 1`;
}
