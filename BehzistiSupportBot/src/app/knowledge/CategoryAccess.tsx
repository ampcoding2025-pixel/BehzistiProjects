"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "@/lib/i18n/locale";
import {
  AclEditor,
  type AclDirectoryUser,
  type AclStoreShape,
} from "./AclEditor";
import "./governance.css";

export function CategoryAccess() {
  const { dir } = useLocale();
  const rtl = dir === "rtl";
  const [acl, setAcl] = useState<AclStoreShape>({
    openByDefault: false,
    users: {},
    apps: {},
    aclEnforced: {},
  });
  const [aclDirectory, setAclDirectory] = useState<AclDirectoryUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextPersist = useRef(true);

  const load = useCallback(async () => {
    const res = await fetch("/api/knowledge/acl", {
      cache: "no-store",
      credentials: "include",
    });
    const raw = await res.text();
    if (!raw.trim()) {
      throw new Error(
        rtl ? `پاسخ خالی از سرور (${res.status})` : `Empty ACL response (${res.status})`,
      );
    }
    const data = JSON.parse(raw) as {
      users?: Record<string, string[]>;
      apps?: Record<string, string[]>;
      aclEnforced?: Record<string, boolean>;
      directory?: AclDirectoryUser[];
      error?: string;
    };
    if (!res.ok) throw new Error(data.error || "acl_failed");
    const next: AclStoreShape = {
      openByDefault: false,
      users:
        data.users && typeof data.users === "object"
          ? (data.users as Record<string, string[]>)
          : {},
      apps:
        data.apps && typeof data.apps === "object"
          ? (data.apps as Record<string, string[]>)
          : {},
      aclEnforced:
        data.aclEnforced && typeof data.aclEnforced === "object"
          ? data.aclEnforced
          : {},
    };
    skipNextPersist.current = true;
    setAcl(next);
    setAclDirectory(
      Array.isArray(data.directory)
        ? (data.directory as AclDirectoryUser[])
        : [],
    );
  }, [rtl]);

  useEffect(() => {
    void load().catch((e) => setError(String(e)));
  }, [load]);

  useEffect(() => {
    if (skipNextPersist.current) {
      skipNextPersist.current = false;
      return;
    }
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch("/api/knowledge/acl", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...acl, openByDefault: false }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "acl_failed");
        } catch (e) {
          setError(e instanceof Error ? e.message : "acl_error");
        }
      })();
    }, 400);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [acl]);

  return (
    <div className="kn-gov kn-gov--page" dir={dir}>
      <div className="kn-gov__inner kn-gov__inner--wide">
        <header className="kn-gov__header">
          <h1 className="kn-gov__title">
            {rtl ? "نقش‌ها و کاربران SSO" : "Roles & SSO users"}
          </h1>
          <p className="kn-gov__desc">
            {rtl
              ? "اعطای دسترسی دانش به کاربران SSO و اپلیکیشن‌ها"
              : "Grant knowledge access to SSO users and applications"}
          </p>
        </header>

        {error ? (
          <p className="kn-gov__desc" style={{ color: "#b91c1c" }}>
            {error}
          </p>
        ) : null}

        <section className="kn-gov__section kn-gov__workspace kn-gov__workspace--single">
          <div className="kn-gov__panel kn-gov__panel--step kn-gov__detail kn-gov__acl">
            <div className="kn-gov__section-head">
              <div>
                <h2 className="kn-gov__section-title">
                  {rtl ? "کنترل دسترسی دسته‌ها" : "Category access"}
                </h2>
                <p className="kn-gov__section-desc">
                  {rtl
                    ? "برای هر کاربر یا اپ مشخص کنید به کدام دسته‌های دانش دسترسی دارد."
                    : "For each user or app, choose which knowledge categories they can retrieve."}
                </p>
              </div>
            </div>

            <AclEditor
              value={acl}
              onChange={setAcl}
              rtl={rtl}
              directoryUsers={aclDirectory}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
