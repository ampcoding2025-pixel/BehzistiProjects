from app.services.evidence_validator import validate_investigation_payload


def test_blocks_qom_without_evidence():
    payload = {
        "kpi": {
            "id": "voice-noise-share",
            "value": 25.7,
            "priorValue": 24.1,
            "deltaPercent": 6.6,
            "deltaRelativePercent": 6.6,
            "deltaPercentagePoints": 1.6,
            "unit": "percent",
            "gapToTarget": 10.7,
            "target": {"targetValue": 15.0},
        },
        "contribution": {
            "region": [
                {
                    "name": "تهران",
                    "measureType": "kpi_rate",
                    "rate_percent": 30.0,
                    "deviationPullVsTargetPp": 7.8,
                }
            ],
            "department": [],
        },
        "hypotheses": [{"id": "h-geo-1", "category": "geography", "statement": "تهران"}],
        "recommendations": [
            {
                "title": "بازبینی مسیریابی و ظرفیت واحد «مسئول مدیریت عملکرد استان قم»",
                "actionType": "diagnostic",
                "expectedImpactMethod": "x",
            }
        ],
        "managementReport": {"why": "فرضیه"},
        "relatedKpis": [],
        "fishbone": {"categories": [{"id": "geography", "causes": [{"title": "تهران"}]}]},
    }
    result = validate_investigation_payload(payload)
    assert any("Qom" in b or "قم" in b for b in result["blocking"])
    assert result["ok"] is False


def test_flags_volume_share_for_voice_kpi():
    payload = {
        "kpi": {"id": "voice-noise-share", "value": 25.7, "unit": "percent"},
        "contribution": {"region": [{"name": "تهران", "measureType": "volume_share", "share_percent": 29.7}]},
        "recommendations": [],
        "managementReport": {},
        "hypotheses": [],
        "relatedKpis": [],
    }
    result = validate_investigation_payload(payload)
    assert any("volume share" in w for w in result["warnings"])
