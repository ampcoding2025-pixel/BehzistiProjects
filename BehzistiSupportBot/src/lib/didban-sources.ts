import { createHash, randomUUID } from "crypto";
import { mkdir, readFile, rename, rm, writeFile } from "fs/promises";
import path from "path";
import { isIP } from "net";
import type { KnowledgeDoc } from "./types";
import { defaultGovernance } from "./knowledge-lifecycle";

const RUNTIME_DIR = path.join(process.cwd(), "data", "runtime");
const CONNECTIONS_FILE = path.join(RUNTIME_DIR, "database-connections.json");
/** Offline Didban seed — not under legacy `data/knowledge/faq/`. */
const LOCAL_SEED_FILE = path.join(
  RUNTIME_DIR,
  "didban-frequent-faq-seed.json",
);
const PAGE_SIZE = 100;
const MAX_PAGES = 10_000;
let docsByConnection = new Map<string, KnowledgeDoc[]>();

export type DatabaseSourceKey = "didban" | "armaghan";

export type DatabaseConnection = {
  id: string;
  name: string;
  endpoint: string;
  /** Stable catalog key for seeded org databases. */
  sourceKey?: DatabaseSourceKey;
  /** Always read-only against upstream SQL / knowledge APIs. */
  accessMode?: "read";
  /** SQL / source server host or IP (e.g. Didban 10.1.0.156), not the local API proxy. */
  serverIp?: string;
  /** SQL database name (e.g. DidehbanDb). */
  databaseName?: string;
  /** No HTTP knowledge API — listed for read-only reference only. */
  catalogOnly?: boolean;
  enabled: boolean;
  syncedAt: string | null;
  syncedCases: number;
};

export type DatabaseConnectionStatus = DatabaseConnection & {
  host: string;
  serverIp: string;
  databaseName: string;
  accessMode: "read";
  /** True when live API is reachable OR a local/offline index is ready to use. */
  connected: boolean;
  /** True when the AiTicket API responded to a live health check. */
  live: boolean;
  /** True when a local cases index (synced or seeded) exists on disk. */
  cached: boolean;
  error: string | null;
  credentials: "managed-on-upstream";
};

/** Verified internal Didban SQL host (see AiTicket docs). Overridable via env. */
export function getConfiguredDidbanServerIp(): string {
  const fromEnv = String(process.env.DIDBAN_SQL_HOST || "").trim();
  return fromEnv || "10.1.0.156";
}

export function getConfiguredDidbanDatabaseName(): string {
  const fromEnv = String(process.env.DIDBAN_SQL_DATABASE || "").trim();
  return fromEnv || "DidehbanDb";
}

/** Armaghan / PayDisk HQ SQL host. Overridable via env. */
export function getConfiguredArmaghanServerIp(): string {
  const fromEnv = String(process.env.ARMAGHAN_SQL_HOST || "").trim();
  return fromEnv || "10.1.0.155";
}

export function getConfiguredArmaghanDatabaseName(): string {
  const fromEnv = String(process.env.ARMAGHAN_SQL_DATABASE || "").trim();
  return fromEnv || "DB_Mostamary";
}

export function getConfiguredDatabaseEndpoint(): string {
  return normalizeDatabaseEndpoint(process.env.DIDBAN_KNOWLEDGE_API || "http://localhost:5088");
}

type CasesPage = {
  items?: Array<{
    id?: string;
    requestClass?: string;
    subjectName?: string;
    departmentName?: string;
    answerExcerpt?: string | null;
  }>;
  page?: number;
  pageSize?: number;
  total?: number;
};

function isMissingFile(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

function isPrivateIpv4(host: string): boolean {
  if (isIP(host) !== 4) return false;
  const octets = host.split(".").map(Number);
  return (
    octets[0] === 10 ||
    octets[0] === 127 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}

export function normalizeDatabaseEndpoint(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Enter the private AiTicket API address.");
  }

  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("Enter a valid HTTP or HTTPS address.");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const localHost = host === "localhost" || host === "::1";
  if (
    !["http:", "https:"].includes(url.protocol) ||
    (!localHost && !isPrivateIpv4(host)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "")
  ) {
    throw new Error("Use a private IPv4 address or localhost with no path or credentials.");
  }

  return url.origin;
}

function normalizeOptionalServerIp(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const host = value.trim().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host === "::1") return host;
  if (!isPrivateIpv4(host)) {
    throw new Error("Server IP must be a private IPv4 address or localhost.");
  }
  return host;
}

function normalizeOptionalDatabaseName(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const name = value.trim();
  if (name.length > 128) {
    throw new Error("Database name must be at most 128 characters.");
  }
  return name;
}

function isCatalogLocked(connection: DatabaseConnection): boolean {
  return (
    connection.sourceKey === "didban" ||
    connection.sourceKey === "armaghan" ||
    Boolean(connection.catalogOnly)
  );
}

async function readConnections(): Promise<DatabaseConnection[]> {
  try {
    const raw = await readFile(CONNECTIONS_FILE, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (
      !Array.isArray(parsed) ||
      parsed.some(
        (item) =>
          typeof item !== "object" ||
          item === null ||
          !("id" in item) ||
          typeof item.id !== "string" ||
          !/^[0-9a-f-]{36}$/i.test(item.id) ||
          !("name" in item) ||
          typeof item.name !== "string" ||
          !item.name.trim() ||
          !("endpoint" in item) ||
          typeof item.endpoint !== "string" ||
          normalizeDatabaseEndpoint(item.endpoint) !== item.endpoint ||
          !("enabled" in item) ||
          typeof item.enabled !== "boolean" ||
          !("syncedAt" in item) ||
          (item.syncedAt !== null && typeof item.syncedAt !== "string") ||
          !("syncedCases" in item) ||
          !Number.isSafeInteger(item.syncedCases) ||
          (item.syncedCases as number) < 0,
      )
    ) {
      throw new Error("Invalid database connection configuration.");
    }
    return parsed as DatabaseConnection[];
  } catch (error) {
    if (isMissingFile(error)) return [];
    throw error;
  }
}

async function writeConnections(connections: DatabaseConnection[]): Promise<void> {
  await mkdir(RUNTIME_DIR, { recursive: true });
  const tempFile = path.join(RUNTIME_DIR, `database-connections-${randomUUID()}.tmp`);
  await writeFile(tempFile, JSON.stringify(connections, null, 2), "utf8");
  await rename(tempFile, CONNECTIONS_FILE);
}

function getConnectionOrThrow(
  connections: DatabaseConnection[],
  id: string,
): DatabaseConnection {
  const connection = connections.find((item) => item.id === id);
  if (!connection) throw new Error("Database connection not found.");
  return connection;
}

function casesEndpoint(endpoint: string, page: number): string {
  const url = new URL("/api/v1/knowledge/answers/cases", endpoint);
  url.searchParams.set("page", String(page));
  url.searchParams.set("pageSize", String(PAGE_SIZE));
  return url.toString();
}

async function requestJson(url: string, timeoutMs = 20_000): Promise<unknown> {
  const response = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`AiTicket API returned HTTP ${response.status}.`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error("AiTicket API returned an invalid JSON response.");
  }
}

export async function testDatabaseEndpoint(
  endpointInput: unknown,
  timeoutMs = 20_000,
): Promise<void> {
  const endpoint = normalizeDatabaseEndpoint(endpointInput);
  const url = new URL("/api/v1/knowledge/answers/summary", endpoint);
  await requestJson(url.toString(), timeoutMs);
}

function toKnowledgeDocs(page: CasesPage): KnowledgeDoc[] {
  return (page.items ?? [])
    .filter((item) => item.id && item.answerExcerpt?.trim())
    .map((item) => {
      const answer = item.answerExcerpt!
        .replace(/(?<![0-9۰-۹])[0-9۰-۹]{10}(?![0-9۰-۹])/g, "[کد ملی]")
        .replace(/0[0-9۰-۹]{9,10}/g, "[تلفن]")
        .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[رایانامه]");
      const topic = [item.requestClass, item.subjectName].filter(Boolean).join(" · ");
      const id = createHash("sha256").update(item.id!).digest("hex").slice(0, 24);
      return {
        id: `didban-case-${id}`,
        source: "faq" as const,
        title: `پاسخ تاریخی دیده‌بان${topic ? ` · ${topic}` : ""}`,
        text: `موضوع: ${topic || "نامشخص"}\nپاسخ ثبت‌شده (اعتبارسنجی‌نشده): ${answer}`,
        tags: [item.requestClass, item.subjectName, item.departmentName].filter(
          (tag): tag is string => Boolean(tag?.trim()),
        ),
        appIds: ["behzisti-portal"],
        categoryIds: ["didban-historical"],
        governance: defaultGovernance({
          status: "published",
          validity: "available_unvalidated",
          version: "historical",
          issuer: "دیده‌بان / AiTicket",
          categoryIds: ["didban-historical"],
        }),
        meta: {
          category: "پاسخ تاریخی دیده‌بان · اعتبارسنجی‌نشده",
          validity: "available_unvalidated",
        },
      };
    });
}

async function syncCases(endpoint: string): Promise<KnowledgeDoc[]> {
  const firstUrl = casesEndpoint(endpoint, 1);
  const firstValue = await requestJson(firstUrl);
  if (typeof firstValue !== "object" || firstValue === null) {
    throw new Error("AiTicket API returned an invalid cases page.");
  }
  const first = firstValue as CasesPage;
  const total = first.total;
  const pageSize = first.pageSize ?? PAGE_SIZE;
  if (
    !Array.isArray(first.items) ||
    !Number.isSafeInteger(total) ||
    total! < 0 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1
  ) {
    throw new Error("AiTicket API returned invalid pagination metadata.");
  }

  const pageCount = Math.ceil(total! / pageSize);
  if (pageCount > MAX_PAGES) {
    throw new Error(`AiTicket API returned too many pages to sync (${pageCount}).`);
  }

  const docs = toKnowledgeDocs(first);
  for (let pageNumber = 2; pageNumber <= pageCount; pageNumber += 1) {
    const value = await requestJson(casesEndpoint(endpoint, pageNumber));
    if (typeof value !== "object" || value === null || !Array.isArray((value as CasesPage).items)) {
      throw new Error(`AiTicket API returned an invalid cases page (${pageNumber}).`);
    }
    docs.push(...toKnowledgeDocs(value as CasesPage));
  }
  return docs;
}

function indexPath(id: string): string {
  return path.join(RUNTIME_DIR, `didban-cases-${id}.json`);
}

async function readLocalIndex(id: string): Promise<KnowledgeDoc[] | null> {
  try {
    let docs = docsByConnection.get(id);
    if (!docs) {
      const raw = await readFile(indexPath(id), "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return null;
      docs = (parsed as KnowledgeDoc[]).map((doc) => ({
        ...doc,
        governance:
          doc.governance ||
          defaultGovernance({
            status: "published",
            validity:
              (doc.meta?.validity as "available_unvalidated" | undefined) ||
              "available_unvalidated",
            issuer: "دیده‌بان / AiTicket",
          }),
      }));
      docsByConnection.set(id, docs);
    }
    return docs;
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

async function writeLocalIndex(id: string, docs: KnowledgeDoc[]): Promise<void> {
  await mkdir(RUNTIME_DIR, { recursive: true });
  const tempFile = path.join(RUNTIME_DIR, `didban-cases-${id}-${randomUUID()}.tmp`);
  await writeFile(tempFile, JSON.stringify(docs), "utf8");
  await rename(tempFile, indexPath(id));
  docsByConnection.set(id, docs);
}

type LocalFaqSeed = {
  id?: string;
  title?: string;
  category?: string;
  tags?: string[];
  appIds?: string[];
  question?: string;
  answer?: string;
};

async function loadLocalSeedDocs(): Promise<KnowledgeDoc[]> {
  const raw = await readFile(LOCAL_SEED_FILE, "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error("Local Didban FAQ seed is invalid.");
  }
  return (parsed as LocalFaqSeed[])
    .filter((item) => item.id && item.title && item.answer?.trim())
    .map((item) => {
      const answer = item.answer!
        .replace(/(?<![0-9۰-۹])[0-9۰-۹]{10}(?![0-9۰-۹])/g, "[کد ملی]")
        .replace(/0[0-9۰-۹]{9,10}/g, "[تلفن]")
        .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[رایانامه]");
      return {
        id: `didban-seed-${item.id}`,
        source: "faq" as const,
        title: item.title!,
        text: `سؤال: ${item.question || item.title}\nپاسخ ثبت‌شده (اعتبارسنجی‌نشده): ${answer}`,
        tags: (item.tags || []).filter(Boolean),
        appIds: item.appIds?.length ? item.appIds : ["behzisti-portal"],
        categoryIds: ["didban-historical"],
        governance: defaultGovernance({
          status: "published",
          validity: "available_unvalidated",
          version: "historical-seed",
          issuer: "دیده‌بان / seed محلی",
          categoryIds: ["didban-historical"],
        }),
        meta: {
          category: item.category || "پاسخ تاریخی دیده‌بان · اعتبارسنجی‌نشده",
          validity: "available_unvalidated",
          seed: "local-faq",
        },
      };
    });
}

function inferSourceKey(connection: DatabaseConnection): DatabaseSourceKey | undefined {
  if (connection.sourceKey === "didban" || connection.sourceKey === "armaghan") {
    return connection.sourceKey;
  }
  if (
    /ارمغان|armaghan|mostamary/i.test(
      `${connection.name} ${connection.databaseName || ""} ${connection.serverIp || ""}`,
    ) ||
    connection.serverIp === "10.1.0.155"
  ) {
    return "armaghan";
  }
  if (
    /دیده‌بان|didehban|didban|پایگاه دانش سازمانی/i.test(
      `${connection.name} ${connection.databaseName || ""}`,
    ) ||
    connection.serverIp === "10.1.0.156" ||
    /DidehbanDb/i.test(connection.databaseName || "")
  ) {
    return "didban";
  }
  return undefined;
}

function withCatalogDefaults(
  connection: DatabaseConnection,
): DatabaseConnection {
  const sourceKey = inferSourceKey(connection);
  if (sourceKey === "armaghan") {
    return {
      ...connection,
      sourceKey: "armaghan",
      accessMode: "read",
      catalogOnly: true,
      name: connection.name || "ارمغان",
      serverIp: connection.serverIp || getConfiguredArmaghanServerIp(),
      databaseName:
        connection.databaseName || getConfiguredArmaghanDatabaseName(),
      endpoint:
        connection.endpoint ||
        `http://${getConfiguredArmaghanServerIp()}`,
    };
  }
  if (sourceKey === "didban") {
    return {
      ...connection,
      sourceKey: "didban",
      accessMode: "read",
      catalogOnly: false,
      name: connection.name || "پایگاه دانش سازمانی",
      serverIp: connection.serverIp || getConfiguredDidbanServerIp(),
      databaseName:
        connection.databaseName || getConfiguredDidbanDatabaseName(),
      endpoint: connection.endpoint || getConfiguredDatabaseEndpoint(),
    };
  }
  return { ...connection, accessMode: "read" };
}

function catalogSeed(): DatabaseConnection[] {
  return [
    {
      id: randomUUID(),
      sourceKey: "didban",
      accessMode: "read",
      name: "دیده‌بان",
      endpoint: getConfiguredDatabaseEndpoint(),
      serverIp: getConfiguredDidbanServerIp(),
      databaseName: getConfiguredDidbanDatabaseName(),
      catalogOnly: false,
      enabled: true,
      syncedAt: null,
      syncedCases: 0,
    },
    {
      id: randomUUID(),
      sourceKey: "armaghan",
      accessMode: "read",
      name: "ارمغان",
      endpoint: `http://${getConfiguredArmaghanServerIp()}`,
      serverIp: getConfiguredArmaghanServerIp(),
      databaseName: getConfiguredArmaghanDatabaseName(),
      catalogOnly: true,
      enabled: true,
      syncedAt: null,
      syncedCases: 0,
    },
  ];
}

/** Ensure org catalog DBs exist (Didban + Armaghan); user connections can still be added. */
export async function ensureDefaultDidbanConnection(): Promise<DatabaseConnection[]> {
  let connections = await readConnections();
  if (!connections.length) {
    connections = catalogSeed();
    await writeConnections(connections);
  }

  let touchedMeta = false;
  connections = connections.map((connection) => {
    const next = withCatalogDefaults(connection);
    if (JSON.stringify(next) !== JSON.stringify(connection)) touchedMeta = true;
    return next;
  });

  const hasDidban = connections.some((c) => inferSourceKey(c) === "didban");
  const hasArmaghan = connections.some((c) => inferSourceKey(c) === "armaghan");
  if (!hasDidban || !hasArmaghan) {
    const seed = catalogSeed();
    if (!hasDidban) {
      connections.push(seed.find((c) => c.sourceKey === "didban")!);
      touchedMeta = true;
    }
    if (!hasArmaghan) {
      connections.push(seed.find((c) => c.sourceKey === "armaghan")!);
      touchedMeta = true;
    }
  }
  if (touchedMeta) await writeConnections(connections);

  for (const connection of connections) {
    if (connection.catalogOnly || connection.sourceKey === "armaghan") continue;
    const existing = await readLocalIndex(connection.id);
    if (existing?.length) continue;
    const seed = await loadLocalSeedDocs();
    await writeLocalIndex(connection.id, seed);
    const updated: DatabaseConnection = {
      ...connection,
      syncedAt: new Date().toISOString(),
      syncedCases: seed.length,
    };
    connections = connections.map((item) =>
      item.id === connection.id ? updated : item,
    );
    await writeConnections(connections);
  }
  return connections;
}

export async function listDatabaseConnections(): Promise<DatabaseConnection[]> {
  return ensureDefaultDidbanConnection();
}

export async function listDatabaseConnectionStatuses(): Promise<DatabaseConnectionStatus[]> {
  const connections = await ensureDefaultDidbanConnection();
  return Promise.all(
    connections.map(async (connection) => {
      const sourceKey = inferSourceKey(connection);
      const catalogOnly =
        Boolean(connection.catalogOnly) || sourceKey === "armaghan";
      let live = false;
      let error: string | null = null;
      if (!catalogOnly) {
        try {
          await testDatabaseEndpoint(connection.endpoint, 5_000);
          live = true;
        } catch (cause) {
          error =
            cause instanceof Error
              ? cause.message
              : "Could not reach the AiTicket API.";
        }
      }

      const cachedDocs = catalogOnly
        ? null
        : await readLocalIndex(connection.id);
      const cached = Boolean(cachedDocs?.length);
      let apiHost = "";
      try {
        apiHost = new URL(connection.endpoint).host;
      } catch {
        apiHost = "";
      }
      const serverIp =
        connection.serverIp ||
        (sourceKey === "armaghan"
          ? getConfiguredArmaghanServerIp()
          : getConfiguredDidbanServerIp());
      const databaseName =
        connection.databaseName ||
        (sourceKey === "armaghan"
          ? getConfiguredArmaghanDatabaseName()
          : getConfiguredDidbanDatabaseName());
      return {
        ...connection,
        sourceKey,
        accessMode: "read" as const,
        catalogOnly,
        // Prefer SQL server IP for the table; fall back to API host.
        host: serverIp || apiHost,
        serverIp,
        databaseName,
        live,
        cached,
        // Catalog rows are available as read-only references; API rows need live/cache.
        connected: catalogOnly ? true : live || cached,
        error: catalogOnly || live || cached ? null : error,
        credentials: "managed-on-upstream",
      };
    }),
  );
}

export async function addDatabaseConnection(input: {
  name: unknown;
  endpoint: unknown;
  serverIp?: unknown;
  databaseName?: unknown;
}): Promise<DatabaseConnection> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 80) {
    throw new Error("Connection name must be 1–80 characters.");
  }
  const endpoint = normalizeDatabaseEndpoint(input.endpoint);
  const serverIp = normalizeOptionalServerIp(input.serverIp);
  const databaseName = normalizeOptionalDatabaseName(input.databaseName);
  const connections = await ensureDefaultDidbanConnection();
  if (connections.some((connection) => connection.endpoint === endpoint)) {
    throw new Error("This knowledge API address is already in the connection list.");
  }
  const connection: DatabaseConnection = {
    id: randomUUID(),
    name,
    endpoint,
    accessMode: "read",
    ...(serverIp ? { serverIp } : {}),
    ...(databaseName ? { databaseName } : {}),
    enabled: false,
    syncedAt: null,
    syncedCases: 0,
  };
  await writeConnections([connection, ...connections]);
  return connection;
}

export async function updateDatabaseConnection(input: {
  id: string;
  name: unknown;
  endpoint: unknown;
  serverIp?: unknown;
  databaseName?: unknown;
}): Promise<DatabaseConnection> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 80) {
    throw new Error("Connection name must be 1–80 characters.");
  }
  const endpoint = normalizeDatabaseEndpoint(input.endpoint);
  const serverIp = normalizeOptionalServerIp(input.serverIp);
  const databaseName = normalizeOptionalDatabaseName(input.databaseName);
  const connections = await ensureDefaultDidbanConnection();
  const current = getConnectionOrThrow(connections, input.id);
  if (isCatalogLocked(current)) {
    throw new Error(
      "اتصال‌های کاتالوگ سازمانی (دیده‌بان/ارمغان) قابل ویرایش نیستند.",
    );
  }
  if (
    connections.some(
      (connection) =>
        connection.id !== current.id && connection.endpoint === endpoint,
    )
  ) {
    throw new Error("This knowledge API address is already in the connection list.");
  }
  const endpointChanged = endpoint !== current.endpoint;
  const updated: DatabaseConnection = {
    ...current,
    name,
    endpoint,
    accessMode: "read",
    serverIp,
    databaseName,
    enabled: endpointChanged ? false : current.enabled,
    syncedAt: endpointChanged ? null : current.syncedAt,
    syncedCases: endpointChanged ? 0 : current.syncedCases,
  };
  await writeConnections(
    connections.map((item) => (item.id === current.id ? updated : item)),
  );
  if (endpointChanged) {
    await rm(indexPath(current.id), { force: true });
    docsByConnection.delete(current.id);
  }
  return updated;
}

export async function removeDatabaseConnection(id: string): Promise<void> {
  const connections = await ensureDefaultDidbanConnection();
  const current = getConnectionOrThrow(connections, id);
  if (isCatalogLocked(current)) {
    throw new Error(
      "اتصال‌های کاتالوگ سازمانی (دیده‌بان/ارمغان) قابل حذف نیستند.",
    );
  }
  await writeConnections(connections.filter((item) => item.id !== id));
  await rm(indexPath(id), { force: true });
  docsByConnection.delete(id);
}

export async function syncDatabaseConnection(id: string): Promise<DatabaseConnection> {
  const connections = await readConnections();
  const connection = getConnectionOrThrow(connections, id);

  let docs: KnowledgeDoc[];
  try {
    docs = await syncCases(connection.endpoint);
  } catch (liveError) {
    // Offline / API down: keep or seed a local index so toggle still works.
    const existing = await readLocalIndex(id);
    if (existing?.length) {
      return connection;
    }
    try {
      docs = await loadLocalSeedDocs();
    } catch {
      throw liveError instanceof Error
        ? liveError
        : new Error("Could not sync AiTicket API and no local Didban seed is available.");
    }
  }

  await writeLocalIndex(id, docs);
  const updated: DatabaseConnection = {
    ...connection,
    syncedAt: new Date().toISOString(),
    syncedCases: docs.length,
  };
  await writeConnections(connections.map((item) => (item.id === id ? updated : item)));
  return updated;
}

export async function setDatabaseConnectionEnabled(
  id: string,
  enabled: boolean,
): Promise<DatabaseConnection> {
  const connections = await readConnections();
  const current = getConnectionOrThrow(connections, id);
  if (enabled) {
    const cached = await readLocalIndex(id);
    if (!cached?.length) {
      // Prefer live sync; falls back to local FAQ seed when API is down.
      await syncDatabaseConnection(id);
    }
  }
  const latest = await readConnections();
  const target = getConnectionOrThrow(latest, id);
  const updated = { ...target, enabled };
  await writeConnections(latest.map((item) => (item.id === id ? updated : item)));
  return updated;
}

export async function loadEnabledDatabaseDocs(): Promise<KnowledgeDoc[]> {
  const connections = await ensureDefaultDidbanConnection();
  const enabled = connections.filter((connection) => connection.enabled);
  const indexes = await Promise.all(
    enabled.map(async (connection) => {
      // Armaghan is catalog + live SQL (cases API); never requires a FAQ index.
      if (
        connection.catalogOnly ||
        inferSourceKey(connection) === "armaghan"
      ) {
        return [] as KnowledgeDoc[];
      }
      const docs = await readLocalIndex(connection.id);
      if (!docs?.length) {
        // Soft-skip: missing index must not 500 chat/RAG (turn off or sync in UI).
        console.warn(
          `[didban-sources] enabled connection "${connection.name}" has no local index; skipped`,
        );
        return [] as KnowledgeDoc[];
      }
      return docs;
    }),
  );
  return indexes.flat();
}
