/**
 * Block a new transaction when the same supply id already has an open
 * transaction that has not reached the last wizard step.
 */
import { loadPanelUsersFromDb } from "@/lib/auth/panel-store";
import { resolveDbUserDisplayNames } from "@/lib/auth/db-users";
import { ensureActiveTarget, getReadPool } from "@/lib/db/pool";
import { getAppPool, getAppSql } from "@/lib/db/app-db";
import {
  getMostamariType,
  inferMostamariType,
  mostamariSupplyIdsForType,
  normalizeMostamariStep,
  parseMostamariTypeIdsFromText,
  recoverMostamariMultiTypes,
  type MostamariTypeId,
} from "@/lib/mostamari/types";
import { stepLabel, type StepFamily } from "@/lib/wizard/step-actions";
import {
  currentStepsFor,
  ensureTrxStepsSchema,
  refreshTrxStepStatus,
} from "@/lib/lab/trx-steps";

export const TRX_LAST_STEP = "readyPay";

export type OpenSupplyTransaction = {
  transactionId: number;
  family: StepFamily;
  title: string;
  currentStep: string;
  currentStepLabel: string;
  createdBy: string;
  createdByName: string;
  supplyIds: number[];
  href: string;
  openCount: number;
};

type HeaderRow = {
  id: number;
  title: string;
  description: string;
  registrar: string;
  ky: string;
  bankDone: boolean;
  supplyIds: number[];
};

function cleanIds(ids: number[]): number[] {
  return [...new Set(ids.map((n) => Math.trunc(Number(n))).filter((n) => Number.isFinite(n) && n > 0))];
}

function intersects(a: number[], wanted: Set<number>): boolean {
  return a.some((id) => wanted.has(id));
}

function yaraneSupplyIdsFromText(...parts: Array<string | null | undefined>): number[] {
  const ids: number[] = [];
  const seen = new Set<number>();
  for (const part of parts) {
    for (const match of String(part || "").matchAll(/#\s*(\d{1,6})\b/g)) {
      const id = Number(match[1]);
      if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

function mostamariSupplyIdsFromHeader(row: {
  title: string;
  description: string;
  ky: string;
}): number[] {
  const marked = recoverMostamariMultiTypes({
    title: row.title,
    description: row.description,
    selected: parseMostamariTypeIdsFromText(`${row.title} ${row.description}`),
  });
  const typeIds = marked.length
    ? marked
    : (() => {
        const inferred = inferMostamariType({
          ky: row.ky,
          title: row.title,
          description: row.description,
        });
        return inferred ? [inferred.id] : [];
      })();
  const supplies = new Set<number>();
  for (const typeId of typeIds) {
    if (!getMostamariType(typeId)) continue;
    for (const id of mostamariSupplyIdsForType(typeId as MostamariTypeId)) supplies.add(id);
  }
  return [...supplies];
}

async function loadPaySupplies(
  family: StepFamily,
  ids: number[],
): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>();
  if (!ids.length) return map;
  const pool = await getReadPool();
  for (let i = 0; i < ids.length; i += 300) {
    const chunk = ids.slice(i, i + 300);
    const sql =
      family === "yarane"
        ? `
          SELECT TransactionId, MakeOverSupplyLocationId AS SupplyId
          FROM dbo.PayedMakeOvers_Draft WITH (NOLOCK)
          WHERE TransactionId IN (${chunk.join(",")}) AND MakeOverSupplyLocationId IS NOT NULL
          UNION
          SELECT TransactionId, MakeOverSupplyLocationId AS SupplyId
          FROM dbo.PayedMakeOvers WITH (NOLOCK)
          WHERE TransactionId IN (${chunk.join(",")}) AND MakeOverSupplyLocationId IS NOT NULL
        `
        : `
          SELECT TransactionId, SupplyLocationId AS SupplyId
          FROM dbo.PayedContinusPayment_Draft WITH (NOLOCK)
          WHERE TransactionId IN (${chunk.join(",")}) AND SupplyLocationId IS NOT NULL
          UNION
          SELECT TransactionId, SupplyLocationId AS SupplyId
          FROM dbo.PayedContinusPayment WITH (NOLOCK)
          WHERE TransactionId IN (${chunk.join(",")}) AND SupplyLocationId IS NOT NULL
        `;
    const rs = await pool.request().query(sql).catch(() => ({ recordset: [] as Array<Record<string, unknown>> }));
    for (const row of rs.recordset as Array<{ TransactionId: number; SupplyId: number }>) {
      const trId = Number(row.TransactionId);
      const supply = Number(row.SupplyId);
      if (!(trId > 0) || !(supply > 0)) continue;
      const cur = map.get(trId) || [];
      if (!cur.includes(supply)) cur.push(supply);
      map.set(trId, cur);
    }
  }
  return map;
}

async function openStatusIds(family: StepFamily): Promise<number[]> {
  await ensureTrxStepsSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  const req = pool.request();
  req.input("family", sql.NVarChar, family);
  req.input("last", sql.NVarChar, TRX_LAST_STEP);
  const rs = await req.query(`
    SELECT TransactionId
    FROM dbo.TrxSteps WITH (NOLOCK)
    WHERE Family = @family AND Kind = N'status'
      AND (CurrentStep IS NULL OR CurrentStep <> @last)
  `);
  return (rs.recordset as Array<{ TransactionId: number }>)
    .map((row) => Number(row.TransactionId))
    .filter((id) => id > 0);
}

async function recentHeaderIds(family: StepFamily): Promise<number[]> {
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 20_000;
  const rs =
    family === "yarane"
      ? await req.query(`
          SELECT Id
          FROM dbo.MakeOverTransactions WITH (NOLOCK)
          WHERE COALESCE(RegistrationDateTime, CAST([Date] AS datetime)) >= DATEADD(month, -2, GETDATE())
        `)
      : await req.query(`
          SELECT Id
          FROM dbo.PayedTransaction WITH (NOLOCK)
          WHERE RegistrationDate >= DATEADD(month, -2, GETDATE())
            AND (Ky IS NULL OR LTRIM(RTRIM(Ky)) <> N'CANCELLED')
        `);
  return (rs.recordset as Array<{ Id: number }>)
    .map((row) => Number(row.Id))
    .filter((id) => id > 0);
}

async function loadHeaders(family: StepFamily, ids: number[]): Promise<HeaderRow[]> {
  const clean = [...new Set(ids.filter((id) => id > 0))];
  if (!clean.length) return [];
  const pool = await getReadPool();
  const rows: HeaderRow[] = [];
  for (let i = 0; i < clean.length; i += 300) {
    const chunk = clean.slice(i, i + 300);
    const req = pool.request();
    req.timeout = 20_000;
    const rs =
      family === "yarane"
        ? await req.query(`
            SELECT t.Id, t.Title, t.Description, t.Registrar, t.Key3
            FROM dbo.MakeOverTransactions t WITH (NOLOCK)
            WHERE t.Id IN (${chunk.join(",")})
          `)
        : await req.query(`
            SELECT t.Id, t.Title, t.Description, t.Ky, t.FileName, t.ExportToken, ru.UserID AS Registrar
            FROM dbo.PayedTransaction t WITH (NOLOCK)
            LEFT JOIN dbo.[User] ru WITH (NOLOCK) ON ru.ID = t.UserRegistrarId
            WHERE t.Id IN (${chunk.join(",")})
              AND (t.Ky IS NULL OR LTRIM(RTRIM(t.Ky)) <> N'CANCELLED')
          `);
    for (const row of rs.recordset as Array<Record<string, unknown>>) {
      const id = Number(row.Id);
      if (!(id > 0)) continue;
      if (family === "yarane") {
        const key3 = row.Key3 == null ? "" : String(row.Key3).trim();
        const title = String(row.Title || "");
        const description = String(row.Description || "");
        rows.push({
          id,
          title,
          description,
          registrar: String(row.Registrar || ""),
          ky: "",
          bankDone: !!key3 && key3 !== "0",
          supplyIds: yaraneSupplyIdsFromText(description, title),
        });
      } else {
        const fileName = row.FileName == null ? "" : String(row.FileName).trim();
        const exportToken = row.ExportToken == null ? "" : String(row.ExportToken).trim();
        const title = String(row.Title || "");
        const description = String(row.Description || "");
        const ky = row.Ky == null ? "" : String(row.Ky);
        rows.push({
          id,
          title,
          description,
          registrar: String(row.Registrar || ""),
          ky,
          bankDone: !!fileName || !!exportToken,
          supplyIds: mostamariSupplyIdsFromHeader({ title, description, ky }),
        });
      }
    }
  }
  return rows;
}

async function createActors(family: StepFamily, ids: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  if (!ids.length) return map;
  await ensureTrxStepsSchema();
  const pool = await getAppPool();
  const sql = await getAppSql();
  for (let i = 0; i < ids.length; i += 300) {
    const chunk = ids.slice(i, i + 300);
    const req = pool.request();
    req.input("family", sql.NVarChar, family);
    const rs = await req.query(`
      SELECT TransactionId, Actor
      FROM dbo.TrxSteps WITH (NOLOCK)
      WHERE Family = @family AND Kind = N'create' AND TransactionId IN (${chunk.join(",")})
      ORDER BY Id
    `);
    for (const row of rs.recordset as Array<{ TransactionId: number; Actor: string | null }>) {
      const trId = Number(row.TransactionId);
      const actor = String(row.Actor || "").trim();
      if (trId > 0 && actor && !map.has(trId)) map.set(trId, actor);
    }
  }
  return map;
}

async function displayNameFor(username: string): Promise<string> {
  const uid = username.trim();
  if (!uid) return "";
  try {
    const users = await loadPanelUsersFromDb();
    const hit = users.find((user) => user.username.toLowerCase() === uid.toLowerCase());
    if (hit?.displayName?.trim()) return hit.displayName.trim();
  } catch {
    /* panel name is optional */
  }
  try {
    const names = await resolveDbUserDisplayNames([uid]);
    const named = names[uid.toLowerCase()];
    if (named?.trim()) return named.trim();
  } catch {
    /* armaghan name is optional */
  }
  return uid;
}

function hrefFor(family: StepFamily, transactionId: number): string {
  return family === "mostamari"
    ? `/request/new?family=mostamari&trId=${transactionId}`
    : `/request/new?trId=${transactionId}`;
}

function normalizeStep(family: StepFamily, step: string): string {
  if (family === "mostamari") return normalizeMostamariStep(step) || step;
  return step;
}

export async function findOpenSupplyTransaction(
  family: StepFamily,
  supplyIds: number[],
): Promise<OpenSupplyTransaction | null> {
  const wantedIds = cleanIds(supplyIds);
  if (!wantedIds.length) return null;
  const wanted = new Set(wantedIds);
  await ensureActiveTarget();
  await ensureTrxStepsSchema();

  const [statusIds, recentIds] = await Promise.all([
    openStatusIds(family),
    recentHeaderIds(family),
  ]);
  const headers = await loadHeaders(family, [...statusIds, ...recentIds]);
  const paySupplies = await loadPaySupplies(family, headers.map((row) => row.id));

  const matched = headers.filter((row) => {
    const supplies = [...new Set([...(paySupplies.get(row.id) || []), ...row.supplyIds])];
    row.supplyIds = supplies;
    return intersects(supplies, wanted);
  });
  if (!matched.length) return null;

  const steps = await currentStepsFor(family, matched.map((row) => row.id));
  const open: HeaderRow[] = [];
  let refreshed = 0;
  for (const row of matched) {
    let step = normalizeStep(family, steps.get(row.id) || "");
    if (!step && refreshed < 40) {
      refreshed += 1;
      step = normalizeStep(family, await refreshTrxStepStatus(family, row.id, "open-supply").catch(() => ""));
    }
    if (!step) step = row.bankDone ? TRX_LAST_STEP : "type";
    if (step !== TRX_LAST_STEP) open.push({ ...row, ky: step });
  }
  if (!open.length) return null;

  open.sort((a, b) => b.id - a.id);
  const chosen = open[0]!;
  const actors = await createActors(family, [chosen.id]);
  const createdBy = actors.get(chosen.id) || chosen.registrar || "";
  const createdByName = (await displayNameFor(createdBy)) || createdBy || "نامشخص";
  const currentStep = chosen.ky || "type";
  return {
    transactionId: chosen.id,
    family,
    title: chosen.title,
    currentStep,
    currentStepLabel: stepLabel(family, currentStep),
    createdBy,
    createdByName,
    supplyIds: chosen.supplyIds.filter((id) => wanted.has(id)),
    href: hrefFor(family, chosen.id),
    openCount: open.length,
  };
}

export function openSupplyMessage(open: OpenSupplyTransaction): string {
  const extra = open.openCount > 1
    ? ` و ${ (open.openCount - 1).toLocaleString("fa-IR") } تراکنش باز دیگر`
    : "";
  return `تراکنش #${open.transactionId} برای این محل تأمین هنوز باز است و به آخرین مرحله نرسیده${extra}. ایجادکننده: ${open.createdByName}`;
}
