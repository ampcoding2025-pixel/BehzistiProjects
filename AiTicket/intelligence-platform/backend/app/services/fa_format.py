from __future__ import annotations

_FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def to_fa_digits(value: object) -> str:
    return str(value).translate(_FA_DIGITS)


def fa_number(value: float | int | None, digits: int = 1) -> str:
    if value is None:
        return "—"
    n = float(value)
    if digits <= 0:
        text = f"{round(n):,}".replace(",", "٬")
    else:
        text = f"{n:,.{digits}f}".replace(",", "٬")
        if "." in text:
            text = text.rstrip("0").rstrip(".")
    return to_fa_digits(text)


def delay_raw_to_days(raw: float | int | None) -> float | None:
    """
    Normalize CookieFlowDelayTime to days for manager display.
    Large values (~1e5+) are treated as seconds; mid values as minutes; small as days.
    """
    if raw is None:
        return None
    v = float(raw)
    if v <= 0:
        return 0.0
    if v >= 1000:
        return round(v / 86400.0, 1)
    if v >= 100:
        return round(v / (60.0 * 24.0), 1)
    return round(v, 1)


def fa_delay_days(raw: float | int | None) -> str:
    days = delay_raw_to_days(raw)
    if days is None:
        return "—"
    return f"{fa_number(days, 1)} روز"


def fa_percent(value: float | int | None, digits: int = 1) -> str:
    if value is None:
        return "—"
    return f"{fa_number(float(value), digits)}٪"


def fa_count(value: float | int | None) -> str:
    return fa_number(value, 0)
