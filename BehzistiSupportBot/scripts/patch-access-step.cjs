/* eslint-disable */
"use strict";
const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "../src/app/knowledge/Governance.tsx");
const src = fs.readFileSync(file, "utf8");

// Split on \r\n or \n, track which
const CRLF = src.includes("\r\n");
const sep = CRLF ? "\r\n" : "\n";
const lines = src.split(sep);

// 0-indexed: line 2025 = index 2024, line 2072 = index 2071
const startIdx = 2024; // first line to replace (the opening <div kn-gov__acl>)
const endIdx = 2071;   // last line to replace (closing </div>)

const newBlock = `            <div className="kn-gov__panel kn-gov__panel--step kn-gov__detail kn-gov__acl">
              {/* Document access table */}
              <div className="kn-gov__section-head">
                <div>
                  <h2 className="kn-gov__section-title">
                    {rtl ? "دسترسی اسناد (حوزه · سطح · نقش · تیم · کاربر)" : "Document access (dept · level · role · team · user)"}
                  </h2>
                  <p className="kn-gov__section-desc">
                    {rtl
                      ? "برای هر سند آیکون ⚙ را بزنید تا درخت حوزه را ببینید و سطح، نقش، تیم یا کاربر مجاز را تعیین کنید. RAG فقط برای کسانی که همین مشخصات را دارند این سند را برمی‌گرداند."
                      : "Click ⚙ on each document to pick the dept level, role, team, or username. RAG will only surface the doc for matching users."}
                  </p>
                </div>
              </div>

              <div className="kn-gov__table-wrap">
                <table className="kn-gov__table kn-gov__table--access">
                  <thead>
                    <tr>
                      <th scope="col">{rtl ? "عنوان سند" : "Title"}</th>
                      <th scope="col">{rtl ? "وضعیت" : "Status"}</th>
                      <th scope="col">{rtl ? "حوزه" : "Dept"}</th>
                      <th scope="col">{rtl ? "سطح حوزه" : "Dept level"}</th>
                      <th scope="col">{rtl ? "نقش" : "Role"}</th>
                      <th scope="col">{rtl ? "تیم" : "Team"}</th>
                      <th scope="col">{rtl ? "نام کاربری" : "Username"}</th>
                      <th scope="col">{rtl ? "تنظیم" : "Set"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!items.filter((i) => i.governance.status === "published").length ? (
                      <tr>
                        <td colSpan={8} style={{ textAlign: "center", color: "#94a3b8", padding: "1.5rem" }}>
                          {rtl
                            ? "هنوز سندی منتشر نشده. ابتدا مراحل بارگذاری، بررسی، تأیید و انتشار را کامل کنید."
                            : "No published documents yet. Complete upload → review → approve → publish first."}
                        </td>
                      </tr>
                    ) : (
                      items
                        .filter((i) => i.governance.status === "published")
                        .map((item) => (
                          <tr key={item.id}>
                            <td className="kn-gov__table-title">{item.title}</td>
                            <td>
                              <span className={\`kn-gov__pill kn-gov__pill--\${item.governance.status}\`}>
                                {statusLabel(item.governance.status, rtl)}
                              </span>
                            </td>
                            <td className="kn-gov__acl-cell">{shareLabels(item.shares, "department")}</td>
                            <td className="kn-gov__acl-cell">{shareLabels(item.shares, "org_node")}</td>
                            <td className="kn-gov__acl-cell">{shareLabels(item.shares, "role")}</td>
                            <td className="kn-gov__acl-cell">{shareLabels(item.shares, "team")}</td>
                            <td className="kn-gov__acl-cell">{shareLabels(item.shares, "user")}</td>
                            <td>
                              <button
                                type="button"
                                className="kn-gov__icon-btn"
                                title={rtl ? "تنظیم دسترسی" : "Set access"}
                                aria-label={rtl ? "تنظیم دسترسی" : "Set access"}
                                onClick={(e) => { e.stopPropagation(); setShareFor(item); }}
                              >
                                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                                  <path fill="currentColor" d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.1 7.1 0 0 0-1.62-.94l-.36-2.54A.5.5 0 0 0 13.9 2h-3.8a.5.5 0 0 0-.49.42l-.36 2.54c-.58.23-1.12.54-1.62.94l-2.39-.96a.5.5 0 0 0-.6.22L2.72 8.48a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.14.24.43.34.68.22l2.39-.96c.5.4 1.04.72 1.62.94l.36 2.54c.05.24.25.42.49.42h3.8c.24 0 .44-.18.49-.42l.36-2.54c.58-.22 1.12-.54 1.62-.94l2.39.96c.25.12.54.02.68-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z"/>
                                </svg>
                              </button>
                            </td>
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>

              <hr style={{ margin: "1.25rem 0", border: "none", borderTop: "1px solid #e2e8f0" }} />

              {/* Category ACL */}
              <div className="kn-gov__section-head">
                <div>
                  <h2 className="kn-gov__section-title">
                    {rtl ? "کنترل دسترسی دسته‌ها (ACL کلی)" : "Category access (global ACL)"}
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

              <div className="kn-gov__acl-actions">
                <button
                  type="button"
                  className="kn-btn kn-btn--secondary kn-btn--sm"
                  onClick={() => setStep("publish")}
                >
                  <span className="kn-btn__content">
                    {rtl ? "بازگشت به انتشار" : "Back to publish"}
                  </span>
                </button>
                <button
                  type="button"
                  className="kn-btn kn-btn--primary kn-btn--sm"
                  onClick={() => void saveAcl()}
                >
                  <span className="kn-btn__content">
                    {rtl ? "ذخیره ACL" : "Save ACL"}
                  </span>
                </button>
                {aclMsg ? (
                  <span className={\`kn-gov__acl-msg\${aclOk ? " is-ok" : ""}\`}>
                    {aclMsg}
                  </span>
                ) : null}
              </div>
            </div>`;

const newLines = newBlock.split("\n");
const result = [
  ...lines.slice(0, startIdx),
  ...newLines,
  ...lines.slice(endIdx + 1),
];

fs.writeFileSync(file, result.join(sep), "utf8");
console.log("patched. lines before:", lines.length, "after:", result.length);
