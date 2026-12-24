export type SkillIconKind =
  | "wave"
  | "id"
  | "ticket"
  | "transfer"
  | "cart"
  | "workflow"
  | "custom";

export type SkillKind = "builtin" | "custom";

export type SkillConfig = {
  /** Welcome skill */
  messageFa?: string;
  messageEn?: string;
  /** Collect skill */
  askNameFa?: string;
  askNameEn?: string;
  askContactFa?: string;
  askContactEn?: string;
  doneFa?: string;
  doneEn?: string;
  /** Tickets skill */
  createKeywords?: string[];
  updateKeywords?: string[];
  /** Transfer skill */
  autoOnLowConfidence?: boolean;
  /** Recommend / services */
  services?: Array<{ title: string; titleEn?: string; keywords: string[] }>;
  /** Custom skill free-form reply when triggered */
  triggerKeywords?: string[];
  replyFa?: string;
  replyEn?: string;
};

export type SkillRecord = {
  id: string;
  kind: SkillKind;
  /** Builtin key used by chat runtime (welcome, collect, …) */
  key: string;
  titleFa: string;
  titleEn: string;
  descriptionFa: string;
  descriptionEn: string;
  icon: SkillIconKind;
  enabled: boolean;
  /** Builtins cannot be deleted — only disabled */
  removable: boolean;
  setupRequired?: boolean;
  config: SkillConfig;
  createdAt: string;
  updatedAt: string;
};

export type SkillsStore = {
  version: 1;
  skills: SkillRecord[];
};

export type SessionSkillState = {
  collectStep?: "idle" | "ask_name" | "ask_contact" | "done";
  visitorName?: string;
  visitorContact?: string;
  ticketId?: string;
  ticketStatus?: "open" | "updated" | "closed";
  /** Waiting for Didban CookieId / tracking number */
  awaitingCookieId?: boolean;
  lastCookieId?: number;
  /** Waiting for Armaghan transaction id */
  awaitingArmaghanTxnId?: boolean;
  /** Active Armaghan case for follow-up questions */
  lastArmaghanTxnId?: number;
  lastArmaghanCaseTitle?: string;
  /** Active Armaghan person dossier (کد ملی investigation) */
  lastArmaghanPersonId?: number;
  lastArmaghanNid?: string;
};
