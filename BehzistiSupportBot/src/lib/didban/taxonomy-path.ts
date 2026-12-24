import sql from "mssql";

export type TaxonomyTreeParts = {
  zoneName?: string;
  subjectNatureName?: string;
  subjectGroupName?: string;
  subjectClassName?: string;
  subjectName?: string;
};

export type TaxonomyChangeEvent = {
  kind: "taxonomy" | "department" | "status";
  from: string;
  to: string;
  at?: string;
  statusName?: string;
  departmentName?: string;
};

export type TaxonomyPathAnalysis = {
  /** Zone › Nature › Group › Class › Subject */
  taxonomyTree: string;
  /** Earliest SubjectClass · Subject seen on CookieFlow (staff intake). */
  staffInitialTaxonomy: string;
  /** Final Cookie taxonomy (often corrected). */
  finalTaxonomy: string;
  /** Same as final when workflow settled — true path truth. */
  inferredCorrectTaxonomy: string;
  staffCorrected: boolean;
  /** Entered a related branch/dept then returned / re-routed. */
  wrongPathThenRecovered: boolean;
  routingAnomaly: boolean;
  summaryFa: string;
  summaryEn: string;
  changeEvents: TaxonomyChangeEvent[];
  visitedStatuses: string[];
};

function joinTree(parts: TaxonomyTreeParts): string {
  return [
    parts.zoneName,
    parts.subjectNatureName,
    parts.subjectGroupName,
    parts.subjectClassName,
    parts.subjectName,
  ]
    .map((x) => (x || "").trim())
    .filter(Boolean)
    .join(" › ");
}

function flatTaxonomy(className?: string, subjectName?: string): string {
  return [className, subjectName].map((x) => (x || "").trim()).filter(Boolean).join(" · ") || "";
}

function norm(s: string): string {
  return s
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function buildSummaries(args: {
  staffCorrected: boolean;
  wrongPathThenRecovered: boolean;
  staffInitialTaxonomy: string;
  inferredCorrectTaxonomy: string;
  finalTaxonomy: string;
}): { summaryFa: string; summaryEn: string } {
  const {
    staffCorrected,
    wrongPathThenRecovered,
    staffInitialTaxonomy,
    inferredCorrectTaxonomy,
    finalTaxonomy,
  } = args;

  if (staffCorrected && wrongPathThenRecovered) {
    return {
      summaryFa: `کارشناس در ابتدا طبقه‌بندی «${staffInitialTaxonomy || "نامشخص"}» ثبت کرد؛ درخواست وارد گام/واحد مرتبط شد و به گام‌های قبلی برگشت، سپس مسیر درست طی شد و طبقه‌بندی صحیح «${inferredCorrectTaxonomy || finalTaxonomy}» تثبیت شد.`,
      summaryEn: `Staff first labeled «${staffInitialTaxonomy || "unknown"}»; the request entered a related step/unit then returned, and the true path settled on «${inferredCorrectTaxonomy || finalTaxonomy}».`,
    };
  }
  if (staffCorrected) {
    return {
      summaryFa: `طبقه‌بندی اولیه کارشناس («${staffInitialTaxonomy}») با مسیر واقعی کارفرق داشت؛ در جریان رسیدگی به «${inferredCorrectTaxonomy || finalTaxonomy}» اصلاح شد.`,
      summaryEn: `Staff's initial taxonomy («${staffInitialTaxonomy}») was corrected along the workflow to «${inferredCorrectTaxonomy || finalTaxonomy}».`,
    };
  }
  if (wrongPathThenRecovered) {
    return {
      summaryFa: `طبقه‌بندی اولیه با نهایی یکی است («${finalTaxonomy}»)، اما مسیر اجرا انحراف داشت (ارجاع/بازگشت به گام قبلی) و در نهایت روی مسیر درست بسته شد.`,
      summaryEn: `Initial and final taxonomy match («${finalTaxonomy}»), but the workflow branched/returned before finishing on the correct path.`,
    };
  }
  return {
    summaryFa: `شواهد اصلاح طبقه‌بندی در CookieFlow دیده نشد؛ طبقه‌بندی ثبت‌شده «${finalTaxonomy || "نامشخص"}» با مسیر پرونده هم‌خوان به نظر می‌رسد.`,
    summaryEn: `No taxonomy correction evidence in CookieFlow; recorded taxonomy «${finalTaxonomy || "unknown"}» looks consistent with the path.`,
  };
}

/**
 * Read CookieFlow taxonomy/department/status timeline and infer
 * staff-initial vs workflow-corrected taxonomy (Didban tree-aware).
 */
export async function analyzeDidbanTaxonomyPath(args: {
  cookieId: number;
  finalTreeParts: TaxonomyTreeParts;
  finalDepartmentName?: string;
}): Promise<TaxonomyPathAnalysis> {
  // Dynamic import avoids circular dependency with sql.ts
  const { getDidbanPool } = await import("@/lib/didban/sql");
  const pool = await getDidbanPool();
  const result = await pool
    .request()
    .input("cookieId", sql.Int, args.cookieId)
    .query(`
      SELECT TOP 100
        f.CookieFlowId,
        CONVERT(varchar(19), f.CookieFlowTime, 120) AS FlowTime,
        f.SubjectId,
        f.SubjectClassId,
        f.SubjectGroupId,
        f.SubjectNatureId,
        f.DepartmentId,
        f.CookieStatusId,
        f.PreCookieStatusId,
        sc.SubjectClassName,
        s.SubjectName,
        sg.SubjectGroupName,
        sn.SubjectNatureName,
        z.ZoneName,
        d.DepartmentName,
        st.CookieStatusName,
        pre.CookieStatusName AS PreStatusName
      FROM dbo.CookieFlow f WITH (NOLOCK)
      LEFT JOIN dbo.SubjectClass sc WITH (NOLOCK)
        ON sc.SubjectClassId = f.SubjectClassId
      LEFT JOIN dbo.Subject s WITH (NOLOCK)
        ON s.SubjectId = f.SubjectId
      LEFT JOIN dbo.SubjectGroup sg WITH (NOLOCK)
        ON sg.SubjectGroupId = f.SubjectGroupId
      LEFT JOIN dbo.SubjectNature sn WITH (NOLOCK)
        ON sn.SubjectNatureId = f.SubjectNatureId
      LEFT JOIN dbo.Zone z WITH (NOLOCK)
        ON z.ZoneId = f.ZoneId
      LEFT JOIN dbo.Department d WITH (NOLOCK)
        ON d.DepartmentId = f.DepartmentId
      LEFT JOIN dbo.CookieStatus st WITH (NOLOCK)
        ON st.CookieStatusId = f.CookieStatusId
      LEFT JOIN dbo.CookieStatus pre WITH (NOLOCK)
        ON pre.CookieStatusId = f.PreCookieStatusId
      WHERE f.CookieId = @cookieId
      ORDER BY f.CookieFlowTime ASC, f.CookieFlowId ASC
    `);

  const rows = result.recordset as Array<Record<string, unknown>>;
  const taxonomyTree =
    joinTree(args.finalTreeParts) ||
    flatTaxonomy(
      args.finalTreeParts.subjectClassName,
      args.finalTreeParts.subjectName,
    ) ||
    "نامشخص";

  const finalTaxonomy =
    flatTaxonomy(
      args.finalTreeParts.subjectClassName,
      args.finalTreeParts.subjectName,
    ) || taxonomyTree;

  if (!rows.length) {
    const summaries = buildSummaries({
      staffCorrected: false,
      wrongPathThenRecovered: false,
      staffInitialTaxonomy: finalTaxonomy,
      inferredCorrectTaxonomy: finalTaxonomy,
      finalTaxonomy,
    });
    return {
      taxonomyTree,
      staffInitialTaxonomy: finalTaxonomy,
      finalTaxonomy,
      inferredCorrectTaxonomy: finalTaxonomy,
      staffCorrected: false,
      wrongPathThenRecovered: false,
      routingAnomaly: false,
      changeEvents: [],
      visitedStatuses: [],
      ...summaries,
    };
  }

  let staffInitialTaxonomy = "";
  let lastTaxonomy = "";
  let lastDept = "";
  let lastStatus = "";
  const changeEvents: TaxonomyChangeEvent[] = [];
  const visitedStatuses: string[] = [];
  const statusStack: string[] = [];
  let returnedToEarlierStatus = false;
  let deptChangedAway = false;
  let deptReturned = false;
  const firstDept = String(rows[0]?.DepartmentName ?? "").trim();

  for (const row of rows) {
    const className = String(row.SubjectClassName ?? "").trim();
    const subjectName = String(row.SubjectName ?? "").trim();
    const tax = flatTaxonomy(className, subjectName);
    const dept = String(row.DepartmentName ?? "").trim();
    const status = String(row.CookieStatusName ?? "").trim();
    const at = String(row.FlowTime ?? "").trim() || undefined;

    if (tax && !staffInitialTaxonomy) staffInitialTaxonomy = tax;

    if (status) {
      visitedStatuses.push(status);
      if (statusStack.includes(status) && statusStack[statusStack.length - 1] !== status) {
        returnedToEarlierStatus = true;
      }
      statusStack.push(status);
      if (
        /ارجاع|توزیع مجدد|بازگشت|برگشت|تصحیح|اصلاح/i.test(status) ||
        /ارجاع|توزیع مجدد|بازگشت|برگشت|تصحیح|اصلاح/i.test(
          String(row.PreStatusName ?? ""),
        )
      ) {
        returnedToEarlierStatus = true;
      }
    }

    if (tax && lastTaxonomy && norm(tax) !== norm(lastTaxonomy)) {
      changeEvents.push({
        kind: "taxonomy",
        from: lastTaxonomy,
        to: tax,
        at,
        statusName: status || undefined,
        departmentName: dept || undefined,
      });
    }
    if (dept && lastDept && norm(dept) !== norm(lastDept)) {
      changeEvents.push({
        kind: "department",
        from: lastDept,
        to: dept,
        at,
        statusName: status || undefined,
        departmentName: dept,
      });
      if (firstDept && norm(dept) !== norm(firstDept)) deptChangedAway = true;
      if (firstDept && norm(dept) === norm(firstDept) && deptChangedAway) {
        deptReturned = true;
      }
    }
    if (status && lastStatus && norm(status) !== norm(lastStatus)) {
      changeEvents.push({
        kind: "status",
        from: lastStatus,
        to: status,
        at,
        statusName: status,
        departmentName: dept || undefined,
      });
    }

    if (tax) lastTaxonomy = tax;
    if (dept) lastDept = dept;
    if (status) lastStatus = status;
  }

  if (!staffInitialTaxonomy) staffInitialTaxonomy = finalTaxonomy;
  // Path-correct = last taxonomy observed on CookieFlow (after corrections).
  // Final Cookie = Subject* currently stored on Cookie row (may match, or lag).
  const inferredCorrectTaxonomy =
    lastTaxonomy || finalTaxonomy || staffInitialTaxonomy;
  const staffCorrected =
    Boolean(staffInitialTaxonomy) &&
    Boolean(inferredCorrectTaxonomy) &&
    norm(staffInitialTaxonomy) !== norm(inferredCorrectTaxonomy);
  const wrongPathThenRecovered =
    returnedToEarlierStatus ||
    deptReturned ||
    changeEvents.some((e) => e.kind === "taxonomy") ||
    (deptChangedAway && Boolean(args.finalDepartmentName));

  const routingAnomaly = wrongPathThenRecovered || staffCorrected;
  const summaries = buildSummaries({
    staffCorrected,
    wrongPathThenRecovered,
    staffInitialTaxonomy,
    inferredCorrectTaxonomy,
    finalTaxonomy,
  });

  return {
    taxonomyTree,
    staffInitialTaxonomy,
    finalTaxonomy,
    inferredCorrectTaxonomy,
    staffCorrected,
    wrongPathThenRecovered,
    routingAnomaly,
    changeEvents: changeEvents.slice(0, 24),
    visitedStatuses: [...new Set(visitedStatuses)].slice(0, 20),
    ...summaries,
  };
}

export function formatTaxonomyTree(parts: TaxonomyTreeParts): string {
  return joinTree(parts);
}
