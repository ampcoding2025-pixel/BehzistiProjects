from __future__ import annotations

from datetime import date
from typing import Any

from app.config import Settings
from app.didban.connection import DidbanConnection, DidbanError
from app.didban.filters import VOICE_NOISE_SUBJECT_ID, PeriodFilter, build_cookie_where


from app.services.kpi_math import absolute_change, relative_percent_change, safe_pct


def _pct(num: float | int | None, den: float | int | None) -> float | None:
    return safe_pct(num, den)


def _delta(curr: float | None, prior: float | None) -> float | None:
    """Deprecated alias — relative percent change. Prefer relative_percent_change / absolute_change."""
    return relative_percent_change(curr, prior)


class DidbanRepository:
    def __init__(self, settings: Settings):
        self.settings = settings
        self._live = settings.didban_configured

    @property
    def source(self) -> str:
        return "didban" if self._live else "mock"

    def _conn(self) -> DidbanConnection:
        return DidbanConnection(self.settings)

    def volume_bundle(self, filt: PeriodFilter, frm: date | None = None, to: date | None = None) -> dict[str, Any]:
        if not self._live:
            return self._mock_volume(filt, frm, to)

        where, params = build_cookie_where(
            filt,
            self.settings.didban_default_cookie_type_id,
            from_override=frm,
            to_override=to,
        )
        sql = f"""
            SELECT
              COUNT_BIG(*) AS Total,
              SUM(CASE WHEN c.SubjectClassId = 1 THEN 1 ELSE 0 END) AS Complaints,
              SUM(CASE WHEN c.SubjectClassId = 1 AND c.SubjectId = {VOICE_NOISE_SUBJECT_ID} THEN 1 ELSE 0 END) AS VoiceComplaints,
              SUM(CASE WHEN c.SubjectClassId = 1 AND ISNULL(c.SubjectId, 0) <> {VOICE_NOISE_SUBJECT_ID} THEN 1 ELSE 0 END) AS ComplaintExVoice,
              SUM(CASE WHEN c.SubjectClassId = 1 AND replied.CookieId IS NOT NULL THEN 1 ELSE 0 END) AS ComplaintWithReply,
              SUM(CASE WHEN c.SubjectClassId = 1 AND ISNULL(c.SubjectId, 0) <> {VOICE_NOISE_SUBJECT_ID}
                        AND replied.CookieId IS NOT NULL THEN 1 ELSE 0 END) AS ComplaintExVoiceWithReply
            FROM dbo.Cookie c
            LEFT JOIN (
              SELECT DISTINCT f.CookieId
              FROM dbo.CookieFlow f
              WHERE f.CookieFlowReplyCitizen IS NOT NULL
                AND LEN(LTRIM(RTRIM(f.CookieFlowReplyCitizen))) > 0
            ) replied ON replied.CookieId = c.CookieId
            {where}
            """
        row = self._conn().query_one(sql, params) or {}
        total = int(row.get("Total") or 0)
        complaints = int(row.get("Complaints") or 0)
        voice = int(row.get("VoiceComplaints") or 0)
        ex_voice = int(row.get("ComplaintExVoice") or 0)
        c_reply = int(row.get("ComplaintWithReply") or 0)
        ex_reply = int(row.get("ComplaintExVoiceWithReply") or 0)
        return {
            "total": total,
            "complaints": complaints,
            "voice_complaints": voice,
            "complaint_ex_voice": ex_voice,
            "complaint_with_reply": c_reply,
            "complaint_ex_voice_with_reply": ex_reply,
            "complaint_share": _pct(complaints, total),
            "d1_complaint": _pct(c_reply, complaints),
            "d1_complaint_ex_voice": _pct(ex_reply, ex_voice),
            "voice_noise_share": _pct(voice, complaints),
        }

    def contribution(
        self,
        filt: PeriodFilter,
        dimension: str,
        *,
        subject_class_id: int | None = 1,
        top_n: int = 10,
    ) -> list[dict[str, Any]]:
        """Contribution of a dimension to complaint volume (default) in the period."""
        if not self._live:
            return self._mock_contribution(dimension)

        work = PeriodFilter(
            period=filt.period,
            from_date=filt.from_date,
            to_date=filt.to_date,
            subject_class_id=subject_class_id if subject_class_id is not None else filt.subject_class_id,
            channel_id=filt.channel_id,
            region_id=filt.region_id,
            subject_group_id=filt.subject_group_id,
            department_id=filt.department_id,
            subject_id=filt.subject_id,
        )
        where, params = build_cookie_where(work, self.settings.didban_default_cookie_type_id)

        if dimension == "region":
            sql = f"""
                SELECT TOP ({top_n})
                  r.RegionId AS id,
                  r.RegionName AS name,
                  COUNT_BIG(*) AS value
                FROM dbo.Cookie c
                INNER JOIN dbo.Inform i ON i.CookieId = c.CookieId
                INNER JOIN dbo.Region r ON r.RegionId = i.RegionId
                {where}
                GROUP BY r.RegionId, r.RegionName
                ORDER BY value DESC
                """
        elif dimension == "department":
            sql = f"""
                SELECT TOP ({top_n})
                  d.DepartmentId AS id,
                  d.DepartmentName AS name,
                  COUNT_BIG(*) AS value
                FROM dbo.Cookie c
                INNER JOIN dbo.Department d ON d.DepartmentId = c.DepartmentId
                {where}
                GROUP BY d.DepartmentId, d.DepartmentName
                ORDER BY value DESC
                """
        elif dimension == "subject":
            sql = f"""
                SELECT TOP ({top_n})
                  s.SubjectId AS id,
                  s.SubjectName AS name,
                  COUNT_BIG(*) AS value
                FROM dbo.Cookie c
                INNER JOIN dbo.Subject s ON s.SubjectId = c.SubjectId
                {where}
                GROUP BY s.SubjectId, s.SubjectName
                ORDER BY value DESC
                """
        else:
            raise DidbanError(f"Unsupported dimension: {dimension}")

        rows = self._conn().query_all(sql, params)
        total = sum(int(r["value"]) for r in rows) or 1
        out = []
        for r in rows:
            value = int(r["value"])
            out.append(
                {
                    "id": int(r["id"]) if r["id"] is not None else None,
                    "name": r["name"],
                    "value": value,
                    "share_percent": round(100.0 * value / total, 1),
                    "measureType": "volume_share",
                    "measureNote": "سهم حجمی شکایت — نرخ KPI نیست",
                }
            )
        return out

    def voice_noise_contribution(
        self,
        filt: PeriodFilter,
        dimension: str,
        *,
        target_rate_pct: float | None = 15.0,
        top_n: int = 12,
        min_denominator: int = 20,
    ) -> list[dict[str, Any]]:
        """
        Per-segment voice-noise rate and contribution to national N1 deviation.

        Returns rate + volume + deviationPullVsTargetPp (not raw complaint volume alone).
        """
        from app.services.kpi_math import contribution_to_rate_deviation

        if not self._live:
            return self._mock_voice_noise_contribution(dimension, target_rate_pct=target_rate_pct)

        work = PeriodFilter(
            period=filt.period,
            from_date=filt.from_date,
            to_date=filt.to_date,
            subject_class_id=1,
            channel_id=filt.channel_id,
            region_id=filt.region_id,
            subject_group_id=filt.subject_group_id,
            department_id=filt.department_id,
            subject_id=filt.subject_id,
        )
        where, params = build_cookie_where(work, self.settings.didban_default_cookie_type_id)
        voice = VOICE_NOISE_SUBJECT_ID

        if dimension == "region":
            sql = f"""
                SELECT
                  r.RegionId AS id,
                  r.RegionName AS name,
                  SUM(CASE WHEN c.SubjectClassId = 1 THEN 1 ELSE 0 END) AS den,
                  SUM(CASE WHEN c.SubjectClassId = 1 AND c.SubjectId = {voice} THEN 1 ELSE 0 END) AS num
                FROM dbo.Cookie c
                INNER JOIN dbo.Inform i ON i.CookieId = c.CookieId
                INNER JOIN dbo.Region r ON r.RegionId = i.RegionId
                {where}
                GROUP BY r.RegionId, r.RegionName
                HAVING SUM(CASE WHEN c.SubjectClassId = 1 THEN 1 ELSE 0 END) >= {int(min_denominator)}
                """
        elif dimension == "department":
            sql = f"""
                SELECT
                  d.DepartmentId AS id,
                  d.DepartmentName AS name,
                  SUM(CASE WHEN c.SubjectClassId = 1 THEN 1 ELSE 0 END) AS den,
                  SUM(CASE WHEN c.SubjectClassId = 1 AND c.SubjectId = {voice} THEN 1 ELSE 0 END) AS num
                FROM dbo.Cookie c
                INNER JOIN dbo.Department d ON d.DepartmentId = c.DepartmentId
                {where}
                GROUP BY d.DepartmentId, d.DepartmentName
                HAVING SUM(CASE WHEN c.SubjectClassId = 1 THEN 1 ELSE 0 END) >= {int(min_denominator)}
                """
        else:
            raise DidbanError(f"voice_noise_contribution unsupported dimension: {dimension}")

        rows = self._conn().query_all(sql, params)
        national_num = sum(int(r["num"] or 0) for r in rows)
        national_den = sum(int(r["den"] or 0) for r in rows)
        out: list[dict[str, Any]] = []
        for r in rows:
            num = int(r["num"] or 0)
            den = int(r["den"] or 0)
            parts = contribution_to_rate_deviation(
                unit_num=num,
                unit_den=den,
                national_num=national_num,
                national_den=national_den or 1,
                target_rate_pct=target_rate_pct,
            )
            out.append(
                {
                    "id": int(r["id"]) if r["id"] is not None else None,
                    "name": r["name"],
                    "value": parts["unitRatePct"] if parts["unitRatePct"] is not None else 0,
                    "numerator": num,
                    "denominator": den,
                    "rate_percent": parts["unitRatePct"],
                    "volume_share_percent": parts["volumeSharePct"],
                    "share_percent": parts["volumeSharePct"],
                    "absoluteContributionToNationalRatePct": parts["absoluteContributionToNationalRatePct"],
                    "deviationPullVsTargetPp": parts["deviationPullVsTargetPp"],
                    "measureType": "kpi_rate",
                    "measureNote": "نرخ سهم پیام صوتی غیرقابل پیگیری در این واحد",
                    "evidenceQuality": "ok" if den >= min_denominator else "low_sample",
                    "investigationPriority": round(
                        abs(float(parts["deviationPullVsTargetPp"] or 0))
                        + 0.01 * float(parts["volumeSharePct"] or 0),
                        3,
                    ),
                }
            )
        out.sort(key=lambda x: float(x.get("investigationPriority") or 0), reverse=True)
        return out[:top_n]

    def _mock_voice_noise_contribution(
        self,
        dimension: str,
        *,
        target_rate_pct: float | None = 15.0,
    ) -> list[dict[str, Any]]:
        from app.services.kpi_math import contribution_to_rate_deviation

        if dimension == "region":
            raw = [
                (1, "تهران", 420, 1400),
                (2, "خراسان رضوی", 90, 500),
                (3, "اصفهان", 55, 380),
                (4, "فارس", 40, 300),
                (5, "قم", 18, 120),
            ]
        else:
            raw = [
                (11, "مسئول مدیریت عملکرد استان تهران", 200, 700),
                (12, "مسئول مدیریت عملکرد استان قم", 35, 150),
                (13, "ستاد توانبخشی", 80, 400),
            ]
        national_num = sum(n for _, _, n, _ in raw)
        national_den = sum(d for _, _, _, d in raw)
        out = []
        for rid, name, num, den in raw:
            parts = contribution_to_rate_deviation(
                unit_num=num,
                unit_den=den,
                national_num=national_num,
                national_den=national_den,
                target_rate_pct=target_rate_pct,
            )
            out.append(
                {
                    "id": rid,
                    "name": name,
                    "value": parts["unitRatePct"] or 0,
                    "numerator": num,
                    "denominator": den,
                    "rate_percent": parts["unitRatePct"],
                    "volume_share_percent": parts["volumeSharePct"],
                    "share_percent": parts["volumeSharePct"],
                    "absoluteContributionToNationalRatePct": parts["absoluteContributionToNationalRatePct"],
                    "deviationPullVsTargetPp": parts["deviationPullVsTargetPp"],
                    "measureType": "kpi_rate",
                    "measureNote": "نرخ سهم پیام صوتی غیرقابل پیگیری در این واحد (mock)",
                    "evidenceQuality": "ok",
                    "investigationPriority": round(abs(float(parts["deviationPullVsTargetPp"] or 0)), 3),
                }
            )
        out.sort(key=lambda x: float(x.get("investigationPriority") or 0), reverse=True)
        return out

    def monthly_trend(self, filt: PeriodFilter) -> list[dict[str, Any]]:
        if not self._live:
            return [
                {"label": "2026/08", "requests": 2100, "complaints": 520},
                {"label": "2026/09", "requests": 1980, "complaints": 610},
                {"label": "2026/10", "requests": 2050, "complaints": 640},
                {"label": "2026/11", "requests": 1870, "complaints": 700},
            ]

        where, params = build_cookie_where(filt, self.settings.didban_default_cookie_type_id)
        sql = f"""
            SELECT
              CONCAT(
                CAST(YEAR(c.CookieTime) AS nvarchar(4)),
                N'/',
                RIGHT(CONCAT(N'0', CAST(MONTH(c.CookieTime) AS nvarchar(2))), 2)
              ) AS label,
              COUNT_BIG(*) AS requests,
              SUM(CASE WHEN c.SubjectClassId = 1 THEN 1 ELSE 0 END) AS complaints
            FROM dbo.Cookie c
            {where}
            GROUP BY YEAR(c.CookieTime), MONTH(c.CookieTime)
            ORDER BY YEAR(c.CookieTime), MONTH(c.CookieTime)
            """
        rows = self._conn().query_all(sql, params)
        return [
            {
                "label": r["label"],
                "requests": int(r["requests"] or 0),
                "complaints": int(r["complaints"] or 0),
            }
            for r in rows
        ]

    def _history_filter(self, filt: PeriodFilter, months: int = 12) -> PeriodFilter:
        """Widen to last N calendar months for change-point series (national HQ)."""
        today = date.today()
        start_month = today.month - (months - 1)
        start_year = today.year
        while start_month <= 0:
            start_month += 12
            start_year -= 1
        return PeriodFilter(
            period=filt.period,
            from_date=date(start_year, start_month, 1),
            to_date=today,
            subject_class_id=filt.subject_class_id,
            channel_id=filt.channel_id,
            region_id=filt.region_id,
            subject_group_id=filt.subject_group_id,
            department_id=filt.department_id,
        )

    def d1x_monthly_series(self, filt: PeriodFilter, *, months: int = 12) -> list[dict[str, Any]]:
        """Monthly D1x = reply rate on complaints excluding SubjectId 357."""
        hist = self._history_filter(filt, months=months)
        if not self._live:
            # Synthetic decline then partial recovery for demo change-point
            seed = [
                ("2025/12", 28.0),
                ("2026/01", 27.5),
                ("2026/02", 27.0),
                ("2026/03", 26.5),
                ("2026/04", 18.0),
                ("2026/05", 17.5),
                ("2026/06", 17.0),
                ("2026/07", 16.5),
                ("2026/08", 17.0),
                ("2026/09", 18.5),
                ("2026/10", 19.0),
                ("2026/11", 19.5),
            ]
            return [
                {
                    "label": label,
                    "eligible": 500,
                    "with_reply": int(500 * rate / 100),
                    "value": rate,
                }
                for label, rate in seed
            ]

        where, params = build_cookie_where(hist, self.settings.didban_default_cookie_type_id)
        sql = f"""
            SELECT
              CONCAT(
                CAST(YEAR(c.CookieTime) AS nvarchar(4)),
                N'/',
                RIGHT(CONCAT(N'0', CAST(MONTH(c.CookieTime) AS nvarchar(2))), 2)
              ) AS label,
              SUM(CASE WHEN c.SubjectClassId = 1 AND ISNULL(c.SubjectId, 0) <> {VOICE_NOISE_SUBJECT_ID}
                       THEN 1 ELSE 0 END) AS eligible,
              SUM(CASE WHEN c.SubjectClassId = 1 AND ISNULL(c.SubjectId, 0) <> {VOICE_NOISE_SUBJECT_ID}
                        AND replied.CookieId IS NOT NULL THEN 1 ELSE 0 END) AS with_reply
            FROM dbo.Cookie c
            LEFT JOIN (
              SELECT DISTINCT f.CookieId
              FROM dbo.CookieFlow f
              WHERE f.CookieFlowReplyCitizen IS NOT NULL
                AND LEN(LTRIM(RTRIM(f.CookieFlowReplyCitizen))) > 0
            ) replied ON replied.CookieId = c.CookieId
            {where}
            GROUP BY YEAR(c.CookieTime), MONTH(c.CookieTime)
            ORDER BY YEAR(c.CookieTime), MONTH(c.CookieTime)
            """
        rows = self._conn().query_all(sql, params)
        out: list[dict[str, Any]] = []
        for r in rows:
            eligible = int(r.get("eligible") or 0)
            with_reply = int(r.get("with_reply") or 0)
            out.append(
                {
                    "label": r["label"],
                    "eligible": eligible,
                    "with_reply": with_reply,
                    "value": _pct(with_reply, eligible),
                }
            )
        return out

    def d1x_subject_drill(self, filt: PeriodFilter, *, top_n: int = 12) -> list[dict[str, Any]]:
        """
        Per-subject D1x drill: complaints excluding voice noise, with reply rate.
        Also returns voice-noise row separately for contrast (id=357).
        """
        if not self._live:
            rows = [
                {"id": 10, "name": "حق پرستاری و مددکاری", "eligible": 420, "with_reply": 140, "value": 33.3},
                {"id": 20, "name": "افزایش مبلغ مستمری توانبخشی", "eligible": 310, "with_reply": 62, "value": 20.0},
                {"id": 30, "name": "کمک موردی توانبخشی", "eligible": 250, "with_reply": 40, "value": 16.0},
                {"id": 40, "name": "برقراری مستمری توانبخشی", "eligible": 200, "with_reply": 28, "value": 14.0},
                {
                    "id": VOICE_NOISE_SUBJECT_ID,
                    "name": "پیامهای صوتی غیر قابل پیگیری",
                    "eligible": 180,
                    "with_reply": 5,
                    "value": 2.8,
                    "isVoiceNoise": True,
                },
            ]
            return rows

        where, params = build_cookie_where(filt, self.settings.didban_default_cookie_type_id)
        # Force complaint class in SQL even if filter already has it
        sql = f"""
            SELECT TOP ({top_n})
              s.SubjectId AS id,
              s.SubjectName AS name,
              COUNT_BIG(*) AS eligible,
              SUM(CASE WHEN replied.CookieId IS NOT NULL THEN 1 ELSE 0 END) AS with_reply
            FROM dbo.Cookie c
            INNER JOIN dbo.Subject s ON s.SubjectId = c.SubjectId
            LEFT JOIN (
              SELECT DISTINCT f.CookieId
              FROM dbo.CookieFlow f
              WHERE f.CookieFlowReplyCitizen IS NOT NULL
                AND LEN(LTRIM(RTRIM(f.CookieFlowReplyCitizen))) > 0
            ) replied ON replied.CookieId = c.CookieId
            {where}
              AND c.SubjectClassId = 1
              AND ISNULL(c.SubjectId, 0) <> {VOICE_NOISE_SUBJECT_ID}
            GROUP BY s.SubjectId, s.SubjectName
            ORDER BY eligible DESC
            """
        rows = self._conn().query_all(sql, params)
        out: list[dict[str, Any]] = []
        for r in rows:
            eligible = int(r.get("eligible") or 0)
            with_reply = int(r.get("with_reply") or 0)
            out.append(
                {
                    "id": int(r["id"]) if r["id"] is not None else None,
                    "name": r["name"],
                    "eligible": eligible,
                    "with_reply": with_reply,
                    "value": _pct(with_reply, eligible),
                    "isVoiceNoise": False,
                }
            )

        voice_sql = f"""
            SELECT
              COUNT_BIG(*) AS eligible,
              SUM(CASE WHEN replied.CookieId IS NOT NULL THEN 1 ELSE 0 END) AS with_reply
            FROM dbo.Cookie c
            LEFT JOIN (
              SELECT DISTINCT f.CookieId
              FROM dbo.CookieFlow f
              WHERE f.CookieFlowReplyCitizen IS NOT NULL
                AND LEN(LTRIM(RTRIM(f.CookieFlowReplyCitizen))) > 0
            ) replied ON replied.CookieId = c.CookieId
            {where}
              AND c.SubjectClassId = 1
              AND c.SubjectId = {VOICE_NOISE_SUBJECT_ID}
            """
        voice = self._conn().query_one(voice_sql, params) or {}
        v_eligible = int(voice.get("eligible") or 0)
        v_reply = int(voice.get("with_reply") or 0)
        if v_eligible > 0:
            out.append(
                {
                    "id": VOICE_NOISE_SUBJECT_ID,
                    "name": "پیامهای صوتی غیر قابل پیگیری",
                    "eligible": v_eligible,
                    "with_reply": v_reply,
                    "value": _pct(v_reply, v_eligible),
                    "isVoiceNoise": True,
                }
            )
        return out

    def dimension_catalog(self, dimension: str, *, limit: int = 500) -> dict[str, Any]:
        """Organizational dimension catalog from Didban (Phase 1 semantic foundation)."""
        dim = (dimension or "").strip().lower()
        if dim not in {"region", "department", "subject", "status"}:
            raise ValueError(f"Unknown dimension: {dimension}")

        if not self._live:
            mocks = {
                "region": [{"id": 7, "name": "تهران"}, {"id": 9, "name": "خراسان رضوی"}, {"id": 4, "name": "اصفهان"}],
                "department": [{"id": 1, "name": "ثبت خودکار"}, {"id": 2, "name": "رئيس شهرستان تهران"}],
                "subject": [{"id": 357, "name": "پیام صوتی"}, {"id": 10, "name": "سایر"}],
                "status": [{"id": 2, "name": "ثبت شد"}, {"id": 31, "name": "ارجاع"}],
            }
            items = mocks[dim][:limit]
            return {"dimension": dim, "source": "mock", "count": len(items), "items": items}

        top = max(1, min(int(limit), 2000))
        if dim == "region":
            sql = f"""
                SELECT TOP ({top}) r.RegionId AS id, r.RegionName AS name
                FROM dbo.Region r
                WHERE r.RegionName IS NOT NULL AND LTRIM(RTRIM(r.RegionName)) <> ''
                ORDER BY r.RegionName
                """
        elif dim == "department":
            sql = f"""
                SELECT TOP ({top}) d.DepartmentId AS id, d.DepartmentName AS name
                FROM dbo.Department d
                WHERE d.DepartmentName IS NOT NULL AND LTRIM(RTRIM(d.DepartmentName)) <> ''
                ORDER BY d.DepartmentName
                """
        elif dim == "subject":
            sql = f"""
                SELECT TOP ({top}) s.SubjectId AS id, s.SubjectName AS name
                FROM dbo.Subject s
                WHERE s.SubjectName IS NOT NULL AND LTRIM(RTRIM(s.SubjectName)) <> ''
                ORDER BY s.SubjectName
                """
        else:
            sql = f"""
                SELECT TOP ({top}) cs.CookieStatusId AS id, cs.CookieStatusName AS name
                FROM dbo.CookieStatus cs
                WHERE cs.CookieStatusName IS NOT NULL AND LTRIM(RTRIM(cs.CookieStatusName)) <> ''
                ORDER BY cs.CookieStatusName
                """

        rows = self._conn().query_all(sql)

        items = [
            {
                "id": int(r["id"]) if r.get("id") is not None else None,
                "name": r.get("name"),
            }
            for r in rows
        ]
        return {"dimension": dim, "source": "didban", "count": len(items), "items": items}

    def _mock_volume(self, filt: PeriodFilter, frm: date | None, to: date | None) -> dict[str, Any]:
        # Stable demo numbers; slightly lower when prior window requested
        is_prior = frm is not None and to is not None and (filt.from_date is None or frm < (filt.resolve_range()[0] or frm))
        base = 0.88 if is_prior else 1.0
        total = int(2400 * base)
        complaints = int(720 * base)
        voice = int(180 * base)
        ex_voice = complaints - voice
        c_reply = int(complaints * 0.18)
        ex_reply = int(ex_voice * 0.24)
        return {
            "total": total,
            "complaints": complaints,
            "voice_complaints": voice,
            "complaint_ex_voice": ex_voice,
            "complaint_with_reply": c_reply,
            "complaint_ex_voice_with_reply": ex_reply,
            "complaint_share": _pct(complaints, total),
            "d1_complaint": _pct(c_reply, complaints),
            "d1_complaint_ex_voice": _pct(ex_reply, ex_voice),
            "voice_noise_share": _pct(voice, complaints),
        }

    def _mock_contribution(self, dimension: str) -> list[dict[str, Any]]:
        if dimension == "region":
            raw = [("تهران", 210), ("خراسان رضوی", 95), ("اصفهان", 80), ("فارس", 70), ("خوزستان", 55)]
        elif dimension == "department":
            raw = [("ثبت خودکار", 140), ("توانبخشی ستاد", 90), ("اورژانس اجتماعی", 75), ("معلولین شدید", 60)]
        else:
            raw = [
                ("پیامهای صوتی غیر قابل پیگیری", 180),
                ("حق پرستاری و مددکاری", 95),
                ("افزایش مبلغ مستمری توانبخشی", 70),
            ]
        total = sum(v for _, v in raw) or 1
        return [
            {
                "id": i + 1,
                "name": name,
                "value": value,
                "share_percent": round(100.0 * value / total, 1),
            }
            for i, (name, value) in enumerate(raw)
        ]


    def process_flow_delays(self, filt: PeriodFilter, *, top_n: int = 12) -> dict[str, Any]:
        """
        Process Analyst v1 — CookieFlow delay aggregates (proxy).
        CookieFlowDelayTime semantics are unconfirmed; treat as association only.
        """
        if not self._live:
            from app.services.fa_format import delay_raw_to_days

            def mock_row(id_: int, name: str, steps: int, avg: float, share: float) -> dict[str, Any]:
                return {
                    "id": id_,
                    "name": name,
                    "steps": steps,
                    "avgDelay": avg,
                    "avgDelayDays": delay_raw_to_days(avg),
                    "delayedShare": share,
                }

            return {
                "enabled": True,
                "mode": "mock",
                "caveat": "میانگین تأخیر گردش کار بر اساس دادهٔ نمونه است و معیار قطعی سطح خدمت محسوب نمی‌شود",
                "byStatus": [
                    mock_row(31, "ارجاع شد", 1200, 42.5, 78.0),
                    mock_row(37, "رسیدگی توسط پردازش", 8000, 18.2, 55.0),
                    mock_row(40, "توزیع مجدد زمانبر", 400, 61.0, 88.0),
                ],
                "byDepartment": [
                    mock_row(1, "ثبت خودکار", 900, 35.0, 70.0),
                    mock_row(2, "توانبخشی ستاد", 600, 22.0, 48.0),
                ],
                "byPerson": [
                    mock_row(31, "کاربر نمونه الف", 400, 48.0, 80.0),
                    mock_row(34, "کاربر نمونه ب", 350, 31.0, 62.0),
                ],
                "referralShareOfDelayed": 28.5,
            }

        work = PeriodFilter(
            period=filt.period,
            from_date=filt.from_date,
            to_date=filt.to_date,
            subject_class_id=1,
            channel_id=filt.channel_id,
            region_id=filt.region_id,
            subject_group_id=filt.subject_group_id,
            department_id=filt.department_id,
        )
        where, params = build_cookie_where(work, self.settings.didban_default_cookie_type_id)

        by_status_sql = f"""
            SELECT TOP ({top_n})
              cs.CookieStatusId AS id,
              cs.CookieStatusName AS name,
              COUNT_BIG(*) AS steps,
              AVG(CAST(ISNULL(f.CookieFlowDelayTime, 0) AS float)) AS avgDelay,
              AVG(CASE WHEN ISNULL(f.CookieFlowDelayTime, 0) > 0 THEN 1.0 ELSE 0.0 END) * 100.0 AS delayedShare
            FROM dbo.CookieFlow f
            INNER JOIN dbo.Cookie c ON c.CookieId = f.CookieId
            INNER JOIN dbo.CookieStatus cs ON cs.CookieStatusId = f.CookieStatusId
            {where}
            GROUP BY cs.CookieStatusId, cs.CookieStatusName
            ORDER BY avgDelay DESC
            """
        by_dept_sql = f"""
            SELECT TOP ({top_n})
              d.DepartmentId AS id,
              d.DepartmentName AS name,
              COUNT_BIG(*) AS steps,
              AVG(CAST(ISNULL(f.CookieFlowDelayTime, 0) AS float)) AS avgDelay,
              AVG(CASE WHEN ISNULL(f.CookieFlowDelayTime, 0) > 0 THEN 1.0 ELSE 0.0 END) * 100.0 AS delayedShare
            FROM dbo.CookieFlow f
            INNER JOIN dbo.Cookie c ON c.CookieId = f.CookieId
            INNER JOIN dbo.Department d ON d.DepartmentId = ISNULL(f.DepartmentId, c.DepartmentId)
            {where}
            GROUP BY d.DepartmentId, d.DepartmentName
            ORDER BY avgDelay DESC
            """
        # Person = handling user on the flow step (UserId / CookieFlowUserId) — display name only, no contact PII
        by_person_sql = f"""
            SELECT TOP ({top_n})
              uid.UserKey AS id,
              CASE
                WHEN LTRIM(RTRIM(ISNULL(ui.UserFirstName, '') + ' ' + ISNULL(ui.UserLastName, ''))) <> ''
                  THEN LTRIM(RTRIM(ISNULL(ui.UserFirstName, '') + ' ' + ISNULL(ui.UserLastName, '')))
                WHEN ui.UserName IS NOT NULL AND LTRIM(RTRIM(ui.UserName)) <> '' THEN ui.UserName
                ELSE CONCAT(N'کاربر #', uid.UserKey)
              END AS name,
              COUNT_BIG(*) AS steps,
              AVG(CAST(ISNULL(f.CookieFlowDelayTime, 0) AS float)) AS avgDelay,
              AVG(CASE WHEN ISNULL(f.CookieFlowDelayTime, 0) > 0 THEN 1.0 ELSE 0.0 END) * 100.0 AS delayedShare
            FROM dbo.CookieFlow f
            INNER JOIN dbo.Cookie c ON c.CookieId = f.CookieId
            CROSS APPLY (
              SELECT CAST(COALESCE(f.UserId, f.CookieFlowUserId) AS int) AS UserKey
            ) uid
            LEFT JOIN dbo.UserInfo ui ON ui.UserId = uid.UserKey
            {where}
              AND uid.UserKey IS NOT NULL
            GROUP BY
              uid.UserKey,
              ui.UserFirstName,
              ui.UserLastName,
              ui.UserName
            HAVING COUNT_BIG(*) >= 5
            ORDER BY avgDelay DESC
            """
        referral_sql = f"""
            SELECT
              SUM(CASE WHEN f.CookieStatusId = 31 THEN 1 ELSE 0 END) AS referralSteps,
              SUM(CASE WHEN ISNULL(f.CookieFlowDelayTime, 0) > 0 THEN 1 ELSE 0 END) AS delayedSteps,
              COUNT_BIG(*) AS allSteps
            FROM dbo.CookieFlow f
            INNER JOIN dbo.Cookie c ON c.CookieId = f.CookieId
            {where}
            """
        by_status = self._conn().query_all(by_status_sql, params)
        by_dept = self._conn().query_all(by_dept_sql, params)
        by_person = self._conn().query_all(by_person_sql, params)
        ref = self._conn().query_one(referral_sql, params) or {}
        delayed = float(ref.get("delayedSteps") or 0)
        referral = float(ref.get("referralSteps") or 0)

        def map_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
            from app.services.fa_format import delay_raw_to_days

            out = []
            for r in rows:
                raw = round(float(r.get("avgDelay") or 0), 2)
                out.append(
                    {
                        "id": int(r["id"]) if r.get("id") is not None else None,
                        "name": r.get("name"),
                        "steps": int(r.get("steps") or 0),
                        "avgDelay": raw,
                        "avgDelayDays": delay_raw_to_days(raw),
                        "delayedShare": round(float(r.get("delayedShare") or 0), 1),
                    }
                )
            return out

        return {
            "enabled": True,
            "mode": "didban",
            "caveat": "میانگین تأخیر گردش کار بر اساس دادهٔ دیده‌بان است و معیار قطعی سطح خدمت محسوب نمی‌شود",
            "byStatus": map_rows(by_status),
            "byDepartment": map_rows(by_dept),
            "byPerson": map_rows(by_person),
            "referralSteps": int(referral),
            "delayedSteps": int(delayed),
            "allSteps": int(ref.get("allSteps") or 0),
            "referralShareOfDelayed": round(100.0 * referral / delayed, 1) if delayed else None,
        }

    def voice_vs_nonvoice_process_association(
        self,
        filt: PeriodFilter,
        *,
        top_n: int = 8,
    ) -> dict[str, Any]:
        """
        Case-level association probe: compare CookieFlow delay stats for
        SubjectId=357 complaints vs other complaints.

        This is ASSOCIATION only — not causal identification.
        """
        from app.services.fa_format import delay_raw_to_days

        if not self._live:
            return {
                "enabled": True,
                "mode": "mock",
                "evidenceStatus": "ASSOCIATION",
                "causallyValidated": False,
                "caveat": "مقایسه تأخیر صوت/غیرصوت نمونه است؛ علت تأیید نشده",
                "voice": {
                    "cases": 180,
                    "flowSteps": 540,
                    "avgDelay": 28.0,
                    "avgDelayDays": delay_raw_to_days(28.0),
                },
                "nonVoice": {
                    "cases": 540,
                    "flowSteps": 2100,
                    "avgDelay": 26.5,
                    "avgDelayDays": delay_raw_to_days(26.5),
                },
                "delayDifferenceDays": round(delay_raw_to_days(28.0) - delay_raw_to_days(26.5), 2),
                "topStatusesVoice": [
                    {
                        "name": "عدم رضایت پیامکی",
                        "steps": 90,
                        "avgDelayDays": delay_raw_to_days(40),
                    },
                ],
                "interpretation": (
                    "اختلاف تأخیر جزئی است؛ بدون کنترل مخدوش‌گرها نمی‌توان تأخیر را علت N1 دانست."
                ),
            }

        work = PeriodFilter(
            period=filt.period,
            from_date=filt.from_date,
            to_date=filt.to_date,
            subject_class_id=1,
            channel_id=filt.channel_id,
            region_id=filt.region_id,
            subject_group_id=filt.subject_group_id,
            department_id=filt.department_id,
            subject_id=filt.subject_id,
        )
        where, params = build_cookie_where(work, self.settings.didban_default_cookie_type_id)
        voice = VOICE_NOISE_SUBJECT_ID

        summary_sql = f"""
            SELECT
              CASE WHEN c.SubjectId = {voice} THEN 1 ELSE 0 END AS isVoice,
              COUNT(DISTINCT c.CookieId) AS cases,
              COUNT_BIG(*) AS flowSteps,
              AVG(CAST(ISNULL(f.CookieFlowDelayTime, 0) AS float)) AS avgDelay
            FROM dbo.CookieFlow f
            INNER JOIN dbo.Cookie c ON c.CookieId = f.CookieId
            {where}
            GROUP BY CASE WHEN c.SubjectId = {voice} THEN 1 ELSE 0 END
            """
        status_sql = f"""
            SELECT TOP ({top_n})
              cs.CookieStatusName AS name,
              COUNT_BIG(*) AS steps,
              AVG(CAST(ISNULL(f.CookieFlowDelayTime, 0) AS float)) AS avgDelay
            FROM dbo.CookieFlow f
            INNER JOIN dbo.Cookie c ON c.CookieId = f.CookieId
            INNER JOIN dbo.CookieStatus cs ON cs.CookieStatusId = f.CookieStatusId
            {where}
              AND c.SubjectId = {voice}
            GROUP BY cs.CookieStatusName
            ORDER BY avgDelay DESC
            """
        rows = self._conn().query_all(summary_sql, params)
        voice_row = next((r for r in rows if int(r.get("isVoice") or 0) == 1), None)
        non_row = next((r for r in rows if int(r.get("isVoice") or 0) == 0), None)
        status_rows = self._conn().query_all(status_sql, params)

        def pack(r: dict[str, Any] | None) -> dict[str, Any]:
            if not r:
                return {"cases": 0, "flowSteps": 0, "avgDelay": None, "avgDelayDays": None}
            raw = float(r.get("avgDelay") or 0)
            return {
                "cases": int(r.get("cases") or 0),
                "flowSteps": int(r.get("flowSteps") or 0),
                "avgDelay": round(raw, 2),
                "avgDelayDays": delay_raw_to_days(raw),
            }

        v = pack(voice_row)
        n = pack(non_row)
        diff = None
        if v.get("avgDelayDays") is not None and n.get("avgDelayDays") is not None:
            diff = round(float(v["avgDelayDays"]) - float(n["avgDelayDays"]), 2)

        material = diff is not None and abs(diff) >= 0.5 and (v.get("cases") or 0) >= 30
        return {
            "enabled": True,
            "mode": "didban",
            "evidenceStatus": "ASSOCIATION" if material else "INSUFFICIENT_EVIDENCE",
            "causallyValidated": False,
            "caveat": (
                "مقایسه میانگین تأخیر صوت در برابر غیرصوت بدون کنترل مخدوش‌گر "
                "(استان، موضوع، دوره) — فقط association"
            ),
            "voice": v,
            "nonVoice": n,
            "delayDifferenceDays": diff,
            "topStatusesVoice": [
                {
                    "name": r.get("name"),
                    "steps": int(r.get("steps") or 0),
                    "avgDelayDays": delay_raw_to_days(float(r.get("avgDelay") or 0)),
                }
                for r in status_rows
            ],
            "interpretation": (
                "اختلاف تأخیر قابل‌توجه و نمونه کافی است؛ فرضیه پیوند فرآیند-N1 قابل پیگیری است "
                "ولی علّیت تأیید نشده."
                if material
                else "شواهد کافی برای پیوند عملیاتی تأخیر گردش‌کار با N1 نیست "
                "(نمونه کم یا اختلاف ناچیز)."
            ),
        }


# metricKey → (numerator_key, denominator_key) for rate KPIs
_RATE_PARTS: dict[str, tuple[str, str]] = {
    "complaint_share": ("complaints", "total"),
    "d1_complaint": ("complaint_with_reply", "complaints"),
    "d1_complaint_ex_voice": ("complaint_ex_voice_with_reply", "complaint_ex_voice"),
    "voice_noise_share": ("voice_complaints", "complaints"),
}


def kpi_values_from_volume(vol: dict[str, Any], prior: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Build KPI cards from volume aggregates using the semantic registry (single source of truth)."""
    from app.semantic.kpi_registry import list_kpi_defs
    from app.services.kpi_math import build_kpi_observation

    prior = prior or {}
    cards: list[dict[str, Any]] = []
    for defn in list_kpi_defs():
        value_key = defn["metricKey"]
        value = vol.get(value_key)
        pval = prior.get(value_key)
        curr_f = float(value) if value is not None else None
        prior_f = float(pval) if pval is not None else None
        # Backward-compatible field: relative % change (NOT percentage points).
        delta_rel = relative_percent_change(curr_f, prior_f)
        delta_pp = absolute_change(curr_f, prior_f)
        num_key, den_key = _RATE_PARTS.get(value_key, (None, None))
        numerator = vol.get(num_key) if num_key else (value if defn.get("unit") == "count" else None)
        denominator = vol.get(den_key) if den_key else None
        observation = build_kpi_observation(
            kpi_id=defn["id"],
            label=defn["label"],
            unit=defn.get("unit") or "count",
            value=curr_f,
            prior_value=prior_f,
            target_value=float(defn["defaultTarget"]) if defn.get("defaultTarget") is not None else None,
            higher_is_better=defn.get("higherIsBetter"),
            numerator=numerator,
            denominator=denominator,
            formula=defn.get("formula"),
            period_label=None,
            source="didban",
        )
        cards.append(
            {
                "id": defn["id"],
                "code": defn.get("code") or defn["id"],
                "label": defn["label"],
                "value": value,
                "unit": defn.get("unit") or "count",
                "deltaPercent": delta_rel,
                "deltaRelativePercent": delta_rel,
                "deltaPercentagePoints": delta_pp,
                "deltaKind": "relative_percent",
                "tone": defn.get("tone") or "neutral",
                "feasibility": defn.get("feasibility") or "feasible",
                "formula": defn.get("formula"),
                "higherIsBetter": defn.get("higherIsBetter"),
                "priorValue": pval,
                "numerator": numerator,
                "denominator": denominator,
                "observation": observation,
                "deepDive": defn.get("deepDive"),
            }
        )
    return cards
