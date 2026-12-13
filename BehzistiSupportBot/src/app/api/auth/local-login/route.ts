import { NextResponse } from "next/server";
import {
  authenticateLocalUser,
  findLocalUserByUsername,
} from "@/lib/local-auth/users";
import {
  buildAuthCookie,
  createAuthSession,
} from "@/lib/sso/auth-session";
import {
  approveSsoUser,
  upsertSsoDirectoryUser,
} from "@/lib/sso/directory";
import { writeAudit } from "@/lib/audit/log";
import { findAgentForUser } from "@/lib/operator-authz";
import { getRoutingStore } from "@/lib/routing";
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
      next?: string;
    };
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    if (!username || !password) {
      return withCors(
        NextResponse.json(
          { error: "نام کاربری و رمز عبور الزامی است." },
          { status: 400 },
        ),
      );
    }

    const user = await authenticateLocalUser(username, password);
    if (!user) {
      await writeAudit({
        action: "auth.login.local",
        actorId: username,
        actorName: username,
        resourceType: "auth_session",
        outcome: "denied",
        meta: { reason: "invalid_credentials" },
      }).catch(() => undefined);
      return withCors(
        NextResponse.json(
          { error: "نام کاربری یا رمز عبور نادرست است." },
          { status: 401 },
        ),
      );
    }

    const session = await createAuthSession(user);
    let directory = await upsertSsoDirectoryUser(user);

    const localRecord = await findLocalUserByUsername(username);
    const routing = await getRoutingStore();
    const existingAgent = findAgentForUser(user, routing.agents);

    if (
      (localRecord?.autoApproveAdmin || existingAgent) &&
      directory.approvalStatus !== "approved" &&
      directory.approvalStatus !== "rejected"
    ) {
      const { clampToPlatformAdmin } = await import("@/lib/platform-admin");
      const requestedRole = existingAgent?.role ||
        (localRecord?.autoApproveAdmin ? "admin" : "agent");
      directory = await approveSsoUser(directory.key, {
        role: clampToPlatformAdmin(requestedRole, [
          directory.key,
          user.userName,
          user.nationalCode,
          user.personalCode,
          user.id,
        ]),
        departmentId: existingAgent?.departmentId,
        by: localRecord?.autoApproveAdmin
          ? "system:local-admin"
          : "system:existing-agent",
      });
    }

    await writeAudit({
      action: "auth.login.local",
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
    console.error("[local-login]", error);
    return withCors(
      NextResponse.json({ error: "خطا در ورود." }, { status: 500 }),
    );
  }
}
