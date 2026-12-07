/**
 * Centers change report — snapshots live in PayDiskPanel App DB (10.0.28.10);
 * current rows are read from the active HQ/lab ops DB (dbo.Center).
 */
import {
  ensureAppSchema,
  getAppPool,
  getAppSql,
  writeAppAudit,
} from "@/lib/db/app-db";
import {
  ensureActiveTarget,
  getActiveDbLabel,
  getDbTarget,
  getReadPool,
  peekActiveTarget,
} from "@/lib/db/pool";
import type {
  CenterChangeKind,
  CenterChangeRow,
  CenterSnapshotMeta,
  FieldChange,
} from "./center-changes-shared";

export type {
  CenterChangeKind,
  CenterChangeRow,
  CenterSnapshotMeta,
  FieldChange,
} from "./center-changes-shared";
export { CENTER_FIELD_TITLES_FA } from "./center-changes-shared";

/** Columns we track for add/delete/update (skip geography / secrets). */
export const CENTER_TRACKED_FIELDS = [
  "CenterId",
  "CenterTitle",
  "IsEnabled",
  "Address",
  "Email",
  "PostalCode",
  "Tel",
  "CityID",
  "ParentCenterId",
  "IsNonGovermental",
  "NationalId",
  "Account",
  "BankId",
  "IBN",
  "CenterTypeId",
  "CenterCatagoryId",
  "CenterSubCatagoryId",
  "CenterOwningTypeId",
  "RegistrationNumber",
  "HierachicalPath",
  "AccountIsVerfied",
  "IsPersonal",
  "Rate",
] as const;

const SELECT_FIELDS = CENTER_TRACKED_FIELDS;

const SCHEMA_SQL = `
IF OBJECT_ID(N'dbo.CenterSnapshot', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.CenterSnapshot (
    Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_CenterSnapshot PRIMARY KEY,
    TakenAt datetime2 NOT NULL CONSTRAINT DF_CenterSnapshot_TakenAt DEFAULT (SYSUTCDATETIME()),
    SourceHost nvarchar(100) NOT NULL,
    SourceDatabase nvarchar(100) NOT NULL,
    SourceTarget nvarchar(30) NULL,
    TakenBy nvarchar(100) NULL,
    /* RowCount is reserved — use bracketed name */
    [RowCount] int NOT NULL,
    Note nvarchar(400) NULL
  );
  CREATE INDEX IX_CenterSnapshot_TakenAt ON dbo.CenterSnapshot (TakenAt DESC);
END

IF OBJECT_ID(N'dbo.CenterSnapshotRow', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.CenterSnapshotRow (
    SnapshotId bigint NOT NULL,
    CenterId bigint NOT NULL,
    PayloadJson nvarchar(max) NOT NULL,
    CONSTRAINT PK_CenterSnapshotRow PRIMARY KEY (SnapshotId, CenterId),
    CONSTRAINT FK_CenterSnapshotRow_Snap FOREIGN KEY (SnapshotId)
      REFERENCES dbo.CenterSnapshot (Id) ON DELETE CASCADE
  );
END
`;

let schemaReady = false;

export async function ensureCenterSnapshotSchema() {
  if (schemaReady) return;
  await ensureAppSchema();
  const pool = await getAppPool();
  await pool.request().query(SCHEMA_SQL);
  schemaReady = true;
}

function normVal(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object" && v !== null && "valueOf" in v) {
    const n = Number(v);
    if (Number.isFinite(n)) return String(n);
  }
  const s = String(v).trim();
  return s === "" ? null : s;
}

function payloadFromRow(row: Record<string, unknown>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const f of SELECT_FIELDS) {
    out[f] = normVal(row[f]);
  }
  return out;
}

function centerTitleOf(p: Record<string, unknown> | null | undefined): string {
  if (!p) return "—";
  return String(p.CenterTitle || p.CenterId || "—");
}

export async function fetchLiveCenters(): Promise<
  Map<number, Record<string, string | null>>
> {
  await ensureActiveTarget();
  const pool = await getReadPool();
  const cols = SELECT_FIELDS.map((c) => `c.[${c}]`).join(", ");
  const rs = await pool.request().query(`
    SELECT ${cols}
    FROM dbo.Center AS c WITH (NOLOCK)
  `);
  const map = new Map<number, Record<string, string | null>>();
  for (const row of rs.recordset as Record<string, unknown>[]) {
    const id = Number(row.CenterId);
    if (!Number.isFinite(id)) continue;
    map.set(id, payloadFromRow(row));
  }
  return map;
}

export async function listCenterSnapshots(limit = 20): Promise<CenterSnapshotMeta[]> {
  await ensureCenterSnapshotSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("n", sql.Int, Math.min(50, Math.max(1, limit)));
  const rs = await req.query(`
    SELECT TOP (@n)
      Id, TakenAt, SourceHost, SourceDatabase, SourceTarget, TakenBy, [RowCount], Note
    FROM dbo.CenterSnapshot WITH (NOLOCK)
    ORDER BY TakenAt DESC, Id DESC
  `);
  return (rs.recordset as Record<string, unknown>[]).map((r) => ({
    id: Number(r.Id),
    takenAt: r.TakenAt instanceof Date ? r.TakenAt.toISOString() : String(r.TakenAt),
    sourceHost: String(r.SourceHost || ""),
    sourceDatabase: String(r.SourceDatabase || ""),
    sourceTarget: r.SourceTarget == null ? null : String(r.SourceTarget),
    takenBy: r.TakenBy == null ? null : String(r.TakenBy),
    rowCount: Number(r.RowCount || 0),
    note: r.Note == null ? null : String(r.Note),
  }));
}

export async function getLatestSnapshotMeta(): Promise<CenterSnapshotMeta | null> {
  const list = await listCenterSnapshots(1);
  return list[0] || null;
}

async function loadSnapshotPayloads(
  snapshotId: number,
): Promise<Map<number, Record<string, string | null>>> {
  await ensureCenterSnapshotSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("id", sql.BigInt, snapshotId);
  const rs = await req.query(`
    SELECT CenterId, PayloadJson
    FROM dbo.CenterSnapshotRow WITH (NOLOCK)
    WHERE SnapshotId = @id
  `);
  const map = new Map<number, Record<string, string | null>>();
  for (const row of rs.recordset as Record<string, unknown>[]) {
    const id = Number(row.CenterId);
    let payload: Record<string, string | null> = {};
    try {
      payload = JSON.parse(String(row.PayloadJson || "{}")) as Record<
        string,
        string | null
      >;
    } catch {
      payload = {};
    }
    map.set(id, payload);
  }
  return map;
}

export function diffCenters(
  previous: Map<number, Record<string, string | null>>,
  current: Map<number, Record<string, string | null>>,
): CenterChangeRow[] {
  const rows: CenterChangeRow[] = [];
  const allIds = new Set<number>([...previous.keys(), ...current.keys()]);

  for (const id of allIds) {
    const prev = previous.get(id) || null;
    const curr = current.get(id) || null;

    if (!prev && curr) {
      rows.push({
        kind: "added",
        CenterId: id,
        CenterTitle: centerTitleOf(curr),
        changedFields: [...SELECT_FIELDS].filter((f) => f !== "CenterId"),
        changes: [],
        current: curr,
        previous: null,
      });
      continue;
    }
    if (prev && !curr) {
      rows.push({
        kind: "deleted",
        CenterId: id,
        CenterTitle: centerTitleOf(prev),
        changedFields: [...SELECT_FIELDS].filter((f) => f !== "CenterId"),
        changes: [],
        current: null,
        previous: prev,
      });
      continue;
    }
    if (prev && curr) {
      const changes: FieldChange[] = [];
      for (const f of SELECT_FIELDS) {
        if (f === "CenterId") continue;
        const oldValue = prev[f] ?? null;
        const newValue = curr[f] ?? null;
        if (oldValue !== newValue) {
          changes.push({ field: f, oldValue, newValue });
        }
      }
      if (changes.length) {
        rows.push({
          kind: "updated",
          CenterId: id,
          CenterTitle: centerTitleOf(curr),
          changedFields: changes.map((c) => c.field),
          changes,
          current: curr,
          previous: prev,
        });
      }
    }
  }

  const order: Record<CenterChangeKind, number> = {
    added: 0,
    deleted: 1,
    updated: 2,
  };
  rows.sort(
    (a, b) =>
      order[a.kind] - order[b.kind] ||
      a.CenterTitle.localeCompare(b.CenterTitle, "fa") ||
      a.CenterId - b.CenterId,
  );
  return rows;
}

export async function takeCenterSnapshot(opts?: {
  actor?: string | null;
  note?: string | null;
}): Promise<CenterSnapshotMeta> {
  await ensureCenterSnapshotSchema();
  const live = await fetchLiveCenters();
  const db = getDbTarget();
  const [host, database] = db.includes("/")
    ? (db.split("/") as [string, string])
    : [db, ""];
  const target = peekActiveTarget();

  const app = await getAppPool();
  const sql = await getAppSql();
  const hdr = app.request();
  hdr.input("host", sql.NVarChar, host.slice(0, 100));
  hdr.input("db", sql.NVarChar, (database || "").slice(0, 100));
  hdr.input("target", sql.NVarChar, target);
  hdr.input("by", sql.NVarChar, (opts?.actor || "").slice(0, 100) || null);
  hdr.input("n", sql.Int, live.size);
  hdr.input("note", sql.NVarChar, (opts?.note || "").slice(0, 400) || null);
  const hdrRs = await hdr.query(`
    INSERT INTO dbo.CenterSnapshot (
      SourceHost, SourceDatabase, SourceTarget, TakenBy, [RowCount], Note
    )
    OUTPUT INSERTED.Id, INSERTED.TakenAt, INSERTED.SourceHost, INSERTED.SourceDatabase,
           INSERTED.SourceTarget, INSERTED.TakenBy, INSERTED.[RowCount], INSERTED.Note
    VALUES (@host, @db, @target, @by, @n, @note);
  `);
  const inserted = hdrRs.recordset[0] as Record<string, unknown>;
  const snapshotId = Number(inserted.Id);

  // Batch insert in chunks
  const entries = [...live.entries()];
  const chunkSize = 80;
  for (let i = 0; i < entries.length; i += chunkSize) {
    const chunk = entries.slice(i, i + chunkSize);
    const req = app.request();
    const values: string[] = [];
    chunk.forEach(([centerId, payload], idx) => {
      const idP = `id${idx}`;
      const jP = `j${idx}`;
      req.input(idP, sql.BigInt, centerId);
      req.input(jP, sql.NVarChar, JSON.stringify(payload));
      values.push(`(@snap, @${idP}, @${jP})`);
    });
    req.input("snap", sql.BigInt, snapshotId);
    await req.query(`
      INSERT INTO dbo.CenterSnapshotRow (SnapshotId, CenterId, PayloadJson)
      VALUES ${values.join(",\n")};
    `);
  }

  void writeAppAudit({
    actor: opts?.actor,
    action: "center-snapshot",
    entity: "CenterSnapshot",
    entityId: String(snapshotId),
    detail: { rowCount: live.size, source: db },
  });

  return {
    id: snapshotId,
    takenAt:
      inserted.TakenAt instanceof Date
        ? inserted.TakenAt.toISOString()
        : String(inserted.TakenAt),
    sourceHost: String(inserted.SourceHost || host),
    sourceDatabase: String(inserted.SourceDatabase || database),
    sourceTarget: inserted.SourceTarget == null ? null : String(inserted.SourceTarget),
    takenBy: inserted.TakenBy == null ? null : String(inserted.TakenBy),
    rowCount: Number(inserted.RowCount || live.size),
    note: inserted.Note == null ? null : String(inserted.Note),
  };
}

export async function runCenterChangesReport(opts?: {
  snapshotId?: number;
  kind?: CenterChangeKind | "all";
  page?: number;
  pageSize?: number;
  q?: string;
}): Promise<{
  ok: true;
  db: string;
  dbLabel: string;
  baseline: CenterSnapshotMeta | null;
  summaries: { added: number; deleted: number; updated: number; total: number };
  rows: CenterChangeRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  message: string | null;
}> {
  await ensureCenterSnapshotSchema();
  const snapshots = await listCenterSnapshots(20);
  let baseline: CenterSnapshotMeta | null = null;
  if (opts?.snapshotId) {
    baseline = snapshots.find((s) => s.id === opts.snapshotId) || null;
    if (!baseline) {
      const pool = await getAppPool();
      const sql = await getAppSql();
      const req = pool.request();
      req.input("id", sql.BigInt, opts.snapshotId);
      const rs = await req.query(`
        SELECT Id, TakenAt, SourceHost, SourceDatabase, SourceTarget, TakenBy, [RowCount], Note
        FROM dbo.CenterSnapshot WITH (NOLOCK) WHERE Id = @id
      `);
      const r = rs.recordset[0] as Record<string, unknown> | undefined;
      if (r) {
        baseline = {
          id: Number(r.Id),
          takenAt:
            r.TakenAt instanceof Date
              ? r.TakenAt.toISOString()
              : String(r.TakenAt),
          sourceHost: String(r.SourceHost || ""),
          sourceDatabase: String(r.SourceDatabase || ""),
          sourceTarget: r.SourceTarget == null ? null : String(r.SourceTarget),
          takenBy: r.TakenBy == null ? null : String(r.TakenBy),
          rowCount: Number(r.RowCount || 0),
          note: r.Note == null ? null : String(r.Note),
        };
      }
    }
  } else {
    baseline = snapshots[0] || null;
  }

  if (!baseline) {
    return {
      ok: true,
      db: getDbTarget(),
      dbLabel: getActiveDbLabel(),
      baseline: null,
      summaries: { added: 0, deleted: 0, updated: 0, total: 0 },
      rows: [],
      page: 1,
      pageSize: opts?.pageSize || 30,
      total: 0,
      totalPages: 1,
      message:
        "هنوز تصویر پایه‌ای از مراکز ذخیره نشده. ابتدا «ذخیره تصویر پایه» را بزنید.",
    };
  }

  const [previous, current] = await Promise.all([
    loadSnapshotPayloads(baseline.id),
    fetchLiveCenters(),
  ]);
  const full = diffCenters(previous, current);
  const summaries = {
    added: full.filter((r) => r.kind === "added").length,
    deleted: full.filter((r) => r.kind === "deleted").length,
    updated: full.filter((r) => r.kind === "updated").length,
    total: full.length,
  };

  let filtered = full;
  const kind = opts?.kind && opts.kind !== "all" ? opts.kind : null;
  if (kind) filtered = filtered.filter((r) => r.kind === kind);

  const q = (opts?.q || "").trim().toLowerCase();
  if (q) {
    filtered = filtered.filter(
      (r) =>
        String(r.CenterId).includes(q) ||
        r.CenterTitle.toLowerCase().includes(q) ||
        r.changedFields.some((f) => f.toLowerCase().includes(q)) ||
        r.changes.some(
          (c) =>
            (c.oldValue || "").toLowerCase().includes(q) ||
            (c.newValue || "").toLowerCase().includes(q),
        ),
    );
  }

  const pageSize = Math.min(100, Math.max(1, opts?.pageSize || 30));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);
  const page = Math.min(totalPages, Math.max(1, opts?.page || 1));
  const rows = filtered.slice((page - 1) * pageSize, page * pageSize);

  return {
    ok: true,
    db: getDbTarget(),
    dbLabel: getActiveDbLabel(),
    baseline,
    summaries,
    rows,
    page,
    pageSize,
    total,
    totalPages,
    message:
      summaries.total === 0 ? "نسبت به تصویر پایه تغییری نیست." : null,
  };
}
