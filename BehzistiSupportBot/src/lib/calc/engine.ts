export type CalcOp = "sum" | "avg" | "rate" | "percent";

export type CalcResult = {
  op: CalcOp;
  inputs: number[];
  denominator?: number;
  result: number;
  formula: string;
  provenance: string;
  computedAt: string;
};

function assertNumbers(values: unknown): number[] {
  if (!Array.isArray(values) || !values.length) throw new Error("VALUES_REQUIRED");
  const nums = values.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n))) throw new Error("VALUES_MUST_BE_FINITE");
  return nums;
}

/** Deterministic calculation engine — LLM must not invent arithmetic. */
export function calculate(args: {
  op: string;
  values: unknown;
  denominator?: unknown;
}): CalcResult {
  const op = args.op as CalcOp;
  if (!["sum", "avg", "rate", "percent"].includes(op)) {
    throw new Error("OP_NOT_ALLOWED");
  }
  const values = assertNumbers(args.values);
  const computedAt = new Date().toISOString();

  if (op === "sum") {
    const result = values.reduce((a, b) => a + b, 0);
    return {
      op,
      inputs: values,
      result,
      formula: values.join(" + "),
      provenance: `sum([${values.join(",")}])`,
      computedAt,
    };
  }

  if (op === "avg") {
    const result = values.reduce((a, b) => a + b, 0) / values.length;
    return {
      op,
      inputs: values,
      result,
      formula: `(${values.join(" + ")}) / ${values.length}`,
      provenance: `avg([${values.join(",")}])`,
      computedAt,
    };
  }

  const denominator = Number(args.denominator);
  if (!Number.isFinite(denominator) || denominator === 0) {
    throw new Error("DENOMINATOR_REQUIRED_NONZERO");
  }
  const numerator = values.reduce((a, b) => a + b, 0);
  if (op === "rate") {
    const result = numerator / denominator;
    return {
      op,
      inputs: values,
      denominator,
      result,
      formula: `(${values.join(" + ")}) / ${denominator}`,
      provenance: `rate(sum=${numerator}, den=${denominator})`,
      computedAt,
    };
  }

  // percent
  const result = (numerator / denominator) * 100;
  return {
    op,
    inputs: values,
    denominator,
    result,
    formula: `((${values.join(" + ")}) / ${denominator}) * 100`,
    provenance: `percent(sum=${numerator}, den=${denominator})`,
    computedAt,
  };
}
