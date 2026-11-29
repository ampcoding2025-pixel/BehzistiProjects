export type CauseStatus = "hypothesis" | "verified" | "rejected";

export type FishboneEvidence = {
  id: string;
  kind: "observation" | "association" | "document" | "note";
  claim: string;
  support?: string;
  sourceRef?: string;
};

export type FishboneCause = {
  id: string;
  text: string;
  status: CauseStatus;
  evidence?: string;
  evidenceItems?: FishboneEvidence[];
  strength?: "high" | "medium" | "low";
  sourceAgent?: string;
  linkedFindingIds?: string[];
  departmentId?: number | null;
  departmentName?: string | null;
};

export type FishboneCategory = {
  id: string;
  name: string;
  description?: string;
  causes: FishboneCause[];
};

export type FishboneDiagramModel = {
  id?: string;
  investigationId?: string | null;
  kpiId?: string | null;
  problem: string;
  categories: FishboneCategory[];
  epistemicNote?: string;
  updatedAt?: string;
};

export const STATUS_COLORS: Record<CauseStatus, string> = {
  hypothesis: "#D97706",
  verified: "#16A34A",
  rejected: "#DC2626",
};
