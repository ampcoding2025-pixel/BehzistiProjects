import { NextResponse } from "next/server";
import { corsPreflight, withCors as applyCors } from "@/lib/http/cors";
import {
  fetchDidbanSubjectCategories,
  fetchRandomDidbanCase,
} from "@/lib/didban/random-case";
import {
  suggestTaxonomyLexical,
  suggestTaxonomyOpenAi,
} from "@/lib/taxonomy-suggest";
import { createTaxonomyInquiry } from "@/lib/taxonomy-inquiries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

/**
 * Demo / HITL helper:
 * - action=subjects → top Subject categories for dropdown
 * - action=random → pick a Didban request (optional subjectName filter)
 * - action=suggest → taxonomy; engine=lexical|openai (default lexical). Progressive UI calls each separately.
 */
export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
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
    if (body.action === "subjects") {
      const months =
        typeof body.months === "number" && body.months > 0
          ? Math.floor(body.months)
          : 24;
      const subjects = await fetchDidbanSubjectCategories(60, months);
      return withCors(
        NextResponse.json({
          subjects,
          periodMonths: months,
          sortedBy: "count_desc",
        }),
      );
    }

    if (body.action === "random" || !body.action) {
      const subjectName =
        typeof body.subjectName === "string" && body.subjectName.trim()
          ? body.subjectName.trim()
          : undefined;
      const sample = await fetchRandomDidbanCase({ subjectName });
      return withCors(
        NextResponse.json({
          sample,
          note: subjectName
            ? `Live Didban random within subject «${subjectName}».`
            : "Live DidehbanDb Cookie+Inform (not FAQ).",
        }),
      );
    }

    if (body.action === "suggest") {
      const inquiryText = String(body.inquiryText || "").trim();
      if (!inquiryText) {
        return withCors(
          NextResponse.json(
            { error: "inquiryText is required." },
            { status: 400 },
          ),
        );
      }
      const engine =
        body.engine === "openai" || body.engine === "model"
          ? "openai"
          : "lexical";
      const didbanTaxonomy =
        typeof body.didbanTaxonomy === "string"
          ? body.didbanTaxonomy
          : undefined;
      const taxonomyTree =
        typeof body.taxonomyTree === "string" ? body.taxonomyTree : undefined;
      const inferredCorrectTaxonomy =
        typeof body.inferredCorrectTaxonomy === "string"
          ? body.inferredCorrectTaxonomy
          : undefined;
      const staffInitialTaxonomy =
        typeof body.staffInitialTaxonomy === "string"
          ? body.staffInitialTaxonomy
          : undefined;
      const suggestArgs = {
        inquiryText,
        knownDidbanTaxonomy: didbanTaxonomy,
        taxonomyTree,
        inferredCorrectTaxonomy,
        staffInitialTaxonomy,
      };

      const suggestion =
        engine === "openai"
          ? await suggestTaxonomyOpenAi(suggestArgs)
          : suggestTaxonomyLexical(inquiryText);

      if (!suggestion) {
        return withCors(
          NextResponse.json({
            engine,
            suggestion: null,
            error:
              engine === "openai"
                ? "Model unavailable or not configured."
                : "Lexical suggest failed.",
          }),
        );
      }

      let item = null;
      // Persist once when model returns (or lexical if persistLexical)
      const shouldPersist =
        body.persist === true ||
        (body.persist !== false && engine === "openai");
      if (shouldPersist) {
        const rationaleParts = [
          `${engine}: ${suggestion.taxonomy}`,
          suggestion.rationale,
          staffInitialTaxonomy
            ? `اولیه کارشناس: ${staffInitialTaxonomy}`
            : "",
          inferredCorrectTaxonomy
            ? `صحیح از مسیر کارتابل: ${inferredCorrectTaxonomy}`
            : "",
          typeof body.pathSummary === "string" ? body.pathSummary : "",
        ].filter(Boolean);
        item = await createTaxonomyInquiry({
          source: "collect_demo",
          visitorName:
            typeof body.visitorName === "string" ? body.visitorName : undefined,
          visitorContact:
            typeof body.visitorContact === "string"
              ? body.visitorContact
              : undefined,
          inquiryText,
          didbanCaseId:
            typeof body.didbanCaseId === "string"
              ? body.didbanCaseId
              : undefined,
          didbanTaxonomy,
          subjectName:
            typeof body.subjectName === "string" ? body.subjectName : undefined,
          departmentName:
            typeof body.departmentName === "string"
              ? body.departmentName
              : undefined,
          modelSuggestedTaxonomy: suggestion.taxonomy,
          modelRationale: rationaleParts.join(" | "),
          modelConfidence: suggestion.confidence,
          staffTaxonomy:
            inferredCorrectTaxonomy || suggestion.taxonomy,
        });
      }

      return withCors(
        NextResponse.json({
          engine,
          suggestion,
          suggestions: {
            lexical: engine === "lexical" ? suggestion : null,
            openai: engine === "openai" ? suggestion : null,
          },
          comparison: {
            staffInitialTaxonomy: staffInitialTaxonomy || null,
            didbanFinalTaxonomy: didbanTaxonomy || null,
            inferredCorrectTaxonomy: inferredCorrectTaxonomy || null,
            modelSuggestedTaxonomy: suggestion.taxonomy,
            taxonomyTree: taxonomyTree || null,
          },
          item,
        }),
      );
    }

    return withCors(
      NextResponse.json({ error: "Unsupported action." }, { status: 400 }),
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Sample / suggest failed.";
    console.error("[taxonomy sample]", message);
    return withCors(NextResponse.json({ error: message }, { status: 502 }));
  }
}
