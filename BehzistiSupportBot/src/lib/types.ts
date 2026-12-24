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
  /** 0-based index within the parent doc after traditional chunking */
  chunkIndex?: number;
  /** Matched passage (preferred over full `doc.text` for answers/context) */
  chunkText?: string;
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
  /** Optional process chart (e.g. ICF commission workflow) */
  workflow?: import("@/lib/workflows").WorkflowChart | null;
  /** Live Didban request progress (passed / current / remaining steps) */
  requestProgress?: import("@/lib/didban/cookie-workflow").RequestProgress | null;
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
  | "manageSettings"
  /** Knowledge governance: edit drafts / OCR review */
  | "knowledgeReview"
  /** Knowledge governance: approve in_review → approved */
  | "knowledgeApprove"
  /** Knowledge governance: publish / deprecate / revoke */
  | "knowledgePublish"
  /** App admin: assign roles to SSO users */
  | "manageUsers";

export type MemberAccess = Record<AccessPermission, boolean>;

/**
 * One node in a department's organizational hierarchy.
 * Access/sharing cascades: ancestors see descendants' shared files;
 * sharing to a node grants that node and its subtree.
 */
export type DepartmentOrgNode = {
  id: string;
  parentId: string | null;
  name: string;
  /** Optional title/role label for this level (e.g. مدیر کل، کارشناس) */
  title?: string;
  /**
   * Org unit kind for chart shapes/colors
   * (ORGANIZATION | GENERAL_DEPT | DEPUTY | DEPARTMENT | OFFICE | GROUP | CENTER | …)
   */
  kind?: string;
  /** Agent / SSO keys assigned to this node */
  memberIds?: string[];
  /** Sort order among siblings */
  sortOrder?: number;
};

export type Department = {
  id: string;
  name: string;
  description?: string;
  /** When true, bot answers this department's chats and hands off to its members */
  aiEnabled?: boolean;
  /** Colleague ids that belong to this department (can overlap across departments) */
  memberIds?: string[];
  /** Organizational hierarchy for access & file sharing within the department */
  orgTree?: DepartmentOrgNode[];
};

export type Team = {
  id: string;
  departmentId: string;
  name: string;
  description?: string;
  /** Team admin agent/SSO keys (can share files for the team) */
  adminIds?: string[];
  /** Members (agent ids / SSO keys) */
  memberIds?: string[];
  /** Extra departments this cross-department team spans */
  linkedDepartmentIds?: string[];
};

/** Who a knowledge upload is shared with */
export type KnowledgeShareTarget = {
  /** `all` = every authenticated user can see the file */
  type: "user" | "team" | "role" | "department" | "org_node" | "all";
  id: string;
  label?: string;
  /** Owning department when type is org_node (for display + ACL resolve) */
  departmentId?: string;
  /** For org_node: grant this node only, or node+subtree (default subtree) */
  cascade?: "node" | "subtree" | "ancestors";
  sharedAt?: string;
  sharedBy?: string;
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
  /**
   * Bearer for public widget read/continue (Phase 1).
   * Required on GET/POST unless caller is an authenticated operator.
   */
  accessKey?: string;
  /** Runtime state for chat skills (collect, tickets, …) */
  skillState?: import("@/lib/skills/types").SessionSkillState;
};

export type ChatApiResponse = {
  sessionId: string;
  accessKey?: string;
  message: ChatMessage;
  status: SessionStatus;
  handoffSuggested: boolean;
};
