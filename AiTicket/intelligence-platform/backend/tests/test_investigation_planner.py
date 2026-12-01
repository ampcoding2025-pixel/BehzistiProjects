from app.services.investigation_planner import build_investigation_plan, mark_task
from app.services.management_report import build_management_report_aj


def test_planner_includes_case_association_for_voice_noise():
    plan = build_investigation_plan(
        {
            "id": "voice-noise-share",
            "label": "N1",
            "unit": "percent",
            "value": 22.0,
            "priorValue": 20.0,
            "deltaRelativePercent": 10.0,
            "deltaPercentagePoints": 2.0,
            "missesTarget": True,
            "gapToTarget": 7.0,
            "higherIsBetter": False,
            "target": {"targetValue": 15.0},
        }
    )
    tools = {t["tool"] for t in plan["tasks"]}
    assert "case_level_process_association" in tools
    assert "pdca_evaluation" in tools
    assert "causal_readiness_check" in tools


def test_mark_task_updates_first_matching_planned():
    plan = build_investigation_plan(
        {"id": "complaints", "unit": "count", "missesTarget": False, "value": 10}
    )
    mark_task(plan, "kpi_observation", status="done", result_summary="ok", evidence_status="OBSERVATION")
    task = next(t for t in plan["tasks"] if t["tool"] == "kpi_observation")
    assert task["status"] == "done"
    assert task["evidenceStatus"] == "OBSERVATION"


def test_management_report_aj_sections_and_no_fake_root_cause():
    report = build_management_report_aj(
        {
            "hypotheses": [
                {
                    "id": "h1",
                    "statement": "فرضیه آزمایشی",
                    "status": "hypothesis",
                    "evidenceStatus": "HYPOTHESIS",
                    "strength": "low",
                }
            ],
            "contribution": {
                "region": [
                    {
                        "name": "تهران",
                        "measureType": "kpi_rate",
                        "rate_percent": 28.0,
                        "deviationPullVsTargetPp": 4.2,
                        "volume_share_percent": 30.0,
                    }
                ]
            },
            "contributionMeasure": "kpi_rate",
            "recommendations": [
                {
                    "id": "r1",
                    "title": "پایش تشخیصی",
                    "rationale": "شفافیت",
                    "expectedImpact": "شفافیت بیشتر",
                    "ownerHint": "ستاد",
                    "priority": "P1",
                    "successMetric": "voice-noise-share",
                }
            ],
            "evaluation": {
                "measurableCount": 0,
                "actionsWorkedNarrative": "اقدامی نیست",
            },
            "evidenceValidation": {"ok": True, "blocking": [], "warnings": []},
            "caseLevelAssociation": {
                "enabled": True,
                "evidenceStatus": "INSUFFICIENT_EVIDENCE",
                "causallyValidated": False,
                "delayDifferenceDays": 0.1,
            },
        },
        kpi={
            "id": "voice-noise-share",
            "label": "N1",
            "unit": "percent",
            "value": 22.0,
            "priorValue": 20.0,
            "deltaRelativePercent": 10.0,
            "deltaPercentagePoints": 2.0,
            "gapToTarget": 7.0,
            "missesTarget": True,
            "higherIsBetter": False,
            "target": {"targetValue": 15.0, "higherIsBetter": False},
        },
        questions=[],
        agent_results={},
    )
    d = report.to_dict()
    assert d["executiveSummary"]
    assert d["sections"]["A_executiveSummary"]
    assert d["sections"]["F_rootCause"]
    assert "not yet been established" in d["rootCause"] or "تأیید نشده" in d["rootCause"]
    assert "یادگیری سازمانی قابل اتکا موجود نیست" in d["actionsWorked"]
    assert d["epistemicStatus"]["rootCauseStatus"] == "insufficient_evidence"
