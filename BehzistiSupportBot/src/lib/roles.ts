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
      };
    case "agent":
      return {
        viewQueue: true,
        claimConversation: true,
        assignConversation: false,
        replyConversation: true,
        closeConversation: true,
        manageTeam: false,
        manageDepartment: false,
        manageSettings: false,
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
      };
  }
}

export function normalizeAccess(input?: Partial<MemberAccess> | null): MemberAccess {
  const base = accessForRole("agent");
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
