import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/http/authz";
import { corsPreflight, withCors as applyCors } from "@/lib/http/cors";
import {
  createTaxonomyInquiry,
  listTaxonomyInquiries,
  updateTaxonomyInquiry,
  type TaxonomyInquiryStatus,
} from "@/lib/taxonomy-inquiries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

/** List pending/approved taxonomy inquiries (staff). Anonymous chat can POST samples. */
export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const items = await listTaxonomyInquiries();
    return withCors(NextResponse.json({ items }));
  } catch (error) {
    return withCors(
      NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Could not load taxonomy inquiries.",
        },
        { status: 500 },
      ),
    );
  }
}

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
    if (body.action === "update" && typeof body.id === "string") {
      const auth = await requireAuth(req);
      if (!auth.ok) return auth.error;
      const status = body.status as TaxonomyInquiryStatus | undefined;
      const item = await updateTaxonomyInquiry(body.id, {
        status,
        staffTaxonomy:
          typeof body.staffTaxonomy === "string"
            ? body.staffTaxonomy
            : undefined,
        staffNote:
          typeof body.staffNote === "string" ? body.staffNote : undefined,
        reviewedBy:
          auth.session?.user?.displayName ||
          auth.session?.user?.userName ||
          auth.session?.user?.id,
      });
      return withCors(NextResponse.json({ item }));
    }

    if (body.action === "create" || !body.action) {
      const inquiryText = String(body.inquiryText || "").trim();
      const modelSuggestedTaxonomy = String(
        body.modelSuggestedTaxonomy || "",
      ).trim();
      if (!inquiryText || !modelSuggestedTaxonomy) {
        return withCors(
          NextResponse.json(
            { error: "inquiryText and modelSuggestedTaxonomy are required." },
            { status: 400 },
          ),
        );
      }
      const item = await createTaxonomyInquiry({
        source:
          body.source === "chat" || body.source === "manual"
            ? body.source
            : "collect_demo",
        visitorName:
          typeof body.visitorName === "string" ? body.visitorName : undefined,
        visitorContact:
          typeof body.visitorContact === "string"
            ? body.visitorContact
            : undefined,
        inquiryText,
        didbanCaseId:
          typeof body.didbanCaseId === "string" ? body.didbanCaseId : undefined,
        didbanTaxonomy:
          typeof body.didbanTaxonomy === "string"
            ? body.didbanTaxonomy
            : undefined,
        subjectName:
          typeof body.subjectName === "string" ? body.subjectName : undefined,
        departmentName:
          typeof body.departmentName === "string"
            ? body.departmentName
            : undefined,
        modelSuggestedTaxonomy,
        modelRationale:
          typeof body.modelRationale === "string"
            ? body.modelRationale
            : undefined,
        modelConfidence:
          typeof body.modelConfidence === "number"
            ? body.modelConfidence
            : undefined,
        staffTaxonomy:
          typeof body.staffTaxonomy === "string"
            ? body.staffTaxonomy
            : undefined,
      });
      return withCors(NextResponse.json({ item }, { status: 201 }));
    }

    return withCors(
      NextResponse.json({ error: "Unsupported action." }, { status: 400 }),
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Taxonomy inquiry failed.";
    return withCors(NextResponse.json({ error: message }, { status: 502 }));
  }
}
