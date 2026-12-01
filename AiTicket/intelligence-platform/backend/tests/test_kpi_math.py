from app.services.kpi_math import (
    absolute_change,
    build_kpi_observation,
    contribution_to_rate_deviation,
    relative_gap_to_target,
    relative_percent_change,
    target_gap,
    trend_worsening,
)


def test_sample_voice_noise_deltas():
    # Current 25.7, prior implied by relative +6.6% ≈ 24.11
    curr = 25.7
    prior = round(curr / 1.066, 1)  # ~24.1
    rel = relative_percent_change(curr, prior)
    pp = absolute_change(curr, prior)
    assert rel is not None and abs(rel - 6.6) < 0.2
    assert pp is not None and abs(pp - (curr - prior)) < 0.05
    # If someone misread +6.6 as points, prior would be 19.1 — distinct
    assert absolute_change(curr, 19.1) == 6.6


def test_target_gap_and_relative_excess():
    assert target_gap(25.7, 15.0) == 10.7
    assert relative_gap_to_target(25.7, 15.0) == 71.3


def test_lower_is_better_worsening():
    assert trend_worsening(6.6, higher_is_better=False) is True
    assert trend_worsening(-3.0, higher_is_better=False) is False
    assert trend_worsening(5.0, higher_is_better=True) is False


def test_contribution_volume_vs_rate():
    # Tehran high volume but moderate rate vs Qom lower volume higher rate
    tehran = contribution_to_rate_deviation(
        unit_num=420, unit_den=1400, national_num=623, national_den=2700, target_rate_pct=15.0
    )
    qom = contribution_to_rate_deviation(
        unit_num=18, unit_den=120, national_num=623, national_den=2700, target_rate_pct=15.0
    )
    assert tehran["volumeSharePct"] > qom["volumeSharePct"]
    assert tehran["unitRatePct"] == 30.0
    assert qom["unitRatePct"] == 15.0
    # High volume with poor rate pulls more than small unit at target
    assert abs(tehran["deviationPullVsTargetPp"]) > abs(qom["deviationPullVsTargetPp"])


def test_observation_bundle():
    obs = build_kpi_observation(
        kpi_id="voice-noise-share",
        label="N1",
        unit="percent",
        value=25.7,
        prior_value=24.1,
        target_value=15.0,
        higher_is_better=False,
        numerator=1615,
        denominator=6283,
        formula="100 * voice / complaints",
        period_label="ماه گذشته",
    )
    assert obs["gapToTargetPp"] == 10.7
    assert obs["deltaPercentagePoints"] == 1.6
    assert obs["missesTarget"] is True
    assert obs["numerator"] == 1615
