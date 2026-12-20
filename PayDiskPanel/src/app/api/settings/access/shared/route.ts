import { NextResponse } from "next/server";
import { forbidden, getSessionUser, unauthorized } from "@/lib/auth/http";
import { enrichTypeRefs } from "@/lib/auth/access";
import { listSharedGrants } from "@/lib/auth/panel-store";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  if (user.role !== "admin") {
    return forbidden("فقط ادمین می‌تواند دسترسی مشترک را ببیند");
  }

  const username = (new URL(req.url).searchParams.get("username") || "").trim();
  if (!username) {
    return NextResponse.json(
      { ok: false, message: "نام کاربری لازم است", rows: [] },
      { status: 400 },
    );
  }

  try {
    const raw = await listSharedGrants(username);
    const labels = new Map(
      enrichTypeRefs(
        raw.map((r) => ({
          family: r.family,
          typeId: r.typeId,
          label: r.label,
        })),
      ).map((r) => [`${r.family}:${r.typeId}`, r]),
    );
    const rows = raw.map((r) => {
      const hit = labels.get(`${r.family}:${r.typeId}`);
      return {
        username: r.username,
        displayName: r.displayName,
        family: r.family,
        familyFa: r.family === "mostamari" ? "مستمری" : "یارانه",
        typeId: r.typeId,
        label: hit?.label || r.label || r.typeId,
      };
    });
    return NextResponse.json({ ok: true, username, rows });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message: err instanceof Error ? err.message : "خواندن دسترسی مشترک ناموفق",
        rows: [],
      },
      { status: 500 },
    );
  }
}
