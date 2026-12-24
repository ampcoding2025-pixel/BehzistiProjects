/**
 * Durable Sayah scan for large mostamari transactions.
 * Source rows are read with a keyset page. Findings are stored as they are found.
 * The browser only polls progress, so a refresh can resume the same cursor.
 */

import { ensureAppSchema, getAppPool, getAppSql } from "@/lib/db/app-db";
import { ensureActiveTarget } from "@/lib/db/pool";
import {
  countMostamariReviewPeople,
  loadMostamariReviewPeoplePage,
  reviewMostamariBatch,
} from "@/lib/sayah/mostamari-sheba-review";
import {
  appendSayahMismatchRows,
  clearSayahMismatchRows,
  countSayahFindings,
  markSayahSavedFromStore,
} from "@/lib/sayah/sheba-review-store";

const JOB_TABLE = "dbo.SayahScanJob";
const PAGE = 40;

export type SayahScanJob = {
  trId: number;
  family: "mostamari";
  status: "idle" | "running" | "stopped" | "done" | "error";
  totalCount: number;
  checkedCount: number;
  findingCount: number;
  stayedCount: number;
  failedCount: number;
  afterPersonId: number;
  afterSupplyId: number;
  message: string;
  savedBy: string;
  runner: string;
};

const workers = new Map<string, Promise<void>>();

function runnerId() {
  return String(process.env.PAYDISK_RUNNER || process.env.PORT || "3020").slice(0, 20);
}

function workerKey(trId: number) {
  return `mostamari:${trId}`;
}

let jobReady: Promise<void> | null = null;

export async function ensureSayahScanJobTable(): Promise<void> {
  if (!jobReady) {
    jobReady = (async () => {
      await ensureAppSchema();
      const pool = await getAppPool();
      await pool.request().query(`
        IF OBJECT_ID(N'${JOB_TABLE}', N'U') IS NULL
        BEGIN
          CREATE TABLE ${JOB_TABLE} (
            TransactionId int NOT NULL,
            Family nvarchar(20) NOT NULL,
            Status nvarchar(20) NOT NULL,
            TotalCount int NOT NULL CONSTRAINT DF_SayahScanJob_Total DEFAULT (0),
            CheckedCount int NOT NULL CONSTRAINT DF_SayahScanJob_Checked DEFAULT (0),
            FindingCount int NOT NULL CONSTRAINT DF_SayahScanJob_Find DEFAULT (0),
            StayedCount int NOT NULL CONSTRAINT DF_SayahScanJob_Stay DEFAULT (0),
            FailedCount int NOT NULL CONSTRAINT DF_SayahScanJob_Fail DEFAULT (0),
            AfterPersonId bigint NOT NULL CONSTRAINT DF_SayahScanJob_Person DEFAULT (0),
            AfterSupplyId int NOT NULL CONSTRAINT DF_SayahScanJob_Supply DEFAULT (0),
            StopRequested bit NOT NULL CONSTRAINT DF_SayahScanJob_Stop DEFAULT (0),
            Message nvarchar(400) NULL,
            SavedBy nvarchar(100) NULL,
            Runner nvarchar(20) NULL,
            UpdatedAt datetime2 NOT NULL CONSTRAINT DF_SayahScanJob_At DEFAULT (SYSUTCDATETIME()),
            CONSTRAINT PK_SayahScanJob PRIMARY KEY (TransactionId, Family)
          );
        END
      `);
    })().catch((err) => {
      jobReady = null;
      throw err;
    });
  }
  await jobReady;
}

function mapJob(row: Record<string, unknown> | undefined, trId: number): SayahScanJob {
  const status = String(row?.Status || "idle");
  return {
    trId,
    family: "mostamari",
    status:
      status === "running" || status === "stopped" || status === "done" || status === "error"
        ? status
        : "idle",
    totalCount: Number(row?.TotalCount || 0),
    checkedCount: Number(row?.CheckedCount || 0),
    findingCount: Number(row?.FindingCount || 0),
    stayedCount: Number(row?.StayedCount || 0),
    failedCount: Number(row?.FailedCount || 0),
    afterPersonId: Number(row?.AfterPersonId || 0),
    afterSupplyId: Number(row?.AfterSupplyId || 0),
    message: String(row?.Message || ""),
    savedBy: String(row?.SavedBy || ""),
    runner: String(row?.Runner || ""),
  };
}

export async function loadSayahScanJob(trId: number): Promise<SayahScanJob> {
  await ensureSayahScanJobTable();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("trId", sql.Int, trId);
  const rs = await req.query(`
    SELECT TOP 1 *
    FROM ${JOB_TABLE}
    WHERE TransactionId = @trId AND Family = N'mostamari'
  `);
  return mapJob(rs.recordset[0] as Record<string, unknown> | undefined, trId);
}

async function writeJob(
  trId: number,
  patch: {
    status: SayahScanJob["status"];
    totalCount?: number;
    checkedCount?: number;
    findingCount?: number;
    stayedCount?: number;
    failedCount?: number;
    afterPersonId?: number;
    afterSupplyId?: number;
    stopRequested?: boolean;
    message?: string;
    savedBy?: string;
  },
) {
  await ensureSayahScanJobTable();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("trId", sql.Int, trId);
  req.input("status", sql.NVarChar, patch.status);
  req.input("total", sql.Int, patch.totalCount ?? 0);
  req.input("checked", sql.Int, patch.checkedCount ?? 0);
  req.input("findings", sql.Int, patch.findingCount ?? 0);
  req.input("stayed", sql.Int, patch.stayedCount ?? 0);
  req.input("failed", sql.Int, patch.failedCount ?? 0);
  req.input("person", sql.BigInt, patch.afterPersonId ?? 0);
  req.input("supply", sql.Int, patch.afterSupplyId ?? 0);
  req.input("stop", sql.Int, patch.stopRequested ? 1 : 0);
  req.input("message", sql.NVarChar, String(patch.message || "").slice(0, 400));
  req.input("savedBy", sql.NVarChar, String(patch.savedBy || "").slice(0, 100));
  req.input("runner", sql.NVarChar, runnerId());
  await req.query(`
    MERGE ${JOB_TABLE} AS t
    USING (SELECT @trId AS TransactionId, N'mostamari' AS Family) AS s
      ON t.TransactionId = s.TransactionId AND t.Family = s.Family
    WHEN MATCHED THEN
      UPDATE SET
        Status = @status,
        TotalCount = @total,
        CheckedCount = @checked,
        FindingCount = @findings,
        StayedCount = @stayed,
        FailedCount = @failed,
        AfterPersonId = @person,
        AfterSupplyId = @supply,
        StopRequested = @stop,
        Message = @message,
        SavedBy = @savedBy,
        Runner = @runner,
        UpdatedAt = SYSUTCDATETIME()
    WHEN NOT MATCHED THEN
      INSERT (
        TransactionId, Family, Status, TotalCount, CheckedCount, FindingCount, StayedCount, FailedCount,
        AfterPersonId, AfterSupplyId, StopRequested, Message, SavedBy, Runner
      )
      VALUES (
        @trId, N'mostamari', @status, @total, @checked, @findings, @stayed, @failed,
        @person, @supply, @stop, @message, @savedBy, @runner
      );
  `);
}

async function readStop(trId: number): Promise<boolean> {
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("trId", sql.Int, trId);
  const rs = await req.query(`
    SELECT StopRequested, Status
    FROM ${JOB_TABLE}
    WHERE TransactionId = @trId AND Family = N'mostamari'
  `);
  const row = rs.recordset[0] as { StopRequested?: unknown; Status?: unknown } | undefined;
  return Number(row?.StopRequested) === 1 || String(row?.Status || "") === "stopped";
}

async function runMostamariSayahScan(trId: number, savedBy: string) {
  try {
    await ensureActiveTarget();
    let job = await loadSayahScanJob(trId);
    while (job.status === "running") {
      if (await readStop(trId)) {
        await writeJob(trId, {
          ...job,
          status: "stopped",
          stopRequested: false,
          message: "تطبیق سیاح متوقف شد و از همین نقطه قابل ادامه است",
          savedBy: savedBy || job.savedBy,
        });
        return;
      }
      const page = await loadMostamariReviewPeoplePage(trId, {
        afterPersonId: job.afterPersonId,
        afterSupplyId: job.afterSupplyId,
        limit: PAGE,
      });
      if (!page.length) {
        const counts = await countSayahFindings(trId, "mostamari");
        await writeJob(trId, {
          ...job,
          status: "done",
          checkedCount: job.totalCount || job.checkedCount,
          findingCount: counts.findingCount,
          stayedCount: counts.stayedCount,
          failedCount: counts.failedCount,
          stopRequested: false,
          message: "تطبیق سیاح همه اشخاص تمام شد",
          savedBy: savedBy || job.savedBy,
        });
        if (counts.stayedCount === 0) {
          await markSayahSavedFromStore({
            trId,
            family: "mostamari",
            savedBy: savedBy || job.savedBy || "scan",
          });
        }
        return;
      }
      const rows = await reviewMostamariBatch(page);
      if (rows.length) {
        await appendSayahMismatchRows({
          trId,
          family: "mostamari",
          savedBy: savedBy || job.savedBy || "scan",
          rows,
        });
      }
      const last = page[page.length - 1];
      const counts = await countSayahFindings(trId, "mostamari");
      const checked = job.checkedCount + page.length;
      await writeJob(trId, {
        status: "running",
        totalCount: job.totalCount,
        checkedCount: checked,
        findingCount: counts.findingCount,
        stayedCount: counts.stayedCount,
        failedCount: counts.failedCount,
        afterPersonId: Number(last.personId) || job.afterPersonId,
        afterSupplyId: Number(last.supplyId) || 0,
        stopRequested: false,
        message: `بررسی صفحه‌به‌صفحه: ${checked} از ${job.totalCount}`,
        savedBy: savedBy || job.savedBy,
      });
      job = await loadSayahScanJob(trId);
      if (page.length < PAGE) {
        job = { ...job, afterPersonId: Number(last.personId) || job.afterPersonId };
        const finalCounts = await countSayahFindings(trId, "mostamari");
        await writeJob(trId, {
          ...job,
          status: "done",
          checkedCount: job.totalCount || checked,
          findingCount: finalCounts.findingCount,
          stayedCount: finalCounts.stayedCount,
          failedCount: finalCounts.failedCount,
          message: "تطبیق سیاح همه اشخاص تمام شد",
          savedBy: savedBy || job.savedBy,
        });
        if (finalCounts.stayedCount === 0) {
          await markSayahSavedFromStore({
            trId,
            family: "mostamari",
            savedBy: savedBy || job.savedBy || "scan",
          });
        }
        return;
      }
    }
  } catch (err) {
    const job = await loadSayahScanJob(trId).catch(() => null);
    await writeJob(trId, {
      status: "error",
      totalCount: job?.totalCount,
      checkedCount: job?.checkedCount,
      findingCount: job?.findingCount,
      stayedCount: job?.stayedCount,
      failedCount: job?.failedCount,
      afterPersonId: job?.afterPersonId,
      afterSupplyId: job?.afterSupplyId,
      message: err instanceof Error ? err.message : "تطبیق سیاح ناموفق بود",
      savedBy: savedBy || job?.savedBy,
    }).catch(() => undefined);
  }
}

export function kickMostamariSayahScan(trId: number, savedBy: string) {
  const key = workerKey(trId);
  if (workers.has(key)) return;
  const task = runMostamariSayahScan(trId, savedBy).finally(() => {
    workers.delete(key);
  });
  workers.set(key, task);
}

export async function startMostamariSayahScan(opts: {
  trId: number;
  savedBy: string;
  resume?: boolean;
}): Promise<SayahScanJob> {
  await ensureActiveTarget();
  const current = await loadSayahScanJob(opts.trId);
  const canResume =
    !!opts.resume &&
    (current.status === "stopped" || current.status === "error" || current.status === "running") &&
    current.checkedCount > 0 &&
    current.checkedCount < current.totalCount;
  if (!canResume) {
    const total = await countMostamariReviewPeople(opts.trId);
    await clearSayahMismatchRows(opts.trId, "mostamari");
    await writeJob(opts.trId, {
      status: "running",
      totalCount: total,
      checkedCount: 0,
      findingCount: 0,
      stayedCount: 0,
      failedCount: 0,
      afterPersonId: 0,
      afterSupplyId: 0,
      stopRequested: false,
      message: "تطبیق سیاح شروع شد",
      savedBy: opts.savedBy,
    });
  } else {
    await writeJob(opts.trId, {
      ...current,
      status: "running",
      stopRequested: false,
      message: "ادامه تطبیق سیاح از آخرین صفحه ذخیره‌شده",
      savedBy: opts.savedBy,
    });
  }
  kickMostamariSayahScan(opts.trId, opts.savedBy);
  return loadSayahScanJob(opts.trId);
}

export async function stopMostamariSayahScan(trId: number): Promise<SayahScanJob> {
  const job = await loadSayahScanJob(trId);
  if (job.status !== "running") return job;
  await writeJob(trId, {
    ...job,
    status: "running",
    stopRequested: true,
    message: "درخواست توقف ثبت شد",
    savedBy: job.savedBy,
  });
  return loadSayahScanJob(trId);
}

/** Resume a running job after this process restarts. */
export async function resumeMostamariSayahScanIfNeeded(trId: number): Promise<SayahScanJob> {
  const job = await loadSayahScanJob(trId);
  if (job.status === "running" && (!job.runner || job.runner === runnerId())) {
    kickMostamariSayahScan(trId, job.savedBy);
  }
  return loadSayahScanJob(trId);
}
