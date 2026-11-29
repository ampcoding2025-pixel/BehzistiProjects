from __future__ import annotations

from contextlib import contextmanager
from typing import Any, Iterator

from app.config import Settings


class DidbanError(RuntimeError):
    pass


class DidbanConnection:
    """Read-only SQL Server access via pyodbc. Never issues writes."""

    def __init__(self, settings: Settings):
        self._settings = settings
        if not settings.didban_configured:
            raise DidbanError("DIDBAN_CONNECTION_STRING is not configured")

    def _connect(self):
        try:
            import pyodbc
        except ImportError as exc:  # pragma: no cover
            raise DidbanError("pyodbc is not installed") from exc

        cs = self._settings.didban_connection_string
        # Enforce read intent even if caller forgot
        if "ApplicationIntent" not in cs:
            sep = ";" if not cs.endswith(";") else ""
            cs = f"{cs}{sep}ApplicationIntent=ReadOnly;"
        try:
            return pyodbc.connect(cs, timeout=15, autocommit=True)
        except Exception as exc:  # noqa: BLE001
            raise DidbanError(f"Didban connection failed: {exc}") from exc

    @contextmanager
    def cursor(self) -> Iterator[Any]:
        conn = self._connect()
        cur = conn.cursor()
        try:
            yield cur
        finally:
            cur.close()
            conn.close()

    def query_one(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> dict[str, Any] | None:
        with self.cursor() as cur:
            cur.execute(sql, params)
            row = cur.fetchone()
            if row is None:
                return None
            cols = [c[0] for c in cur.description]
            return {cols[i]: row[i] for i in range(len(cols))}

    def query_all(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> list[dict[str, Any]]:
        with self.cursor() as cur:
            cur.execute(sql, params)
            cols = [c[0] for c in cur.description]
            return [{cols[i]: r[i] for i in range(len(cols))} for r in cur.fetchall()]


def probe_didban(settings: Settings) -> dict[str, Any]:
    if not settings.didban_configured:
        return {"ok": False, "mode": "mock", "detail": "DIDBAN_CONNECTION_STRING empty"}
    try:
        db = DidbanConnection(settings)
        row = db.query_one("SELECT DB_NAME() AS db_name, @@VERSION AS version")
        return {
            "ok": True,
            "mode": "didban",
            "database": (row or {}).get("db_name"),
            "version": ((row or {}).get("version") or "")[:120],
        }
    except DidbanError as exc:
        return {"ok": False, "mode": "didban", "detail": str(exc)}
