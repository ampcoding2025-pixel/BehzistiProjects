import type { UserRole } from "@/lib/types";

/** Normalize Persian/Arabic digits and trim — browsers often insert ۰–۹. */
export function normalizeLoginId(raw: string) {
  return raw
    .trim()
    .replace(/[\u200c\u200e\u200f\u202a-\u202e]/g, "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

export interface AllowlistUser {
  username: string;
  password: string;
  displayName: string;
  role: UserRole;
  localBypass?: boolean;
  hqUserId?: string;
  /** Optional org unit (e.g. مالی) — from HQ when known, else set on grant */
  department?: string;
}

/** Seeded into PayDiskPanel.dbo.PanelUser on first boot. */
export const DEFAULT_USERS: AllowlistUser[] = [
  {
    username: "set2360141422",
    password: "Set123456789",
    displayName: "ادمین ستاد",
    role: "admin",
    localBypass: true,
    hqUserId: "setad2360141422",
  },
  {
    username: "2360141422",
    password: "Set123456789",
    displayName: "ادمین ستاد",
    role: "admin",
    localBypass: true,
    hqUserId: "setad2360141422",
  },
  {
    username: "sazangishe",
    password: "",
    displayName: "سازن‌گیشه",
    role: "admin",
  },
  {
    username: "mirfatahi0061380814",
    password: "",
    displayName: "میرفتاحی",
    role: "admin",
  },
  {
    username: "amnpardaz",
    password: "",
    displayName: "امن‌پرداز",
    role: "admin",
  },
];
