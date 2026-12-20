/**
 * People who belong to more than one supply id in مستمری or یارانه.
 * Mostamari membership comes from open ContinusPayment rows.
 * Yarane appearance comes from paid PayedMakeOvers rows.
 * A person is listed once even when they belong to both families.
 * SQL Server here has no STRING_AGG, so supply ids are joined in process.
 */
import { type EffectiveAccess } from "@/lib/auth/access";
import { mostamariSupplyIdsForType } from "@/lib/mostamari/types";
import {
  ensureActiveTarget,
  getActiveDbLabel,
  getReadPool,
  getSqlTypes,
  peekActiveTarget,
} from "@/lib/db/pool";

export type MultiSupplyFamily = "mostamari" | "yarane";

export type MultiSupplyPersonRow = {
  personId: number;
  firstName: string;
  lastName: string;
  nid: string;
  supplyCount: number;
};

export type MultiSupplyPaymentRow = {
  id: number;
  family: MultiSupplyFamily;
  transactionId: number;
  supplyId: number;
  supplyName: string;
  amount: number | null;
  periodDate: string | null;
  registeredAt: string | null;
};

export type MultiSupplyNameRow = {
  family: MultiSupplyFamily;
  supplyId: number;
  supplyName: string;
};

const PAGE_SIZES = new Set([10, 20, 50]);
const CACHE_TTL_MS = 5 * 60 * 1000;

type CachedPerson = {
  personId: number;
  firstName: string;
  lastName: string;
  nid: string;
  supplyIds: number[];
};

type CombinedPerson = {
  personId: number;
  firstName: string;
  lastName: string;
  nid: string;
  mostamariSupplyIds: number[];
  yaraneSupplyIds: number[];
};

type CacheSlot = {
  key: string;
  at: number;
  rows: CachedPerson[];
};

type CombinedSlot = {
  key: string;
  at: number;
  rows: CombinedPerson[];
};

const cache = new Map<string, CacheSlot>();
const inflight = new Map<string, Promise<CachedPerson[]>>();
const combinedCache = new Map<string, CombinedSlot>();
const combinedInflight = new Map<string, Promise<CombinedPerson[]>>();

export function parseMultiSupplyPageSize(raw: string | null): number {
  const n = Number(raw || 10);
  return PAGE_SIZES.has(n) ? n : 10;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function isoDate(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  const s = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return null;
}

function uniqueIds(ids: number[]) {
  return [...new Set(ids.filter((n) => n > 0))].sort((a, b) => a - b);
}

function allowedMostamariSupplyIds(access: EffectiveAccess): number[] | null {
  if (access.allowedMostamariIds == null) return null;
  const ids = new Set<number>();
  for (const typeId of access.allowedMostamariIds) {
    for (const id of mostamariSupplyIdsForType(typeId as never)) {
      if (id > 0) ids.add(id);
    }
  }
  return [...ids];
}

function visibleSupplies(ids: number[], allowed: number[] | null) {
  if (allowed == null) return ids;
  const allow = new Set(allowed);
  return ids.filter((id) => allow.has(id));
}

function visibleMemberships(person: CombinedPerson, access: EffectiveAccess) {
  const mostamari = visibleSupplies(
    person.mostamariSupplyIds,
    allowedMostamariSupplyIds(access),
  );
  const yarane = visibleSupplies(person.yaraneSupplyIds, access.allowedSupplyIds);
  return { mostamari, yarane, count: mostamari.length + yarane.length };
}

function personVisible(person: CombinedPerson, access: EffectiveAccess) {
  return visibleMemberships(person, access).count > 1;
}

async function loadFamilyPeople(family: MultiSupplyFamily): Promise<CachedPerson[]> {
  await ensureActiveTarget();
  const key = `${peekActiveTarget()}|${family}|${todayIso()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.rows;
  const pending = inflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    const pool = await getReadPool();
    const sql = await getSqlTypes();
    const peopleReq = pool.request();
    peopleReq.timeout = 60_000;
    const supplyReq = pool.request();
    supplyReq.timeout = 60_000;

    const peopleSql =
      family === "mostamari"
        ? `
          ;WITH multi AS (
            SELECT PersonId
            FROM dbo.ContinusPayment WITH (NOLOCK)
            WHERE PersonId IS NOT NULL
              AND ContinusPaymentSupplyLocationId IS NOT NULL
              AND (EndDate IS NULL OR EndDate >= @today)
            GROUP BY PersonId
            HAVING COUNT(DISTINCT ContinusPaymentSupplyLocationId) > 1
          )
          SELECT
            m.PersonId,
            LTRIM(RTRIM(ISNULL(p.FirstName, N''))) AS FirstName,
            LTRIM(RTRIM(ISNULL(p.LastName, N''))) AS LastName,
            LTRIM(RTRIM(ISNULL(p.NID, N''))) AS NID
          FROM multi m
          LEFT JOIN dbo.Person AS p WITH (NOLOCK) ON p.ID = m.PersonId
        `
        : `
          ;WITH multi AS (
            SELECT PersonId
            FROM dbo.PayedMakeOvers WITH (NOLOCK)
            WHERE PersonId IS NOT NULL
              AND MakeOverSupplyLocationId IS NOT NULL
            GROUP BY PersonId
            HAVING COUNT(DISTINCT MakeOverSupplyLocationId) > 1
          )
          SELECT
            m.PersonId,
            LTRIM(RTRIM(ISNULL(p.FirstName, N''))) AS FirstName,
            LTRIM(RTRIM(ISNULL(p.LastName, N''))) AS LastName,
            LTRIM(RTRIM(ISNULL(p.NID, N''))) AS NID
          FROM multi m
          LEFT JOIN dbo.Person AS p WITH (NOLOCK) ON p.ID = m.PersonId
        `;

    const supplySql =
      family === "mostamari"
        ? `
          ;WITH multi AS (
            SELECT PersonId
            FROM dbo.ContinusPayment WITH (NOLOCK)
            WHERE PersonId IS NOT NULL
              AND ContinusPaymentSupplyLocationId IS NOT NULL
              AND (EndDate IS NULL OR EndDate >= @today)
            GROUP BY PersonId
            HAVING COUNT(DISTINCT ContinusPaymentSupplyLocationId) > 1
          )
          SELECT DISTINCT
            cp.PersonId,
            cp.ContinusPaymentSupplyLocationId AS SupplyId
          FROM dbo.ContinusPayment AS cp WITH (NOLOCK)
          INNER JOIN multi AS m ON m.PersonId = cp.PersonId
          WHERE cp.ContinusPaymentSupplyLocationId IS NOT NULL
            AND (cp.EndDate IS NULL OR cp.EndDate >= @today)
        `
        : `
          ;WITH multi AS (
            SELECT PersonId
            FROM dbo.PayedMakeOvers WITH (NOLOCK)
            WHERE PersonId IS NOT NULL
              AND MakeOverSupplyLocationId IS NOT NULL
            GROUP BY PersonId
            HAVING COUNT(DISTINCT MakeOverSupplyLocationId) > 1
          )
          SELECT DISTINCT
            p.PersonId,
            p.MakeOverSupplyLocationId AS SupplyId
          FROM dbo.PayedMakeOvers AS p WITH (NOLOCK)
          INNER JOIN multi AS m ON m.PersonId = p.PersonId
          WHERE p.MakeOverSupplyLocationId IS NOT NULL
        `;

    if (family === "mostamari") {
      peopleReq.input("today", sql.Date, todayIso());
      supplyReq.input("today", sql.Date, todayIso());
    }

    const [peopleRs, supplyRs] = await Promise.all([
      peopleReq.query(peopleSql),
      supplyReq.query(supplySql),
    ]);

    const supplies = new Map<number, number[]>();
    for (const row of supplyRs.recordset as Array<{
      PersonId: number;
      SupplyId: number;
    }>) {
      const personId = Number(row.PersonId) || 0;
      const supplyId = Number(row.SupplyId) || 0;
      if (!personId || !supplyId) continue;
      const list = supplies.get(personId) || [];
      list.push(supplyId);
      supplies.set(personId, list);
    }

    const rows: CachedPerson[] = (
      peopleRs.recordset as Array<{
        PersonId: number;
        FirstName: string;
        LastName: string;
        NID: string;
      }>
    ).map((row) => {
      const personId = Number(row.PersonId) || 0;
      return {
        personId,
        firstName: String(row.FirstName || ""),
        lastName: String(row.LastName || ""),
        nid: String(row.NID || ""),
        supplyIds: uniqueIds(supplies.get(personId) || []),
      };
    });

    cache.set(key, { key, at: Date.now(), rows });
    return rows;
  })();

  inflight.set(key, job);
  try {
    return await job;
  } finally {
    inflight.delete(key);
  }
}

async function loadCrossSupplies(
  multiFamily: MultiSupplyFamily,
): Promise<Map<number, number[]>> {
  const pool = await getReadPool();
  const sql = await getSqlTypes();
  const req = pool.request();
  req.timeout = 60_000;
  const text =
    multiFamily === "mostamari"
      ? `
        ;WITH multi AS (
          SELECT PersonId
          FROM dbo.ContinusPayment WITH (NOLOCK)
          WHERE PersonId IS NOT NULL
            AND ContinusPaymentSupplyLocationId IS NOT NULL
            AND (EndDate IS NULL OR EndDate >= @today)
          GROUP BY PersonId
          HAVING COUNT(DISTINCT ContinusPaymentSupplyLocationId) > 1
        )
        SELECT DISTINCT
          p.PersonId,
          p.MakeOverSupplyLocationId AS SupplyId
        FROM dbo.PayedMakeOvers AS p WITH (NOLOCK)
        INNER JOIN multi AS m ON m.PersonId = p.PersonId
        WHERE p.MakeOverSupplyLocationId IS NOT NULL
      `
      : `
        ;WITH multi AS (
          SELECT PersonId
          FROM dbo.PayedMakeOvers WITH (NOLOCK)
          WHERE PersonId IS NOT NULL
            AND MakeOverSupplyLocationId IS NOT NULL
          GROUP BY PersonId
          HAVING COUNT(DISTINCT MakeOverSupplyLocationId) > 1
        )
        SELECT DISTINCT
          cp.PersonId,
          cp.ContinusPaymentSupplyLocationId AS SupplyId
        FROM dbo.ContinusPayment AS cp WITH (NOLOCK)
        INNER JOIN multi AS m ON m.PersonId = cp.PersonId
        WHERE cp.ContinusPaymentSupplyLocationId IS NOT NULL
          AND (cp.EndDate IS NULL OR cp.EndDate >= @today)
      `;
  req.input("today", sql.Date, todayIso());
  const rs = await req.query(text);
  const map = new Map<number, number[]>();
  for (const row of rs.recordset as Array<{ PersonId: number; SupplyId: number }>) {
    const personId = Number(row.PersonId) || 0;
    const supplyId = Number(row.SupplyId) || 0;
    if (!personId || !supplyId) continue;
    const list = map.get(personId) || [];
    list.push(supplyId);
    map.set(personId, list);
  }
  for (const [personId, ids] of map) map.set(personId, uniqueIds(ids));
  return map;
}

async function loadCombinedPeople(): Promise<CombinedPerson[]> {
  await ensureActiveTarget();
  const key = `${peekActiveTarget()}|both|${todayIso()}`;
  const hit = combinedCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.rows;
  const pending = combinedInflight.get(key);
  if (pending) return pending;

  const job = (async () => {
    const [mostamari, yarane, yaraneOfMostamari, mostamariOfYarane] =
      await Promise.all([
        loadFamilyPeople("mostamari"),
        loadFamilyPeople("yarane"),
        loadCrossSupplies("mostamari"),
        loadCrossSupplies("yarane"),
      ]);

    const byId = new Map<number, CombinedPerson>();
    for (const row of mostamari) {
      byId.set(row.personId, {
        personId: row.personId,
        firstName: row.firstName,
        lastName: row.lastName,
        nid: row.nid,
        mostamariSupplyIds: row.supplyIds,
        yaraneSupplyIds: yaraneOfMostamari.get(row.personId) || [],
      });
    }
    for (const row of yarane) {
      const existing = byId.get(row.personId);
      if (existing) {
        existing.yaraneSupplyIds = row.supplyIds;
        if (!existing.firstName) existing.firstName = row.firstName;
        if (!existing.lastName) existing.lastName = row.lastName;
        if (!existing.nid) existing.nid = row.nid;
      } else {
        byId.set(row.personId, {
          personId: row.personId,
          firstName: row.firstName,
          lastName: row.lastName,
          nid: row.nid,
          mostamariSupplyIds: mostamariOfYarane.get(row.personId) || [],
          yaraneSupplyIds: row.supplyIds,
        });
      }
    }

    const rows = [...byId.values()].sort(
      (a, b) =>
        a.lastName.localeCompare(b.lastName, "fa") ||
        a.firstName.localeCompare(b.firstName, "fa") ||
        a.personId - b.personId,
    );
    combinedCache.set(key, { key, at: Date.now(), rows });
    return rows;
  })();

  combinedInflight.set(key, job);
  try {
    return await job;
  } finally {
    combinedInflight.delete(key);
  }
}

export async function browseMultiSupplyPeople(opts: {
  page: number;
  pageSize: number;
  nid?: string;
  name?: string;
  access: EffectiveAccess;
}) {
  const nid = (opts.nid || "").trim();
  const name = (opts.name || "").trim();
  const all = await loadCombinedPeople();
  const filtered = all.filter((row) => {
    if (!personVisible(row, opts.access)) return false;
    if (nid && !row.nid.includes(nid)) return false;
    if (name) {
      const hay = `${row.firstName} ${row.lastName}`;
      if (!hay.includes(name)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / opts.pageSize) || 1);
  const page = Math.min(totalPages, Math.max(1, opts.page));
  const start = (page - 1) * opts.pageSize;
  const rows: MultiSupplyPersonRow[] = filtered
    .slice(start, start + opts.pageSize)
    .map((row) => ({
      personId: row.personId,
      firstName: row.firstName,
      lastName: row.lastName,
      nid: row.nid,
      supplyCount: visibleMemberships(row, opts.access).count,
    }));

  return {
    ok: true as const,
    page,
    pageSize: opts.pageSize,
    total,
    totalPages,
    rows,
    db: getActiveDbLabel(),
  };
}

function supplyClause(
  alias: string,
  column: string,
  allowed: number[] | null,
  req: { input: (name: string, type: unknown, value: unknown) => unknown },
  sqlInt: unknown,
  prefix: string,
) {
  if (allowed == null) return "";
  if (!allowed.length) return " AND 1 = 0";
  const names = allowed.map((id, i) => {
    req.input(`${prefix}${i}`, sqlInt, id);
    return `@${prefix}${i}`;
  });
  return ` AND ${alias}.${column} IN (${names.join(",")})`;
}

async function loadPersonPayments(
  family: MultiSupplyFamily,
  personId: number,
  allowed: number[] | null,
): Promise<MultiSupplyPaymentRow[]> {
  if (allowed && !allowed.length) return [];
  const pool = await getReadPool();
  const sql = await getSqlTypes();
  const req = pool.request();
  req.timeout = 30_000;
  req.input("personId", sql.BigInt, personId);
  const clause = supplyClause(
    "p",
    family === "mostamari" ? "SupplyLocationId" : "MakeOverSupplyLocationId",
    allowed,
    req,
    sql.Int,
    "s",
  );
  const text =
    family === "mostamari"
      ? `
        SELECT
          p.Id,
          p.TransactionId,
          p.SupplyLocationId AS SupplyId,
          LTRIM(RTRIM(ISNULL(s.ContinusPaymentSupplyLocationTitle, N''))) AS SupplyName,
          p.Money AS Amount,
          t.RelatedTo AS PeriodDate,
          t.RegistrationDate AS RegisteredAt
        FROM dbo.PayedContinusPayment AS p WITH (NOLOCK)
        LEFT JOIN dbo.PayedTransaction AS t WITH (NOLOCK) ON t.Id = p.TransactionId
        LEFT JOIN dbo.ContinusPaymentSupplyLocation AS s WITH (NOLOCK)
          ON s.ContinusPaymentSupplyLocationId = p.SupplyLocationId
        WHERE p.PersonId = @personId
        ${clause}
      `
      : `
        SELECT
          p.Id,
          p.TransactionId,
          p.MakeOverSupplyLocationId AS SupplyId,
          LTRIM(RTRIM(ISNULL(s.MakeOverSupplyLocationTitle, N''))) AS SupplyName,
          p.UniverseSubsidy AS Amount,
          COALESCE(t.RelatedTo, p.FromDate) AS PeriodDate,
          COALESCE(t.RegistrationDate, p.RegistrationDateTime) AS RegisteredAt
        FROM dbo.PayedMakeOvers AS p WITH (NOLOCK)
        LEFT JOIN dbo.PayedTransaction AS t WITH (NOLOCK) ON t.Id = p.TransactionId
        LEFT JOIN dbo.MakeOverSupplyLocation AS s WITH (NOLOCK)
          ON s.MakeOverSupplyLocationId = p.MakeOverSupplyLocationId
        WHERE p.PersonId = @personId
        ${clause}
      `;
  const rs = await req.query(text);
  return (rs.recordset as Array<Record<string, unknown>>).map((row) => ({
    id: Number(row.Id) || 0,
    family,
    transactionId: Number(row.TransactionId) || 0,
    supplyId: Number(row.SupplyId) || 0,
    supplyName: String(row.SupplyName || ""),
    amount: row.Amount == null ? null : Number(row.Amount),
    periodDate: isoDate(row.PeriodDate),
    registeredAt: isoDate(row.RegisteredAt),
  }));
}

export async function browseMultiSupplyPayments(opts: {
  personId: number;
  page: number;
  pageSize: number;
  access: EffectiveAccess;
}) {
  if (!Number.isFinite(opts.personId) || opts.personId <= 0) {
    throw new Error("شناسه فرد نامعتبر است");
  }
  const people = await loadCombinedPeople();
  const person = people.find((row) => row.personId === opts.personId);
  if (!person || !personVisible(person, opts.access)) {
    throw new Error("این فرد در گزارش چند محل تأمین نیست");
  }

  const [mostamari, yarane] = await Promise.all([
    loadPersonPayments(
      "mostamari",
      opts.personId,
      allowedMostamariSupplyIds(opts.access),
    ),
    loadPersonPayments("yarane", opts.personId, opts.access.allowedSupplyIds),
  ]);
  const merged = [...mostamari, ...yarane].sort((a, b) => {
    const da = a.periodDate || "";
    const db = b.periodDate || "";
    if (da !== db) return db.localeCompare(da);
    if (a.family !== b.family) return a.family.localeCompare(b.family);
    return b.id - a.id;
  });

  const total = merged.length;
  const totalPages = Math.max(1, Math.ceil(total / opts.pageSize) || 1);
  const page = Math.min(totalPages, Math.max(1, opts.page));
  const start = (page - 1) * opts.pageSize;
  const rows = merged.slice(start, start + opts.pageSize);

  return {
    ok: true as const,
    personId: opts.personId,
    firstName: person.firstName,
    lastName: person.lastName,
    nid: person.nid,
    page,
    pageSize: opts.pageSize,
    total,
    totalPages,
    rows,
  };
}

async function lookupNames(
  family: MultiSupplyFamily,
  ids: number[],
): Promise<Map<number, string>> {
  const nameById = new Map<number, string>();
  if (!ids.length) return nameById;
  const pool = await getReadPool();
  const sql = await getSqlTypes();
  const req = pool.request();
  req.timeout = 15_000;
  const names = ids.map((id, i) => {
    req.input(`s${i}`, sql.Int, id);
    return `@s${i}`;
  });
  const text =
    family === "mostamari"
      ? `
        SELECT
          ContinusPaymentSupplyLocationId AS SupplyId,
          LTRIM(RTRIM(ISNULL(ContinusPaymentSupplyLocationTitle, N''))) AS SupplyName
        FROM dbo.ContinusPaymentSupplyLocation WITH (NOLOCK)
        WHERE ContinusPaymentSupplyLocationId IN (${names.join(",")})
      `
      : `
        SELECT
          MakeOverSupplyLocationId AS SupplyId,
          LTRIM(RTRIM(ISNULL(MakeOverSupplyLocationTitle, N''))) AS SupplyName
        FROM dbo.MakeOverSupplyLocation WITH (NOLOCK)
        WHERE MakeOverSupplyLocationId IN (${names.join(",")})
      `;
  const rs = await req.query(text);
  for (const row of rs.recordset as Array<{ SupplyId: number; SupplyName: string }>) {
    nameById.set(Number(row.SupplyId) || 0, String(row.SupplyName || ""));
  }
  return nameById;
}

export async function browseMultiSupplyNames(opts: {
  personId: number;
  access: EffectiveAccess;
}) {
  if (!Number.isFinite(opts.personId) || opts.personId <= 0) {
    throw new Error("شناسه فرد نامعتبر است");
  }
  const people = await loadCombinedPeople();
  const person = people.find((row) => row.personId === opts.personId);
  if (!person || !personVisible(person, opts.access)) {
    throw new Error("این فرد در گزارش چند محل تأمین نیست");
  }

  const visible = visibleMemberships(person, opts.access);
  const [mostamariNames, yaraneNames] = await Promise.all([
    lookupNames("mostamari", visible.mostamari),
    lookupNames("yarane", visible.yarane),
  ]);
  const rows: MultiSupplyNameRow[] = [
    ...visible.mostamari.map((supplyId) => ({
      family: "mostamari" as const,
      supplyId,
      supplyName: mostamariNames.get(supplyId) || "",
    })),
    ...visible.yarane.map((supplyId) => ({
      family: "yarane" as const,
      supplyId,
      supplyName: yaraneNames.get(supplyId) || "",
    })),
  ];

  return {
    ok: true as const,
    personId: opts.personId,
    firstName: person.firstName,
    lastName: person.lastName,
    nid: person.nid,
    rows,
  };
}
