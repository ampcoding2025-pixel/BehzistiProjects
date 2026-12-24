import { NextResponse } from "next/server";
import { corsPreflight, withCors as applyCors } from "@/lib/http/cors";
import { getOptionalAuth, requireAuth } from "@/lib/http/authz";
import {
  createCustomSkill,
  deleteSkill,
  listSkills,
  setSkillEnabled,
  updateSkillConfig,
} from "@/lib/skills/store";
import type { SkillConfig } from "@/lib/skills/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

/** Public list for chat widgets (welcome text + active flags). */
export async function GET(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  try {
    const url = new URL(req.url);
    const activeOnly = url.searchParams.get("active") === "1";
    const locale = (url.searchParams.get("locale") || "fa").toLowerCase() === "en" ? "en" : "fa";
    let skills = await listSkills();
    if (activeOnly) skills = skills.filter((s) => s.enabled);

    const auth = await getOptionalAuth(req);
    const slim = skills.map((s) => ({
      id: s.id,
      key: s.key,
      kind: s.kind,
      enabled: s.enabled,
      removable: s.removable,
      setupRequired: !!s.setupRequired,
      icon: s.icon,
      title: locale === "en" ? s.titleEn : s.titleFa,
      description: locale === "en" ? s.descriptionEn : s.descriptionFa,
      titleFa: s.titleFa,
      titleEn: s.titleEn,
      descriptionFa: s.descriptionFa,
      descriptionEn: s.descriptionEn,
      config: auth || !activeOnly ? s.config : publicConfig(s.key, s.config),
    }));

    return withCors(
      NextResponse.json(
        { skills: slim, enabledKeys: skills.filter((s) => s.enabled).map((s) => s.key) },
        { headers: { "Cache-Control": "no-store" } },
      ),
    );
  } catch (error) {
    console.error("[skills GET]", error);
    return withCors(
      NextResponse.json({ error: "Could not load skills." }, { status: 500 }),
    );
  }
}

function publicConfig(key: string, config: SkillConfig): SkillConfig {
  if (key === "welcome") {
    return { messageFa: config.messageFa, messageEn: config.messageEn };
  }
  if (key === "collect") {
    return {
      askNameFa: config.askNameFa,
      askNameEn: config.askNameEn,
      askContactFa: config.askContactFa,
      askContactEn: config.askContactEn,
    };
  }
  return {};
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const body = (await req.json()) as {
      action?: string;
      id?: string;
      enabled?: boolean;
      titleFa?: string;
      titleEn?: string;
      descriptionFa?: string;
      descriptionEn?: string;
      config?: SkillConfig;
    };

    if (body.action === "toggle" && body.id && typeof body.enabled === "boolean") {
      const skill = await setSkillEnabled(body.id, body.enabled);
      if (!skill) {
        return withCors(NextResponse.json({ error: "Skill not found" }, { status: 404 }));
      }
      return withCors(NextResponse.json({ skill }));
    }

    if (body.action === "update" && body.id) {
      const skill = await updateSkillConfig(body.id, body);
      if (!skill) {
        return withCors(NextResponse.json({ error: "Skill not found" }, { status: 404 }));
      }
      return withCors(NextResponse.json({ skill }));
    }

    if (body.action === "create" || !body.action) {
      const titleFa = (body.titleFa || "").trim();
      if (!titleFa) {
        return withCors(
          NextResponse.json({ error: "titleFa is required" }, { status: 400 }),
        );
      }
      const skill = await createCustomSkill({
        titleFa,
        titleEn: body.titleEn,
        descriptionFa: body.descriptionFa,
        descriptionEn: body.descriptionEn,
        config: body.config,
      });
      return withCors(NextResponse.json({ skill }, { status: 201 }));
    }

    return withCors(NextResponse.json({ error: "Unknown action" }, { status: 400 }));
  } catch (error) {
    console.error("[skills POST]", error);
    return withCors(
      NextResponse.json({ error: "Could not update skills." }, { status: 500 }),
    );
  }
}

export async function DELETE(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id") || "";
    if (!id) {
      return withCors(NextResponse.json({ error: "id required" }, { status: 400 }));
    }
    const ok = await deleteSkill(id);
    if (!ok) {
      return withCors(
        NextResponse.json(
          { error: "Skill not found or not removable (builtins can only be disabled)" },
          { status: 400 },
        ),
      );
    }
    return withCors(NextResponse.json({ ok: true }));
  } catch (error) {
    console.error("[skills DELETE]", error);
    return withCors(
      NextResponse.json({ error: "Could not delete skill." }, { status: 500 }),
    );
  }
}
