"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "@/lib/i18n/locale";

type SkillIconKind =
  | "wave"
  | "id"
  | "ticket"
  | "transfer"
  | "discount"
  | "shopify"
  | "cart"
  | "workflow"
  | "custom";

type SkillCard = {
  id: string;
  key: string;
  kind: "builtin" | "custom";
  enabled: boolean;
  removable: boolean;
  setupRequired?: boolean;
  icon: SkillIconKind;
  title: string;
  description: string;
  titleFa?: string;
  titleEn?: string;
  descriptionFa?: string;
  descriptionEn?: string;
  config?: {
    triggerKeywords?: string[];
    replyFa?: string;
    replyEn?: string;
    messageFa?: string;
    messageEn?: string;
  };
};

export function Skills() {
  const { t, dir, locale } = useLocale();
  const sk = t.skillsPage;
  const [skills, setSkills] = useState<SkillCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDesc, setDraftDesc] = useState("");
  const [draftTriggers, setDraftTriggers] = useState("");
  const [draftReply, setDraftReply] = useState("");
  const [configId, setConfigId] = useState<string | null>(null);
  const [welcomeFa, setWelcomeFa] = useState("");
  const [welcomeEn, setWelcomeEn] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/skills?locale=${locale}`, { cache: "no-store" });
      if (!res.ok) throw new Error("load failed");
      const data = (await res.json()) as { skills: SkillCard[] };
      setSkills(data.skills || []);
    } catch {
      setError(locale === "en" ? "Could not load skills." : "بارگذاری مهارت‌ها ناموفق بود.");
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    void load();
  }, [load]);

  const { defaults, customs } = useMemo(() => {
    const defaults = skills.filter((s) => s.kind === "builtin");
    const customs = skills.filter((s) => s.kind === "custom");
    return { defaults, customs };
  }, [skills]);

  async function toggleSkill(skill: SkillCard, enabled: boolean) {
    setBusyId(skill.id);
    setError(null);
    setSkills((prev) =>
      prev.map((s) => (s.id === skill.id ? { ...s, enabled } : s)),
    );
    try {
      const res = await fetch("/api/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle", id: skill.id, enabled }),
      });
      if (!res.ok) throw new Error("toggle failed");
      const data = (await res.json()) as { skill: SkillCard };
      setSkills((prev) =>
        prev.map((s) =>
          s.id === skill.id
            ? {
                ...s,
                enabled: data.skill.enabled,
                setupRequired: data.skill.setupRequired,
              }
            : s,
        ),
      );
    } catch {
      setSkills((prev) =>
        prev.map((s) => (s.id === skill.id ? { ...s, enabled: !enabled } : s)),
      );
      setError(locale === "en" ? "Could not update skill." : "به‌روزرسانی مهارت ناموفق بود.");
    } finally {
      setBusyId(null);
    }
  }

  async function removeSkill(skill: SkillCard) {
    if (!skill.removable) return;
    setBusyId(skill.id);
    try {
      const res = await fetch(`/api/skills?id=${encodeURIComponent(skill.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("delete failed");
      setSkills((prev) => prev.filter((s) => s.id !== skill.id));
    } catch {
      setError(locale === "en" ? "Could not remove skill." : "حذف مهارت ناموفق بود.");
    } finally {
      setBusyId(null);
    }
  }

  async function createSkill() {
    const title = draftTitle.trim();
    if (!title) return;
    setBusyId("create");
    try {
      const triggers = draftTriggers
        .split(/[,،]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch("/api/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          titleFa: title,
          titleEn: title,
          descriptionFa: draftDesc.trim(),
          descriptionEn: draftDesc.trim(),
          config: {
            triggerKeywords: triggers,
            replyFa: draftReply.trim(),
            replyEn: draftReply.trim(),
          },
        }),
      });
      if (!res.ok) throw new Error("create failed");
      setShowCreate(false);
      setDraftTitle("");
      setDraftDesc("");
      setDraftTriggers("");
      setDraftReply("");
      await load();
    } catch {
      setError(locale === "en" ? "Could not create skill." : "ایجاد مهارت ناموفق بود.");
    } finally {
      setBusyId(null);
    }
  }

  function openWelcomeConfig(skill: SkillCard) {
    setConfigId(skill.id);
    setWelcomeFa(skill.config?.messageFa || "");
    setWelcomeEn(skill.config?.messageEn || "");
  }

  async function saveWelcomeConfig() {
    if (!configId) return;
    setBusyId(configId);
    try {
      const res = await fetch("/api/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          id: configId,
          config: { messageFa: welcomeFa, messageEn: welcomeEn },
        }),
      });
      if (!res.ok) throw new Error("update failed");
      setConfigId(null);
      await load();
    } catch {
      setError(locale === "en" ? "Could not save config." : "ذخیره پیکربندی ناموفق بود.");
    } finally {
      setBusyId(null);
    }
  }

  function renderCard(skill: SkillCard) {
    const on = !!skill.enabled;
    return (
      <div key={skill.id} className="sk-item">
        <div
          data-testid="skill-card"
          className={`sk-card sk-card--clickable${on ? "" : " sk-card--off"}`}
          role="button"
          tabIndex={0}
        >
          <div className="sk-card__body">
            <div className="sk-card__top">
              <div className="sk-card__icon-wrap">
                <SkillIcon kind={skill.icon} />
              </div>
              <div className="sk-card__actions">
                {skill.removable ? (
                  <button
                    type="button"
                    className="sk-card__setup"
                    aria-label={sk.deleteSkill}
                    disabled={busyId === skill.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      void removeSkill(skill);
                    }}
                    title={sk.deleteSkill}
                  >
                    <span className="sk-card__setup-badge">✕</span>
                  </button>
                ) : null}
                {skill.key === "welcome" ? (
                  <button
                    type="button"
                    className="sk-card__setup"
                    aria-label={sk.setupRequired}
                    onClick={(e) => {
                      e.stopPropagation();
                      openWelcomeConfig(skill);
                    }}
                  >
                    <span className="sk-card__setup-badge">⚙</span>
                  </button>
                ) : null}
                <span className="sk-switch">
                  <input
                    aria-label={sk.enableSkill}
                    className="sk-switch__input"
                    type="checkbox"
                    role="switch"
                    aria-checked={on}
                    checked={on}
                    disabled={busyId === skill.id}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => void toggleSkill(skill, e.target.checked)}
                  />
                  <span className="sk-switch__container" aria-hidden="true">
                    <span
                      className={`sk-switch__track${on ? " sk-switch__track--on" : ""}`}
                    />
                    <span
                      className={`sk-switch__slider${on ? " sk-switch__slider--on" : ""}`}
                    />
                  </span>
                </span>
              </div>
            </div>
            <div className="sk-card__content">
              <div className="sk-card__title-row" data-testid="skill-card-title-row">
                <span className="sk-card__title" title={skill.title}>
                  {skill.title}
                </span>
                <span
                  className={`sk-card__status${on ? " sk-card__status--on" : " sk-card__status--off"}`}
                >
                  {on
                    ? locale === "en"
                      ? "On"
                      : "فعال"
                    : locale === "en"
                      ? "Off"
                      : "غیرفعال"}
                </span>
              </div>
              <span className="sk-card__desc" title={skill.description}>
                {skill.description}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="sk-settings" dir={dir}>
      <div className="sk-settings__wrapper sk-settings__wrapper--contextual">
        <div className="sk-page">
          {error ? (
            <p role="alert" style={{ color: "#b91c1c", margin: 0 }}>
              {error}
            </p>
          ) : null}
          {loading ? <p style={{ margin: 0 }}>{sk.loading}</p> : null}

          <section className="sk-section">
            <div className="sk-section__title-row">
              <h5 className="sk-section__title">{sk.customSkills}</h5>
            </div>
            <div className="sk-grid">
              <button
                type="button"
                className="sk-create"
                aria-disabled="false"
                onClick={() => setShowCreate(true)}
              >
                <div className="sk-create__body">
                  <div className="sk-create__top">
                    <div className="sk-create__icon-wrap">
                      <span className="sk-create__icon">
                        <svg viewBox="0 0 24 24" fill="none" width="16" height="16" aria-hidden="true">
                          <path
                            d="M5 12H19M12 5V19"
                            stroke="currentcolor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                    </div>
                  </div>
                  <div className="sk-create__content">
                    <span className="sk-create__title">{sk.createSkill}</span>
                    <span className="sk-create__desc">{sk.createSkillDesc}</span>
                  </div>
                </div>
              </button>
              {customs.map(renderCard)}
            </div>
            {!loading && customs.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, opacity: 0.7 }}>{sk.emptyCustom}</p>
            ) : null}
          </section>

          <section className="sk-section">
            <h5 className="sk-section__title">{sk.defaultSkills}</h5>
            <div className="sk-grid">{defaults.map(renderCard)}</div>
          </section>
        </div>
      </div>

      {showCreate ? (
        <div className="sk-modal" role="dialog" aria-modal="true">
          <div className="sk-modal__panel">
            <h4>{sk.createModalTitle}</h4>
            <label>
              {sk.titleLabel}
              <input
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                autoFocus
              />
            </label>
            <label>
              {sk.descLabel}
              <textarea
                rows={2}
                value={draftDesc}
                onChange={(e) => setDraftDesc(e.target.value)}
              />
            </label>
            <label>
              {sk.triggersLabel}
              <input
                value={draftTriggers}
                onChange={(e) => setDraftTriggers(e.target.value)}
                placeholder="معلولیت, ICF, خدمات"
              />
            </label>
            <label>
              {sk.replyLabel}
              <textarea
                rows={3}
                value={draftReply}
                onChange={(e) => setDraftReply(e.target.value)}
              />
            </label>
            <div className="sk-modal__actions">
              <button type="button" onClick={() => setShowCreate(false)}>
                {sk.cancel}
              </button>
              <button
                type="button"
                className="sk-modal__primary"
                disabled={!draftTitle.trim() || busyId === "create"}
                onClick={() => void createSkill()}
              >
                {sk.saveSkill}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {configId ? (
        <div className="sk-modal" role="dialog" aria-modal="true">
          <div className="sk-modal__panel">
            <h4>{sk.welcomeTitle}</h4>
            <label>
              FA
              <textarea
                rows={3}
                value={welcomeFa}
                onChange={(e) => setWelcomeFa(e.target.value)}
              />
            </label>
            <label>
              EN
              <textarea
                rows={3}
                value={welcomeEn}
                onChange={(e) => setWelcomeEn(e.target.value)}
              />
            </label>
            <div className="sk-modal__actions">
              <button type="button" onClick={() => setConfigId(null)}>
                {sk.cancel}
              </button>
              <button
                type="button"
                className="sk-modal__primary"
                disabled={busyId === configId}
                onClick={() => void saveWelcomeConfig()}
              >
                {sk.saveSkill}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SkillIcon({ kind }: { kind: SkillIconKind }) {
  if (kind === "workflow") {
    return (
      <span className="sk-card__icon">
        <svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
          <path
            d="M6 3v6M6 15v6M18 3v4M18 13v8M3 9h6M15 7h6M3 15h6M9 9v6"
            stroke="currentcolor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  if (kind === "wave") {
    return (
      <span className="sk-card__icon">
        <svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
          <path
            d="M18.5479 9.72246C18.7468 9.37793 19.0744 9.12653 19.4587 9.02357C19.843 8.9206 20.2524 8.97451 20.5969 9.17342C20.9415 9.37233 21.1929 9.69996 21.2958 10.0842C21.3988 10.4685 21.3449 10.8779 21.146 11.2225L16.896 18.5837C16.1003 19.9618 14.7898 20.9674 13.2527 21.3792C11.7157 21.7911 10.0779 21.5755 8.69982 20.7798L6.96777 19.7798L7.1479 19.8838C6.28728 19.3871 5.56349 18.6845 5.04152 17.839C4.51955 16.9934 4.21574 16.0315 4.15739 15.0396C4.1505 14.9203 4.14392 14.801 4.13764 14.6817C4.10694 14.1109 4.11315 11.9102 4.15588 8.07816C4.16023 7.68753 4.3168 7.314 4.5923 7.03703C4.86779 6.76006 5.24047 6.60149 5.63107 6.59505C6.04721 6.58805 6.45375 6.72028 6.78613 6.97076C7.11851 7.22124 7.35766 7.57559 7.46561 7.97754L8.00367 9.9856L11.7539 3.49049C11.9529 3.14596 12.2805 2.89457 12.6648 2.7916C13.049 2.68864 13.4585 2.74254 13.803 2.94145C14.1475 3.14036 14.3989 3.46799 14.5019 3.85226C14.6048 4.23653 14.551 4.64608 14.3521 4.99061M14.3521 4.99061L15.3521 3.25856C15.4506 3.08796 15.5817 2.93844 15.738 2.81853C15.8943 2.69861 16.0726 2.61065 16.2629 2.55967C16.4532 2.50868 16.6516 2.49568 16.8469 2.52139C17.0422 2.5471 17.2305 2.61103 17.4011 2.70952C17.5717 2.80801 17.7212 2.93914 17.8412 3.09541C17.9611 3.25169 18.049 3.43006 18.1 3.62033C18.151 3.8106 18.164 4.00905 18.1383 4.20435C18.1126 4.39964 18.0487 4.58796 17.9502 4.75856L13.7002 12.1198M14.3521 4.99061L11.3813 9.98568M16.9502 6.49049C17.1491 6.14596 17.4768 5.89457 17.861 5.7916C18.2453 5.68864 18.6547 5.74254 18.9993 5.94145C19.3438 6.14036 19.5952 6.46799 19.6982 6.85226C19.8011 7.23653 19.7472 7.64596 19.5483 7.99049L16.2983 13.6197"
            stroke="currentcolor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  if (kind === "id") {
    return (
      <span className="sk-card__icon">
        <svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
          <path
            d="M3 4m0 3a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v10a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M9 10m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"
            stroke="currentColor"
            strokeWidth="2"
          />
          <path d="M15 8l2 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M15 12l2 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M7 16l10 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
    );
  }

  if (kind === "ticket") {
    return (
      <span className="sk-card__icon">
        <svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
          <path
            d="M15 5V7M15 11V13M15 17V19M5 5H19C19.5304 5 20.0391 5.21071 20.4142 5.58579C20.7893 5.96086 21 6.46957 21 7V10C20.4696 10 19.9609 10.2107 19.5858 10.5858C19.2107 10.9609 19 11.4696 19 12C19 12.5304 19.2107 13.0391 19.5858 13.4142C19.9609 13.7893 20.4696 14 21 14V17C21 17.5304 20.7893 18.0391 20.4142 18.4142C20.0391 18.7893 19.5304 19 19 19H5C4.46957 19 3.96086 18.7893 3.58579 18.4142C3.21071 18.0391 3 17.5304 3 17V14C3.53043 14 4.03914 13.7893 4.41421 13.4142C4.78929 13.0391 5 12.5304 5 12C5 11.4696 4.78929 10.9609 4.41421 10.5858C4.03914 10.2107 3.53043 10 3 10V7C3 6.46957 3.21071 5.96086 3.58579 5.58579C3.96086 5.21071 4.46957 5 5 5Z"
            stroke="currentcolor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  if (kind === "transfer") {
    return (
      <span className="sk-card__icon">
        <svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
          <path
            d="m4 14h16l-5.5 6m5.5-10h-16l5.5-6"
            stroke="currentcolor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
          />
        </svg>
      </span>
    );
  }

  return (
    <span className="sk-card__icon">
      <svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
        <path
          d="M6 5L20 6L19 13H6M6 17C6.53043 17 7.03914 17.2107 7.41421 17.5858C7.78929 17.9609 8 18.4696 8 19C8 19.5304 7.78929 20.0391 7.41421 20.4142C7.03914 20.7893 6.53043 21 6 21C5.46957 21 4.96086 20.7893 4.58579 20.4142C4.21071 20.0391 4 19.5304 4 19C4 18.4696 4.21071 17.9609 4.58579 17.5858C4.96086 17.2107 5.46957 17 6 17ZM6 17H17M6 17V3H4M17 17C17.5304 17 18.0391 17.2107 18.4142 17.5858C18.7893 17.9609 19 18.4696 19 19C19 19.5304 18.7893 20.0391 18.4142 20.4142C18.0391 20.7893 17.5304 21 17 21C16.4696 21 15.9609 20.7893 15.5858 20.4142C15.2107 20.0391 15 19.5304 15 19C15 18.4696 15.2107 17.9609 15.5858 17.5858C15.9609 17.2107 16.4696 17 17 17Z"
          stroke="currentcolor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
