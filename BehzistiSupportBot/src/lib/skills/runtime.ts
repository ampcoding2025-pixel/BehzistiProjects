import { randomUUID } from "crypto";
import {
  getSkillByKey,
  isSkillEnabled,
  listSkills,
} from "./store";
import type { SessionSkillState, SkillRecord } from "./types";

function normalize(text: string): string {
  return text
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export async function loadChatSkills(): Promise<{
  enabled: Record<string, boolean>;
  byKey: Map<string, SkillRecord>;
  customs: SkillRecord[];
}> {
  const skills = await listSkills();
  const enabled: Record<string, boolean> = {};
  const byKey = new Map<string, SkillRecord>();
  const customs: SkillRecord[] = [];
  for (const s of skills) {
    enabled[s.key] = !!s.enabled;
    byKey.set(s.key, s);
    if (s.kind === "custom" && s.enabled) customs.push(s);
  }
  return { enabled, byKey, customs };
}

export async function resolveWelcomeMessage(locale: "fa" | "en"): Promise<string | null> {
  if (!(await isSkillEnabled("welcome"))) return null;
  const skill = await getSkillByKey("welcome");
  if (!skill) return null;
  const msg =
    locale === "en"
      ? skill.config.messageEn || skill.config.messageFa
      : skill.config.messageFa || skill.config.messageEn;
  return (msg || "").trim() || null;
}

export function collectPrompt(
  skill: SkillRecord,
  step: "ask_name" | "ask_contact",
  locale: "fa" | "en",
): string {
  if (step === "ask_name") {
    return locale === "en"
      ? skill.config.askNameEn || skill.config.askNameFa || "Please share your full name."
      : skill.config.askNameFa || "لطفاً نام و نام خانوادگی خود را بنویسید.";
  }
  return locale === "en"
    ? skill.config.askContactEn ||
        skill.config.askContactFa ||
        "Please share your phone or email."
    : skill.config.askContactFa || "لطفاً شماره تماس یا ایمیل خود را وارد کنید.";
}

export function collectDoneMessage(skill: SkillRecord, locale: "fa" | "en"): string {
  return locale === "en"
    ? skill.config.doneEn || skill.config.doneFa || "Details saved. Ask your question."
    : skill.config.doneFa || "اطلاعات شما ثبت شد. حالا سؤال خود را بپرسید.";
}

/**
 * Drive collect skill. Returns assistant reply if this turn was consumed by collect.
 */
export function applyCollectSkill(opts: {
  skill: SkillRecord;
  locale: "fa" | "en";
  text: string;
  state: SessionSkillState | undefined;
}): { reply: string; state: SessionSkillState; consumed: boolean } | null {
  const state: SessionSkillState = { ...(opts.state || {}) };
  const step = state.collectStep || "idle";
  if (step === "done") return null;

  if (step === "idle" || step === "ask_name") {
    const name = opts.text.trim();
    const looksLikeName =
      name.length >= 2 &&
      name.length <= 48 &&
      !/[؟?]/.test(name) &&
      name.split(/\s+/).length <= 5;

    if (step === "idle" && !looksLikeName) {
      state.collectStep = "ask_name";
      return {
        reply: collectPrompt(opts.skill, "ask_name", opts.locale),
        state,
        consumed: true,
      };
    }

    if (!looksLikeName) {
      state.collectStep = "ask_name";
      return {
        reply: collectPrompt(opts.skill, "ask_name", opts.locale),
        state,
        consumed: true,
      };
    }

    state.visitorName = name;
    state.collectStep = "ask_contact";
    return {
      reply: collectPrompt(opts.skill, "ask_contact", opts.locale),
      state,
      consumed: true,
    };
  }

  if (step === "ask_contact") {
    const contact = opts.text.trim();
    if (contact.length < 3) {
      return {
        reply: collectPrompt(opts.skill, "ask_contact", opts.locale),
        state,
        consumed: true,
      };
    }
    state.visitorContact = contact;
    state.collectStep = "done";
    return {
      reply: collectDoneMessage(opts.skill, opts.locale),
      state,
      consumed: true,
    };
  }

  return null;
}

export function applyTicketsSkill(opts: {
  skill: SkillRecord;
  locale: "fa" | "en";
  text: string;
  state: SessionSkillState | undefined;
}): { note: string; state: SessionSkillState } | null {
  const q = normalize(opts.text);
  const createKw = (opts.skill.config.createKeywords || []).map(normalize);
  const updateKw = (opts.skill.config.updateKeywords || []).map(normalize);
  const wantsUpdate = updateKw.some((k) => k && q.includes(k));
  const wantsCreate = createKw.some((k) => k && q.includes(k));
  if (!wantsCreate && !wantsUpdate) return null;

  const state: SessionSkillState = { ...(opts.state || {}) };
  if (wantsUpdate && state.ticketId) {
    state.ticketStatus = "updated";
    const note =
      opts.locale === "en"
        ? `Ticket ${state.ticketId} was updated with your latest message.`
        : `درخواست ${state.ticketId} با پیام شما به‌روزرسانی شد.`;
    return { note, state };
  }
  if (wantsCreate || wantsUpdate) {
    state.ticketId = `T-${randomUUID().slice(0, 6).toUpperCase()}`;
    state.ticketStatus = "open";
    const note =
      opts.locale === "en"
        ? `A follow-up ticket was created: ${state.ticketId}.`
        : `یک درخواست پیگیری ایجاد شد: ${state.ticketId}.`;
    return { note, state };
  }
  return null;
}

export function applyRecommendSkill(opts: {
  skill: SkillRecord;
  locale: "fa" | "en";
  text: string;
}): string | null {
  const q = normalize(opts.text);
  const services = opts.skill.config.services || [];
  const hits = services.filter((s) =>
    (s.keywords || []).some((k) => {
      const nk = normalize(k);
      return nk && q.includes(nk);
    }),
  );
  if (!hits.length) return null;
  const lines = hits.slice(0, 3).map((s, i) => {
    const title =
      opts.locale === "en" ? s.titleEn || s.title : s.title;
    return `${i + 1}. ${title}`;
  });
  return opts.locale === "en"
    ? `Related services:\n${lines.join("\n")}`
    : `خدمات مرتبط پیشنهادی:\n${lines.join("\n")}`;
}

export function applyCustomSkills(opts: {
  customs: SkillRecord[];
  locale: "fa" | "en";
  text: string;
}): string[] {
  const q = normalize(opts.text);
  const notes: string[] = [];
  for (const skill of opts.customs) {
    const keys = (skill.config.triggerKeywords || []).map(normalize).filter(Boolean);
    if (!keys.length) continue;
    if (!keys.some((k) => q.includes(k))) continue;
    const reply =
      opts.locale === "en"
        ? skill.config.replyEn || skill.config.replyFa || skill.titleEn
        : skill.config.replyFa || skill.config.replyEn || skill.titleFa;
    if (reply.trim()) notes.push(reply.trim());
  }
  return notes;
}
