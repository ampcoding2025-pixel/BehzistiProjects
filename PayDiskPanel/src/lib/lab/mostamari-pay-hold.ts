/**
 * Hold / «برگشتی قبل از پرداخت» — excluded from bank pay for later assessment.
 * Primary store: PayDiskPanel app DB (10.0.28.10). JSON file is emergency fallback.
 */
import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import {
  appDbEnabled,
  ensureAppSchema,
  getAppPool,
  getAppSql,
  migrateJsonHoldsIfNeeded,
  writeAppAudit,
} from "@/lib/db/app-db";

export type MostamariHoldStatus = "pending" | "assessed" | "released";

export type MostamariPayHoldRow = {
  id: string;
  transactionId: number;
  personId: number;
  accountNumber: string;
  supplyLocationId: number | null;
  nid: string | null;
  firstName: string | null;
  lastName: string | null;
  money: number | null;
  reason: string | null;
  status: MostamariHoldStatus;
  heldAt: string;
  heldBy: string | null;
  notes: string | null;
};

export type MostamariPayHoldKey = {
  personId: number;
  accountNumber: string;
};

export type MostamariHoldPayScope = "all" | "pay" | "hold";

const HOLD_FILE = path.join(process.cwd(), "data", "mostamari-pay-holds.json");

type FileStore = { version: 1; rows: MostamariPayHoldRow[] };
type Backend = "app-db" | "file";

let backend: Backend | null = null;
let fileLock: Promise<void> = Promise.resolve();
let migratedOnce = false;

function holdKey(personId: number, accountNumber: string) {
  return `${personId}|${String(accountNumber || "").trim()}`;
}

function normalizeAcc(acc: unknown) {
  return String(acc ?? "").trim();
}

async function withFileLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = fileLock;
  let release!: () => void;
  fileLock = new Promise<void>((r) => {
    release = r;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

async function readFileStore(): Promise<FileStore> {
  try {
    const raw = await fs.readFile(HOLD_FILE, "utf8");
    const parsed = JSON.parse(raw) as FileStore;
    if (!parsed || !Array.isArray(parsed.rows)) return { version: 1, rows: [] };
    return { version: 1, rows: parsed.rows };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return { version: 1, rows: [] };
    throw err;
  }
}

async function writeFileStore(store: FileStore) {
  await fs.mkdir(path.dirname(HOLD_FILE), { recursive: true });
  const tmp = `${HOLD_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(store, null, 2), "utf8");
  await fs.rename(tmp, HOLD_FILE);
}

function mapSqlRow(r: Record<string, unknown>): MostamariPayHoldRow {
  return {
    id: String(r.RowKey || r.Id || ""),
    transactionId: Number(r.TransactionId),
    personId: Number(r.PersonId),
    accountNumber: normalizeAcc(r.AccountNumber),
    supplyLocationId:
      r.SupplyLocationId == null ? null : Number(r.SupplyLocationId),
    nid: r.NID == null ? null : String(r.NID),
    firstName: r.FirstName == null ? null : String(r.FirstName),
    lastName: r.LastName == null ? null : String(r.LastName),
    money: r.Money == null ? null : Number(r.Money),
    reason: r.Reason == null ? null : String(r.Reason),
    status: (String(r.Status || "pending") as MostamariHoldStatus) || "pending",
    heldAt:
      r.HeldAt instanceof Date
        ? r.HeldAt.toISOString()
        : String(r.HeldAt || new Date().toISOString()),
    heldBy: r.HeldBy == null ? null : String(r.HeldBy),
    notes: r.Notes == null ? null : String(r.Notes),
  };
}

/** Prefer PayDiskPanel app DB; fall back to local JSON within ~2s. */
export async function ensureMostamariPayHoldStore(): Promise<Backend> {
  if (backend) return backend;
  const useFile = async (): Promise<Backend> => {
    backend = "file";
    await withFileLock(async () => {
      const s = await readFileStore();
      await writeFileStore(s);
    });
    return backend;
  };
  if (!appDbEnabled()) return useFile();
  try {
    const kind = await Promise.race([
      (async (): Promise<Backend> => {
        await ensureAppSchema();
        if (!migratedOnce) {
          migratedOnce = true;
          await migrateJsonHoldsIfNeeded().catch(() => ({ migrated: 0 }));
        }
        backend = "app-db";
        return "app-db";
      })(),
      new Promise<Backend>((resolve) =>
        setTimeout(() => resolve("file"), 2000),
      ),
    ]);
    if (kind === "app-db" && backend === "app-db") return "app-db";
    return useFile();
  } catch {
    return useFile();
  }
}

export function mostamariPayHoldBackend() {
  return backend;
}

export async function listMostamariPayHolds(opts: {
  trId?: number;
  status?: MostamariHoldStatus | "all";
  page?: number;
  pageSize?: number;
  q?: string;
}): Promise<{
  backend: Backend;
  rows: MostamariPayHoldRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const backendKind = await ensureMostamariPayHoldStore();
  const page = Math.max(1, Math.floor(opts.page || 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(opts.pageSize || 20)));
  const status = opts.status || "pending";
  const q = (opts.q || "").trim();

  if (backendKind === "app-db") {
    const pool = await getAppPool();
    const sql = await getAppSql();
    const whereParts: string[] = ["1=1"];
    if (opts.trId && opts.trId > 0) whereParts.push("TransactionId = @trId");
    if (status !== "all") whereParts.push("Status = @status");
    if (q) {
      whereParts.push(
        "(NID LIKE @q OR FirstName LIKE @q OR LastName LIKE @q OR CAST(PersonId AS nvarchar(30)) LIKE @q)",
      );
    }
    const whereSql = `WHERE ${whereParts.join(" AND ")}`;

    const bindFilters = (req: {
      input: (n: string, t: unknown, v: unknown) => unknown;
    }) => {
      if (opts.trId && opts.trId > 0) req.input("trId", sql.Int, opts.trId);
      if (status !== "all") req.input("status", sql.NVarChar, status);
      if (q) req.input("q", sql.NVarChar, `%${q}%`);
    };

    const countReq = pool.request();
    bindFilters(countReq);
    const countRs = await countReq.query(`
      SELECT COUNT_BIG(*) AS total
      FROM dbo.MostamariPayHold WITH (NOLOCK)
      ${whereSql}
    `);
    const total = Number(countRs.recordset[0]?.total || 0);

    const dataReq = pool.request();
    dataReq.input("offset", sql.Int, (page - 1) * pageSize);
    dataReq.input("fetchN", sql.Int, pageSize);
    bindFilters(dataReq);
    const data = await dataReq.query(`
      SELECT *
      FROM dbo.MostamariPayHold WITH (NOLOCK)
      ${whereSql}
      ORDER BY HeldAt DESC, Id DESC
      OFFSET @offset ROWS FETCH NEXT @fetchN ROWS ONLY
    `);
    return {
      backend: "app-db",
      rows: (data.recordset as Record<string, unknown>[]).map(mapSqlRow),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize) || 1),
    };
  }

  return withFileLock(async () => {
    const store = await readFileStore();
    let rows = store.rows.filter((r) => {
      if (opts.trId && opts.trId > 0 && r.transactionId !== opts.trId) return false;
      if (status !== "all" && r.status !== status) return false;
      if (q) {
        const hay = `${r.nid || ""} ${r.firstName || ""} ${r.lastName || ""} ${r.personId}`;
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    rows = rows.sort((a, b) => (a.heldAt < b.heldAt ? 1 : -1));
    const total = rows.length;
    const slice = rows.slice((page - 1) * pageSize, page * pageSize);
    return {
      backend: "file",
      rows: slice,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize) || 1),
    };
  });
}

export async function getActiveMostamariHoldKeySet(
  trId: number,
): Promise<Set<string>> {
  const backendKind = await ensureMostamariPayHoldStore();
  const set = new Set<string>();
  if (backendKind === "app-db") {
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("trId", sql.Int, trId);
    const rs = await req.query(`
      SELECT PersonId, AccountNumber
      FROM dbo.MostamariPayHold WITH (NOLOCK)
      WHERE TransactionId = @trId AND Status = N'pending'
    `);
    for (const r of rs.recordset as Array<{
      PersonId: unknown;
      AccountNumber: unknown;
    }>) {
      set.add(holdKey(Number(r.PersonId), normalizeAcc(r.AccountNumber)));
    }
    return set;
  }
  const store = await readFileStore();
  for (const r of store.rows) {
    if (r.transactionId === trId && r.status === "pending") {
      set.add(holdKey(r.personId, r.accountNumber));
    }
  }
  return set;
}

export async function countActiveMostamariHolds(trId: number): Promise<number> {
  const set = await getActiveMostamariHoldKeySet(trId);
  return set.size;
}

export async function addMostamariPayHolds(opts: {
  trId: number;
  rows: Array<{
    personId: number;
    accountNumber?: string | null;
    supplyLocationId?: number | null;
    nid?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    money?: number | null;
  }>;
  reason?: string | null;
  heldBy?: string | null;
  notes?: string | null;
}): Promise<{ added: number; skipped: number; backend: Backend }> {
  const backendKind = await ensureMostamariPayHoldStore();
  const reason = (opts.reason || "عدم پرداخت — بررسی بعدی").slice(0, 400);
  const heldBy = (opts.heldBy || "").slice(0, 100) || null;
  const notes = (opts.notes || "").slice(0, 500) || null;
  const now = new Date().toISOString();

  const incoming = opts.rows
    .map((r) => ({
      personId: Number(r.personId),
      accountNumber: normalizeAcc(r.accountNumber),
      supplyLocationId:
        r.supplyLocationId == null ? null : Number(r.supplyLocationId),
      nid: r.nid == null ? null : String(r.nid).slice(0, 20),
      firstName: r.firstName == null ? null : String(r.firstName).slice(0, 100),
      lastName: r.lastName == null ? null : String(r.lastName).slice(0, 100),
      money: r.money == null ? null : Number(r.money),
    }))
    .filter((r) => Number.isFinite(r.personId) && r.personId > 0);

  if (!incoming.length) {
    return { added: 0, skipped: 0, backend: backendKind };
  }

  if (backendKind === "app-db") {
    const pool = await getAppPool();
    const sql = await getAppSql();
    let added = 0;
    let skipped = 0;
    for (const r of incoming) {
      const rowKey = randomUUID().replace(/-/g, "").slice(0, 32);
      const req = pool.request();
      req.input("trId", sql.Int, opts.trId);
      req.input("personId", sql.BigInt, r.personId);
      req.input("acc", sql.NVarChar, r.accountNumber);
      req.input("sl", sql.Int, r.supplyLocationId);
      req.input("nid", sql.NVarChar, r.nid);
      req.input("fn", sql.NVarChar, r.firstName);
      req.input("ln", sql.NVarChar, r.lastName);
      req.input("money", sql.NVarChar, r.money == null ? null : String(r.money));
      req.input("reason", sql.NVarChar, reason);
      req.input("heldBy", sql.NVarChar, heldBy);
      req.input("notes", sql.NVarChar, notes);
      req.input("rowKey", sql.NVarChar, rowKey);
      try {
        const rs = await req.query(`
          IF EXISTS (
            SELECT 1 FROM dbo.MostamariPayHold WITH (UPDLOCK, HOLDLOCK)
            WHERE TransactionId = @trId AND PersonId = @personId
              AND AccountNumber = @acc AND Status = N'pending'
          )
            SELECT 0 AS added;
          ELSE
          BEGIN
            INSERT INTO dbo.MostamariPayHold (
              TransactionId, PersonId, SupplyLocationId, AccountNumber,
              NID, FirstName, LastName, Money, Reason, Status, HeldBy, Notes, RowKey
            )
            VALUES (
              @trId, @personId, @sl, @acc,
              @nid, @fn, @ln, TRY_CONVERT(decimal(18,0), @money), @reason,
              N'pending', @heldBy, @notes, @rowKey
            );
            SELECT 1 AS added;
          END
        `);
        if (Number(rs.recordset[0]?.added) === 1) added++;
        else skipped++;
      } catch {
        skipped++;
      }
    }
    void writeAppAudit({
      actor: heldBy,
      action: "hold-add",
      entity: "MostamariPayHold",
      entityId: String(opts.trId),
      detail: { added, skipped, reason },
    });
    return { added, skipped, backend: "app-db" };
  }

  return withFileLock(async () => {
    const store = await readFileStore();
    let added = 0;
    let skipped = 0;
    for (const r of incoming) {
      const exists = store.rows.some(
        (x) =>
          x.transactionId === opts.trId &&
          x.personId === r.personId &&
          x.accountNumber === r.accountNumber &&
          x.status === "pending",
      );
      if (exists) {
        skipped++;
        continue;
      }
      store.rows.push({
        id: randomUUID(),
        transactionId: opts.trId,
        personId: r.personId,
        accountNumber: r.accountNumber,
        supplyLocationId: r.supplyLocationId,
        nid: r.nid,
        firstName: r.firstName,
        lastName: r.lastName,
        money: r.money,
        reason,
        status: "pending",
        heldAt: now,
        heldBy,
        notes,
      });
      added++;
    }
    await writeFileStore(store);
    return { added, skipped, backend: "file" };
  });
}

export async function releaseMostamariPayHolds(opts: {
  trId: number;
  keys: MostamariPayHoldKey[];
  heldBy?: string | null;
}): Promise<{ released: number; backend: Backend }> {
  const backendKind = await ensureMostamariPayHoldStore();
  const keys = opts.keys
    .map((k) => ({
      personId: Number(k.personId),
      accountNumber: normalizeAcc(k.accountNumber),
    }))
    .filter((k) => Number.isFinite(k.personId) && k.personId > 0);
  if (!keys.length) return { released: 0, backend: backendKind };

  if (backendKind === "app-db") {
    const pool = await getAppPool();
    const sql = await getAppSql();
    let released = 0;
    for (const k of keys) {
      const req = pool.request();
      req.input("trId", sql.Int, opts.trId);
      req.input("personId", sql.BigInt, k.personId);
      req.input("acc", sql.NVarChar, k.accountNumber);
      const rs = await req.query(`
        UPDATE dbo.MostamariPayHold
        SET Status = N'released'
        WHERE TransactionId = @trId AND PersonId = @personId
          AND AccountNumber = @acc AND Status = N'pending';
        SELECT @@ROWCOUNT AS n;
      `);
      released += Number(rs.recordset[0]?.n || 0);
    }
    void writeAppAudit({
      actor: opts.heldBy,
      action: "hold-release",
      entity: "MostamariPayHold",
      entityId: String(opts.trId),
      detail: { released },
    });
    return { released, backend: "app-db" };
  }

  return withFileLock(async () => {
    const store = await readFileStore();
    let released = 0;
    const want = new Set(keys.map((k) => holdKey(k.personId, k.accountNumber)));
    for (const r of store.rows) {
      if (
        r.transactionId === opts.trId &&
        r.status === "pending" &&
        want.has(holdKey(r.personId, r.accountNumber))
      ) {
        r.status = "released";
        released++;
      }
    }
    await writeFileStore(store);
    return { released, backend: "file" };
  });
}

export async function markMostamariPayHoldsAssessed(opts: {
  ids?: string[];
  trId?: number;
}): Promise<{ updated: number; backend: Backend }> {
  const backendKind = await ensureMostamariPayHoldStore();
  if (backendKind === "app-db") {
    const pool = await getAppPool();
    const sql = await getAppSql();
    if (opts.ids?.length) {
      let updated = 0;
      for (const id of opts.ids) {
        const r = pool.request();
        r.input("id", sql.NVarChar, id);
        const rs = await r.query(`
          UPDATE dbo.MostamariPayHold
          SET Status = N'assessed'
          WHERE RowKey = @id AND Status = N'pending';
          SELECT @@ROWCOUNT AS n;
        `);
        updated += Number(rs.recordset[0]?.n || 0);
      }
      return { updated, backend: "app-db" };
    }
    const req = pool.request();
    let where = "WHERE Status = N'pending'";
    if (opts.trId && opts.trId > 0) {
      req.input("trId", sql.Int, opts.trId);
      where += " AND TransactionId = @trId";
    }
    const rs = await req.query(`
      UPDATE dbo.MostamariPayHold
      SET Status = N'assessed'
      ${where};
      SELECT @@ROWCOUNT AS n;
    `);
    return { updated: Number(rs.recordset[0]?.n || 0), backend: "app-db" };
  }

  return withFileLock(async () => {
    const store = await readFileStore();
    let updated = 0;
    const idSet = opts.ids?.length ? new Set(opts.ids) : null;
    for (const r of store.rows) {
      if (r.status !== "pending") continue;
      if (opts.trId && r.transactionId !== opts.trId) continue;
      if (idSet && !idSet.has(r.id)) continue;
      r.status = "assessed";
      updated++;
    }
    await writeFileStore(store);
    return { updated, backend: "file" };
  });
}

export function isRowHeld(
  holdKeys: Set<string>,
  personId: unknown,
  accountNumber: unknown,
) {
  return holdKeys.has(holdKey(Number(personId), normalizeAcc(accountNumber)));
}

export { holdKey as mostamariHoldKey };
