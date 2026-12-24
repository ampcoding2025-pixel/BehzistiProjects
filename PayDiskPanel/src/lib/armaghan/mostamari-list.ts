import { getReadPool, getSqlTypes } from "@/lib/db/pool";
import type { ArmaghanTxnListItem, TriFilter } from "@/lib/armaghan/inspect";
import { inferStage, resolveRegistrarLabel } from "@/lib/armaghan/inspect";
import { MOSTAMARI_KY_BY_TYPE } from "@/lib/auth/disk-types";
import { formatTxnTitleFa } from "@/lib/format";

export type MostamariListFilters = {
  q?: string;
  page?: number;
  pageSize?: number;
  approvedOnly?: boolean;
  /** Not yet accepted (draft) */
  draftOnly?: boolean;
  /** mst-base, mst-hadafmandi, … */
  typeIds?: string[] | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  hasBank?: TriFilter;
  hasPeopleList?: TriFilter;
  registrar?: string | null;
  /**
   * Panel login — when type ACL filters by Ky, also keep this user's
   * unapproved drafts (Ky IS NULL) visible. Create leaves Ky null until approve.
   */
  draftOwnerUserId?: string | null;
  transactionIds?: number[] | null;
};

/** Name join only when search needs it — avoids COUNT inflation on MappedPersonnel. */
const REG_JOINS = `
  LEFT JOIN dbo.[User] ru ON ru.ID = t.UserRegistrarId
  OUTER APPLY (
    SELECT TOP 1
      NULLIF(LTRIM(RTRIM(ISNULL(per.FirstName, N'') + N' ' + ISNULL(per.LastName, N''))), N'') AS RegistrarName
    FROM dbo.MappedPersonnel mp WITH (NOLOCK)
    INNER JOIN dbo.Personnel per WITH (NOLOCK) ON per.Id = mp.PersonnelId
    WHERE mp.UserId = ru.ID
  ) rnm
`;

const REG_NAME = `rnm.RegistrarName`;

function withQueryTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          new Error(
            `${label} timed out after ${Math.round(ms / 1000)}s — try fewer filters or lab/replica`,
          ),
        ),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function listMostamariTransactions(opts: MostamariListFilters) {
  const pageSize = Math.min(50, Math.max(1, opts.pageSize || 10));
  const page = Math.max(1, opts.page || 1);
  const q = (opts.q || "").trim();
  const dateFrom = (opts.dateFrom || "").trim() || null;
  const dateTo = (opts.dateTo || "").trim() || null;
  const registrar = (opts.registrar || "").trim() || null;
  const draftOwnerUserId = (opts.draftOwnerUserId || "").trim() || null;
  const typeIds = [
    ...new Set((opts.typeIds || []).map((s) => String(s).trim()).filter(Boolean)),
  ];
  const kys = typeIds
    .map((id) => MOSTAMARI_KY_BY_TYPE[id])
    .filter(Boolean) as string[];

  const needsRegJoin = !!(q || registrar || draftOwnerUserId);

  const idList = Array.isArray(opts.transactionIds)
    ? [...new Set(opts.transactionIds.map((id) => Math.trunc(Number(id))).filter((id) => id > 0))]
    : null;
  if (idList && idList.length === 0) {
    return { items: [], total: 0, page, pageSize, totalPages: 1 };
  }

  const clauses: string[] = ["(1=1)"];
  if (idList) clauses.push(`t.Id IN (${idList.join(",")})`);
  if (q) {
    clauses.push(
      needsRegJoin
        ? `(
      t.Title LIKE @q OR CAST(t.Id AS nvarchar(30)) LIKE @q
      OR ISNULL(t.Ky, N'') LIKE @q
      OR ISNULL(ru.UserID, N'') LIKE @q
      OR (${REG_NAME}) LIKE @q
    )`
        : `(
      t.Title LIKE @q OR CAST(t.Id AS nvarchar(30)) LIKE @q
      OR ISNULL(t.Ky, N'') LIKE @q
    )`,
    );
  }
  if (dateFrom) clauses.push(`t.RegistrationDate >= @dateFrom`);
  if (dateTo) clauses.push(`t.RegistrationDate < DATEADD(day, 1, @dateTo)`);
  const mostamariMainExists = `EXISTS (
        SELECT 1 FROM dbo.PayedContinusPayment px WITH (NOLOCK)
        WHERE px.TransactionId = t.Id
      )`;
  if (opts.draftOnly) {
    clauses.push(`(
      t.AcceptorUserId IS NULL
      AND t.AcceptanceDateTime IS NULL
      AND (t.Ky IS NULL OR LTRIM(RTRIM(t.Ky)) = N'')
      AND NOT ${mostamariMainExists}
    )`);
  } else if (opts.approvedOnly) {
    clauses.push(`(
      t.AcceptorUserId IS NOT NULL
      OR t.AcceptanceDateTime IS NOT NULL
      OR (
        t.Ky IS NOT NULL
        AND LTRIM(RTRIM(t.Ky)) <> N''
        AND t.Ky <> N'CANCELLED'
      )
      OR (
        ${mostamariMainExists}
        AND (t.Ky IS NULL OR t.Ky <> N'CANCELLED')
      )
    )`);
  }
  if (opts.hasBank === "yes") {
    clauses.push(`(
      (t.ExportToken IS NOT NULL AND t.ExportToken <> N'')
      OR (t.FileName IS NOT NULL AND t.FileName <> N'')
    )`);
  } else if (opts.hasBank === "no") {
    clauses.push(`(
      (t.ExportToken IS NULL OR t.ExportToken = N'')
      AND (t.FileName IS NULL OR t.FileName = N'')
    )`);
  }
  if (opts.hasPeopleList === "yes") {
    clauses.push(`(t.ListToken IS NOT NULL AND t.ListToken <> N'')`);
  } else if (opts.hasPeopleList === "no") {
    clauses.push(`(t.ListToken IS NULL OR t.ListToken = N'')`);
  }
  if (registrar) {
    clauses.push(`(
      ISNULL(ru.UserID, N'') LIKE @registrar
      OR (${REG_NAME}) LIKE @registrar
    )`);
  }
  if (kys.length) {
    const inList = kys.map((_, i) => `@ky${i}`).join(", ");
    // Operators with type grants: Ky is set only on approve. Without this OR,
    // their brand-new drafts (Ky NULL) disappear from the list (e.g. #10846).
    if (draftOwnerUserId) {
      clauses.push(`(
        t.Ky IN (${inList})
        OR (
          t.Ky IS NULL
          AND LOWER(LTRIM(RTRIM(ISNULL(ru.UserID, N'')))) = LOWER(@draftOwner)
        )
      )`);
    } else {
      clauses.push(`t.Ky IN (${inList})`);
    }
  }

  const whereSql = clauses.join("\n      AND ");
  const joinSql = needsRegJoin ? REG_JOINS : "";

  const pool = await getReadPool();
  const types = await getSqlTypes();

  function bind(
    req: { input: (n: string, t: unknown, v: unknown) => unknown },
    extra?: { offset?: number; pageSize?: number },
  ) {
    if (q) req.input("q", types.NVarChar, `%${q}%`);
    if (dateFrom) req.input("dateFrom", types.Date, dateFrom);
    if (dateTo) req.input("dateTo", types.Date, dateTo);
    if (registrar) req.input("registrar", types.NVarChar, `%${registrar}%`);
    if (draftOwnerUserId)
      req.input("draftOwner", types.NVarChar, draftOwnerUserId);
    kys.forEach((ky, i) => req.input(`ky${i}`, types.NVarChar, ky));
    if (extra?.offset != null) req.input("offset", types.Int, extra.offset);
    if (extra?.pageSize != null) req.input("pageSize", types.Int, extra.pageSize);
  }

  // Fast count: no PayedContinusPayment, registrar joins only if filtering by name
  const countReq = pool.request();
  bind(countReq);
  const countRs = await withQueryTimeout(
    countReq.query(`
      SELECT COUNT_BIG(*) AS total
      FROM dbo.PayedTransaction t WITH (NOLOCK)
      ${joinSql}
      WHERE ${whereSql}
    `),
    25000,
    "Mostamari count",
  );
  const total = Number(countRs.recordset[0]?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize) || 1);
  const safePage = Math.min(page, totalPages);

  // List must stay header-only. Counting/EXISTS against PayedContinusPayment
  // hangs on prod 155 (huge table). Full counts belong on the detail page.
  const listReq = pool.request();
  bind(listReq, {
    offset: (safePage - 1) * pageSize,
    pageSize,
  });
  const listRs = await withQueryTimeout(
    listReq.query(`
      ;WITH page_ids AS (
        SELECT t.Id
        FROM dbo.PayedTransaction t WITH (NOLOCK)
        ${joinSql}
        WHERE ${whereSql}
        ORDER BY t.Id DESC
        OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
      )
      SELECT
        t.Id,
        t.Title,
        t.RegistrationDate AS [Date],
        ru.UserID AS Registrar,
        rnm.RegistrarName,
        t.RegistrationDate AS RegistrationDateTime,
        t.Ky AS Key1,
        t.ListToken AS Key2,
        ISNULL(t.FileName, t.ExportToken) AS Key3,
        CASE WHEN EXISTS (
          SELECT 1 FROM dbo.PayedContinusPayment px WITH (NOLOCK)
          WHERE px.TransactionId = t.Id
        ) THEN 1 ELSE 0 END AS writtenToMain
      FROM page_ids pid
      INNER JOIN dbo.PayedTransaction t WITH (NOLOCK) ON t.Id = pid.Id
      LEFT JOIN dbo.[User] ru WITH (NOLOCK) ON ru.ID = t.UserRegistrarId
      OUTER APPLY (
        SELECT TOP 1
          NULLIF(LTRIM(RTRIM(ISNULL(per.FirstName, N'') + N' ' + ISNULL(per.LastName, N''))), N'') AS RegistrarName
        FROM dbo.MappedPersonnel mp WITH (NOLOCK)
        INNER JOIN dbo.Personnel per WITH (NOLOCK) ON per.Id = mp.PersonnelId
        WHERE mp.UserId = ru.ID
      ) rnm
      ORDER BY t.Id DESC
    `),
    25000,
    "Mostamari list",
  );

  const items: ArmaghanTxnListItem[] = (listRs.recordset || []).map((r) => {
    const row = r as Record<string, unknown>;
    // Placeholder — detail endpoint loads real PayedContinusPayment counts.
    const payedRows = 0;
    const key2 = row.Key2 != null ? String(row.Key2) : null;
    const key3 = row.Key3 != null ? String(row.Key3) : null;
    const inferred = inferStage({
      payedRows,
      Key2: key2,
      Key3: key3,
    });
    const reg = row.Registrar != null ? String(row.Registrar) : null;
    const registrarName = row.RegistrarName
      ? String(row.RegistrarName).trim() || null
      : null;
    const titleFa = formatTxnTitleFa(row.Title);
    return {
      Id: Number(row.Id),
      Title: titleFa === "—" ? (row.Title as string | null) : titleFa,
      Date: (row.Date as string | null) || null,
      Registrar: reg,
      RegistrarName: registrarName,
      RegistrarLabel: resolveRegistrarLabel(reg, registrarName),
      RegistrationDateTime: (row.RegistrationDateTime as string | null) || null,
      Key1: row.Key1 != null ? String(row.Key1) : null,
      Key2: key2,
      Key3: key3,
      payedRows,
      payedRowsExact: false,
      supplyCount: 0,
      writtenToMain: Number(row.writtenToMain) === 1,
      ...inferred,
    };
  });

  return { items, total, page: safePage, pageSize, totalPages };
}
