import { NextResponse } from "next/server";
import { invalidateKnowledgeCache } from "@/lib/knowledge";
import {
  addDatabaseConnection,
  getConfiguredDatabaseEndpoint,
  listDatabaseConnectionStatuses,
  removeDatabaseConnection,
  setDatabaseConnectionEnabled,
  syncDatabaseConnection,
  testDatabaseEndpoint,
  updateDatabaseConnection,
} from "@/lib/didban-sources";
import { requireAuth } from "@/lib/http/authz";
import { corsPreflight, withCors as applyCors } from "@/lib/http/cors";
import {
  buildOperatorContext,
  hasPermission,
} from "@/lib/operator-authz";
import { getRoutingStore } from "@/lib/routing";

export const runtime = "nodejs";
export const maxDuration = 900;
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

/** Any signed-in user on Knowledge can list connections; mutate needs knowledge/settings rights. */
async function gateDatabase(
  req: Request,
  mode: "read" | "write",
) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return { ok: false as const, error: auth.error, withCors };

  if (mode === "read") {
    return { ok: true as const, withCors, auth };
  }

  const routing = await getRoutingStore();
  const op = buildOperatorContext(auth, routing.agents);
  const canWrite =
    op.bypassed ||
    hasPermission(op, "manageSettings") ||
    hasPermission(op, "knowledgeReview") ||
    hasPermission(op, "knowledgePublish") ||
    op.agent?.role === "admin";

  if (!canWrite) {
    return {
      ok: false as const,
      withCors,
      error: withCors(
        NextResponse.json(
          { error: "مجوز مدیریت اتصال پایگاه داده ندارید" },
          { status: 403 },
        ),
      ),
    };
  }

  return { ok: true as const, withCors, auth };
}

export async function GET(req: Request) {
  const gate = await gateDatabase(req, "read");
  if (!gate.ok) return gate.error;
  try {
    return gate.withCors(
      NextResponse.json({
        configuredEndpoint: getConfiguredDatabaseEndpoint(),
        connections: await listDatabaseConnectionStatuses(),
      }),
    );
  } catch (error) {
    console.error("[database connections]", error);
    return gate.withCors(
      NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Could not load database connections.",
        },
        { status: 500 },
      ),
    );
  }
}

export async function POST(req: Request) {
  const gate = await gateDatabase(req, "write");
  if (!gate.ok) return gate.error;
  const withCors = gate.withCors;

  let body: Record<string, unknown>;
  try {
    const value: unknown = await req.json();
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return withCors(
        NextResponse.json({ error: "Invalid request body." }, { status: 400 }),
      );
    }
    body = value as Record<string, unknown>;
  } catch {
    return withCors(
      NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 }),
    );
  }

  try {
    if (body.action === "test") {
      await testDatabaseEndpoint(body.endpoint);
      return withCors(NextResponse.json({ connected: true }));
    }
    if (body.action === "add") {
      const connection = await addDatabaseConnection({
        name: body.name,
        endpoint: body.endpoint,
        serverIp: body.serverIp,
        databaseName: body.databaseName,
      });
      invalidateKnowledgeCache();
      return withCors(NextResponse.json({ connection }, { status: 201 }));
    }
    if (body.action === "update" && typeof body.id === "string") {
      const connection = await updateDatabaseConnection({
        id: body.id,
        name: body.name,
        endpoint: body.endpoint,
        serverIp: body.serverIp,
        databaseName: body.databaseName,
      });
      invalidateKnowledgeCache();
      return withCors(NextResponse.json({ connection }));
    }
    if (body.action === "delete" && typeof body.id === "string") {
      await removeDatabaseConnection(body.id);
      invalidateKnowledgeCache();
      return withCors(NextResponse.json({ removed: true }));
    }
    if (body.action === "sync" && typeof body.id === "string") {
      const connection = await syncDatabaseConnection(body.id);
      invalidateKnowledgeCache();
      return withCors(NextResponse.json({ connection }));
    }
    if (
      body.action === "set-enabled" &&
      typeof body.id === "string" &&
      typeof body.enabled === "boolean"
    ) {
      const connection = await setDatabaseConnectionEnabled(
        body.id,
        body.enabled,
      );
      invalidateKnowledgeCache();
      return withCors(NextResponse.json({ connection }));
    }
    return withCors(
      NextResponse.json(
        { error: "Unsupported database connection action." },
        { status: 400 },
      ),
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Database connection action failed.";
    console.error("[database connection action]", message);
    return withCors(NextResponse.json({ error: message }, { status: 502 }));
  }
}
