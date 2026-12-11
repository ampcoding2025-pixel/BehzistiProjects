"use client";

import { useEffect, useState } from "react";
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
  enabled: boolean;
  connected: boolean;
  live?: boolean;
  cached?: boolean;
  error: string | null;
  syncedAt: string | null;
  syncedCases: number;
};

const PAGE_SIZE = 8;

function displayName(name: string) {
  return (
    name
      .replace(/\s*\(?\s*AiTicket\s*\)?/gi, "")
      .replace(/\s*\/\s*AiTicket/gi, "")
      .trim() || name
  );
}

export function DatabaseSources({
  dir,
  messages,
  onConnectionsCount,
}: {
  dir: "ltr" | "rtl";
  messages: DatabaseSourceMessages;
  onConnectionsCount: (count: number) => void;
  /** @deprecated Catalog is read-only; ignored. */
  openAddToken?: number;
}) {
  const rtl = dir === "rtl";
  const [connections, setConnections] = useState<DatabaseConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  async function refreshConnections() {
    setLoading(true);
    try {
      const response = await fetch("/api/database-connections", {
        cache: "no-store",
      });
      const data = (await response.json()) as {
        connections?: DatabaseConnection[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "Could not load connections.");
      }
      const next = data.connections ?? [];
      setConnections(next);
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

  async function toggleConnection(
    connection: DatabaseConnection,
    enabled: boolean,
  ) {
    setBusyId(connection.id);
    setNotice(null);
    try {
      const response = await fetch("/api/database-connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set-enabled",
          id: connection.id,
          enabled,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error || "Database connection action failed.");
      }
      setError(null);
      await refreshConnections();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Database connection action failed.",
      );
    } finally {
      setBusyId(null);
    }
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
          <p className="kn-db-sources__readonly">
            {rtl
              ? "دسترسی فقط خواندنی است — افزودن، ویرایش و حذف اتصال مجاز نیست."
              : "Read-only access — adding, editing, or removing connections is not allowed."}
          </p>
        </div>
      </header>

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
                  </tr>
                </thead>
                <tbody>
                  {!connections.length ? (
                    <tr>
                      <td
                        colSpan={4}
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
                                <span className="kn-db-table__alias">{name}</span>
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
    </section>
  );
}
