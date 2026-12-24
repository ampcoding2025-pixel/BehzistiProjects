import sql from "mssql";
import {
  getConfiguredDidbanDatabaseName,
  getConfiguredDidbanServerIp,
} from "@/lib/didban-sources";
import {
  analyzeDidbanTaxonomyPath,
  formatTaxonomyTree,
  type TaxonomyPathAnalysis,
  type TaxonomyTreeParts,
} from "@/lib/didban/taxonomy-path";

type Pool = sql.ConnectionPool;

let poolPromise: Promise<Pool> | null = null;

function decodeSqlPassword(): string {
  const b64 = String(process.env.DIDBAN_SQL_PASSWORD_B64 || "").trim();
  if (b64) {
    try {
      const decoded = Buffer.from(b64, "base64").toString("utf8");
      if (decoded) return decoded;
    } catch {
      /* fall through */
    }
  }
  let plain = String(process.env.DIDBAN_SQL_PASSWORD || "").trim();
  plain = plain.replace(/^['"]|['"]$/g, "");
  plain = plain.replace(/\\\$/g, "$").replace(/\$\$/g, "$");
  return plain;
}

/** Parse ADO / ODBC-ish connection string from DIDBAN_CONNECTION_STRING if set. */
function fromConnectionString(): sql.config | null {
  const raw = String(process.env.DIDBAN_CONNECTION_STRING || "").trim();
  if (!raw) return null;
  const parts: Record<string, string> = {};
  for (const chunk of raw.split(";")) {
    const idx = chunk.indexOf("=");
    if (idx <= 0) continue;
    const key = chunk.slice(0, idx).trim().toLowerCase();
    const val = chunk.slice(idx + 1).trim();
    if (key && val) parts[key] = val;
  }
  const server =
    parts.server || parts["data source"] || parts.datasource || "";
  const database =
    parts.database || parts["initial catalog"] || parts["initialcatalog"] || "";
  const user = parts.uid || parts["user id"] || parts.user || "";
  const password = parts.pwd || parts.password || "";
  if (!server || !database || !user || !password) return null;
  const portMatch = server.match(/,(\d+)\s*$/);
  const host = server.replace(/,(\d+)\s*$/, "").trim();
  return {
    server: host,
    port: portMatch ? Number(portMatch[1]) : 1433,
    database,
    user,
    password,
    options: {
      encrypt: /encrypt\s*=\s*yes|encrypt\s*=\s*true/i.test(raw),
      trustServerCertificate: /trustservercertificate\s*=\s*yes|true/i.test(raw),
      enableArithAbort: true,
      readOnlyIntent: true,
    },
    pool: { max: 3, min: 0, idleTimeoutMillis: 30_000 },
    requestTimeout: 25_000,
    connectionTimeout: 12_000,
  };
}

function sqlConfig(): sql.config {
  const fromCs = fromConnectionString();
  if (fromCs) return fromCs;

  const host = getConfiguredDidbanServerIp();
  const database = getConfiguredDidbanDatabaseName();
  const user = String(process.env.DIDBAN_SQL_USER || "").trim();
  const password = decodeSqlPassword();
  const port = Number(process.env.DIDBAN_SQL_PORT || 1433);
  if (!user || !password) {
    throw new Error(
      "DIDBAN_SQL_USER / DIDBAN_SQL_PASSWORD_B64 (or DIDBAN_CONNECTION_STRING) are not configured for live Didban reads.",
    );
  }
  return {
    server: host,
    port: Number.isFinite(port) ? port : 1433,
    database,
    user,
    password,
    options: {
      encrypt: process.env.DIDBAN_SQL_ENCRYPT === "true",
      trustServerCertificate: process.env.DIDBAN_SQL_TRUST_CERT !== "false",
      enableArithAbort: true,
      readOnlyIntent: true,
    },
    pool: { max: 3, min: 0, idleTimeoutMillis: 30_000 },
    requestTimeout: 25_000,
    connectionTimeout: 12_000,
  };
}

export async function getDidbanPool(): Promise<Pool> {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(sqlConfig())
      .connect()
      .catch((err) => {
        poolPromise = null;
        throw err;
      });
  }
  return poolPromise;
}

export type DidbanLiveCase = {
  cookieId: number;
  /** Citizen-facing tracking code (CookieTrackingNo). */
  trackingNo?: string;
  inquiryText: string;
  /** Real DB taxonomy for comparison with the model (final Cookie). */
  didbanTaxonomy: string;
  /** Zone › Nature › Group › Class › Subject */
  taxonomyTree?: string;
  subjectClassName?: string;
  subjectName?: string;
  subjectGroupName?: string;
  subjectNatureName?: string;
  zoneName?: string;
  departmentName?: string;
  visitorName: string;
  visitorContact: string;
  nationalCode?: string;
  requestDate?: string;
  /** CookieFlow-based staff initial vs corrected taxonomy. */
  taxonomyPath?: TaxonomyPathAnalysis;
};

/** Normalize IR phone / email for RTL-safe display (no misplaced +). */
function normalizeContactValue(raw: string): string {
  const v = raw.replace(/[\u200e\u200f\u202a-\u202e]/g, "").trim();
  if (!v) return "";
  if (v.includes("@")) return v.toLowerCase();
  // Digits only (and optional leading +) — strip spaces/dashes
  const compact = v.replace(/[\s\-()]/g, "");
  const digits = compact.replace(/^\+/, "").replace(/\D/g, "");
  if (digits.length < 7) return v;
  // 98xxxxxxxxxx → 0xxxxxxxxxx (local IR mobile/landline display)
  if (digits.startsWith("98") && digits.length >= 12) {
    return `0${digits.slice(2)}`;
  }
  if (digits.startsWith("9") && digits.length === 10) {
    return `0${digits}`;
  }
  if (digits.startsWith("0")) return digits;
  return digits;
}

function pickContact(row: Record<string, unknown>): string {
  const keys = [
    "InformerCellPhone1",
    "InformerCellPhone2",
    "InformerPhone1",
    "InformerPhone2",
    "InformerPhone3",
    "InformerCallerId",
    "InformerEmail",
    "InformerNationalCode",
  ];
  for (const key of keys) {
    const v = String(row[key] ?? "").trim();
    if (v) return normalizeContactValue(v);
  }
  return "";
}

function pickName(row: Record<string, unknown>): string {
  const first = String(row.InformerFirstName ?? "").trim();
  const last = String(row.InformerLastName ?? "").trim();
  const full = [first, last].filter(Boolean).join(" ").trim();
  if (full) return full;
  const nid = String(row.InformerNationalCode ?? "").trim();
  return nid ? `مراجع ${nid}` : "";
}

function pickInquiry(row: Record<string, unknown>): string {
  const caption = String(row.CookieCaption ?? "").trim();
  const text = String(row.CookieText ?? "").trim();
  if (caption && text && text !== caption) {
    return `${caption}\n${text}`.slice(0, 1500);
  }
  return (caption || text || "").slice(0, 1500);
}

const CASE_SELECT = `
  c.CookieId,
  CAST(c.CookieTrackingNo AS nvarchar(32)) AS CookieTrackingNo,
  c.CookieCaption,
  c.CookieText,
  CONVERT(char(10), c.CookieTime, 23) AS RequestDate,
  sc.SubjectClassName,
  s.SubjectName,
  sg.SubjectGroupName,
  sn.SubjectNatureName,
  z.ZoneName,
  d.DepartmentName,
  i.InformerFirstName,
  i.InformerLastName,
  i.InformerNationalCode,
  CAST(i.InformerCellPhone1 AS nvarchar(64)) AS InformerCellPhone1,
  CAST(i.InformerCellPhone2 AS nvarchar(64)) AS InformerCellPhone2,
  CAST(i.InformerPhone1 AS nvarchar(64)) AS InformerPhone1,
  CAST(i.InformerPhone2 AS nvarchar(64)) AS InformerPhone2,
  CAST(i.InformerPhone3 AS nvarchar(64)) AS InformerPhone3,
  CAST(i.InformerCallerId AS nvarchar(64)) AS InformerCallerId,
  CAST(i.InformerEmail AS nvarchar(128)) AS InformerEmail
`;

const CASE_FROM = `
  FROM dbo.Cookie c WITH (NOLOCK)
  INNER JOIN dbo.Inform i WITH (NOLOCK) ON i.CookieId = c.CookieId
  LEFT JOIN dbo.SubjectClass sc WITH (NOLOCK)
    ON sc.SubjectClassId = c.SubjectClassId
  LEFT JOIN dbo.Subject s WITH (NOLOCK) ON s.SubjectId = c.SubjectId
  LEFT JOIN dbo.SubjectGroup sg WITH (NOLOCK)
    ON sg.SubjectGroupId = c.SubjectGroupId
  LEFT JOIN dbo.SubjectNature sn WITH (NOLOCK)
    ON sn.SubjectNatureId = c.SubjectNatureId
  LEFT JOIN dbo.Zone z WITH (NOLOCK) ON z.ZoneId = c.ZoneId
  LEFT JOIN dbo.Department d WITH (NOLOCK)
    ON d.DepartmentId = c.DepartmentId
`;

const CASE_FILLED = `
  c.CookieTypeId = 1
  AND LEN(LTRIM(RTRIM(ISNULL(c.CookieCaption, N'')))) > 3
  AND LEN(LTRIM(RTRIM(ISNULL(i.InformerFirstName, N'')))) > 1
  AND (
    LEN(LTRIM(RTRIM(ISNULL(CAST(i.InformerCellPhone1 AS nvarchar(64)), N'')))) > 5
    OR LEN(LTRIM(RTRIM(ISNULL(CAST(i.InformerPhone1 AS nvarchar(64)), N'')))) > 5
    OR LEN(LTRIM(RTRIM(ISNULL(CAST(i.InformerCallerId AS nvarchar(64)), N'')))) > 5
  )
`;

export type DidbanSubjectCategory = {
  subjectId: number;
  subjectName: string;
  count: number;
};

/**
 * Top Subject names for HITL dropdown.
 * Sorted by case count (highest first).
 * Default period: last `months` on Cookie.CookieTime (not all-time).
 */
export async function listDidbanSubjectCategories(
  limit = 60,
  months = 24,
): Promise<DidbanSubjectCategory[]> {
  const pool = await getDidbanPool();
  const result = await pool
    .request()
    .input("limit", sql.Int, Math.min(120, Math.max(5, limit)))
    .input("months", sql.Int, Math.min(120, Math.max(1, months)))
    .query(`
      SELECT TOP (@limit)
        s.SubjectId,
        s.SubjectName,
        COUNT_BIG(*) AS Cnt
      FROM dbo.Cookie c WITH (NOLOCK)
      INNER JOIN dbo.Inform i WITH (NOLOCK) ON i.CookieId = c.CookieId
      INNER JOIN dbo.Subject s WITH (NOLOCK) ON s.SubjectId = c.SubjectId
      WHERE ${CASE_FILLED}
        AND LEN(LTRIM(RTRIM(ISNULL(s.SubjectName, N'')))) > 1
        AND c.CookieTime >= DATEADD(month, -@months, GETDATE())
      GROUP BY s.SubjectId, s.SubjectName
      ORDER BY COUNT_BIG(*) DESC, s.SubjectName ASC
    `);
  return (result.recordset as Array<Record<string, unknown>>)
    .map((r) => ({
      subjectId: Number(r.SubjectId),
      subjectName: String(r.SubjectName ?? "").trim(),
      count: Number(r.Cnt || 0),
    }))
    .filter((x) => x.subjectName)
    .sort((a, b) => b.count - a.count || a.subjectName.localeCompare(b.subjectName, "fa"));
}

/**
 * Random successful-path style Cookie from live DidehbanDb (Inform + taxonomy).
 * Optional subjectName → random only within that Subject category.
 */
export async function fetchRandomDidbanLiveCase(opts?: {
  subjectName?: string;
}): Promise<DidbanLiveCase> {
  const pool = await getDidbanPool();
  const subjectFilter = (opts?.subjectName || "").trim();
  let row: Record<string, unknown> | null = null;

  if (subjectFilter) {
    const bySubject = await pool
      .request()
      .input("subjectName", sql.NVarChar(400), subjectFilter)
      .query(`
        SELECT TOP 1 ${CASE_SELECT}
        ${CASE_FROM}
        WHERE ${CASE_FILLED}
          AND s.SubjectName = @subjectName
        ORDER BY NEWID()
      `);
    row = (bySubject.recordset[0] as Record<string, unknown>) || null;
    if (!row) {
      throw new Error(
        `No filled Didban case found for subject «${subjectFilter}».`,
      );
    }
  } else {
    const maxResult = await pool.request().query<{ MaxId: number | null }>(`
      SELECT MAX(CookieId) AS MaxId
      FROM dbo.Cookie WITH (NOLOCK)
      WHERE CookieTypeId = 1
    `);
    const maxId = Number(maxResult.recordset[0]?.MaxId || 0);
    if (!maxId) {
      throw new Error("Didban Cookie table returned no rows.");
    }

    for (let attempt = 0; attempt < 10 && !row; attempt += 1) {
      const seed = 1 + Math.floor(Math.random() * maxId);
      const result = await pool
        .request()
        .input("seed", sql.Int, seed)
        .query(`
          SELECT TOP 1 ${CASE_SELECT}
          ${CASE_FROM}
          WHERE ${CASE_FILLED}
            AND c.CookieId >= @seed
          ORDER BY c.CookieId ASC
        `);
      if (result.recordset[0]) {
        row = result.recordset[0] as Record<string, unknown>;
      }
    }

    if (!row) {
      const fallback = await pool.request().query(`
        SELECT TOP 1 ${CASE_SELECT}
        ${CASE_FROM}
        WHERE ${CASE_FILLED}
        ORDER BY NEWID()
      `);
      row = (fallback.recordset[0] as Record<string, unknown>) || null;
    }
  }

  if (!row) {
    throw new Error(
      "Could not find a filled Didban Cookie+Inform row. Check SQL access to DidehbanDb.",
    );
  }

  const visitorName = pickName(row);
  const visitorContact = pickContact(row);
  const inquiryText = pickInquiry(row);
  if (!inquiryText) {
    throw new Error("Selected Didban cookie has empty caption/text.");
  }
  if (!visitorName || !visitorContact) {
    throw new Error(
      "Selected Didban informer is missing name or contact — try again.",
    );
  }

  const subjectClassName = String(row.SubjectClassName ?? "").trim() || undefined;
  const subjectName = String(row.SubjectName ?? "").trim() || undefined;
  const subjectGroupName = String(row.SubjectGroupName ?? "").trim() || undefined;
  const subjectNatureName =
    String(row.SubjectNatureName ?? "").trim() || undefined;
  const zoneName = String(row.ZoneName ?? "").trim() || undefined;
  const departmentName = String(row.DepartmentName ?? "").trim() || undefined;
  const treeParts: TaxonomyTreeParts = {
    zoneName,
    subjectNatureName,
    subjectGroupName,
    subjectClassName,
    subjectName,
  };
  const taxonomyTree = formatTaxonomyTree(treeParts) || undefined;
  const didbanTaxonomy =
    [subjectClassName, subjectName].filter(Boolean).join(" · ") ||
    taxonomyTree ||
    "نامشخص";

  const cookieId = Number(row.CookieId);
  const trackingNo = String(row.CookieTrackingNo ?? "").trim() || undefined;
  let taxonomyPath: TaxonomyPathAnalysis | undefined;
  try {
    taxonomyPath = await analyzeDidbanTaxonomyPath({
      cookieId,
      finalTreeParts: treeParts,
      finalDepartmentName: departmentName,
    });
  } catch (err) {
    console.warn("[didban-sql] taxonomy path analysis failed", err);
  }

  return {
    cookieId,
    trackingNo,
    inquiryText,
    didbanTaxonomy,
    taxonomyTree,
    subjectClassName,
    subjectName,
    subjectGroupName,
    subjectNatureName,
    zoneName,
    departmentName,
    visitorName,
    visitorContact,
    nationalCode: String(row.InformerNationalCode ?? "").trim() || undefined,
    requestDate: String(row.RequestDate ?? "").trim() || undefined,
    taxonomyPath,
  };
}
