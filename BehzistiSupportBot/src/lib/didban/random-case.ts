import {
  fetchRandomDidbanLiveCase,
  listDidbanSubjectCategories,
  type DidbanSubjectCategory,
} from "@/lib/didban/sql";
import type { TaxonomyPathAnalysis } from "@/lib/didban/taxonomy-path";

export type { DidbanSubjectCategory };

export type DidbanCaseSample = {
  caseId: string;
  cookieId: number;
  /** CookieTrackingNo — citizen کد پیگیری */
  trackingNo?: string;
  inquiryText: string;
  /** Final Cookie taxonomy (SubjectClass · Subject). */
  didbanTaxonomy: string;
  taxonomyTree?: string;
  subjectClassName?: string;
  subjectName?: string;
  subjectGroupName?: string;
  subjectNatureName?: string;
  zoneName?: string;
  departmentName?: string;
  visitorName: string;
  visitorContact: string;
  nationalCode?: string;
  requestDate?: string;
  taxonomyPath?: TaxonomyPathAnalysis;
  source: "live-sql";
};

/**
 * Always from live DidehbanDb via read-only SQL — never FAQ / seed / demo.
 */
export async function fetchRandomDidbanCase(opts?: {
  subjectName?: string;
}): Promise<DidbanCaseSample> {
  const live = await fetchRandomDidbanLiveCase(opts);
  return {
    caseId: `c-${live.cookieId}`,
    cookieId: live.cookieId,
    trackingNo: live.trackingNo,
    inquiryText: live.inquiryText,
    didbanTaxonomy: live.didbanTaxonomy,
    taxonomyTree: live.taxonomyTree,
    subjectClassName: live.subjectClassName,
    subjectName: live.subjectName,
    subjectGroupName: live.subjectGroupName,
    subjectNatureName: live.subjectNatureName,
    zoneName: live.zoneName,
    departmentName: live.departmentName,
    visitorName: live.visitorName,
    visitorContact: live.visitorContact,
    nationalCode: live.nationalCode,
    requestDate: live.requestDate,
    taxonomyPath: live.taxonomyPath,
    source: "live-sql",
  };
}

export async function fetchDidbanSubjectCategories(
  limit = 60,
  months = 24,
): Promise<DidbanSubjectCategory[]> {
  return listDidbanSubjectCategories(limit, months);
}
