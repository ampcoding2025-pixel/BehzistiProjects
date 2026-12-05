import type { ChatSession } from "@/lib/types";
import { dbQuery } from "./client";

export async function pgGetSession(id: string): Promise<ChatSession | null> {
  const res = await dbQuery<{ payload: ChatSession }>(
    `SELECT payload FROM chat_sessions WHERE id = $1`,
    [id],
  );
  return res.rows[0]?.payload ?? null;
}

export async function pgListSessions(): Promise<ChatSession[]> {
  const res = await dbQuery<{ payload: ChatSession }>(
    `SELECT payload FROM chat_sessions ORDER BY updated_at DESC`,
  );
  return res.rows.map((r) => r.payload);
}

export async function pgUpsertSession(session: ChatSession): Promise<void> {
  await dbQuery(
    `INSERT INTO chat_sessions (id, created_at, updated_at, status, payload)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (id) DO UPDATE SET
       updated_at = EXCLUDED.updated_at,
       status = EXCLUDED.status,
       payload = EXCLUDED.payload`,
    [
      session.id,
      session.createdAt,
      session.updatedAt,
      session.status,
      JSON.stringify(session),
    ],
  );
}
