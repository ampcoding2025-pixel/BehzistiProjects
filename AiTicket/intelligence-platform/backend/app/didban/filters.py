from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Literal

PeriodKey = Literal["1m", "30d", "90d", "ytd", "all"]

VOICE_NOISE_SUBJECT_ID = 357


@dataclass
class PeriodFilter:
    period: PeriodKey = "1m"
    from_date: date | None = None
    to_date: date | None = None
    subject_class_id: int | None = None
    channel_id: int | None = None
    region_id: int | None = None
    subject_group_id: int | None = None
    department_id: int | None = None
    subject_id: int | None = None

    def resolve_range(self) -> tuple[date | None, date | None, str]:
        """Return inclusive from/to and Persian-friendly Latin label."""
        if self.from_date and self.to_date:
            return self.from_date, self.to_date, f"{self.from_date.isoformat()} → {self.to_date.isoformat()}"

        today = date.today()
        if self.period == "all":
            return None, None, "کل دوره تاریخی"
        if self.period == "1m":
            first_this = today.replace(day=1)
            last_prev = first_this - timedelta(days=1)
            first_prev = last_prev.replace(day=1)
            return first_prev, last_prev, "ماه گذشته"
        if self.period == "ytd":
            return date(today.year, 1, 1), today, "از ابتدای سال میلادی تا امروز"
        days = 30 if self.period == "30d" else 90
        start = today - timedelta(days=days)
        return start, today, "۳۰ روز اخیر" if days == 30 else "۹۰ روز اخیر"

    def prior_range(self) -> tuple[date | None, date | None]:
        """Same-length window immediately before the current range (for delta)."""
        frm, to, _ = self.resolve_range()
        if frm is None or to is None:
            return None, None
        length = (to - frm).days + 1
        prior_to = frm - timedelta(days=1)
        prior_from = prior_to - timedelta(days=length - 1)
        return prior_from, prior_to


def build_cookie_where(
    filt: PeriodFilter,
    cookie_type_id: int,
    *,
    from_override: date | None = None,
    to_override: date | None = None,
    alias: str = "c",
) -> tuple[str, list[Any]]:
    """Mirror AiTicket.Api SqlFilterBuilder for Cookie (read-only)."""
    frm, to, _ = filt.resolve_range()
    if from_override is not None:
        frm = from_override
    if to_override is not None:
        to = to_override

    clauses = [f"{alias}.CookieTypeId = ?"]
    params: list[Any] = [cookie_type_id]

    if frm is not None:
        clauses.append(f"{alias}.CookieTime >= ?")
        params.append(datetime.combine(frm, datetime.min.time()))
    if to is not None:
        # exclusive upper bound like .NET (to + 1 day)
        clauses.append(f"{alias}.CookieTime < ?")
        params.append(datetime.combine(to + timedelta(days=1), datetime.min.time()))

    if filt.subject_class_id is not None:
        clauses.append(f"{alias}.SubjectClassId = ?")
        params.append(filt.subject_class_id)
    if filt.channel_id is not None:
        clauses.append(f"{alias}.CookieChannelId = ?")
        params.append(filt.channel_id)
    if filt.subject_group_id is not None:
        clauses.append(f"{alias}.SubjectGroupId = ?")
        params.append(filt.subject_group_id)
    if filt.department_id is not None:
        clauses.append(f"{alias}.DepartmentId = ?")
        params.append(filt.department_id)
    if filt.subject_id is not None:
        clauses.append(f"{alias}.SubjectId = ?")
        params.append(filt.subject_id)
    if filt.region_id is not None:
        clauses.append(
            f"""EXISTS (
              SELECT 1 FROM dbo.Inform ix
              WHERE ix.CookieId = {alias}.CookieId AND ix.RegionId = ?)"""
        )
        params.append(filt.region_id)

    return " WHERE " + " AND ".join(clauses), params
