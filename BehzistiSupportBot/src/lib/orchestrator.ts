import { buildAnswer, retrieve, wantsHuman } from "@/lib/rag";
import { executeTool } from "@/lib/tools/gateway";
import {
  applyClaimGate,
  detectEvidenceConflicts,
  verifyClaimsAgainstEvidence,
  type ClaimVerification,
} from "@/lib/claim-verify";
import type { AnswerCitation, RetrievedChunk } from "@/lib/types";

export type OrchestratorState =
  | "intake"
  | "handoff_intent"
  | "retrieve"
  | "draft"
  | "verify"
  | "answer"
  | "abstain"
  | "handoff"
  | "done";

export type OrchestratorStep = {
  state: OrchestratorState;
  at: string;
  detail?: string;
};

export type OrchestratorInput = {
  question: string;
  appId?: string;
  categoryIds?: string[];
  actorId?: string;
  /** When true, use tool gateway for retrieval */
  useToolGateway?: boolean;
  /** Upload share/hierarchy ACL — omit to exclude uploads from RAG */
  uploadVisibility?: import("@/lib/knowledge-uploads").UploadVisibilityPrincipal | null;
};

export type OrchestratorResult = {
  state: OrchestratorState;
  steps: OrchestratorStep[];
  chunks: RetrievedChunk[];
  content: string;
  confidence: number;
  citations: AnswerCitation[];
  abstained: boolean;
  handoffSuggested: boolean;
  verification?: ClaimVerification;
  wantsHuman: boolean;
};

function step(state: OrchestratorState, detail?: string): OrchestratorStep {
  return { state, at: new Date().toISOString(), detail };
}

/**
 * Deterministic bounded workflow:
 * intake → (handoff_intent) → retrieve → draft → verify → answer|abstain|handoff
 */
export async function runOrchestrator(
  input: OrchestratorInput,
): Promise<OrchestratorResult> {
  const steps: OrchestratorStep[] = [];
  const question = input.question.trim();
  steps.push(step("intake", `len=${question.length}`));

  if (wantsHuman(question)) {
    steps.push(step("handoff_intent"));
    steps.push(step("handoff", "user_requested_human"));
    steps.push(step("done"));
    return {
      state: "done",
      steps,
      chunks: [],
      content:
        "درخواست اتصال به کارشناس زنده ثبت می‌شود. لطفاً منتظر بمانید یا از دکمه اتصال استفاده کنید.",
      confidence: 0,
      citations: [],
      abstained: true,
      handoffSuggested: true,
      wantsHuman: true,
    };
  }

  steps.push(step("retrieve"));
  let chunks: RetrievedChunk[] = [];

  if (input.useToolGateway !== false) {
    const tool = await executeTool({
      name: "knowledge_lookup",
      role: "orchestrator",
      actorId: input.actorId,
      args: {
        query: question,
        appId: input.appId,
        categoryIds: input.categoryIds,
        topK: 3,
        uploadVisibility: input.uploadVisibility ?? null,
      },
    });
    if (!tool.ok) {
      steps.push(step("retrieve", `tool_error:${tool.error}`));
      // Fallback to direct retrieve (still policy-filtered)
      chunks = await retrieve(question, {
        topK: 3,
        appId: input.appId,
        categoryIds: input.categoryIds,
        answersOnly: true,
        uploadVisibility: input.uploadVisibility ?? null,
      });
    } else {
      // Re-run retrieve for full chunk objects (tool returns summaries only)
      chunks = await retrieve(question, {
        topK: 3,
        appId: input.appId,
        categoryIds: input.categoryIds,
        answersOnly: true,
        uploadVisibility: input.uploadVisibility ?? null,
      });
      steps.push(
        step(
          "retrieve",
          `tool_ok count=${(tool.result as { count?: number })?.count ?? chunks.length}`,
        ),
      );
    }
  } else {
    chunks = await retrieve(question, {
      topK: 3,
      appId: input.appId,
      categoryIds: input.categoryIds,
      answersOnly: true,
      uploadVisibility: input.uploadVisibility ?? null,
    });
  }

  steps.push(step("draft"));
  const built = buildAnswer(question, chunks);

  if (built.abstained) {
    steps.push(step("abstain", "empty_or_weak_match"));
    steps.push(step("handoff", "abstain"));
    steps.push(step("done"));
    return {
      state: "done",
      steps,
      chunks,
      content: built.content,
      confidence: 0,
      citations: [],
      abstained: true,
      handoffSuggested: true,
      wantsHuman: false,
    };
  }

  steps.push(step("verify"));
  const conflicts = detectEvidenceConflicts(chunks);
  if (conflicts.conflict) {
    steps.push(step("verify", `conflict:${conflicts.notes.join(",")}`));
  }
  const verification = verifyClaimsAgainstEvidence(
    built.content,
    chunks,
    built.citations,
  );
  // Reflection: if claims weak AND conflict, force abstain
  let gated = applyClaimGate(built.content, verification);
  if (conflicts.conflict && verification.unsupportedCount > 0) {
    gated = {
      content:
        "در اسناد بازیابی‌شده نشانه‌هایی از ناسازگاری مشاهده شد و بخشی از پاسخ قابل تأیید نبود. لطفاً به کارشناس زنده متصل شوید.",
      handoffSuggested: true,
      blocked: true,
    };
  } else if (conflicts.conflict && !gated.blocked) {
    gated = {
      content:
        built.content +
        "\n\nهشدار: در شواهد بازیابی‌شده ناسازگاری عددی مشاهده شد؛ قبل از اتکا، با کارشناس یا منبع رسمی تطبیق دهید.",
      handoffSuggested: true,
      blocked: false,
    };
  }

  if (gated.blocked) {
    steps.push(step("abstain", "claims_unsupported"));
    steps.push(step("handoff", "verify_blocked"));
    steps.push(step("done"));
    return {
      state: "done",
      steps,
      chunks,
      content: gated.content,
      confidence: 0,
      citations: [],
      abstained: true,
      handoffSuggested: true,
      verification,
      wantsHuman: false,
    };
  }

  const handoffSuggested = built.handoffSuggested || gated.handoffSuggested;
  steps.push(step("answer", `confidence=${built.confidence.toFixed(2)}`));
  if (handoffSuggested) steps.push(step("handoff", "suggested"));
  steps.push(step("done"));

  return {
    state: "done",
    steps,
    chunks,
    content: gated.content,
    confidence: built.confidence,
    citations: built.citations.filter(
      (c) =>
        !verification.groundedCitationIds.length ||
        verification.groundedCitationIds.includes(c.id),
    ),
    abstained: false,
    handoffSuggested,
    verification,
    wantsHuman: false,
  };
}
