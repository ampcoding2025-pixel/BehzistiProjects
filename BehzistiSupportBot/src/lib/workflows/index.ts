import {
  ICF_ASSESSMENT_WORKFLOW_EN,
  ICF_ASSESSMENT_WORKFLOW_FA,
  ICF_COMMISSION_WORKFLOW_EN,
  ICF_COMMISSION_WORKFLOW_FA,
} from "./icf-commission";
import type { WorkflowChart, WorkflowDef } from "./types";

export type {
  WorkflowChart,
  WorkflowDef,
  WorkflowEdge,
  WorkflowForm,
  WorkflowFormField,
  WorkflowFormPage,
  WorkflowStep,
} from "./types";

function normalize(text: string): string {
  return text
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function workflowsForLocale(locale: string = "fa"): WorkflowDef[] {
  const fa = locale !== "en";
  return fa
    ? [ICF_COMMISSION_WORKFLOW_FA, ICF_ASSESSMENT_WORKFLOW_FA]
    : [ICF_COMMISSION_WORKFLOW_EN, ICF_ASSESSMENT_WORKFLOW_EN];
}

/** Always-pinned FAQ questions that open a workflow chart. */
export function pinnedWorkflowFaqs(locale: string = "fa"): Array<{
  id: string;
  title: string;
  question: string;
  expectedAnswer: string;
  workflowId: string;
  code: string;
  kind: "code-to-title";
  uploadId: string;
  uploadTitle: string;
}> {
  const fa = locale !== "en";
  if (fa) {
    return [
      {
        id: "ICF-WF-001",
        title: "گردش‌کار کمیسیون‌های پزشکی",
        question: "گردش‌کار کمیسیون‌های پزشکی ICF چگونه است؟",
        expectedAnswer:
          "پرونده ابتدا در کمیسیون شهرستان بررسی می‌شود؛ در صورت اعتراض یا عدم امکان تصمیم به کمیسیون استان و در موارد تخصصی به کمیسیون کشوری ارجاع می‌شود.",
        workflowId: "icf-commission-workflow",
        code: "workflow",
        kind: "code-to-title",
        uploadId: "FAQ",
        uploadTitle: "ICF FAQ",
      },
      {
        id: "ICF-WF-002",
        title: "چارچوب ارزیابی ICF",
        question: "چارچوب / گردش‌کار ارزیابی معلولیت بر اساس ICF چیست؟",
        expectedAnswer:
          "از وضعیت سلامت به ساختار/عملکرد بدن، فعالیت، مشارکت و عوامل محیطی می‌رسیم و در پایان نوع و شدت معلولیت تعیین می‌شود.",
        workflowId: "icf-assessment-workflow",
        code: "workflow",
        kind: "code-to-title",
        uploadId: "FAQ",
        uploadTitle: "ICF FAQ",
      },
    ];
  }
  return [
    {
      id: "ICF-WF-001",
      title: "Medical commission workflow",
      question: "What is the ICF medical commission workflow?",
      expectedAnswer:
        "Cases start at the county commission; appeals or undecidable cases go to the province, and specialized cases escalate to the national commission.",
      workflowId: "icf-commission-workflow",
      code: "workflow",
      kind: "code-to-title",
      uploadId: "FAQ",
      uploadTitle: "ICF FAQ",
    },
    {
      id: "ICF-WF-002",
      title: "ICF assessment framework",
      question: "What is the ICF disability assessment workflow?",
      expectedAnswer:
        "From health condition to body structure/function, activity, participation and environment, then disability type and severity.",
      workflowId: "icf-assessment-workflow",
      code: "workflow",
      kind: "code-to-title",
      uploadId: "FAQ",
      uploadTitle: "ICF FAQ",
    },
  ];
}

export function toWorkflowChart(def: WorkflowDef): WorkflowChart {
  return {
    id: def.id,
    title: def.title,
    source: def.source,
    steps: def.steps,
    edges: def.edges,
    form: def.form,
  };
}

/**
 * Resolve a workflow chart from the user question and/or retrieved FAQ ids.
 */
export function matchWorkflow(opts: {
  question: string;
  locale?: string;
  faqIds?: string[];
}): WorkflowChart | null {
  const defs = workflowsForLocale(opts.locale || "fa");
  const q = normalize(opts.question || "");
  const faqIds = new Set((opts.faqIds || []).map(String));

  for (const def of defs) {
    if (def.faqIds.some((id) => faqIds.has(id))) {
      return toWorkflowChart(def);
    }
  }

  let best: { def: WorkflowDef; score: number } | null = null;
  for (const def of defs) {
    let score = 0;
    for (const t of def.triggers) {
      const nt = normalize(t);
      if (nt && q.includes(nt)) score += nt.length >= 8 ? 2 : 1;
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { def, score };
    }
  }

  // Require a clear workflow intent for keyword-only matches
  const intent =
    /گردش\s*کار|گردش‌کار|workflow|flowchart|نمودار|چارت|مراحل\s*کمیسیون|فرآیند|فرایند|commission\s+workflow|assessment\s+workflow/.test(
      q,
    );
  if (best && (intent || best.score >= 3)) {
    return toWorkflowChart(best.def);
  }
  return null;
}
