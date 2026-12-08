export type WorkflowStep = {
  id: string;
  title: string;
  detail?: string;
};

export type WorkflowEdge = {
  from: string;
  to: string;
  label?: string;
};

export type WorkflowFormFieldOption = {
  value: string;
  label: string;
};

export type WorkflowFormField = {
  id: string;
  label: string;
  type: "text" | "textarea" | "select" | "checkbox";
  required?: boolean;
  placeholder?: string;
  help?: string;
  options?: WorkflowFormFieldOption[];
};

/** One wizard page aligned with a chart step (from uploaded guide). */
export type WorkflowFormPage = {
  stepId: string;
  title: string;
  description?: string;
  fields: WorkflowFormField[];
};

export type WorkflowForm = {
  id: string;
  title: string;
  description?: string;
  startLabel: string;
  nextLabel: string;
  backLabel: string;
  submitLabel: string;
  doneTitle: string;
  doneMessage: string;
  pages: WorkflowFormPage[];
};

export type WorkflowChart = {
  id: string;
  title: string;
  source: string;
  steps: WorkflowStep[];
  edges?: WorkflowEdge[];
  /** Interactive intake form derived from uploaded ICF guide */
  form?: WorkflowForm;
};

export type WorkflowDef = WorkflowChart & {
  /** FAQ ids that should always surface this chart */
  faqIds: string[];
  /** Keyword / phrase triggers (normalized later) */
  triggers: string[];
};
