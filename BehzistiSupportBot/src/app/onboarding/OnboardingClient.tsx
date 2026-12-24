"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { GettingStarted } from "@/components/GettingStarted";
import { AGENT_ROLES, ROLE_LABELS_FA } from "@/lib/roles";
import type { AgentRole } from "@/lib/types";

type Dept = { id: string; name: string };

/** Roles a user may request for themselves (admin is assigned only after verification). */
const SELF_REQUEST_ROLES: AgentRole[] = AGENT_ROLES.filter((r) => r !== "admin");

export function OnboardingClient() {
  const router = useRouter();
  const [departments, setDepartments] = useState<Dept[]>([]);
  const [departmentId, setDepartmentId] = useState("");
  const [role, setRole] = useState<AgentRole>("agent");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/me?lite=1", { cache: "no-store" });
        const raw = await res.text();
        const data = raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {};
        if (!res.ok) {
          setError(String(data.error || "load_failed"));
          setReady(true);
          return;
        }
        if (data.bypassed || data.isApproved) {
          router.replace("/knowledge");
          return;
        }
        if (data.needsApproval || data.isRejected) {
          router.replace(
            data.isRejected ? "/pending-approval?rejected=1" : "/pending-approval",
          );
          return;
        }

        const fullRes = await fetch("/api/me", { cache: "no-store" });
        const fullRaw = await fullRes.text();
        const full = fullRaw.trim()
          ? (JSON.parse(fullRaw) as {
              user?: { displayName?: string };
              directory?: {
                displayName?: string;
                requestedDepartmentId?: string;
                requestedRole?: AgentRole;
              };
              departments?: Dept[];
            })
          : {};
        setDisplayName(
          full.user?.displayName || full.directory?.displayName || "",
        );
        setDepartments(Array.isArray(full.departments) ? full.departments : []);
        setDepartmentId(full.directory?.requestedDepartmentId || "");
        const prevRole = full.directory?.requestedRole;
        if (prevRole && SELF_REQUEST_ROLES.includes(prevRole)) {
          setRole(prevRole);
        }
        setReady(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : "load_failed");
        setReady(true);
      }
    })();
  }, [router]);

  async function submit(skipDept: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          departmentId: skipDept ? null : departmentId || null,
          role,
        }),
      });
      const data = (await res.json()) as { error?: string; next?: string };
      if (!res.ok) throw new Error(data.error || "onboarding_failed");
      router.replace(data.next || "/pending-approval");
    } catch (e) {
      setError(e instanceof Error ? e.message : "onboarding_failed");
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return (
      <GettingStarted
        current="profile"
        hint="در حال بارگذاری مراحل…"
      />
    );
  }

  return (
    <GettingStarted
      current="profile"
      displayName={displayName}
      heading={
        displayName ? `خوش آمدید، ${displayName}` : "شروع کار با دستیار"
      }
      hint="نقش و حوزه خود را مشخص کنید؛ سپس راستی‌آزمایی انجام می‌شود."
      error={error}
      footer={
        <>
          <label className="onboard-field">
            <span>نقش درخواستی</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as AgentRole)}
              disabled={busy}
            >
              {SELF_REQUEST_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS_FA[r]}
                </option>
              ))}
            </select>
          </label>
          <label className="onboard-field">
            <span>اداره / حوزه (اختیاری)</span>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              disabled={busy}
            >
              <option value="">— انتخاب نشده —</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <div className="onboard-actions">
            <button
              type="button"
              className="mg-login__btn"
              disabled={busy}
              onClick={() => void submit(false)}
            >
              {busy ? "…" : "ثبت و ادامه"}
            </button>
            <button
              type="button"
              className="onboard-skip"
              disabled={busy}
              onClick={() => void submit(true)}
            >
              رد شدن بدون اداره
            </button>
          </div>
        </>
      }
    />
  );
}
