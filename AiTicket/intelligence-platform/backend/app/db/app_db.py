from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator
from uuid import uuid4

from app.config import Settings
from app.semantic.kpi_registry import default_targets_from_registry

SCHEMA = """
CREATE TABLE IF NOT EXISTS investigations (
  id TEXT PRIMARY KEY,
  kpi_id TEXT NOT NULL,
  period_label TEXT NOT NULL,
  filters_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  narrative_text TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  investigation_id TEXT,
  kpi_id TEXT NOT NULL,
  title TEXT NOT NULL,
  target_value REAL,
  target_unit TEXT,
  owner TEXT,
  due_date TEXT,
  expected_result TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  FOREIGN KEY (investigation_id) REFERENCES investigations(id)
);

CREATE TABLE IF NOT EXISTS actions (
  id TEXT PRIMARY KEY,
  plan_id TEXT,
  investigation_id TEXT,
  kpi_id TEXT NOT NULL,
  title TEXT NOT NULL,
  owner TEXT,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'proposed',
  notes TEXT,
  baseline_value REAL,
  baseline_at TEXT,
  completed_at TEXT,
  post_value REAL,
  post_at TEXT,
  outcome_delta REAL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (plan_id) REFERENCES plans(id),
  FOREIGN KEY (investigation_id) REFERENCES investigations(id)
);

CREATE TABLE IF NOT EXISTS kpi_targets (
  kpi_id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  target_value REAL NOT NULL,
  unit TEXT NOT NULL,
  higher_is_better INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'seed_mvp',
  notes TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kpi_snapshots (
  id TEXT PRIMARY KEY,
  captured_at TEXT NOT NULL,
  period_key TEXT NOT NULL,
  period_label TEXT NOT NULL,
  from_date TEXT,
  to_date TEXT,
  source TEXT NOT NULL,
  trigger TEXT NOT NULL DEFAULT 'manual',
  payload_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fishbone_diagrams (
  id TEXT PRIMARY KEY,
  investigation_id TEXT,
  kpi_id TEXT,
  problem TEXT NOT NULL,
  categories_json TEXT NOT NULL,
  epistemic_note TEXT,
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (investigation_id) REFERENCES investigations(id)
);

CREATE INDEX IF NOT EXISTS idx_fishbone_investigation
  ON fishbone_diagrams(investigation_id);

CREATE TABLE IF NOT EXISTS investigation_hypotheses (
  id TEXT PRIMARY KEY,
  investigation_id TEXT NOT NULL,
  hypothesis_id TEXT NOT NULL,
  statement TEXT,
  status TEXT NOT NULL DEFAULT 'hypothesis',
  evidence_status TEXT NOT NULL DEFAULT 'HYPOTHESIS',
  category TEXT,
  confidence TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (investigation_id) REFERENCES investigations(id)
);

CREATE TABLE IF NOT EXISTS investigation_evidence (
  id TEXT PRIMARY KEY,
  investigation_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  claim TEXT,
  support TEXT,
  confidence TEXT,
  agent TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (investigation_id) REFERENCES investigations(id)
);

CREATE INDEX IF NOT EXISTS idx_inv_hyp_investigation
  ON investigation_hypotheses(investigation_id);
CREATE INDEX IF NOT EXISTS idx_inv_ev_investigation
  ON investigation_evidence(investigation_id);
"""

# Seed targets from semantic KPI registry (single definition source).
DEFAULT_TARGETS: list[dict[str, Any]] = default_targets_from_registry()


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ensure_columns(conn: sqlite3.Connection, table: str, columns: dict[str, str]) -> None:
    existing = {row[1] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    for name, decl in columns.items():
        if name not in existing:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {decl}")


def init_app_db(settings: Settings) -> Path:
    path = Path(settings.app_db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(path) as conn:
        conn.executescript(SCHEMA)
        _ensure_columns(
            conn,
            "actions",
            {
                "baseline_value": "REAL",
                "baseline_at": "TEXT",
                "completed_at": "TEXT",
                "post_value": "REAL",
                "post_at": "TEXT",
                "outcome_delta": "REAL",
            },
        )
        now = _utc_now()
        for t in DEFAULT_TARGETS:
            conn.execute(
                """
                INSERT OR IGNORE INTO kpi_targets (
                  kpi_id, label, target_value, unit, higher_is_better, source, notes, updated_at
                ) VALUES (?, ?, ?, ?, ?, 'seed_mvp', ?, ?)
                """,
                (
                    t["kpi_id"],
                    t["label"],
                    t["target_value"],
                    t["unit"],
                    t["higher_is_better"],
                    t["notes"],
                    now,
                ),
            )
        conn.commit()
    return path


class AppRepository:
    def __init__(self, settings: Settings):
        self.path = Path(settings.app_db_path)

    @contextmanager
    def _conn(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.path)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def save_investigation(
        self,
        *,
        kpi_id: str,
        period_label: str,
        filters: dict[str, Any],
        payload: dict[str, Any],
        narrative_text: str | None,
    ) -> str:
        inv_id = str(uuid4())
        with self._conn() as conn:
            conn.execute(
                """
                INSERT INTO investigations (id, kpi_id, period_label, filters_json, payload_json, narrative_text, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    inv_id,
                    kpi_id,
                    period_label,
                    json.dumps(filters, ensure_ascii=False),
                    json.dumps(payload, ensure_ascii=False),
                    narrative_text,
                    _utc_now(),
                ),
            )
        self.save_investigation_artifacts(inv_id, payload)
        return inv_id

    def save_investigation_artifacts(self, investigation_id: str, payload: dict[str, Any]) -> None:
        """Persist structured hypotheses + evidence rows (epistemic statuses)."""
        now = _utc_now()
        hyps = payload.get("hypotheses") or []
        evidence = payload.get("evidence") or []
        with self._conn() as conn:
            for h in hyps:
                hid = str(h.get("id") or uuid4())
                conn.execute(
                    """
                    INSERT INTO investigation_hypotheses (
                      id, investigation_id, hypothesis_id, statement, status,
                      evidence_status, category, confidence, payload_json, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(uuid4()),
                        investigation_id,
                        hid,
                        h.get("statement"),
                        str(h.get("status") or "hypothesis"),
                        str(h.get("evidenceStatus") or "HYPOTHESIS"),
                        h.get("category"),
                        h.get("confidence") or h.get("strength"),
                        json.dumps(h, ensure_ascii=False),
                        now,
                    ),
                )
            for e in evidence:
                eid = str(e.get("id") or uuid4())
                conn.execute(
                    """
                    INSERT INTO investigation_evidence (
                      id, investigation_id, evidence_id, kind, claim, support,
                      confidence, agent, payload_json, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(uuid4()),
                        investigation_id,
                        eid,
                        str(e.get("kind") or "observation"),
                        e.get("claim"),
                        e.get("support"),
                        e.get("confidence"),
                        e.get("agent"),
                        json.dumps(e, ensure_ascii=False),
                        now,
                    ),
                )

    def list_investigation_hypotheses(self, investigation_id: str) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute(
                """
                SELECT hypothesis_id, statement, status, evidence_status, category, confidence, payload_json, created_at
                FROM investigation_hypotheses
                WHERE investigation_id = ?
                ORDER BY created_at
                """,
                (investigation_id,),
            ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["payload"] = json.loads(d.pop("payload_json"))
            out.append(d)
        return out

    def list_investigations(self, limit: int = 20) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute(
                """
                SELECT id, kpi_id, period_label, narrative_text, created_at
                FROM investigations
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]

    def get_investigation(self, inv_id: str) -> dict[str, Any] | None:
        with self._conn() as conn:
            row = conn.execute("SELECT * FROM investigations WHERE id = ?", (inv_id,)).fetchone()
        if not row:
            return None
        data = dict(row)
        data["filters"] = json.loads(data.pop("filters_json"))
        data["payload"] = json.loads(data.pop("payload_json"))
        return data

    def get_target(self, kpi_id: str) -> dict[str, Any] | None:
        with self._conn() as conn:
            row = conn.execute("SELECT * FROM kpi_targets WHERE kpi_id = ?", (kpi_id,)).fetchone()
        return dict(row) if row else None

    def list_targets(self) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute("SELECT * FROM kpi_targets ORDER BY kpi_id").fetchall()
        return [dict(r) for r in rows]

    def upsert_target(self, body: dict[str, Any]) -> dict[str, Any]:
        now = _utc_now()
        with self._conn() as conn:
            conn.execute(
                """
                INSERT INTO kpi_targets (
                  kpi_id, label, target_value, unit, higher_is_better, source, notes, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(kpi_id) DO UPDATE SET
                  label=excluded.label,
                  target_value=excluded.target_value,
                  unit=excluded.unit,
                  higher_is_better=excluded.higher_is_better,
                  source=excluded.source,
                  notes=excluded.notes,
                  updated_at=excluded.updated_at
                """,
                (
                    body["kpi_id"],
                    body.get("label") or body["kpi_id"],
                    body["target_value"],
                    body.get("unit") or "percent",
                    1 if body.get("higher_is_better", True) else 0,
                    body.get("source") or "manual",
                    body.get("notes"),
                    now,
                ),
            )
        return {**body, "updated_at": now}

    def create_plan(self, body: dict[str, Any]) -> dict[str, Any]:
        plan_id = str(uuid4())
        created = _utc_now()
        with self._conn() as conn:
            conn.execute(
                """
                INSERT INTO plans (
                  id, investigation_id, kpi_id, title, target_value, target_unit,
                  owner, due_date, expected_result, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    plan_id,
                    body.get("investigation_id"),
                    body["kpi_id"],
                    body["title"],
                    body.get("target_value"),
                    body.get("target_unit"),
                    body.get("owner"),
                    body.get("due_date"),
                    body.get("expected_result"),
                    body.get("status") or "draft",
                    created,
                ),
            )
        return {"id": plan_id, "created_at": created, **body}

    def create_action(self, body: dict[str, Any]) -> dict[str, Any]:
        action_id = str(uuid4())
        created = _utc_now()
        with self._conn() as conn:
            conn.execute(
                """
                INSERT INTO actions (
                  id, plan_id, investigation_id, kpi_id, title, owner, due_date, status, notes,
                  baseline_value, baseline_at, completed_at, post_value, post_at, outcome_delta, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?)
                """,
                (
                    action_id,
                    body.get("plan_id"),
                    body.get("investigation_id"),
                    body["kpi_id"],
                    body["title"],
                    body.get("owner"),
                    body.get("due_date"),
                    body.get("status") or "proposed",
                    body.get("notes"),
                    body.get("baseline_value"),
                    body.get("baseline_at") or (created if body.get("baseline_value") is not None else None),
                    created,
                ),
            )
        return {"id": action_id, "created_at": created, **body}

    def complete_action(
        self,
        action_id: str,
        *,
        post_value: float | None,
        notes: str | None = None,
    ) -> dict[str, Any] | None:
        now = _utc_now()
        with self._conn() as conn:
            row = conn.execute("SELECT * FROM actions WHERE id = ?", (action_id,)).fetchone()
            if not row:
                return None
            data = dict(row)
            baseline = data.get("baseline_value")
            outcome = None
            if baseline is not None and post_value is not None:
                outcome = float(post_value) - float(baseline)
            conn.execute(
                """
                UPDATE actions
                SET status = 'done',
                    completed_at = ?,
                    post_value = ?,
                    post_at = ?,
                    outcome_delta = ?,
                    notes = COALESCE(?, notes)
                WHERE id = ?
                """,
                (now, post_value, now, outcome, notes, action_id),
            )
            updated = conn.execute("SELECT * FROM actions WHERE id = ?", (action_id,)).fetchone()
        return dict(updated) if updated else None

    def list_plans(self, kpi_id: str | None = None) -> list[dict[str, Any]]:
        with self._conn() as conn:
            if kpi_id:
                rows = conn.execute(
                    "SELECT * FROM plans WHERE kpi_id = ? ORDER BY created_at DESC", (kpi_id,)
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM plans ORDER BY created_at DESC").fetchall()
        return [dict(r) for r in rows]

    def list_actions(self, kpi_id: str | None = None) -> list[dict[str, Any]]:
        with self._conn() as conn:
            if kpi_id:
                rows = conn.execute(
                    "SELECT * FROM actions WHERE kpi_id = ? ORDER BY created_at DESC", (kpi_id,)
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM actions ORDER BY created_at DESC").fetchall()
        return [dict(r) for r in rows]

    def save_kpi_snapshot(
        self,
        *,
        period_key: str,
        period_label: str,
        from_date: str | None,
        to_date: str | None,
        source: str,
        trigger: str,
        kpis: list[dict[str, Any]],
        meta: dict[str, Any] | None = None,
    ) -> str:
        snap_id = str(uuid4())
        payload = {
            "kpis": [
                {
                    "id": k.get("id"),
                    "code": k.get("code"),
                    "label": k.get("label"),
                    "value": k.get("value"),
                    "priorValue": k.get("priorValue"),
                    "deltaPercent": k.get("deltaPercent"),
                    "unit": k.get("unit"),
                    "gapToTarget": k.get("gapToTarget"),
                    "missesTarget": k.get("missesTarget"),
                    "target": k.get("target"),
                }
                for k in kpis
            ],
            "meta": meta or {},
        }
        with self._conn() as conn:
            conn.execute(
                """
                INSERT INTO kpi_snapshots (
                  id, captured_at, period_key, period_label, from_date, to_date, source, trigger, payload_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    snap_id,
                    _utc_now(),
                    period_key,
                    period_label,
                    from_date,
                    to_date,
                    source,
                    trigger,
                    json.dumps(payload, ensure_ascii=False),
                ),
            )
        return snap_id

    def list_kpi_snapshots(self, limit: int = 30) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute(
                """
                SELECT id, captured_at, period_key, period_label, from_date, to_date, source, trigger
                FROM kpi_snapshots
                ORDER BY captured_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]

    def get_kpi_snapshot(self, snap_id: str) -> dict[str, Any] | None:
        with self._conn() as conn:
            row = conn.execute("SELECT * FROM kpi_snapshots WHERE id = ?", (snap_id,)).fetchone()
        if not row:
            return None
        data = dict(row)
        data["payload"] = json.loads(data.pop("payload_json"))
        return data

    def _fishbone_row(self, row: sqlite3.Row) -> dict[str, Any]:
        data = dict(row)
        return {
            "id": data["id"],
            "investigationId": data.get("investigation_id"),
            "kpiId": data.get("kpi_id"),
            "problem": data["problem"],
            "categories": json.loads(data["categories_json"]),
            "epistemicNote": data.get("epistemic_note"),
            "updatedAt": data.get("updated_at"),
            "createdAt": data.get("created_at"),
        }

    def get_fishbone_by_investigation(self, investigation_id: str) -> dict[str, Any] | None:
        with self._conn() as conn:
            row = conn.execute(
                """
                SELECT * FROM fishbone_diagrams
                WHERE investigation_id = ?
                ORDER BY updated_at DESC
                LIMIT 1
                """,
                (investigation_id,),
            ).fetchone()
        return self._fishbone_row(row) if row else None

    def upsert_fishbone(self, body: dict[str, Any]) -> dict[str, Any]:
        now = _utc_now()
        investigation_id = body.get("investigation_id") or body.get("investigationId")
        existing = self.get_fishbone_by_investigation(investigation_id) if investigation_id else None
        diagram_id = existing["id"] if existing else str(uuid4())
        categories = body.get("categories") or []
        problem = body.get("problem") or "KPI deviation"
        kpi_id = body.get("kpi_id") or body.get("kpiId")
        note = body.get("epistemic_note") or body.get("epistemicNote")
        with self._conn() as conn:
            if existing:
                conn.execute(
                    """
                    UPDATE fishbone_diagrams
                    SET kpi_id = ?, problem = ?, categories_json = ?, epistemic_note = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        kpi_id,
                        problem,
                        json.dumps(categories, ensure_ascii=False),
                        note,
                        now,
                        diagram_id,
                    ),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO fishbone_diagrams (
                      id, investigation_id, kpi_id, problem, categories_json, epistemic_note, updated_at, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        diagram_id,
                        investigation_id,
                        kpi_id,
                        problem,
                        json.dumps(categories, ensure_ascii=False),
                        note,
                        now,
                        now,
                    ),
                )
        row = self.get_fishbone_by_investigation(investigation_id) if investigation_id else None
        if row:
            return row
        return {
            "id": diagram_id,
            "investigationId": investigation_id,
            "kpiId": kpi_id,
            "problem": problem,
            "categories": categories,
            "epistemicNote": note,
            "updatedAt": now,
        }
