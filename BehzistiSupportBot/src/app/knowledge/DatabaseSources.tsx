"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Messages } from "@/lib/i18n/messages";
import { GovPagination } from "./GovPagination";
import "./governance.css";
import "./database-sources.css";

type DatabaseSourceMessages = Messages["knowledge"]["databaseSources"];

type DatabaseConnection = {
  id: string;
  name: string;
  endpoint: string;
  host: string;
  serverIp?: string;
  databaseName?: string;
  accessMode?: "read";
  sourceKey?: "didban" | "armaghan";
  catalogOnly?: boolean;
  enabled: boolean;
  connected: boolean;
  live?: boolean;
  cached?: boolean;
  error: string | null;
  syncedAt: string | null;
  syncedCases: number;
};

const PAGE_SIZE = 8;
const DEFAULT_ENDPOINT = "http://localhost:5088";

type FormState = {
  id: string | null;
  name: string;
  endpoint: string;
  serverIp: string;
  databaseName: string;
};

function displayName(name: string) {
  return (
    name
      .replace(/\s*\(?\s*AiTicket\s*\)?/gi, "")
      .replace(/\s*\/\s*AiTicket/gi, "")
      .trim() || name
  );
}

function isCatalogLocked(connection: DatabaseConnection): boolean {
  return (
    connection.sourceKey === "didban" ||
    connection.sourceKey === "armaghan" ||
    Boolean(connection.catalogOnly)
  );
}

export function DatabaseSources({
  dir,
  messages,
  onConnectionsCount,
  openAddToken,
}: {
  dir: "ltr" | "rtl";
  messages: DatabaseSourceMessages;
  onConnectionsCount: (count: number) => void;
  openAddToken?: number;
}) {
  const rtl = dir === "rtl";
  const [connections, setConnections] = useState<DatabaseConnection[]>([]);
  const [configuredEndpoint, setConfiguredEndpoint] =
    useState(DEFAULT_ENDPOINT);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<FormState | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  async function refreshConnections() {
    setLoading(true);
    try {
      const response = await fetch("/api/database-connections", {
        cache: "no-store",
      });
      const data = (await response.json()) as {
        connections?: DatabaseConnection[];
        configuredEndpoint?: string;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "Could not load connections.");
      }
      const next = data.connections ?? [];
      setConnections(next);
      if (data.configuredEndpoint) setConfiguredEndpoint(data.configuredEndpoint);
      onConnectionsCount(next.length);
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load database connections.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshConnections();
  }, []);

  useEffect(() => {
    setPage(1);
  }, [connections.length]);

  useEffect(() => {
    if (!openAddToken) return;
    setForm({
      id: null,
      name: "",
      endpoint: configuredEndpoint,
      serverIp: "",
      databaseName: "",
    });
    setError(null);
    setNotice(null);
  }, [openAddToken, configuredEndpoint]);

  function openAddForm() {
    setForm({
      id: null,
      name: "",
      endpoint: configuredEndpoint,
      serverIp: "",
      databaseName: "",
    });
    setError(null);
    setNotice(null);
  }

  async function sendAction(payload: Record<string, unknown>): Promise<boolean> {
    try {
      const response = await fetch("/api/database-connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error || "Database connection action failed.");
      }
      setError(null);
      await refreshConnections();
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Database connection action failed.",
      );
      return false;
    }
  }

  async function testEndpoint(endpoint: string) {
    setTesting(true);
    setNotice(null);
    try {
      const response = await fetch("/api/database-connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", endpoint }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Connection test failed.");
      setError(null);
      setNotice(messages.testSuccess);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Connection test failed.",
      );
    } finally {
      setTesting(false);
    }
  }

  async function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    setSaving(true);
    setNotice(null);
    const saved = await sendAction({
      action: form.id ? "update" : "add",
      ...(form.id ? { id: form.id } : {}),
      name: form.name,
      endpoint: form.endpoint,
      serverIp: form.serverIp.trim() || undefined,
      databaseName: form.databaseName.trim() || undefined,
    });
    setSaving(false);
    if (saved) {
      setForm(null);
      setNotice(
        rtl ? "اتصال پایگاه داده ذخیره شد." : "Database connection saved.",
      );
    }
  }

  async function toggleConnection(
    connection: DatabaseConnection,
    enabled: boolean,
  ) {
    setBusyId(connection.id);
    setNotice(null);
    await sendAction({
      action: "set-enabled",
      id: connection.id,
      enabled,
    });
    setBusyId(null);
  }

  async function removeConnection(connection: DatabaseConnection) {
    if (!window.confirm(messages.removeConfirm)) return;
    setBusyId(connection.id);
    const removed = await sendAction({
      action: "delete",
      id: connection.id,
    });
    if (removed) setForm(null);
    setBusyId(null);
  }

  const totalPages = Math.max(1, Math.ceil(connections.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = connections.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  return (
    <section
      className="kn-db-sources"
      dir={dir}
      aria-labelledby="kn-db-sources-title"
    >
      <header className="kn-db-sources__header">
        <div>
          <h2 id="kn-db-sources-title">{messages.title}</h2>
          <p>{messages.description}</p>
        </div>
        <button
          type="button"
          className="kn-btn kn-btn--primary kn-btn--sm"
          onClick={openAddForm}
        >
          {messages.addConnection}
        </button>
      </header>

      {error && !form ? (
        <p className="kn-db-sources__alert" role="alert">
          {error}
        </p>
      ) : null}
      {notice && !form ? (
        <p className="kn-db-sources__notice" role="status">
          {notice}
        </p>
      ) : null}

      {loading ? (
        <p className="kn-db-sources__empty" aria-live="polite">
          {messages.loading}
        </p>
      ) : (
        <div className="kn-gov kn-gov--embedded">
          <div className="kn-gov__panel kn-gov__panel--step kn-gov__detail kn-gov__acl kn-gov__acl--in-sources">
            <div className="kn-gov__table-wrap kn-gov__table-wrap--paged">
              <table className="kn-gov__table kn-gov__table--access kn-db-table">
                <thead>
                  <tr>
                    <th scope="col">{messages.name}</th>
                    <th scope="col">{messages.host}</th>
                    <th scope="col">{rtl ? "دسترسی" : "Access"}</th>
                    <th scope="col">{messages.enable}</th>
                    <th scope="col">{messages.settings}</th>
                  </tr>
                </thead>
                <tbody>
                  {!connections.length ? (
                    <tr>
                      <td
                        colSpan={5}
                        style={{
                          textAlign: "center",
                          color: "#94a3b8",
                          padding: "1.5rem",
                        }}
                      >
                        {messages.empty}
                      </td>
                    </tr>
                  ) : (
                    pageRows.map((connection) => {
                      const name = displayName(connection.name);
                      const dbName = connection.databaseName?.trim() || name;
                      const serverIp =
                        connection.serverIp?.trim() ||
                        connection.host?.trim() ||
                        "—";
                      const on = connection.enabled;
                      const locked = isCatalogLocked(connection);
                      return (
                        <tr
                          key={connection.id}
                          aria-busy={busyId === connection.id}
                        >
                          <td>
                            <div className="kn-db-table__name-cell">
                              <strong className="kn-gov__table-title" dir="ltr">
                                {dbName}
                              </strong>
                              {dbName !== name ? (
                                <span className="kn-db-table__alias">
                                  {name}
                                </span>
                              ) : null}
                              {on ? (
                                <span className="ua-status ua-status--approved">
                                  {rtl ? "متصل" : "Connected"}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="kn-db-table__host-cell">
                            <span className="kn-db-table__host" dir="ltr">
                              {serverIp}
                            </span>
                          </td>
                          <td>
                            <span className="kn-db-table__access">
                              {rtl ? "فقط خواندنی" : "Read only"}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className={`kn-db-toggle${on ? " is-on" : ""}`}
                              role="switch"
                              aria-checked={on}
                              aria-label={messages.enable}
                              disabled={busyId === connection.id}
                              onClick={() =>
                                void toggleConnection(connection, !on)
                              }
                            >
                              <span
                                className="kn-db-toggle__track"
                                aria-hidden="true"
                              >
                                <span className="kn-db-toggle__thumb" />
                              </span>
                              <span className="kn-db-toggle__label">
                                {on ? messages.enabled : messages.disabled}
                              </span>
                            </button>
                          </td>
                          <td>
                            {locked ? (
                              <span className="kn-db-table__locked">
                                {rtl ? "کاتالوگ" : "Catalog"}
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="kn-btn kn-btn--secondary kn-btn--sm"
                                disabled={busyId === connection.id}
                                onClick={() =>
                                  setForm({
                                    id: connection.id,
                                    name: connection.name,
                                    endpoint: connection.endpoint,
                                    serverIp: connection.serverIp || "",
                                    databaseName: connection.databaseName || "",
                                  })
                                }
                              >
                                {messages.settings}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {connections.length > 0 ? (
              <GovPagination
                page={safePage}
                totalPages={totalPages}
                rtl={rtl}
                onChange={setPage}
              />
            ) : null}
          </div>
        </div>
      )}

      {form ? (
        <div className="kn-db-dialog-backdrop">
          <form
            className="kn-db-dialog"
            dir={dir}
            aria-labelledby="kn-db-dialog-title"
            onSubmit={(event) => void submitForm(event)}
          >
            <h2 id="kn-db-dialog-title">
              {form.id ? messages.settings : messages.addConnection}
            </h2>
            <label>
              <span>{messages.name}</span>
              <input
                autoFocus
                required
                maxLength={80}
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
              />
            </label>
            <label>
              <span>{rtl ? "نام پایگاه (اختیاری)" : "Database name (optional)"}</span>
              <input
                maxLength={128}
                value={form.databaseName}
                onChange={(event) =>
                  setForm({ ...form, databaseName: event.target.value })
                }
              />
            </label>
            <label>
              <span>{rtl ? "IP سرور (اختیاری)" : "Server IP (optional)"}</span>
              <input
                dir="ltr"
                placeholder="10.x.x.x"
                value={form.serverIp}
                onChange={(event) =>
                  setForm({ ...form, serverIp: event.target.value })
                }
              />
            </label>
            <label>
              <span>{messages.endpoint}</span>
              <input
                required
                type="url"
                dir="ltr"
                placeholder={messages.endpointHint}
                value={form.endpoint}
                onChange={(event) =>
                  setForm({ ...form, endpoint: event.target.value })
                }
              />
              <small>{messages.endpointHint}</small>
            </label>
            <div className="kn-db-dialog__credentials">
              <strong>{messages.credentials}</strong>
              <span>{messages.credentialsHint}</span>
            </div>
            {error ? (
              <p className="kn-db-sources__alert" role="alert">
                {error}
              </p>
            ) : null}
            {notice ? (
              <p className="kn-db-sources__notice" role="status">
                {notice}
              </p>
            ) : null}
            <div className="kn-db-dialog__actions">
              {form.id ? (
                <button
                  type="button"
                  className="kn-btn kn-btn--secondary kn-btn--sm"
                  disabled={busyId === form.id || saving}
                  onClick={() => {
                    const connection = connections.find(
                      (item) => item.id === form.id,
                    );
                    if (connection) void removeConnection(connection);
                  }}
                >
                  {messages.remove}
                </button>
              ) : null}
              <button
                type="button"
                className="kn-btn kn-btn--secondary kn-btn--sm"
                disabled={testing || saving}
                onClick={() => void testEndpoint(form.endpoint)}
              >
                {testing ? messages.testing : messages.test}
              </button>
              <button
                type="button"
                className="kn-btn kn-btn--secondary kn-btn--sm"
                disabled={saving}
                onClick={() => {
                  setForm(null);
                  setError(null);
                  setNotice(null);
                }}
              >
                {messages.cancel}
              </button>
              <button
                type="submit"
                className="kn-btn kn-btn--primary kn-btn--sm"
                disabled={saving}
              >
                {messages.save}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </section>
  );
}
