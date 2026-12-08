import { mkdir, readFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import type { ChatMessage, ChatSession, SessionStatus } from "./types";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";
import { redactPii } from "@/lib/privacy/pii";
import { getStorageBackend } from "@/lib/db/client";
import {
  pgGetSession,
  pgListSessions,
  pgUpsertSession,
} from "@/lib/db/sessions-pg";
import { mintChatAccessKey } from "@/lib/chat-access";
import { resolveWelcomeMessage } from "@/lib/skills/runtime";

const SESSIONS_FILE = path.join(runtimeDir(), "sessions.json");
const REDACT_MESSAGES =
  (process.env.SESSION_REDACT_PII || "true").trim().toLowerCase() !== "false";

type StoreShape = {
  sessions: Record<string, ChatSession>;
};

async function ensureStore(): Promise<StoreShape> {
  await mkdir(runtimeDir(), { recursive: true });
  try {
    const raw = await readFile(SESSIONS_FILE, "utf8");
    return JSON.parse(raw) as StoreShape;
  } catch {
    const empty: StoreShape = { sessions: {} };
    await writeJsonAtomic(SESSIONS_FILE, empty);
    return empty;
  }
}

async function saveStore(store: StoreShape) {
  await writeJsonAtomic(SESSIONS_FILE, store);
}

async function newSession(userLabel?: string, appId?: string): Promise<ChatSession> {
  const now = new Date().toISOString();
  const welcome = await resolveWelcomeMessage("fa");
  const messages: ChatMessage[] = welcome
    ? [
        {
          id: randomUUID(),
          role: "assistant",
          content: welcome,
          createdAt: now,
        },
      ]
    : [];
  return {
    id: randomUUID(),
    accessKey: mintChatAccessKey(),
    createdAt: now,
    updatedAt: now,
    status: "bot",
    userLabel: userLabel || "کاربر",
    appId: appId || "default",
    messages,
    skillState: {},
  };
}

export async function createSession(userLabel?: string, appId?: string): Promise<ChatSession> {
  const session = await newSession(userLabel, appId);
  if (getStorageBackend() === "postgres") {
    await pgUpsertSession(session);
    return session;
  }
  const store = await ensureStore();
  store.sessions[session.id] = session;
  await saveStore(store);
  return session;
}

export async function getSession(id: string): Promise<ChatSession | null> {
  if (getStorageBackend() === "postgres") return pgGetSession(id);
  const store = await ensureStore();
  return store.sessions[id] ?? null;
}

export async function listSessions(): Promise<ChatSession[]> {
  if (getStorageBackend() === "postgres") return pgListSessions();
  const store = await ensureStore();
  return Object.values(store.sessions).sort(
    (a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt),
  );
}

export async function appendMessage(
  sessionId: string,
  message: Omit<ChatMessage, "id" | "createdAt"> & Partial<Pick<ChatMessage, "id" | "createdAt">>,
): Promise<ChatSession> {
  const session = await getSession(sessionId);
  if (!session) throw new Error("SESSION_NOT_FOUND");

  const content = REDACT_MESSAGES
    ? redactPii(message.content).text
    : message.content;

  const full: ChatMessage = {
    id: message.id ?? randomUUID(),
    createdAt: message.createdAt ?? new Date().toISOString(),
    role: message.role,
    content,
    sources: message.sources,
    confidence: message.confidence,
    workflow: message.workflow,
    requestProgress: message.requestProgress,
  };
  session.messages.push(full);
  session.updatedAt = full.createdAt;

  if (getStorageBackend() === "postgres") {
    await pgUpsertSession(session);
    return session;
  }
  const store = await ensureStore();
  store.sessions[sessionId] = session;
  await saveStore(store);
  return session;
}

export async function setSessionStatus(
  sessionId: string,
  status: SessionStatus,
  extra?: Partial<
    Pick<
      ChatSession,
      | "agentId"
      | "agentName"
      | "departmentId"
      | "departmentName"
      | "teamId"
      | "teamName"
      | "assignedBy"
    >
  >,
): Promise<ChatSession> {
  const session = await getSession(sessionId);
  if (!session) throw new Error("SESSION_NOT_FOUND");
  session.status = status;
  session.updatedAt = new Date().toISOString();
  if (extra) {
    if ("agentId" in extra) session.agentId = extra.agentId;
    if ("agentName" in extra) session.agentName = extra.agentName;
    if ("departmentId" in extra) session.departmentId = extra.departmentId;
    if ("departmentName" in extra) session.departmentName = extra.departmentName;
    if ("teamId" in extra) session.teamId = extra.teamId;
    if ("teamName" in extra) session.teamName = extra.teamName;
    if ("assignedBy" in extra) session.assignedBy = extra.assignedBy;
  }

  if (getStorageBackend() === "postgres") {
    await pgUpsertSession(session);
    return session;
  }
  const store = await ensureStore();
  store.sessions[sessionId] = session;
  await saveStore(store);
  return session;
}

export async function patchSession(
  sessionId: string,
  extra: Partial<
    Pick<
      ChatSession,
      | "agentId"
      | "agentName"
      | "departmentId"
      | "departmentName"
      | "teamId"
      | "teamName"
      | "assignedBy"
      | "status"
      | "skillState"
      | "userLabel"
    >
  >,
): Promise<ChatSession> {
  const session = await getSession(sessionId);
  if (!session) throw new Error("SESSION_NOT_FOUND");
  Object.assign(session, extra);
  session.updatedAt = new Date().toISOString();

  if (getStorageBackend() === "postgres") {
    await pgUpsertSession(session);
    return session;
  }
  const store = await ensureStore();
  store.sessions[sessionId] = session;
  await saveStore(store);
  return session;
}
