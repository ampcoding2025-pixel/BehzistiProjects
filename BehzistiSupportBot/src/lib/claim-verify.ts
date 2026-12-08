import type { AnswerCitation, RetrievedChunk } from "./types";

export type ClaimVerification = {
  ok: boolean;
  unsupportedCount: number;
  supportedCount: number;
  notes: string[];
  /** Citations that actually grounded at least one claim */
  groundedCitationIds: string[];
};

function normalize(text: string): string {
  return text
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text: string): string[] {
  return normalize(text)
    .split(" ")
    .filter((t) => t.length > 2);
}

/** Split assistant answer into claim-like sentences (Persian/English). */
export function splitClaims(answer: string): string[] {
  return answer
    .split(/\n+|[.!?؟。]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12)
    .filter(
      (s) =>
        !/^منابع/.test(s) &&
        !/^بر اساس دانش/.test(s) &&
        !/^توجه:/.test(s) &&
        !/^•/.test(s) &&
        !/امتیاز تطبیق/.test(s),
    );
}

function evidenceBlob(chunks: RetrievedChunk[]): string {
  return normalize(
    chunks
      .map((c) => {
        const passage = c.chunkText || c.doc.text || "";
        return `${c.doc.title} ${passage} ${c.doc.tags.join(" ")}`;
      })
      .join("\n"),
  );
}

/**
 * Lightweight claim verification: each claim must share ≥2 content tokens
 * with retrieved evidence (or ≥1 long token ≥6 chars).
 */
export function verifyClaimsAgainstEvidence(
  answer: string,
  chunks: RetrievedChunk[],
  citations: AnswerCitation[] = [],
): ClaimVerification {
  if (!chunks.length) {
    return {
      ok: false,
      unsupportedCount: 1,
      supportedCount: 0,
      notes: ["no_evidence"],
      groundedCitationIds: [],
    };
  }

  const evidence = evidenceBlob(chunks);
  const claims = splitClaims(answer);
  if (!claims.length) {
    return {
      ok: true,
      unsupportedCount: 0,
      supportedCount: 0,
      notes: ["no_claims_extracted"],
      groundedCitationIds: citations.map((c) => c.id),
    };
  }

  let supported = 0;
  let unsupported = 0;
  const notes: string[] = [];
  const grounded = new Set<string>();

  for (const claim of claims) {
    const tokens = tokenize(claim);
    const hits = tokens.filter((t) => evidence.includes(t));
    const strong = hits.filter((t) => t.length >= 6);
    const ok = hits.length >= 2 || strong.length >= 1;
    if (ok) {
      supported += 1;
      for (const c of chunks) {
        const hay = normalize(`${c.doc.title} ${c.doc.text}`);
        if (hits.some((t) => hay.includes(t))) grounded.add(c.doc.id);
      }
    } else {
      unsupported += 1;
      notes.push(`unsupported:${claim.slice(0, 48)}`);
    }
  }

  return {
    ok: unsupported === 0,
    unsupportedCount: unsupported,
    supportedCount: supported,
    notes,
    groundedCitationIds: [...grounded],
  };
}

/** Flag when top chunks disagree on key numeric/date tokens (basic conflict signal). */
export function detectEvidenceConflicts(chunks: RetrievedChunk[]): {
  conflict: boolean;
  notes: string[];
} {
  if (chunks.length < 2) return { conflict: false, notes: [] };
  const nums = chunks.map((c) => {
    const passage = c.chunkText || c.doc.text || "";
    const m = passage.match(/\d{2,4}(?:[./-]\d{1,2}[./-]\d{2,4})?|\d+/g) || [];
    return new Set(m.slice(0, 8));
  });
  const notes: string[] = [];
  const a = [...nums[0]];
  for (const n of a) {
    const inSecond = nums[1].has(n);
    const inOthers = nums.slice(1).some((s) => s.has(n));
    if (!inSecond && nums[1].size && a.length && !inOthers) {
      // soft signal only when both have numbers but little overlap
    }
  }
  const overlap = [...nums[0]].filter((n) => nums[1].has(n)).length;
  if (nums[0].size >= 2 && nums[1].size >= 2 && overlap === 0) {
    notes.push("numeric_token_divergence");
    return { conflict: true, notes };
  }
  return { conflict: false, notes };
}

/** Strip or flag unsupported content for safe user display. */
export function applyClaimGate(
  content: string,
  verification: ClaimVerification,
): { content: string; handoffSuggested: boolean; blocked: boolean } {
  if (verification.ok) {
    return { content, handoffSuggested: false, blocked: false };
  }
  if (verification.unsupportedCount > 0 && verification.supportedCount === 0) {
    return {
      content:
        "بخشی از پاسخ مدل با اسناد بازیابی‌شده قابل تأیید نبود؛ از ارسال آن خودداری شد. می‌توانم شما را به کارشناس زنده وصل کنم.",
      handoffSuggested: true,
      blocked: true,
    };
  }
  return {
    content:
      content +
      "\n\nتوجه: برخی جملات پاسخ با شواهد بازیابی‌شده هم‌پوشانی کافی نداشتند. در صورت ابهام به کارشناس مراجعه کنید.",
    handoffSuggested: true,
    blocked: false,
  };
}
