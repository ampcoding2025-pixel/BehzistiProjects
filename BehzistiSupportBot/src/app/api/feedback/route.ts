import { NextResponse } from "next/server";
import { readFile, copyFile, mkdir } from "fs/promises";
import path from "path";
import { requireAuth } from "@/lib/http/authz";
import { withCors as applyCors, corsPreflight } from "@/lib/http/cors";
import { writeAudit } from "@/lib/audit/log";
import {
  createFeedback,
  listFeedback,
  setFeedbackStatus,
  type FeedbackLabel,
} from "@/lib/feedback/store";
import { buildOperatorContext, hasPermission } from "@/lib/operator-authz";
import { getRoutingStore } from "@/lib/routing";
import { writeJsonAtomic } from "@/lib/persist/atomic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LABELS: FeedbackLabel[] = [
  "correct",
  "incorrect",
  "needs_knowledge",
  "handoff_ok",
  "unsafe",
];

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  return withCors(NextResponse.json({ items: await listFeedback() }));
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;

  const body = (await req.json()) as {
    action?: "create" | "approve" | "reject" | "apply_golden";
    label?: FeedbackLabel;
    note?: string;
    sessionId?: string;
    question?: string;
    answerExcerpt?: string;
    id?: string;
    goldenDraft?: {
      question: string;
      expect: { mustAbstain?: boolean; minChunks?: number; preferredDocIds?: string[] };
    };
  };

  const action = body.action || "create";

  if (action === "create") {
    if (!body.label || !LABELS.includes(body.label)) {
      return withCors(NextResponse.json({ error: "label required" }, { status: 400 }));
    }
    const item = await createFeedback({
      label: body.label,
      note: body.note,
      sessionId: body.sessionId,
      question: body.question,
      answerExcerpt: body.answerExcerpt,
      createdBy: auth.session?.user.displayName || auth.session?.user.email,
      goldenDraft: body.goldenDraft,
    });
    await writeAudit({
      action: "feedback.create",
      actorId: auth.session?.user.id,
      actorName: auth.session?.user.displayName,
      resourceType: "feedback",
      resourceId: item.id,
      outcome: "ok",
      meta: { label: body.label },
    }).catch(() => undefined);
    return withCors(NextResponse.json({ ok: true, item }));
  }

  const routing = await getRoutingStore();
  const op = buildOperatorContext(auth, routing.agents);
  const canApprove =
    op.bypassed ||
    op.agent?.role === "admin" ||
    op.agent?.role === "supervisor" ||
    hasPermission(op, "manageSettings");

  if (!canApprove) {
    return withCors(NextResponse.json({ error: "approver_required" }, { status: 403 }));
  }
  if (!body.id) {
    return withCors(NextResponse.json({ error: "id required" }, { status: 400 }));
  }

  if (action === "approve" || action === "reject") {
    const item = await setFeedbackStatus(
      body.id,
      action === "approve" ? "approved" : "rejected",
    );
    await writeAudit({
      action: `feedback.${action}`,
      actorId: auth.session?.user.id,
      actorName: auth.session?.user.displayName,
      resourceType: "feedback",
      resourceId: item.id,
      outcome: "ok",
    }).catch(() => undefined);
    return withCors(NextResponse.json({ ok: true, item }));
  }

  if (action === "apply_golden") {
    const items = await listFeedback();
    const item = items.find((x) => x.id === body.id);
    if (!item || item.status !== "approved") {
      return withCors(
        NextResponse.json({ error: "must_be_approved" }, { status: 400 }),
      );
    }
    if (!item.goldenDraft?.question) {
      return withCors(
        NextResponse.json({ error: "goldenDraft_required" }, { status: 400 }),
      );
    }

    const goldenPath = path.join(process.cwd(), "data", "eval", "golden-set.json");
    const backupDir = path.join(process.cwd(), "data", "eval", "backups");
    await mkdir(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await copyFile(goldenPath, path.join(backupDir, `golden-${stamp}.json`));

    const raw = await readFile(goldenPath, "utf8");
    const golden = JSON.parse(raw) as {
      version: string;
      cases: Array<Record<string, unknown>>;
    };
    const caseId = `fb-${item.id}`;
    golden.cases.push({
      id: caseId,
      type: "feedback",
      question: item.goldenDraft.question,
      appId: "default",
      expect: item.goldenDraft.expect || { minChunks: 1, mustAbstain: false },
    });
    await writeJsonAtomic(goldenPath, golden);
    const applied = await setFeedbackStatus(item.id, "applied");
    await writeAudit({
      action: "feedback.apply_golden",
      actorId: auth.session?.user.id,
      actorName: auth.session?.user.displayName,
      resourceType: "feedback",
      resourceId: item.id,
      outcome: "ok",
      meta: { caseId },
    }).catch(() => undefined);
    return withCors(
      NextResponse.json({
        ok: true,
        item: applied,
        caseId,
        rollback: `restore data/eval/backups/golden-${stamp}.json`,
      }),
    );
  }

  return withCors(NextResponse.json({ error: "action نامعتبر" }, { status: 400 }));
}
