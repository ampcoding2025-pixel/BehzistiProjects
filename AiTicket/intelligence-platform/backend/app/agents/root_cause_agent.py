from __future__ import annotations

from typing import Any

from app.agents.base import BaseAgent
from app.agents.types import AgentResult, EvidenceItem, Finding, InvestigationContext
from app.services.fa_format import fa_count, fa_delay_days, fa_number, fa_percent


class RootCauseAnalystAgent(BaseAgent):
    """
    Builds a dynamic Ishikawa fishbone from whatever evidence agents found.
    Categories are NOT predefined — a bone appears only when a hypothesis is created.
    """

    agent_id = "root_cause"
    agent_name = "Root Cause Analyst"
    role = "Dynamic Ishikawa map from live evidence; refuse unsupported causation"

    def run(self, ctx: InvestigationContext) -> AgentResult:
        contribution = ctx.shared.get("contribution") or {}
        deep = ctx.shared.get("deepDive") or {}
        volume = ctx.shared.get("volume") or {}
        process = ctx.shared.get("process") or {}
        statistical = ctx.shared.get("statistical") or {}
        related_kpis = ctx.shared.get("relatedKpis") or []
        kpi = ctx.kpi or {}

        findings: list[Finding] = []
        evidence: list[EvidenceItem] = []
        hypotheses: list[dict[str, Any]] = []
        # Dynamic bones: only keys that receive at least one cause
        bones: dict[str, dict[str, Any]] = {}

        def ensure_category(category_id: str, label: str, description: str = "") -> dict[str, Any]:
            if category_id not in bones:
                bones[category_id] = {
                    "id": category_id,
                    "label": label,
                    "description": description,
                    "causes": [],
                }
            return bones[category_id]

        def add_cause(
            category_id: str,
            *,
            label: str,
            description: str,
            hyp_id: str,
            title: str,
            statement: str,
            evidence_refs: list[str],
            validation: list[str],
            strength: str = "medium",
        ) -> None:
            cat = ensure_category(category_id, label, description)
            cause = {
                "id": hyp_id,
                "title": title,
                "statement": statement,
                "status": "hypothesis",
                "strength": strength,
                "evidenceRefs": evidence_refs,
                "requiredForValidation": validation,
                "category": category_id,
            }
            cat["causes"].append(cause)
            hypotheses.append(
                {
                    "id": hyp_id,
                    "statement": statement,
                    "status": "hypothesis",
                    "category": category_id,
                    "categoryLabel": label,
                    "required_for_validation": validation,
                }
            )
            findings.append(
                Finding(
                    id=f"rc-{hyp_id}",
                    type="hypothesis",
                    title=f"[{label}] {title}",
                    detail=statement + " — فرضیه مبتنی بر شواهد؛ علت تأییدشده نیست.",
                    agent=self.agent_id,
                )
            )

        regions = contribution.get("region") or []
        depts = contribution.get("department") or []
        worst = deep.get("worstSubjectsByReplyRate") or []
        voice_share = volume.get("voice_noise_share")
        by_status = process.get("byStatus") or []
        by_person = process.get("byPerson") or []
        by_dept_delay = process.get("byDepartment") or []

        primary_is_voice = str(kpi.get("id") or ctx.kpi_id or "") == "voice-noise-share"
        # Process/person delays are not case-linked to N1 without further study.
        if by_person and not primary_is_voice:
            for i, row in enumerate(by_person[:4], start=1):
                name = str(row.get("name") or "").strip()
                if not name:
                    continue
                steps = row.get("steps")
                add_cause(
                    "workforce",
                    label="نیروی انسانی",
                    description="",
                    hyp_id=f"h-person-delay-{i}",
                    title=name,
                    statement=(
                        f"میانگین تأخیر «{name}» حدود {fa_delay_days(row.get('avgDelay'))} "
                        f"در {fa_count(steps)} گام است."
                        + (
                            " نمونه کوچک است؛ قطعیت پایین."
                            if steps is not None and int(steps) < 20
                            else ""
                        )
                    ),
                    evidence_refs=["proc-person-delay"],
                    validation=["workload_per_user", "role_match", "leave_coverage"]
                    if i == 1
                    else ["workload_per_user"],
                    strength="medium" if i == 1 else "low",
                )
        elif by_person and primary_is_voice:
            add_cause(
                "workforce",
                label="نیروی انسانی",
                description="",
                hyp_id="h-person-delay-unlinked",
                title="تأخیر فردی بدون پیوند موردی به N1",
                statement=(
                    "تأخیرهای فردی روی کل شکایات مشاهده شد، اما پیوند موردی با ثبت "
                    "پیام صوتی غیرقابل پیگیری (SubjectId=357) هنوز برقرار نشده است "
                    "(insufficient evidence for attribution)."
                ),
                evidence_refs=["proc-person-delay"],
                validation=["case_level_link_to_subject_357"],
                strength="low",
            )

        if by_status and not primary_is_voice:
            for i, row in enumerate(by_status[:3], start=1):
                name = str(row.get("name") or "").strip()
                if not name:
                    continue
                add_cause(
                    "process-stage",
                    label="روش و فرایند",
                    description="",
                    hyp_id=f"h-process-delay-{i}",
                    title=name,
                    statement=(
                        f"میانگین تأخیر مرحله «{name}» حدود {fa_delay_days(row.get('avgDelay'))}"
                        + (
                            f" و سهم گام‌های دارای تأخیر حدود {fa_percent(row.get('delayedShare'))}"
                            if row.get("delayedShare") is not None
                            else ""
                        )
                        + " است."
                    ),
                    evidence_refs=["proc-status-delay"],
                    validation=["confirm_delay_field_semantics", "queue_age"]
                    if i == 1
                    else ["queue_age"],
                    strength="high" if i == 1 else "low",
                )
        elif by_status and primary_is_voice:
            top = by_status[0]
            add_cause(
                "process-stage",
                label="روش و فرایند",
                description="",
                hyp_id="h-process-delay-unlinked",
                title=str(top.get("name") or "مرحله پرتأخیر"),
                statement=(
                    f"مرحله «{top.get('name')}» میانگین تأخیر حدود "
                    f"{fa_delay_days(top.get('avgDelay'))} دارد، اما این تأخیر روی کل شکایات "
                    "محاسبه شده و به‌تنهایی علت افزایش سهم پیام صوتی غیرقابل پیگیری نیست."
                ),
                evidence_refs=["proc-status-delay"],
                validation=["case_level_link_to_subject_357", "queue_age"],
                strength="low",
            )

        # Org units: only real DepartmentName rows from Didban (delay + contribution)
        org_units: dict[str, dict[str, Any]] = {}
        for row in by_dept_delay:
            name = str(row.get("name") or "").strip()
            if not name:
                continue
            key = str(row.get("id") if row.get("id") is not None else name)
            org_units[key] = {
                **org_units.get(key, {}),
                "id": row.get("id"),
                "name": name,
                "avgDelay": row.get("avgDelay"),
                "delayedShare": row.get("delayedShare"),
                "steps": row.get("steps"),
                "fromDelay": True,
            }
        for row in depts:
            name = str(row.get("name") or "").strip()
            if not name:
                continue
            key = str(row.get("id") if row.get("id") is not None else name)
            prev = org_units.get(key, {})
            org_units[key] = {
                **prev,
                "id": row.get("id") if row.get("id") is not None else prev.get("id"),
                "name": name,
                "share_percent": row.get("share_percent"),
                "value": row.get("value"),
                "fromContribution": True,
            }

        def _org_rank(u: dict[str, Any]) -> float:
            delay = float(u.get("avgDelay") or 0)
            share = float(u.get("share_percent") or 0)
            return max(delay, share * 10)

        ranked_units = sorted(org_units.values(), key=_org_rank, reverse=True)
        for i, unit in enumerate(ranked_units[:5]):
            name = unit["name"]
            dept_id = unit.get("id")
            bits: list[str] = []
            if unit.get("avgDelay") is not None:
                bits.append(f"میانگین تأخیر حدود {fa_delay_days(unit.get('avgDelay'))}")
            if unit.get("delayedShare") is not None:
                bits.append(f"سهم تأخیر حدود {fa_percent(unit.get('delayedShare'))}")
            if unit.get("share_percent") is not None:
                bits.append(f"سهم شکایت حدود {fa_percent(unit.get('share_percent'))}")
            if unit.get("steps") is not None:
                bits.append(f"{fa_count(unit.get('steps'))} گام")
            metrics = "؛ ".join(bits) if bits else "شواهد واحد از دیده‌بان"
            refs = []
            if unit.get("fromDelay"):
                refs.append("proc-dept-delay")
            if unit.get("fromContribution"):
                refs.append("kpi-dept")
            strength = "high" if i == 0 else ("medium" if i < 3 else "low")
            cause = {
                "id": f"h-org-unit-{dept_id if dept_id is not None else i + 1}",
                "title": name,
                "statement": (
                    f"واحد سازمانی «{name}» در داده‌های دیده‌بان برجسته است ({metrics}). "
                    "فرضیه: مسیریابی، انباشت کار یا ظرفیت این واحد در انحراف نقش دارد."
                ),
                "status": "hypothesis",
                "strength": strength,
                "evidenceRefs": refs or ["kpi-dept", "proc-dept-delay"],
                "requiredForValidation": ["cartable_age", "staffing", "routing_rules"],
                "category": "org-unit",
                "departmentId": dept_id,
                "departmentName": name,
            }
            cat = ensure_category("org-unit", "واحد سازمانی", "")
            cat["causes"].append(cause)
            hypotheses.append(
                {
                    "id": cause["id"],
                    "statement": cause["statement"],
                    "status": "hypothesis",
                    "category": "org-unit",
                    "categoryLabel": "واحد سازمانی",
                    "departmentId": dept_id,
                    "departmentName": name,
                    "required_for_validation": cause["requiredForValidation"],
                }
            )
            findings.append(
                Finding(
                    id=f"rc-{cause['id']}",
                    type="hypothesis",
                    title=f"[واحد سازمانی] {name}",
                    detail=cause["statement"] + " — فرضیه مبتنی بر شواهد؛ علت تأییدشده نیست.",
                    agent=self.agent_id,
                )
            )

        if regions:
            for i, row in enumerate(regions[:3], start=1):
                name = str(row.get("name") or "").strip()
                if not name:
                    continue
                if row.get("measureType") == "kpi_rate":
                    rate = row.get("rate_percent")
                    pull = row.get("deviationPullVsTargetPp")
                    vol = row.get("volume_share_percent")
                    add_cause(
                        "geography",
                        label="محیط و جغرافیا",
                        description="",
                        hyp_id=f"h-geo-{i}",
                        title=name,
                        statement=(
                            f"نرخ KPI در «{name}» حدود {fa_percent(rate)} است"
                            + (f" · سهم حجمی مخرج حدود {fa_percent(vol)}" if vol is not None else "")
                            + (
                                f" · کشش انحراف نسبت به هدف حدود {fa_number(pull)} واحد درصدی"
                                if pull is not None
                                else ""
                            )
                            + ". فرضیه: این استان در انحراف ملی نقش دارد — هنوز علت تأییدشده نیست."
                        ),
                        evidence_refs=["kpi-region"],
                        validation=["segment_rate_stability", "sample_size_check"],
                        strength="high"
                        if i == 1 and pull is not None and abs(float(pull)) >= 1.5
                        else ("medium" if i == 1 else "low"),
                    )
                else:
                    share = row.get("share_percent")
                    add_cause(
                        "geography",
                        label="محیط و جغرافیا",
                        description="",
                        hyp_id=f"h-geo-{i}",
                        title=name,
                        statement=(
                            f"تمرکز حجمی شکایت در «{name}»"
                            + (f" (حدود {fa_percent(share)})" if share is not None else "")
                            + " مشاهده شد. این سهم حجمی به‌تنهایی نشان‌دهنده نرخ بد KPI در آن استان نیست."
                        ),
                        evidence_refs=["kpi-region"],
                        validation=["compute_segment_kpi_rate", "workload_per_staff"],
                        strength="low",
                    )

        # Cross-KPI bones: agent-discovered related indicators for root-cause context
        for i, sib in enumerate(
            [r for r in related_kpis if not r.get("isPrimary")],
            start=1,
        ):
            name = str(sib.get("label") or sib.get("id") or "").strip()
            if not name:
                continue
            interesting = bool(sib.get("missesTarget")) or (
                isinstance(sib.get("deltaPercent"), (int, float)) and abs(float(sib["deltaPercent"])) >= 3
            )
            if not interesting and i > 3:
                continue
            reasons = "؛ ".join(sib.get("whyRelated") or []) or "ارتباط معنایی"
            bits: list[str] = []
            if sib.get("value") is not None:
                bits.append(f"مقدار {fa_number(sib.get('value'))}")
            if sib.get("gapToTarget") is not None:
                bits.append(f"فاصله از هدف {fa_number(sib.get('gapToTarget'))}")
            if sib.get("deltaPercent") is not None:
                bits.append(f"تغییر دوره‌ای {fa_percent(sib.get('deltaPercent'))}")
            metrics = " · ".join(bits) if bits else "سیگنال مرتبط"
            add_cause(
                "related-kpi",
                label="شاخص‌های هم‌بسته",
                description="شاخص‌هایی که عامل KPI برای ریشه‌یابی هم‌خانواده/تشخیصی تشخیص داده است",
                hyp_id=f"h-related-kpi-{sib.get('id') or i}",
                title=name,
                statement=(
                    f"شاخص مرتبط «{name}» ({metrics}). دلیل کشف: {reasons}. "
                    "فرضیه: انحراف این شاخص می‌تواند بخشی از علت یا هم‌رخدادی اثر اصلی باشد."
                ),
                evidence_refs=["ev-related-kpis", f"kpi-related-signal-{sib.get('id')}"],
                validation=["compare_segment_overlap", "check_shared_drivers"],
                strength="high" if sib.get("missesTarget") else ("medium" if interesting else "low"),
            )

        if voice_share is not None and float(voice_share) >= 15:
            add_cause(
                "intake",
                label="ورودی و موضوع",
                description="",
                hyp_id="h-voice-noise",
                title=f"پیام صوتی غیرقابل پیگیری ({fa_percent(voice_share)})",
                statement=(
                    f"سهم پیام‌های صوتی غیرقابل پیگیری حدود {fa_percent(voice_share)} است "
                    f"و می‌تواند نرخ پاسخ را منحرف نشان دهد."
                ),
                evidence_refs=["ev-target"],
                validation=["intake_channel_policy", "voice_noise_handling"],
                strength="high" if float(voice_share) >= 25 else "medium",
            )

        if worst:
            for i, s in enumerate(worst[:3], start=1):
                name = str(s.get("name") or "").strip()
                if not name:
                    continue
                add_cause(
                    "intake",
                    label="ورودی و موضوع",
                    description="",
                    hyp_id=f"h-subject-reply-gap-{i}",
                    title=name,
                    statement=f"نرخ پاسخ موضوع «{name}» حدود {fa_percent(s.get('value'))} است.",
                    evidence_refs=["d1x_subject_reply_drill"],
                    validation=["answer_pack_coverage", "expert_assignment_rate"],
                    strength="medium" if i == 1 else "low",
                )

        cp = (deep.get("changepoint") or {}) if deep else {}
        if not cp and statistical:
            cp = statistical.get("changepoint") or {}
        if cp.get("detected"):
            label = str(cp.get("label") or "").strip() or "بازه نامشخص"
            add_cause(
                "measurement",
                label="اندازه‌گیری",
                description="",
                hyp_id="h-timing-shift",
                title=f"تغییر روند حول {label}",
                statement=(
                    f"تغییر میانگین حول «{label}» "
                    f"({fa_number(cp.get('meanBefore'))}→{fa_number(cp.get('meanAfter'))})."
                ),
                evidence_refs=["stat-changepoint"],
                validation=["org_change_log", "policy_effective_date"],
            )

        effect_label = kpi.get("label") or kpi.get("id") or "شاخص"
        effect_detail = f"{effect_label} = {fa_number(kpi.get('value'))}"
        if kpi.get("gapToTarget") is not None:
            effect_detail += f" · فاصله از هدف {fa_number(kpi.get('gapToTarget'))}"

        # Only categories that agents actually populated
        categories = list(bones.values())

        fishbone = {
            "diagramType": "ishikawa-dynamic",
            "effect": {
                "label": effect_label,
                "detail": effect_detail,
                "kpiId": kpi.get("id"),
            },
            "categories": categories,
            "epistemicNote": "علل پیشنهادی هستند؛ پس از تایید تحلیل‌گر به‌عنوان علت ریشه‌ای قطعی در نظر گرفته شوند.",
            "method": "dynamic_categories_from_agent_evidence",
        }

        findings.append(
            Finding(
                id="rc-no-causal-claim",
                type="limitation",
                title="علت علّی تأیید نشده",
                detail="Fishbone پویا فقط فرضیه‌ها را سازمان می‌دهد؛ DoWhy هنوز فعال نیست.",
                agent=self.agent_id,
            )
        )
        evidence.append(
            EvidenceItem(
                id="ev-rc-method",
                kind="limitation",
                claim=f"Dynamic Ishikawa with {len(categories)} evidence-derived categories",
                support="RootCauseAnalystAgent — no fixed category template",
                confidence="high",
                agent=self.agent_id,
            )
        )

        ctx.shared["hypotheses"] = hypotheses
        ctx.shared["fishbone"] = fishbone
        status = "completed" if hypotheses else "insufficient_data"
        return AgentResult(
            agent_id=self.agent_id,
            agent_name=self.agent_name,
            role=self.role,
            status=status,
            summary=(
                f"Fishbone پویا: {len(categories)} دسته / {len(hypotheses)} فرضیه از شواهد زنده."
            ),
            findings=findings,
            evidence=evidence,
            outputs={"hypotheses": hypotheses, "fishbone": fishbone, "causalEngine": "not_enabled"},
            decisions_made=["dynamic_ishikawa_from_evidence", "refuse_unsupported_causation"],
            needs_human_approval=["confirm_or_reject_each_hypothesis"],
            next_agents_suggested=["improvement"],
        )
