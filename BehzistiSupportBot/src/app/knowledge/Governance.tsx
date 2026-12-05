"use client";

import { useCallback, useEffect, useState } from "react";

type UploadItem = {
  id: string;
  title: string;
  source: string;
  text: string;
  tags: string[];
  categoryIds: string[];
  governance: { status: string; version?: string; documentNumber?: string; issuer?: string };
  updatedAt: string;
};

const NEXT: Record<string, string[]> = {
  draft: ["in_review", "revoked"],
  in_review: ["approved", "draft", "revoked"],
  approved: ["published", "in_review", "revoked"],
  published: ["deprecated", "revoked"],
  deprecated: ["published", "revoked"],
  revoked: ["draft"],
};

const STATUS_FA: Record<string, string> = {
  draft: "پیش‌نویس",
  in_review: "در بررسی",
  approved: "تأییدشده",
  published: "منتشرشده",
  deprecated: "منسوخ",
  revoked: "لغوشده",
};

export function Governance() {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [tags, setTags] = useState("");
  const [categories, setCategories] = useState("faq");
  const [source, setSource] = useState<"faq" | "circular" | "law">("faq");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [aclJson, setAclJson] = useState("");
  const [aclMsg, setAclMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [up, acl] = await Promise.all([
      fetch("/api/knowledge/upload").then((r) => r.json()),
      fetch("/api/knowledge/acl").then((r) => r.json()),
    ]);
    setItems(up.items || []);
    setAclJson(JSON.stringify(acl, null, 2));
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(String(e)));
  }, [load]);

  async function createDraft() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/knowledge/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          source,
          title,
          text,
          tags: tags.split(/[,\s]+/).filter(Boolean),
          categoryIds: categories.split(/[,\s]+/).filter(Boolean),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "create_failed");
      setTitle("");
      setText("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  async function transition(id: string, status: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/knowledge/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "transition", id, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "transition_failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  async function saveAcl() {
    setAclMsg(null);
    try {
      const parsed = JSON.parse(aclJson);
      const res = await fetch("/api/knowledge/acl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "acl_failed");
      setAclMsg("ACL ذخیره شد");
      setAclJson(JSON.stringify(data.store, null, 2));
    } catch (e) {
      setAclMsg(e instanceof Error ? e.message : "acl_error");
    }
  }

  return (
    <div className="kn-governance" style={{ padding: "8px 4px 24px", maxWidth: 920 }}>
      <header style={{ marginBottom: 20 }}>
        <h5 style={{ margin: 0, fontSize: 18 }}>حاکمیت دانش</h5>
        <p style={{ margin: "6px 0 0", opacity: 0.75, fontSize: 13 }}>
          بارگذاری پیش‌نویس → بررسی → تأیید → انتشار / لغو (حداکثر تأخیر بازیابی ≈ کش ۶۰ ثانیه)
        </p>
      </header>

      {error ? (
        <div role="alert" style={{ color: "#a33", marginBottom: 12, fontSize: 13 }}>
          {error}
        </div>
      ) : null}

      <section
        style={{
          border: "1px solid #d7e3ea",
          borderRadius: 12,
          padding: 16,
          marginBottom: 20,
          background: "#f7fbfd",
        }}
      >
        <h6 style={{ margin: "0 0 12px" }}>بارگذاری سند جدید</h6>
        <div style={{ display: "grid", gap: 10 }}>
          <select
            value={source}
            onChange={(e) => setSource(e.target.value as "faq" | "circular" | "law")}
            aria-label="نوع سند"
          >
            <option value="faq">پرسش‌متداول</option>
            <option value="circular">بخشنامه</option>
            <option value="law">قانون / ضابطه</option>
          </select>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="عنوان"
            aria-label="عنوان"
          />
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="متن کامل سند"
            rows={5}
            aria-label="متن"
          />
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="برچسب‌ها (با فاصله یا ویرگول)"
            aria-label="برچسب‌ها"
          />
          <input
            value={categories}
            onChange={(e) => setCategories(e.target.value)}
            placeholder="دسته‌ها مثلاً faq,circular"
            aria-label="دسته‌ها"
          />
          <button type="button" disabled={busy || !title.trim() || !text.trim()} onClick={() => void createDraft()}>
            ذخیره به‌عنوان پیش‌نویس
          </button>
        </div>
      </section>

      <section style={{ marginBottom: 28 }}>
        <h6 style={{ margin: "0 0 12px" }}>صف انتشار ({items.length})</h6>
        {!items.length ? (
          <p style={{ opacity: 0.7, fontSize: 13 }}>هنوز سندی بارگذاری نشده است.</p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 10 }}>
            {items.map((item) => (
              <li
                key={item.id}
                style={{
                  border: "1px solid #d7e3ea",
                  borderRadius: 10,
                  padding: 12,
                  background: "#fff",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <strong>{item.title}</strong>
                  <span style={{ fontSize: 12, opacity: 0.8 }}>
                    {STATUS_FA[item.governance.status] || item.governance.status}
                  </span>
                </div>
                <div style={{ fontSize: 12, opacity: 0.65, marginTop: 4 }}>
                  {item.id} · {item.source} · {new Date(item.updatedAt).toLocaleString("fa-IR")}
                </div>
                <p style={{ fontSize: 13, margin: "8px 0", whiteSpace: "pre-wrap" }}>
                  {item.text.slice(0, 220)}
                  {item.text.length > 220 ? "…" : ""}
                </p>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {(NEXT[item.governance.status] || []).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={busy}
                      onClick={() => void transition(item.id, st)}
                      style={{ fontSize: 12 }}
                    >
                      → {STATUS_FA[st] || st}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h6 style={{ margin: "0 0 8px" }}>ACL دسته‌بندی (کاربر / اپ)</h6>
        <p style={{ fontSize: 12, opacity: 0.7, marginTop: 0 }}>
          بازیابی فقط اسناد داخل دسته‌های مجاز را به مدل می‌دهد. <code>*</code> یعنی بدون محدودیت.
        </p>
        <textarea
          value={aclJson}
          onChange={(e) => setAclJson(e.target.value)}
          rows={12}
          style={{ width: "100%", fontFamily: "ui-monospace, monospace", fontSize: 12 }}
          aria-label="ACL JSON"
        />
        <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center" }}>
          <button type="button" onClick={() => void saveAcl()}>
            ذخیره ACL
          </button>
          {aclMsg ? <span style={{ fontSize: 12 }}>{aclMsg}</span> : null}
        </div>
      </section>
    </div>
  );
}
