import { mkdir, readFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { writeJsonAtomic, runtimeDir } from "@/lib/persist/atomic";
import { stampDefaults } from "./defaults";
import type { SkillConfig, SkillRecord, SkillsStore } from "./types";

const FILE = path.join(runtimeDir(), "skills.json");

async function loadStore(): Promise<SkillsStore> {
  await mkdir(runtimeDir(), { recursive: true });
  try {
    const raw = await readFile(FILE, "utf8");
    const parsed = JSON.parse(raw) as SkillsStore;
    if (!parsed || !Array.isArray(parsed.skills) || parsed.skills.length === 0) {
      const seeded: SkillsStore = { version: 1, skills: stampDefaults() };
      await writeJsonAtomic(FILE, seeded);
      return seeded;
    }
    return { version: 1, skills: parsed.skills };
  } catch {
    const seeded: SkillsStore = { version: 1, skills: stampDefaults() };
    await writeJsonAtomic(FILE, seeded);
    return seeded;
  }
}

async function saveStore(store: SkillsStore): Promise<void> {
  await writeJsonAtomic(FILE, store);
}

function mergeBuiltinDefaults(skills: SkillRecord[]): SkillRecord[] {
  const defaults = stampDefaults();
  const byKey = new Map(skills.map((s) => [s.key, s]));
  const merged: SkillRecord[] = [];
  for (const d of defaults) {
    const existing = byKey.get(d.key);
    if (existing) {
      merged.push({
        ...d,
        ...existing,
        kind: "builtin",
        removable: false,
        key: d.key,
        // Keep user toggles/config; refresh labels from defaults if empty
        titleFa: existing.titleFa || d.titleFa,
        titleEn: existing.titleEn || d.titleEn,
        descriptionFa: existing.descriptionFa || d.descriptionFa,
        descriptionEn: existing.descriptionEn || d.descriptionEn,
        icon: existing.icon || d.icon,
        config: { ...d.config, ...existing.config },
      });
      byKey.delete(d.key);
    } else {
      merged.push(d);
    }
  }
  for (const s of byKey.values()) {
    if (s.kind === "custom") merged.push(s);
  }
  return merged;
}

export async function listSkills(): Promise<SkillRecord[]> {
  const store = await loadStore();
  const merged = mergeBuiltinDefaults(store.skills);
  if (merged.length !== store.skills.length) {
    await saveStore({ version: 1, skills: merged });
  }
  return merged;
}

export async function getEnabledSkillMap(): Promise<Record<string, boolean>> {
  const skills = await listSkills();
  const map: Record<string, boolean> = {};
  for (const s of skills) map[s.key] = !!s.enabled;
  return map;
}

export async function getSkillByKey(key: string): Promise<SkillRecord | null> {
  const skills = await listSkills();
  return skills.find((s) => s.key === key) ?? null;
}

export async function isSkillEnabled(key: string): Promise<boolean> {
  const skill = await getSkillByKey(key);
  return Boolean(skill?.enabled);
}

export async function setSkillEnabled(
  id: string,
  enabled: boolean,
): Promise<SkillRecord | null> {
  const store = await loadStore();
  store.skills = mergeBuiltinDefaults(store.skills);
  const skill = store.skills.find((s) => s.id === id);
  if (!skill) return null;
  skill.enabled = enabled;
  skill.updatedAt = new Date().toISOString();
  if (skill.setupRequired && enabled) skill.setupRequired = false;
  await saveStore(store);
  return skill;
}

export async function updateSkillConfig(
  id: string,
  patch: {
    enabled?: boolean;
    titleFa?: string;
    titleEn?: string;
    descriptionFa?: string;
    descriptionEn?: string;
    config?: SkillConfig;
  },
): Promise<SkillRecord | null> {
  const store = await loadStore();
  store.skills = mergeBuiltinDefaults(store.skills);
  const skill = store.skills.find((s) => s.id === id);
  if (!skill) return null;
  if (typeof patch.enabled === "boolean") skill.enabled = patch.enabled;
  if (patch.titleFa != null) skill.titleFa = patch.titleFa.trim() || skill.titleFa;
  if (patch.titleEn != null) skill.titleEn = patch.titleEn.trim() || skill.titleEn;
  if (patch.descriptionFa != null)
    skill.descriptionFa = patch.descriptionFa.trim() || skill.descriptionFa;
  if (patch.descriptionEn != null)
    skill.descriptionEn = patch.descriptionEn.trim() || skill.descriptionEn;
  if (patch.config) skill.config = { ...skill.config, ...patch.config };
  skill.updatedAt = new Date().toISOString();
  await saveStore(store);
  return skill;
}

export async function createCustomSkill(input: {
  titleFa: string;
  titleEn?: string;
  descriptionFa?: string;
  descriptionEn?: string;
  config?: SkillConfig;
}): Promise<SkillRecord> {
  const store = await loadStore();
  store.skills = mergeBuiltinDefaults(store.skills);
  const now = new Date().toISOString();
  const id = `skill-custom-${randomUUID().slice(0, 8)}`;
  const skill: SkillRecord = {
    id,
    kind: "custom",
    key: id,
    titleFa: input.titleFa.trim() || "مهارت سفارشی",
    titleEn: (input.titleEn || input.titleFa).trim() || "Custom skill",
    descriptionFa: (input.descriptionFa || "").trim() || "مهارت سفارشی",
    descriptionEn: (input.descriptionEn || input.descriptionFa || "").trim() || "Custom skill",
    icon: "custom",
    enabled: true,
    removable: true,
    config: {
      triggerKeywords: input.config?.triggerKeywords || [],
      replyFa: input.config?.replyFa || "",
      replyEn: input.config?.replyEn || "",
      ...input.config,
    },
    createdAt: now,
    updatedAt: now,
  };
  store.skills.push(skill);
  await saveStore(store);
  return skill;
}

export async function deleteSkill(id: string): Promise<boolean> {
  const store = await loadStore();
  store.skills = mergeBuiltinDefaults(store.skills);
  const skill = store.skills.find((s) => s.id === id);
  if (!skill || !skill.removable) return false;
  store.skills = store.skills.filter((s) => s.id !== id);
  await saveStore(store);
  return true;
}
