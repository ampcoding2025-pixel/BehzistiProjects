export type KnowledgeSource = "faq" | "circular" | "law";

/** Publication lifecycle for governed knowledge (RFP knowledge ops). */
export type KnowledgeLifecycleStatus =
  | "draft"
  | "in_review"
  | "approved"
  | "published"
  | "deprecated"
  | "revoked";

export type KnowledgeGovernance = {
  status: KnowledgeLifecycleStatus;
  version?: string;
  documentNumber?: string;
  issuer?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  categoryIds?: string[];
  owner?: string;
  reviewedAt?: string;
  publishedAt?: string;
  revokedAt?: string;
  /** Historical / unvalidated imports (e.g. Didban) */
  validity?: "authoritative" | "available_unvalidated" | "unknown";
};

export type KnowledgeDoc = {
  id: string;
  source: KnowledgeSource;
  title: string;
  text: string;
  tags: string[];
  /** Apps that can use this doc; empty / ["*"] = all apps */
  appIds?: string[];
  /** Document-category ACL (empty = unrestricted within app scope) */
  categoryIds?: string[];
  governance: KnowledgeGovernance;
  meta?: Record<string, string>;
};

export type RetrievedChunk = {
  doc: KnowledgeDoc;
  score: number;
};

/** Structured citation returned with answers (RFP-grade fields when present). */
export type AnswerCitation = {
  id: string;
  title: string;
  source: KnowledgeSource;
  score: number;
  documentNumber?: string;
  issuer?: string;
  version?: string;
  date?: string;
  status: KnowledgeLifecycleStatus;
  validity?: KnowledgeGovernance["validity"];
  excerpt?: string;
};

export type ChatRole = "user" | "assistant" | "system" | "agent";

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
  sources?: AnswerCitation[];
  confidence?: number;
};

export type SessionStatus = "bot" | "waiting_agent" | "with_agent" | "closed";

/** How handed-off chats reach live operators */
export type DistributionMode = "shared_queue" | "least_loaded" | "manual_only";

export type AgentRole = "admin" | "supervisor" | "agent" | "viewer";

export type AccessPermission =
  | "viewQueue"
  | "claimConversation"
  | "assignConversation"
  | "replyConversation"
  | "closeConversation"
  | "manageTeam"
  | "manageDepartment"
  | "manageSettings";

export type MemberAccess = Record<AccessPermission, boolean>;

export type Department = {
  id: string;
  name: string;
  description?: string;
  /** When true, bot answers this department's chats and hands off to its members */
  aiEnabled?: boolean;
  /** Colleague ids that belong to this department (can overlap across departments) */
  memberIds?: string[];
};

export type Team = {
  id: string;
  departmentId: string;
  name: string;
  description?: string;
};

export type LiveAgent = {
  id: string;
  name: string;
  departmentId: string;
  teamId: string;
  email?: string;
  /** Available for automatic assignment */
  online: boolean;
  role: AgentRole;
  access: MemberAccess;
  /** Soft-deleted operators stay recoverable */
  deleted?: boolean;
};

export type BusinessDayHours = {
  enabled: boolean;
  start: string;
  end: string;
};

export type BusinessHours = {
  enabled: boolean;
  timezone: string;
  days: Record<
    "sat" | "sun" | "mon" | "tue" | "wed" | "thu" | "fri",
    BusinessDayHours
  >;
};

export type RoutingSettings = {
  distributionMode: DistributionMode;
  /** Max open chats per operator before auto-distribution skips them (1–50) */
  maxOpenChatsPerAgent?: number;
  businessHours?: BusinessHours;
};

export type ChatSession = {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: SessionStatus;
  messages: ChatMessage[];
  userLabel?: string;
  appId?: string;
  agentId?: string;
  agentName?: string;
  departmentId?: string;
  departmentName?: string;
  teamId?: string;
  teamName?: string;
  /** How this conversation was assigned */
  assignedBy?: "manual" | "automatic" | "claim";
};

export type ChatApiResponse = {
  sessionId: string;
  message: ChatMessage;
  status: SessionStatus;
  handoffSuggested: boolean;
};
