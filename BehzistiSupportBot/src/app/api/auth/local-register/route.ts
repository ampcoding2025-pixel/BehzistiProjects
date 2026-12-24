import { NextResponse } from "next/server";
import {
  authenticateLocalUser,
  createLocalUser,
} from "@/lib/local-auth/users";
import {
  buildAuthCookie,
  createAuthSession,
} from "@/lib/sso/auth-session";
import { upsertSsoDirectoryUser } from "@/lib/sso/directory";
import { writeAudit } from "@/lib/audit/log";
import { corsPreflight, withCors as applyCors } from "@/lib/http/cors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: Request) {
  return corsPreflight(req);
}

export async function POST(req: Request) {
  const withCors = (res: NextResponse) => applyCors(req, res);
  try {
    const body = (await req.json()) as {
      username?: string;
      password?: string;
      displayName?: string;
      next?: string;
    };
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    const displayName = String(body.displayName || "").trim();

    if (!username || password.length < 6) {
      return withCors(
        NextResponse.json(
          {
            error:
              "نام کاربری الزامی است و رمز عبور باید حداقل ۶ نویسه باشد.",
          },
          { status: 400 },
        ),
      );
    }

    try {
      await createLocalUser({
        username,
        password,
        displayName: displayName || username,
        autoApproveAdmin: false,
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : "register_failed";
      if (code === "username_exists") {
        return withCors(
          NextResponse.json(
            { error: "این نام کاربری قبلاً ثبت شده است." },
            { status: 409 },
          ),
        );
      }
      if (code === "username_or_password_invalid") {
        return withCors(
          NextResponse.json(
            { error: "نام کاربری یا رمز عبور نامعتبر است." },
            { status: 400 },
          ),
        );
      }
      throw err;
    }

    const user = await authenticateLocalUser(username, password);
    if (!user) {
      return withCors(
        NextResponse.json(
          { error: "ثبت‌نام انجام شد ولی ورود خودکار ممکن نشد. وارد شوید." },
          { status: 500 },
        ),
      );
    }

    const session = await createAuthSession(user);
    const directory = await upsertSsoDirectoryUser(user);

    await writeAudit({
      action: "auth.register.local",
      actorId: user.id,
      actorName: user.displayName,
      resourceType: "auth_session",
      resourceId: session.sessionId,
      outcome: "ok",
      meta: { loginMethod: "local", directoryStatus: directory.approvalStatus },
    }).catch(() => undefined);

    const nextRaw = String(body.next || "").trim();
    const next =
      nextRaw.startsWith("/") && !nextRaw.startsWith("//")
        ? nextRaw
        : directory.approvalStatus === "approved"
          ? "/knowledge"
          : directory.approvalStatus === "pending_onboarding"
            ? "/onboarding"
            : "/pending-approval";

    const res = NextResponse.json({
      ok: true,
      next,
      user: {
        id: user.id,
        displayName: user.displayName,
        userName: user.userName,
        loginMethod: user.loginMethod,
      },
    });
    res.headers.append("Set-Cookie", buildAuthCookie(session.sessionId));
    return withCors(res);
  } catch (error) {
    console.error("[local-register]", error);
    return withCors(
      NextResponse.json({ error: "خطا در ثبت‌نام." }, { status: 500 }),
    );
  }
}
