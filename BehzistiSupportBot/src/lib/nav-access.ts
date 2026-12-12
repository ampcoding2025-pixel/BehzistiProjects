import type { MemberAccess } from "@/lib/types";

export type PanelNavId =
  | "launch-guide"
  | "overview"
  | "profile"
  | "skills"
  | "knowledge"
  | "governance"
  | "access"
  | "departments"
  | "playground"
  | "how-it-works"
  | "copilot"
  | "settings";

/**
 * Which panel routes a principal may open, based on LiveAgent access.
 * Bypassed (AUTH_REQUIRED=false) sees everything.
 */
export function canAccessNav(
  navId: PanelNavId,
  access: MemberAccess | null | undefined,
  opts?: { bypassed?: boolean; role?: string | null },
): boolean {
  if (opts?.bypassed) return true;
  const a = access;
  const role = (opts?.role || "").toLowerCase();
  const isAdmin = role === "admin";

  switch (navId) {
    case "overview":
    case "launch-guide":
    case "how-it-works":
      return true;
    case "knowledge":
    case "playground":
      return true;
    case "skills":
      return Boolean(a?.knowledgeReview || a?.knowledgeApprove || isAdmin);
    case "governance":
    case "access":
      return Boolean(
        a?.knowledgeReview ||
          a?.knowledgeApprove ||
          a?.knowledgePublish ||
          isAdmin,
      );
    case "departments":
      return Boolean(
        a?.manageTeam ||
          a?.manageDepartment ||
          a?.manageSettings ||
          a?.manageUsers ||
          isAdmin,
      );
    case "profile":
      return Boolean(a?.manageSettings || a?.knowledgePublish || isAdmin);
    case "settings":
      return Boolean(a?.manageSettings || isAdmin);
    case "copilot":
      return Boolean(a?.replyConversation || isAdmin);
    default:
      return false;
  }
}

export function departmentsTabAllowed(
  tab: "members" | "departments" | "distribution" | "hours" | "taxonomy",
  access: MemberAccess | null | undefined,
  opts?: { bypassed?: boolean; role?: string | null },
): boolean {
  if (opts?.bypassed || opts?.role === "admin") return true;
  const a = access;
  switch (tab) {
    case "members":
      return Boolean(a?.manageTeam || a?.manageDepartment || a?.manageUsers);
    case "departments":
      return Boolean(a?.manageDepartment || a?.manageTeam);
    case "taxonomy":
      return Boolean(
        a?.manageTeam ||
          a?.manageDepartment ||
          a?.replyConversation ||
          a?.manageSettings,
      );
    case "distribution":
    case "hours":
      return Boolean(a?.manageSettings);
    default:
      return false;
  }
}
