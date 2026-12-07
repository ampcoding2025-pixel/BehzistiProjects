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
