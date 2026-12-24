import type { AgentRole, MemberAccess } from "./types";

export const ACCESS_PERMISSIONS = [
  "viewQueue",
  "claimConversation",
  "assignConversation",
  "replyConversation",
  "closeConversation",
  "manageTeam",
  "manageDepartment",
  "manageSettings",
  "knowledgeReview",
  "knowledgeApprove",
  "knowledgePublish",
  "manageUsers",
] as const;

export const AGENT_ROLES: AgentRole[] = ["admin", "supervisor", "agent", "viewer"];

export const ROLE_LABELS_FA: Record<AgentRole, string> = {
  admin: "مدیر",
  supervisor: "سرپرست",
  agent: "کارشناس",
  viewer: "مشاهده‌گر",
};

export const ROLE_LABELS_EN: Record<AgentRole, string> = {
  admin: "Admin",
  supervisor: "Supervisor",
  agent: "Agent",
  viewer: "Viewer",
};

export const ACCESS_LABELS_FA: Record<keyof MemberAccess, string> = {
  viewQueue: "مشاهده صف",
  claimConversation: "پذیرش گفتگو",
  assignConversation: "ارجاع گفتگو",
  replyConversation: "پاسخ به گفتگو",
  closeConversation: "بستن گفتگو",
  manageTeam: "مدیریت تیم",
  manageDepartment: "مدیریت اداره",
  manageSettings: "تنظیمات توزیع",
  knowledgeReview: "بازبینی دانش",
  knowledgeApprove: "تأیید دانش",
  knowledgePublish: "انتشار دانش",
  manageUsers: "مدیریت کاربران/نقش‌ها",
};

export const ACCESS_LABELS_EN: Record<keyof MemberAccess, string> = {
  viewQueue: "View queue",
  claimConversation: "Claim conversation",
  assignConversation: "Assign conversation",
  replyConversation: "Reply to conversation",
  closeConversation: "Close conversation",
  manageTeam: "Manage team",
  manageDepartment: "Manage department",
  manageSettings: "Distribution settings",
  knowledgeReview: "Knowledge review",
  knowledgeApprove: "Knowledge approve",
  knowledgePublish: "Knowledge publish",
  manageUsers: "Manage users/roles",
};

export function accessForRole(role: AgentRole): MemberAccess {
  switch (role) {
    case "admin":
      return {
        viewQueue: true,
        claimConversation: true,
        assignConversation: true,
        replyConversation: true,
        closeConversation: true,
        manageTeam: true,
        manageDepartment: true,
        manageSettings: true,
        knowledgeReview: true,
        knowledgeApprove: true,
        knowledgePublish: true,
        manageUsers: true,
      };
    case "supervisor":
      return {
        viewQueue: true,
        claimConversation: true,
        assignConversation: true,
        replyConversation: true,
        closeConversation: true,
        manageTeam: true,
        manageDepartment: false,
        manageSettings: false,
        knowledgeReview: true,
        knowledgeApprove: true,
        knowledgePublish: true,
        manageUsers: false,
      };
    case "agent":
      return {
        viewQueue: true,
        claimConversation: true,
        assignConversation: false,
        replyConversation: true,
        closeConversation: true,
        manageTeam: true,
        manageDepartment: false,
        manageSettings: false,
        knowledgeReview: true,
        knowledgeApprove: false,
        knowledgePublish: false,
        manageUsers: false,
      };
    case "viewer":
    default:
      return {
        viewQueue: true,
        claimConversation: false,
        assignConversation: false,
        replyConversation: false,
        closeConversation: false,
        manageTeam: false,
        manageDepartment: false,
        manageSettings: false,
        knowledgeReview: false,
        knowledgeApprove: false,
        knowledgePublish: false,
        manageUsers: false,
      };
  }
}

export function normalizeAccess(
  input?: Partial<MemberAccess> | null,
  role: AgentRole = "agent",
): MemberAccess {
  const base = accessForRole(role);
  if (!input) return base;
  for (const key of ACCESS_PERMISSIONS) {
    if (typeof input[key] === "boolean") {
      base[key] = input[key]!;
    }
  }
  return base;
}

export function normalizeRole(value: unknown): AgentRole {
  return AGENT_ROLES.includes(value as AgentRole) ? (value as AgentRole) : "agent";
}

/** Higher number = broader file visibility (مدیر > سرپرست > کارشناس > مشاهده‌گر). */
export const ROLE_RANK: Record<AgentRole, number> = {
  viewer: 1,
  agent: 2,
  supervisor: 3,
  admin: 4,
};

export function roleRank(role: string | null | undefined): number {
  const n = normalizeRole(role || "viewer");
  return ROLE_RANK[n];
}

/** True when `userRole` is at least as privileged as `required`. */
export function roleAtLeast(
  userRole: string | null | undefined,
  required: AgentRole | string,
): boolean {
  return roleRank(userRole) >= roleRank(required);
}

/**
 * Role share cascade: a share to `agent` is visible to کارشناس + سرپرست + مدیر.
 * A share to `viewer` is visible to every role.
 */
export function roleShareGrantsAccess(
  userRole: string | null | undefined,
  sharedRoleId: string,
): boolean {
  const shared = String(sharedRoleId || "").trim().toLowerCase();
  if (!shared || !AGENT_ROLES.includes(shared as AgentRole)) return false;
  return roleAtLeast(userRole, shared as AgentRole);
}

/**
 * Upload hierarchy: higher roles see files uploaded by equal/lower roles.
 * مدیر sees همه؛ سرپرست sees کارشناس/مشاهده‌گر/خود؛ کارشناس sees کارشناس/مشاهده‌گر؛ مشاهده‌گر only مشاهده‌گر.
 */
export function canViewUploadByOwnerRole(
  viewerRole: string | null | undefined,
  ownerRole: string | null | undefined,
): boolean {
  if (!ownerRole) return false;
  return roleAtLeast(viewerRole, ownerRole);
}
