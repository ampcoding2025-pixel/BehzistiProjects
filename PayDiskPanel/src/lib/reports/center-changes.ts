/**
 * Centers change report — versioned snapshots in PayDiskPanel App DB;
 * browse/compare dbo.Center with server-side pagination (default 10 rows).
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
import type { CenterListFilters } from "./center-filters";
import { DEFAULT_CENTER_FILTERS } from "./center-filters";
import {
  CENTER_CHANGES_PAGE_SIZE,
  pickBaselineSnapshotForSince,
  type CenterChangeKind,
  type CenterChangeRow,
  type CenterCompareRef,
  type CenterSnapshotMeta,
  type FieldChange,
} from "./center-changes-shared";

export type {
  CenterChangeKind,
  CenterChangeRow,
  CenterCompareRef,
  CenterSnapshotMeta,
  FieldChange,
} from "./center-changes-shared";
export {
  CENTER_CHANGES_PAGE_SIZE,
  CENTER_FIELD_TITLES_FA,
  pickBaselineSnapshotForSince,
} from "./center-changes-shared";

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
    Version int NOT NULL CONSTRAINT DF_CenterSnapshot_Version DEFAULT (1),
    TakenAt datetime2 NOT NULL CONSTRAINT DF_CenterSnapshot_TakenAt DEFAULT (SYSUTCDATETIME()),
    SourceHost nvarchar(100) NOT NULL,
    SourceDatabase nvarchar(100) NOT NULL,
    SourceTarget nvarchar(30) NULL,
    TakenBy nvarchar(100) NULL,
    [RowCount] int NOT NULL,
    Note nvarchar(400) NULL
  );
  CREATE INDEX IX_CenterSnapshot_TakenAt ON dbo.CenterSnapshot (TakenAt DESC);
  CREATE UNIQUE INDEX UX_CenterSnapshot_Version ON dbo.CenterSnapshot (Version);
END

IF COL_LENGTH(N'dbo.CenterSnapshot', N'Version') IS NULL
BEGIN
  ALTER TABLE dbo.CenterSnapshot ADD Version int NULL;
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

const BACKFILL_VERSION_SQL = `
IF EXISTS (
  SELECT 1 FROM dbo.CenterSnapshot WITH (NOLOCK) WHERE Version IS NULL
)
BEGIN
  ;WITH numbered AS (
    SELECT Id, ROW_NUMBER() OVER (ORDER BY TakenAt ASC, Id ASC) AS V
    FROM dbo.CenterSnapshot
  )
  UPDATE s
  SET Version = n.V
  FROM dbo.CenterSnapshot AS s
  INNER JOIN numbered AS n ON n.Id = s.Id
  WHERE s.Version IS NULL;
END

IF COL_LENGTH(N'dbo.CenterSnapshot', N'Version') IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM sys.columns
    WHERE object_id = OBJECT_ID(N'dbo.CenterSnapshot')
      AND name = N'Version'
      AND is_nullable = 1
  )
BEGIN
  ALTER TABLE dbo.CenterSnapshot ALTER COLUMN Version int NOT NULL;
END

IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'UX_CenterSnapshot_Version'
    AND object_id = OBJECT_ID(N'dbo.CenterSnapshot')
)
BEGIN
  CREATE UNIQUE INDEX UX_CenterSnapshot_Version ON dbo.CenterSnapshot (Version);
END
`;

let schemaReady = false;

/** Short-lived cache: updated CenterIds for from→to compare */
const updatedIdsCache = new Map<
  string,
  { at: number; ids: number[]; added: number[]; deleted: number[] }
>();
const UPDATED_CACHE_MS = 60_000;

const idListCache = new Map<string, { at: number; ids: number[] }>();
const ID_LIST_CACHE_MS = 30_000;

async function cachedLiveCenterIds(): Promise<number[]> {
  const hit = idListCache.get("live");
  if (hit && Date.now() - hit.at < ID_LIST_CACHE_MS) return hit.ids;
  const ids = await fetchLiveCenterIds();
  idListCache.set("live", { at: Date.now(), ids });
  return ids;
}

async function cachedSnapshotCenterIds(snapshotId: number): Promise<number[]> {
  const key = `snap:${snapshotId}`;
  const hit = idListCache.get(key);
  if (hit && Date.now() - hit.at < ID_LIST_CACHE_MS) return hit.ids;
  const ids = await fetchSnapshotCenterIds(snapshotId);
  idListCache.set(key, { at: Date.now(), ids });
  return ids;
}

export async function ensureCenterSnapshotSchema() {
  if (schemaReady) return;
  await ensureAppSchema();
  const pool = await getAppPool();
  await pool.request().query(SCHEMA_SQL);
  await pool.request().query(BACKFILL_VERSION_SQL);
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

function mapSnapshotMeta(r: Record<string, unknown>): CenterSnapshotMeta {
  return {
    id: Number(r.Id),
    version: Number(r.Version || r.Id || 0),
    takenAt:
      r.TakenAt instanceof Date ? r.TakenAt.toISOString() : String(r.TakenAt),
    sourceHost: String(r.SourceHost || ""),
    sourceDatabase: String(r.SourceDatabase || ""),
    sourceTarget: r.SourceTarget == null ? null : String(r.SourceTarget),
    takenBy: r.TakenBy == null ? null : String(r.TakenBy),
    rowCount: Number(r.RowCount || 0),
    note: r.Note == null ? null : String(r.Note),
  };
}

function allFieldChanges(
  prev: Record<string, string | null> | null,
  curr: Record<string, string | null> | null,
): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const f of SELECT_FIELDS) {
    if (f === "CenterId") continue;
    const oldValue = prev ? (prev[f] ?? null) : null;
    const newValue = curr ? (curr[f] ?? null) : null;
    if (oldValue !== newValue) {
      changes.push({ field: f, oldValue, newValue });
    }
  }
  return changes;
}

function rowFromPayloads(
  id: number,
  prev: Record<string, string | null> | null,
  curr: Record<string, string | null> | null,
): CenterChangeRow {
  if (!prev && curr) {
    const changes = allFieldChanges(null, curr);
    return {
      kind: "added",
      CenterId: id,
      CenterTitle: centerTitleOf(curr),
      changedFields: changes.map((c) => c.field),
      changes,
      current: curr,
      previous: null,
    };
  }
  if (prev && !curr) {
    const changes = allFieldChanges(prev, null);
    return {
      kind: "deleted",
      CenterId: id,
      CenterTitle: centerTitleOf(prev),
      changedFields: changes.map((c) => c.field),
      changes,
      current: null,
      previous: prev,
    };
  }
  const changes = allFieldChanges(prev, curr);
  if (changes.length) {
    return {
      kind: "updated",
      CenterId: id,
      CenterTitle: centerTitleOf(curr),
      changedFields: changes.map((c) => c.field),
      changes,
      current: curr,
      previous: prev,
    };
  }
  return {
    kind: "unchanged",
    CenterId: id,
    CenterTitle: centerTitleOf(curr || prev),
    changedFields: [],
    changes: [],
    current: curr,
    previous: prev,
  };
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

async function fetchLiveCenterIds(): Promise<number[]> {
  await ensureActiveTarget();
  const pool = await getReadPool();
  const rs = await pool.request().query(`
    SELECT c.CenterId
    FROM dbo.Center AS c WITH (NOLOCK)
    ORDER BY c.CenterId
  `);
  return (rs.recordset as { CenterId: number }[])
    .map((r) => Number(r.CenterId))
    .filter((n) => Number.isFinite(n));
}

async function fetchLiveCentersByIds(
  ids: number[],
): Promise<Map<number, Record<string, string | null>>> {
  const map = new Map<number, Record<string, string | null>>();
  if (!ids.length) return map;
  await ensureActiveTarget();
  const pool = await getReadPool();
  const sql = await import("mssql");
  const cols = SELECT_FIELDS.map((c) => `c.[${c}]`).join(", ");
  const chunkSize = 200;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const req = pool.request();
    const params = chunk
      .map((id, idx) => {
        req.input(`id${idx}`, sql.BigInt, id);
        return `@id${idx}`;
      })
      .join(", ");
    const rs = await req.query(`
      SELECT ${cols}
      FROM dbo.Center AS c WITH (NOLOCK)
      WHERE c.CenterId IN (${params})
    `);
    for (const row of rs.recordset as Record<string, unknown>[]) {
      const id = Number(row.CenterId);
      if (!Number.isFinite(id)) continue;
      map.set(id, payloadFromRow(row));
    }
  }
  return map;
}

function bindCenterFilters(
  req: { input: (name: string, type: unknown, value: unknown) => void },
  sqlMod: typeof import("mssql"),
  f: CenterListFilters,
): { where: string; join: string } {
  const parts: string[] = ["1=1"];
  // Always join City/Province so we can show names and filter by province
  const join = `
    LEFT JOIN dbo.City AS city WITH (NOLOCK) ON city.CityId = c.CityID
    LEFT JOIN dbo.Province AS prov WITH (NOLOCK) ON prov.ProvinceId = city.ProvinceId
  `;

  const q = (f.q || "").trim();
  if (q) {
    req.input("q", sqlMod.NVarChar, `%${q}%`);
    const asNum = Number(q);
    if (Number.isFinite(asNum) && /^\d+$/.test(q)) {
      req.input("qid", sqlMod.BigInt, asNum);
      parts.push(`(
        c.CenterId = @qid
        OR c.CenterTitle LIKE @q
        OR c.IBN LIKE @q
        OR c.NationalId LIKE @q
        OR c.Account LIKE @q
        OR c.Tel LIKE @q
        OR c.Address LIKE @q
        OR city.CityTitle LIKE @q
        OR prov.ProvinceTitle LIKE @q
      )`);
    } else {
      parts.push(`(
        c.CenterTitle LIKE @q
        OR c.IBN LIKE @q
        OR c.NationalId LIKE @q
        OR c.Account LIKE @q
        OR c.Tel LIKE @q
        OR c.Address LIKE @q
        OR city.CityTitle LIKE @q
        OR prov.ProvinceTitle LIKE @q
        OR CONVERT(nvarchar(30), c.CenterId) LIKE @q
      )`);
    }
  }

  const eqNum = (name: string, colExpr: string, raw: string) => {
    const v = raw.trim();
    if (!v || !/^\d+$/.test(v)) return;
    req.input(name, sqlMod.BigInt, Number(v));
    parts.push(`${colExpr} = @${name}`);
  };
  const triBit = (name: string, expr: string, tri: string) => {
    if (tri !== "yes" && tri !== "no") return;
    req.input(name, sqlMod.Bit, tri === "yes" ? 1 : 0);
    parts.push(`${expr} = @${name}`);
  };
  const hasText = (col: string, tri: string) => {
    if (tri === "yes") {
      parts.push(`(c.[${col}] IS NOT NULL AND LTRIM(RTRIM(c.[${col}])) <> N'')`);
    } else if (tri === "no") {
      parts.push(`(c.[${col}] IS NULL OR LTRIM(RTRIM(c.[${col}])) = N'')`);
    }
  };

  eqNum("cityId", "c.CityID", f.cityId);
  eqNum("provinceId", "city.ProvinceId", f.provinceId);
  triBit("isEnabled", "CAST(c.IsEnabled AS bit)", f.isEnabled);
  hasText("IBN", f.hasIbn);
  hasText("Account", f.hasAccount);
  hasText("NationalId", f.hasNationalId);

  return { where: parts.join(" AND "), join };
}

async function fetchLiveCentersPage(opts: {
  page: number;
  pageSize: number;
  q?: string;
  filters?: CenterListFilters;
}): Promise<{
  ids: number[];
  total: number;
  map: Map<number, Record<string, string | null>>;
}> {
  await ensureActiveTarget();
  const pool = await getReadPool();
  const sqlMod = await import("mssql");
  const pageSize = opts.pageSize;
  const page = Math.max(1, opts.page);
  const offset = (page - 1) * pageSize;

  const filters: CenterListFilters = {
    ...DEFAULT_CENTER_FILTERS,
    ...(opts.filters || {}),
    q: (opts.filters?.q ?? opts.q ?? "").trim(),
  };

  const countReq = pool.request();
  const pageReq = pool.request();
  const boundCount = bindCenterFilters(countReq, sqlMod, filters);
  const boundPage = bindCenterFilters(pageReq, sqlMod, filters);
  const where = boundPage.where;
  const join = boundPage.join;
  // keep count in sync
  void boundCount;

  pageReq.input("offset", sqlMod.Int, offset);
  pageReq.input("pageSize", sqlMod.Int, pageSize);
  const browseCols = [
    "CenterId",
    "CenterTitle",
    "IsEnabled",
    "IBN",
    "NationalId",
    "Account",
    "Tel",
    "CityID",
    "Address",
    "BankId",
  ] as const;
  const cols = [
    ...browseCols.map((c) => `c.[${c}]`),
    "city.CityTitle AS CityTitle",
    "prov.ProvinceTitle AS ProvinceTitle",
    "city.ProvinceId AS ProvinceId",
  ].join(", ");

  const fromSql = `
    FROM dbo.Center AS c WITH (NOLOCK)
    ${join}
    WHERE ${where}
  `;

  const [countRs, rs] = await Promise.all([
    countReq.query(`SELECT COUNT_BIG(1) AS Total ${fromSql}`),
    pageReq.query(`
      SELECT ${cols}
      ${fromSql}
      ORDER BY c.CenterId
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `),
  ]);

  const total = Number(
    (countRs.recordset[0] as { Total?: number } | undefined)?.Total || 0,
  );

  const map = new Map<number, Record<string, string | null>>();
  const ids: number[] = [];
  for (const row of rs.recordset as Record<string, unknown>[]) {
    const id = Number(row.CenterId);
    if (!Number.isFinite(id)) continue;
    ids.push(id);
    const payload = payloadFromRow(row);
    payload.CityTitle = normVal(row.CityTitle);
    payload.ProvinceTitle = normVal(row.ProvinceTitle);
    payload.ProvinceId = normVal(row.ProvinceId);
    map.set(id, payload);
  }
  return { ids, total, map };
}

export async function listCenterProvinces(): Promise<
  Array<{ id: number; title: string }>
> {
  await ensureActiveTarget();
  const pool = await getReadPool();
  const rs = await pool.request().query(`
    SELECT p.ProvinceId AS id, p.ProvinceTitle AS title
    FROM dbo.Province AS p WITH (NOLOCK)
    ORDER BY p.ProvinceTitle
  `);
  return (rs.recordset as { id: number; title: string }[])
    .map((r) => ({
      id: Number(r.id),
      title: String(r.title || ""),
    }))
    .filter((r) => Number.isFinite(r.id) && r.title);
}

export async function listCenterCities(provinceId?: number | null): Promise<
  Array<{ id: number; title: string; provinceId: number }>
> {
  await ensureActiveTarget();
  const pool = await getReadPool();
  const sqlMod = await import("mssql");
  const req = pool.request();
  let where = "1=1";
  if (provinceId != null && Number.isFinite(provinceId)) {
    req.input("pid", sqlMod.BigInt, provinceId);
    where = "c.ProvinceId = @pid";
  }
  const rs = await req.query(`
    SELECT TOP 500
      c.CityId AS id,
      c.CityTitle AS title,
      c.ProvinceId AS provinceId
    FROM dbo.City AS c WITH (NOLOCK)
    WHERE ${where}
    ORDER BY c.CityTitle
  `);
  return (rs.recordset as { id: number; title: string; provinceId: number }[])
    .map((r) => ({
      id: Number(r.id),
      title: String(r.title || ""),
      provinceId: Number(r.provinceId),
    }))
    .filter((r) => Number.isFinite(r.id) && r.title);
}

/** Autocomplete suggestions across center columns. */
export async function suggestCenters(qRaw: string, limit = 12): Promise<
  Array<{
    CenterId: number;
    CenterTitle: string;
    ProvinceTitle: string | null;
    CityTitle: string | null;
    IBN: string | null;
    NationalId: string | null;
    Account: string | null;
    label: string;
  }>
> {
  const q = qRaw.trim();
  if (q.length < 1) return [];
  await ensureActiveTarget();
  const pool = await getReadPool();
  const sqlMod = await import("mssql");
  const req = pool.request();
  req.input("q", sqlMod.NVarChar, `%${q}%`);
  req.input("n", sqlMod.Int, Math.min(30, Math.max(5, limit)));
  const asNum = Number(q);
  if (Number.isFinite(asNum) && /^\d+$/.test(q)) {
    req.input("qid", sqlMod.BigInt, asNum);
  }
  const idClause =
    Number.isFinite(asNum) && /^\d+$/.test(q) ? "OR c.CenterId = @qid" : "";
  const rs = await req.query(`
    SELECT TOP (@n)
      c.CenterId,
      c.CenterTitle,
      city.CityTitle,
      prov.ProvinceTitle,
      c.IBN,
      c.NationalId,
      c.Account
    FROM dbo.Center AS c WITH (NOLOCK)
    LEFT JOIN dbo.City AS city WITH (NOLOCK) ON city.CityId = c.CityID
    LEFT JOIN dbo.Province AS prov WITH (NOLOCK) ON prov.ProvinceId = city.ProvinceId
    WHERE
      c.CenterTitle LIKE @q
      OR c.IBN LIKE @q
      OR c.NationalId LIKE @q
      OR c.Account LIKE @q
      OR c.Tel LIKE @q
      OR c.Address LIKE @q
      OR city.CityTitle LIKE @q
      OR prov.ProvinceTitle LIKE @q
      OR CONVERT(nvarchar(30), c.CenterId) LIKE @q
      ${idClause}
    ORDER BY c.CenterTitle
  `);
  return (rs.recordset as Record<string, unknown>[]).map((r) => {
    const CenterId = Number(r.CenterId);
    const CenterTitle = String(r.CenterTitle || "");
    const ProvinceTitle =
      r.ProvinceTitle == null ? null : String(r.ProvinceTitle);
    const CityTitle = r.CityTitle == null ? null : String(r.CityTitle);
    const IBN = r.IBN == null ? null : String(r.IBN);
    const NationalId = r.NationalId == null ? null : String(r.NationalId);
    const Account = r.Account == null ? null : String(r.Account);
    const bits = [
      CenterTitle,
      ProvinceTitle,
      CityTitle,
      IBN,
      NationalId,
      Account,
    ].filter(Boolean);
    return {
      CenterId,
      CenterTitle,
      ProvinceTitle,
      CityTitle,
      IBN,
      NationalId,
      Account,
      label: `#${CenterId} — ${bits.join(" · ")}`,
    };
  });
}

/** Fast Center table browse — ops DB only, no App DB / snapshots. */
export async function browseCentersTable(opts?: {
  page?: number;
  pageSize?: number;
  q?: string;
  filters?: CenterListFilters;
}): Promise<{
  ok: true;
  compare: false;
  db: string;
  dbLabel: string;
  rows: CenterChangeRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  message: string | null;
}> {
  const pageSize = Math.min(
    100,
    Math.max(1, opts?.pageSize || CENTER_CHANGES_PAGE_SIZE),
  );
  const pageReq = Math.max(1, opts?.page || 1);
  const paged = await fetchLiveCentersPage({
    page: pageReq,
    pageSize,
    q: opts?.q,
    filters: opts?.filters,
  });
  const rows = paged.ids.map((id) => ({
    ...rowFromPayloads(id, null, paged.map.get(id) || null),
    kind: "unchanged" as const,
    changedFields: [] as string[],
    changes: [] as FieldChange[],
  }));
  const totalPages = Math.max(1, Math.ceil(paged.total / pageSize) || 1);
  return {
    ok: true,
    compare: false,
    db: getDbTarget(),
    dbLabel: getActiveDbLabel(),
    rows,
    page: Math.min(totalPages, pageReq),
    pageSize,
    total: paged.total,
    totalPages,
    message: null,
  };
}

export async function listCenterSnapshots(limit = 50): Promise<CenterSnapshotMeta[]> {
  await ensureCenterSnapshotSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("n", sql.Int, Math.min(200, Math.max(1, limit)));
  const rs = await req.query(`
    SELECT TOP (@n)
      Id, Version, TakenAt, SourceHost, SourceDatabase, SourceTarget, TakenBy, [RowCount], Note
    FROM dbo.CenterSnapshot WITH (NOLOCK)
    ORDER BY Version DESC, Id DESC
  `);
  return (rs.recordset as Record<string, unknown>[]).map(mapSnapshotMeta);
}

export async function getLatestSnapshotMeta(): Promise<CenterSnapshotMeta | null> {
  const list = await listCenterSnapshots(1);
  return list[0] || null;
}

/** Resolve baseline snapshot for a calendar day (YYYY-MM-DD). */
export async function findBaselineSnapshotForSince(
  sinceYmd: string,
): Promise<CenterSnapshotMeta | null> {
  const versions = await listCenterSnapshots(200);
  return pickBaselineSnapshotForSince(versions, sinceYmd);
}

export async function getSnapshotMetaById(
  id: number,
): Promise<CenterSnapshotMeta | null> {
  await ensureCenterSnapshotSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("id", sql.BigInt, id);
  const rs = await req.query(`
    SELECT Id, Version, TakenAt, SourceHost, SourceDatabase, SourceTarget, TakenBy, [RowCount], Note
    FROM dbo.CenterSnapshot WITH (NOLOCK)
    WHERE Id = @id
  `);
  const r = rs.recordset[0] as Record<string, unknown> | undefined;
  return r ? mapSnapshotMeta(r) : null;
}

async function fetchSnapshotCenterIds(snapshotId: number): Promise<number[]> {
  await ensureCenterSnapshotSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("id", sql.BigInt, snapshotId);
  const rs = await req.query(`
    SELECT CenterId
    FROM dbo.CenterSnapshotRow WITH (NOLOCK)
    WHERE SnapshotId = @id
    ORDER BY CenterId
  `);
  return (rs.recordset as { CenterId: number }[])
    .map((r) => Number(r.CenterId))
    .filter((n) => Number.isFinite(n));
}

async function loadSnapshotPayloadsByIds(
  snapshotId: number,
  ids: number[],
): Promise<Map<number, Record<string, string | null>>> {
  const map = new Map<number, Record<string, string | null>>();
  if (!ids.length) return map;
  await ensureCenterSnapshotSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const chunkSize = 200;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const req = pool.request();
    req.input("snap", sql.BigInt, snapshotId);
    const params = chunk
      .map((id, idx) => {
        req.input(`id${idx}`, sql.BigInt, id);
        return `@id${idx}`;
      })
      .join(", ");
    const rs = await req.query(`
      SELECT CenterId, PayloadJson
      FROM dbo.CenterSnapshotRow WITH (NOLOCK)
      WHERE SnapshotId = @snap AND CenterId IN (${params})
    `);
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
  }
  return map;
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
    const row = rowFromPayloads(
      id,
      previous.get(id) || null,
      current.get(id) || null,
    );
    if (row.kind !== "unchanged") rows.push(row);
  }
  const order: Record<CenterChangeKind, number> = {
    added: 0,
    deleted: 1,
    updated: 2,
    unchanged: 3,
  };
  rows.sort(
    (a, b) =>
      order[a.kind] - order[b.kind] ||
      a.CenterTitle.localeCompare(b.CenterTitle, "fa") ||
      a.CenterId - b.CenterId,
  );
  return rows;
}

function pageIds<T>(items: T[], page: number, pageSize: number) {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);
  const p = Math.min(totalPages, Math.max(1, page));
  const slice = items.slice((p - 1) * pageSize, p * pageSize);
  return { slice, total, totalPages, page: p };
}

async function computeChangeIdSets(opts: {
  fromId: number;
  toLive: boolean;
  toSnapshotId?: number;
}): Promise<{ added: number[]; deleted: number[]; updated: number[] }> {
  const cacheKey = `${opts.fromId}:${opts.toLive ? "live" : opts.toSnapshotId}`;
  const hit = updatedIdsCache.get(cacheKey);
  if (hit && Date.now() - hit.at < UPDATED_CACHE_MS) {
    return { added: hit.added, deleted: hit.deleted, updated: hit.ids };
  }

  const fromIds = await cachedSnapshotCenterIds(opts.fromId);
  const fromSet = new Set(fromIds);

  let toMap: Map<number, Record<string, string | null>>;
  let toIds: number[];

  if (opts.toLive) {
    toIds = await cachedLiveCenterIds();
    // Load live payloads only for intersection + we'll detect updates in chunks
    toMap = new Map();
  } else {
    toMap = await loadSnapshotPayloads(opts.toSnapshotId!);
    toIds = [...toMap.keys()];
  }

  const toSet = new Set(toIds);
  const added = toIds.filter((id) => !fromSet.has(id));
  const deleted = fromIds.filter((id) => !toSet.has(id));
  const intersection = toIds.filter((id) => fromSet.has(id));

  const fromPayloads = await loadSnapshotPayloadsByIds(opts.fromId, intersection);
  const updated: number[] = [];

  if (opts.toLive) {
    const chunkSize = 300;
    for (let i = 0; i < intersection.length; i += chunkSize) {
      const chunk = intersection.slice(i, i + chunkSize);
      const liveChunk = await fetchLiveCentersByIds(chunk);
      for (const id of chunk) {
        const prev = fromPayloads.get(id) || null;
        const curr = liveChunk.get(id) || null;
        if (prev && curr && allFieldChanges(prev, curr).length) {
          updated.push(id);
        }
      }
    }
  } else {
    for (const id of intersection) {
      const prev = fromPayloads.get(id) || null;
      const curr = toMap.get(id) || null;
      if (prev && curr && allFieldChanges(prev, curr).length) {
        updated.push(id);
      }
    }
  }

  updatedIdsCache.set(cacheKey, {
    at: Date.now(),
    ids: updated,
    added,
    deleted,
  });
  return { added, deleted, updated };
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

  const verRs = await app.request().query(`
    SELECT ISNULL(MAX(Version), 0) + 1 AS NextVersion
    FROM dbo.CenterSnapshot WITH (UPDLOCK, HOLDLOCK)
  `);
  const nextVersion = Number(
    (verRs.recordset[0] as { NextVersion?: number } | undefined)?.NextVersion ||
      1,
  );

  const hdr = app.request();
  hdr.input("ver", sql.Int, nextVersion);
  hdr.input("host", sql.NVarChar, host.slice(0, 100));
  hdr.input("db", sql.NVarChar, (database || "").slice(0, 100));
  hdr.input("target", sql.NVarChar, target);
  hdr.input("by", sql.NVarChar, (opts?.actor || "").slice(0, 100) || null);
  hdr.input("n", sql.Int, live.size);
  hdr.input("note", sql.NVarChar, (opts?.note || "").slice(0, 400) || null);
  const hdrRs = await hdr.query(`
    INSERT INTO dbo.CenterSnapshot (
      Version, SourceHost, SourceDatabase, SourceTarget, TakenBy, [RowCount], Note
    )
    OUTPUT INSERTED.Id, INSERTED.Version, INSERTED.TakenAt, INSERTED.SourceHost,
           INSERTED.SourceDatabase, INSERTED.SourceTarget, INSERTED.TakenBy,
           INSERTED.[RowCount], INSERTED.Note
    VALUES (@ver, @host, @db, @target, @by, @n, @note);
  `);
  const inserted = hdrRs.recordset[0] as Record<string, unknown>;
  const snapshotId = Number(inserted.Id);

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

  updatedIdsCache.clear();
  idListCache.clear();

  void writeAppAudit({
    actor: opts?.actor,
    action: "center-snapshot",
    entity: "CenterSnapshot",
    entityId: String(snapshotId),
    detail: { rowCount: live.size, source: db, version: nextVersion },
  });

  return mapSnapshotMeta(inserted);
}

function emptyResult(opts: {
  versions: CenterSnapshotMeta[];
  to: CenterSnapshotMeta | null;
  toLabel: string;
  toIsLive: boolean;
  pageSize: number;
  message: string;
  from?: CenterSnapshotMeta | null;
  fromLabel?: string;
}) {
  return {
    ok: true as const,
    db: getDbTarget(),
    dbLabel: getActiveDbLabel(),
    compare: true,
    from: opts.from ?? null,
    to: opts.to,
    toIsLive: opts.toIsLive,
    fromLabel: opts.fromLabel ?? "—",
    toLabel: opts.toLabel,
    baseline: opts.from ?? null,
    versions: opts.versions,
    summaries: { added: 0, deleted: 0, updated: 0, total: 0 },
    rows: [] as CenterChangeRow[],
    page: 1,
    pageSize: opts.pageSize,
    total: 0,
    totalPages: 1,
    message: opts.message,
  };
}

export async function runCenterChangesReport(opts?: {
  fromId?: number | null;
  toId?: number | "live" | null;
  snapshotId?: number;
  /** When false/omitted without fromId: browse Center table only (no version diff). */
  compare?: boolean;
  kind?: CenterChangeKind | "all";
  page?: number;
  pageSize?: number;
  q?: string;
}): Promise<{
  ok: true;
  db: string;
  dbLabel: string;
  compare: boolean;
  from: CenterSnapshotMeta | null;
  to: CenterSnapshotMeta | null;
  toIsLive: boolean;
  fromLabel: string;
  toLabel: string;
  baseline: CenterSnapshotMeta | null;
  versions: CenterSnapshotMeta[];
  summaries: { added: number; deleted: number; updated: number; total: number };
  rows: CenterChangeRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  message: string | null;
}> {
  const pageSize = Math.min(
    100,
    Math.max(1, opts?.pageSize || CENTER_CHANGES_PAGE_SIZE),
  );
  const pageReq = Math.max(1, opts?.page || 1);
  const kind = opts?.kind && opts.kind !== "all" ? opts.kind : "all";
  const q = (opts?.q || "").trim();

  const toIsLive = !(
    typeof opts?.toId === "number" && Number.isFinite(opts.toId)
  );

  const explicitFrom =
    opts?.fromId != null && Number.isFinite(opts.fromId)
      ? Number(opts.fromId)
      : opts?.snapshotId != null && Number.isFinite(opts.snapshotId)
        ? Number(opts.snapshotId)
        : null;

  const wantCompare = opts?.compare === true || explicitFrom != null;

  // Browse-only: ops DB page only — never touch App DB (that was the long load)
  if (!wantCompare && toIsLive) {
    const browse = await browseCentersTable({
      page: pageReq,
      pageSize,
      q,
    });
    return {
      ...browse,
      from: null,
      to: null,
      toIsLive: true,
      fromLabel: "—",
      toLabel: "وضعیت فعلی (زنده)",
      baseline: null,
      versions: [],
      summaries: { added: 0, deleted: 0, updated: 0, total: 0 },
    };
  }

  await ensureCenterSnapshotSchema();
  const versions = await listCenterSnapshots(100);

  let toMeta: CenterSnapshotMeta | null = null;
  let toLabel = "وضعیت فعلی (زنده)";
  if (!toIsLive) {
    toMeta = await getSnapshotMetaById(Number(opts!.toId));
    if (!toMeta) {
      return {
        ...emptyResult({
          versions,
          to: null,
          toLabel: "—",
          toIsLive: false,
          pageSize,
          message: "نسخه مقصد یافت نشد.",
        }),
        compare: false,
      };
    }
    toLabel = `نسخه ${toMeta.version} (#${toMeta.id})`;
  }

  // Browse a saved snapshot as a plain table (still needs App DB)
  if (!wantCompare && toMeta) {
    const allIds = await cachedSnapshotCenterIds(toMeta.id);
    let idList = allIds;
    if (q) {
      const qLower = q.toLowerCase();
      const qNum = Number(q);
      const payloads = await loadSnapshotPayloadsByIds(toMeta.id, allIds);
      idList = allIds.filter((id) => {
        if (Number.isFinite(qNum) && id === qNum) return true;
        const p = payloads.get(id);
        const title = centerTitleOf(p).toLowerCase();
        if (title.includes(qLower)) return true;
        return Object.values(p || {}).some(
          (v) => v && String(v).toLowerCase().includes(qLower),
        );
      });
    }
    const paged = pageIds(idList, pageReq, pageSize);
    const map = await loadSnapshotPayloadsByIds(toMeta.id, paged.slice);
    const browseRows = paged.slice.map((id) => ({
      ...rowFromPayloads(id, null, map.get(id) || null),
      kind: "unchanged" as const,
      changedFields: [],
      changes: [],
    }));
    return {
      ok: true,
      db: getDbTarget(),
      dbLabel: getActiveDbLabel(),
      compare: false,
      from: null,
      to: toMeta,
      toIsLive: false,
      fromLabel: "—",
      toLabel,
      baseline: null,
      versions,
      summaries: { added: 0, deleted: 0, updated: 0, total: 0 },
      rows: browseRows,
      page: paged.page,
      pageSize,
      total: paged.total,
      totalPages: paged.totalPages,
      message: null,
    };
  }

  let fromIdOpt: number | null = explicitFrom;
  if (fromIdOpt == null) {
    if (toMeta) {
      const idx = versions.findIndex((v) => v.id === toMeta!.id);
      fromIdOpt = idx >= 0 && versions[idx + 1] ? versions[idx + 1].id : null;
    } else {
      fromIdOpt = versions[0]?.id ?? null;
    }
  }

  if (fromIdOpt == null) {
    if (!toIsLive) {
      return {
        ...emptyResult({
          versions,
          to: toMeta,
          toLabel,
          toIsLive: false,
          pageSize,
          message:
            "نسخه قبلی برای مقایسه نیست. یک نسخه جدید ثبت کنید یا نسخه دیگری انتخاب کنید.",
        }),
        compare: true,
      };
    }
    const paged = await fetchLiveCentersPage({
      page: pageReq,
      pageSize,
      q,
    });
    const browseRows = paged.ids.map((id) => ({
      ...rowFromPayloads(id, null, paged.map.get(id) || null),
      kind: "unchanged" as const,
      changedFields: [],
      changes: [],
    }));
    const totalPages = Math.max(1, Math.ceil(paged.total / pageSize) || 1);
    return {
      ok: true,
      db: getDbTarget(),
      dbLabel: getActiveDbLabel(),
      compare: true,
      from: null,
      to: null,
      toIsLive: true,
      fromLabel: "—",
      toLabel,
      baseline: null,
      versions,
      summaries: { added: 0, deleted: 0, updated: 0, total: 0 },
      rows: browseRows,
      page: Math.min(totalPages, pageReq),
      pageSize,
      total: paged.total,
      totalPages,
      message:
        "هنوز نسخه‌ای ثبت نشده — ابتدا «ثبت نسخه جدید» را بزنید.",
    };
  }

  const fromMeta = await getSnapshotMetaById(fromIdOpt);
  if (!fromMeta) {
    return emptyResult({
      versions,
      to: toMeta,
      toLabel,
      toIsLive,
      pageSize,
      message: "نسخه مبدأ یافت نشد.",
      from: null,
    });
  }
  const fromLabel = `نسخه ${fromMeta.version} (#${fromMeta.id})`;

  if (!toIsLive && toMeta && toMeta.id === fromMeta.id) {
    return emptyResult({
      versions,
      to: toMeta,
      toLabel,
      toIsLive: false,
      pageSize,
      message: "نسخه مبدأ و مقصد یکسان است.",
      from: fromMeta,
      fromLabel,
    });
  }

  // Fast path: browse all live centers with SQL pagination + per-page diff only
  if (toIsLive && kind === "all") {
    const paged = await fetchLiveCentersPage({
      page: pageReq,
      pageSize,
      q,
    });
    const fromPayloads = await loadSnapshotPayloadsByIds(
      fromMeta.id,
      paged.ids,
    );
    const rows = paged.ids.map((id) =>
      rowFromPayloads(
        id,
        fromPayloads.get(id) || null,
        paged.map.get(id) || null,
      ),
    );

    // ID-only added/deleted (fast). Updated count from cache if warm; else leave 0
    // until user opens the «ویرایش‌شده» filter (full scan runs there).
    const fromIds = await cachedSnapshotCenterIds(fromMeta.id);
    const liveIds = await cachedLiveCenterIds();
    const fromSet = new Set(fromIds);
    const liveSet = new Set(liveIds);
    const addedN = liveIds.filter((id) => !fromSet.has(id)).length;
    const deletedN = fromIds.filter((id) => !liveSet.has(id)).length;
    const cacheKey = `${fromMeta.id}:live`;
    const cached = updatedIdsCache.get(cacheKey);
    const updatedN =
      cached && Date.now() - cached.at < UPDATED_CACHE_MS
        ? cached.ids.length
        : 0;

    const summaries = {
      added: addedN,
      deleted: deletedN,
      updated: updatedN,
      total: addedN + deletedN + updatedN,
    };
    const totalPages = Math.max(1, Math.ceil(paged.total / pageSize) || 1);
    return {
      ok: true,
      db: getDbTarget(),
      dbLabel: getActiveDbLabel(),
      compare: true,
      from: fromMeta,
      to: null,
      toIsLive: true,
      fromLabel,
      toLabel,
      baseline: fromMeta,
      versions,
      summaries,
      rows,
      page: Math.min(totalPages, pageReq),
      pageSize,
      total: paged.total,
      totalPages,
      message: null,
    };
  }

  // Filtered kinds or snapshot→snapshot: ID-set pagination
  const sets = await computeChangeIdSets({
    fromId: fromMeta.id,
    toLive: toIsLive,
    toSnapshotId: toMeta?.id,
  });

  let idList: number[] = [];
  if (kind === "added") idList = sets.added;
  else if (kind === "deleted") idList = sets.deleted;
  else if (kind === "updated") idList = sets.updated;
  else if (kind === "unchanged") {
    const changed = new Set([
      ...sets.added,
      ...sets.deleted,
      ...sets.updated,
    ]);
    const toIds = toIsLive
      ? await cachedLiveCenterIds()
      : await cachedSnapshotCenterIds(toMeta!.id);
    idList = toIds.filter((id) => !changed.has(id));
  } else {
    // all for snapshot target: all to-side ids
    idList = toIsLive
      ? await cachedLiveCenterIds()
      : await cachedSnapshotCenterIds(toMeta!.id);
  }

  if (q) {
    const qLower = q.toLowerCase();
    const qNum = Number(q);
    // Narrow by loading titles for candidate ids in chunks is heavy;
    // for filtered lists (usually small) load payloads and filter.
    if (idList.length <= 2000) {
      const prevMap = await loadSnapshotPayloadsByIds(fromMeta.id, idList);
      const currMap = toIsLive
        ? await fetchLiveCentersByIds(idList)
        : await loadSnapshotPayloadsByIds(toMeta!.id, idList);
      idList = idList.filter((id) => {
        if (Number.isFinite(qNum) && id === qNum) return true;
        const title = centerTitleOf(
          currMap.get(id) || prevMap.get(id) || null,
        ).toLowerCase();
        if (title.includes(qLower)) return true;
        const payload = currMap.get(id) || prevMap.get(id);
        if (!payload) return String(id).includes(q);
        return Object.values(payload).some(
          (v) => v && String(v).toLowerCase().includes(qLower),
        );
      });
    } else {
      idList = idList.filter(
        (id) =>
          String(id).includes(q) ||
          (Number.isFinite(qNum) && id === qNum),
      );
    }
  }

  idList.sort((a, b) => a - b);
  const paged = pageIds(idList, pageReq, pageSize);
  const pageIdList = paged.slice;

  const prevMap = await loadSnapshotPayloadsByIds(fromMeta.id, pageIdList);
  const currMap = toIsLive
    ? await fetchLiveCentersByIds(pageIdList)
    : await loadSnapshotPayloadsByIds(toMeta!.id, pageIdList);

  const rows = pageIdList.map((id) =>
    rowFromPayloads(id, prevMap.get(id) || null, currMap.get(id) || null),
  );

  const summaries = {
    added: sets.added.length,
    deleted: sets.deleted.length,
    updated: sets.updated.length,
    total: sets.added.length + sets.deleted.length + sets.updated.length,
  };

  return {
    ok: true,
    db: getDbTarget(),
    dbLabel: getActiveDbLabel(),
    compare: true,
    from: fromMeta,
    to: toMeta,
    toIsLive,
    fromLabel,
    toLabel,
    baseline: fromMeta,
    versions,
    summaries,
    rows,
    page: paged.page,
    pageSize,
    total: paged.total,
    totalPages: paged.totalPages,
    message:
      summaries.total === 0
        ? `بین ${fromLabel} و ${toLabel} تغییری نیست.`
        : null,
  };
}
