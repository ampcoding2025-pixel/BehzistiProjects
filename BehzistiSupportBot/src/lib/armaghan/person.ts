import sql from "mssql";
import {
  getConfiguredArmaghanDatabaseName,
  getConfiguredArmaghanServerIp,
} from "@/lib/didban-sources";

export type ArmaghanPersonSummary = {
  personId: number;
  nid: string;
  firstName: string | null;
  lastName: string | null;
  isDead: boolean;
  isDisabled: boolean | null;
  cityId: number | null;
  docCount: number;
  picCount: number;
  socialFolderCount: number;
  rehabCount: number;
  rehabOpenCount: number;
  makeOverCount: number;
  makeOverRequestCount: number;
  continusActiveCount: number;
  continusTotalCount: number;
  payedMakeOverCount: number;
  topDocCategories: Array<{ title: string; count: number }>;
  source: "armaghan" | "unavailable";
  note?: string;
};

type Pool = sql.ConnectionPool;
let poolPromise: Promise<Pool> | null = null;

function decodeSqlPassword(): string {
  for (const key of [
    "ARMAGHAN_SQL_PASSWORD_B64",
    "PAYDISK_SQL_PASSWORD_B64",
  ] as const) {
    const b64 = String(process.env[key] || "").trim();
    if (!b64) continue;
    try {
      const decoded = Buffer.from(b64, "base64").toString("utf8");
      if (decoded) return decoded;
    } catch {
      /* next */
    }
  }
  let plain = String(
    process.env.ARMAGHAN_SQL_PASSWORD || process.env.PAYDISK_SQL_PASSWORD || "",
  ).trim();
  plain = plain.replace(/^['"]|['"]$/g, "");
  plain = plain.replace(/\\\$/g, "$").replace(/\$\$/g, "$");
  return plain;
}

function sqlConfig(): sql.config {
  const user = String(
    process.env.ARMAGHAN_SQL_USER || process.env.PAYDISK_SQL_USER || "",
  ).trim();
  const password = decodeSqlPassword();
  const port = Number(
    process.env.ARMAGHAN_SQL_PORT || process.env.PAYDISK_SQL_PORT || 1433,
  );
  if (!user || !password) {
    throw new Error(
      "ARMAGHAN_SQL_USER / ARMAGHAN_SQL_PASSWORD_B64 are not configured.",
    );
  }
  return {
    server: getConfiguredArmaghanServerIp(),
    port: Number.isFinite(port) ? port : 1433,
    database: getConfiguredArmaghanDatabaseName(),
    user,
    password,
    options: {
      encrypt: process.env.ARMAGHAN_SQL_ENCRYPT === "true",
      trustServerCertificate: process.env.ARMAGHAN_SQL_TRUST_CERT !== "false",
      enableArithAbort: true,
    },
    pool: { max: 3, min: 0, idleTimeoutMillis: 30_000 },
    requestTimeout: 45_000,
    connectionTimeout: 12_000,
  };
}

async function getPool(): Promise<Pool> {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(sqlConfig())
      .connect()
      .catch((err) => {
        poolPromise = null;
        throw err;
      });
  }
  return poolPromise;
}

function unavailable(
  note: string,
  partial?: Partial<ArmaghanPersonSummary>,
): ArmaghanPersonSummary {
  return {
    personId: 0,
    nid: "",
    firstName: null,
    lastName: null,
    isDead: false,
    isDisabled: null,
    cityId: null,
    docCount: 0,
    picCount: 0,
    socialFolderCount: 0,
    rehabCount: 0,
    rehabOpenCount: 0,
    makeOverCount: 0,
    makeOverRequestCount: 0,
    continusActiveCount: 0,
    continusTotalCount: 0,
    payedMakeOverCount: 0,
    topDocCategories: [],
    source: "unavailable",
    note,
    ...partial,
  };
}

async function loadPersonSummary(personId: number): Promise<ArmaghanPersonSummary> {
  const pool = await getPool();
  const req = pool.request();
  req.input("pid", sql.BigInt, personId);
  const personRs = await req.query(`
    SELECT
      p.ID AS PersonId,
      LTRIM(RTRIM(p.NID)) AS NID,
      p.FirstName,
      p.LastName,
      CAST(ISNULL(p.IsDead, 0) AS bit) AS IsDead,
      CAST(p.IsDisabled AS bit) AS IsDisabled,
      p.CityWhereLiveId,
      (SELECT COUNT(*) FROM dbo.PersonDocuments d WITH (NOLOCK) WHERE d.Person_Id = p.ID) AS DocCount,
      (SELECT COUNT(*) FROM dbo.PersonPicture pp WITH (NOLOCK) WHERE pp.PersonId = p.ID) AS PicCount,
      (SELECT COUNT(*) FROM dbo.SocialFolder s WITH (NOLOCK) WHERE s.PersonId = p.ID) AS SocialCount,
      (SELECT COUNT(*) FROM dbo.Rehabilitation r WITH (NOLOCK) WHERE r.PersonId = p.ID) AS RehabCount,
      (SELECT COUNT(*) FROM dbo.Rehabilitation r WITH (NOLOCK) WHERE r.PersonId = p.ID AND ISNULL(r.IsClosed, 0) = 0) AS RehabOpenCount,
      (SELECT COUNT(*) FROM dbo.MakeOver m WITH (NOLOCK) WHERE m.PersonId = p.ID) AS MakeOverCount,
      (SELECT COUNT(*) FROM dbo.MakeOverRequest mr WITH (NOLOCK) WHERE mr.PersonId = p.ID) AS MakeOverReqCount,
      (SELECT COUNT(*) FROM dbo.ContinusPayment c WITH (NOLOCK) WHERE c.PersonId = p.ID AND ISNULL(c.IsActive, 0) = 1) AS ContinusActive,
      (SELECT COUNT(*) FROM dbo.ContinusPayment c WITH (NOLOCK) WHERE c.PersonId = p.ID) AS ContinusTotal,
      (SELECT COUNT(*) FROM dbo.PayedMakeOvers pm WITH (NOLOCK) WHERE pm.PersonId = p.ID) AS PayedMakeOverCount
    FROM dbo.Person p WITH (NOLOCK)
    WHERE p.ID = @pid
  `);
  const row = personRs.recordset?.[0] as Record<string, unknown> | undefined;
  if (!row) {
    return unavailable("فردی با این شناسه در ارمغان پیدا نشد.", { personId });
  }

  const catReq = pool.request();
  catReq.input("pid", sql.BigInt, personId);
  const cats = await catReq.query(`
    SELECT TOP 8
      ISNULL(c.Title, N'بدون دسته') AS Title,
      COUNT(*) AS Cnt
    FROM dbo.PersonDocuments d WITH (NOLOCK)
    LEFT JOIN dbo.PersonDocumentCategories c WITH (NOLOCK) ON c.Id = d.Category_Id
    WHERE d.Person_Id = @pid
    GROUP BY c.Title
    ORDER BY COUNT(*) DESC
  `);

  return {
    personId: Number(row.PersonId),
    nid: String(row.NID || ""),
    firstName: row.FirstName != null ? String(row.FirstName) : null,
    lastName: row.LastName != null ? String(row.LastName) : null,
    isDead: Boolean(row.IsDead),
    isDisabled: row.IsDisabled == null ? null : Boolean(row.IsDisabled),
    cityId: row.CityWhereLiveId != null ? Number(row.CityWhereLiveId) : null,
    docCount: Number(row.DocCount || 0),
    picCount: Number(row.PicCount || 0),
    socialFolderCount: Number(row.SocialCount || 0),
    rehabCount: Number(row.RehabCount || 0),
    rehabOpenCount: Number(row.RehabOpenCount || 0),
    makeOverCount: Number(row.MakeOverCount || 0),
    makeOverRequestCount: Number(row.MakeOverReqCount || 0),
    continusActiveCount: Number(row.ContinusActive || 0),
    continusTotalCount: Number(row.ContinusTotal || 0),
    payedMakeOverCount: Number(row.PayedMakeOverCount || 0),
    topDocCategories: (cats.recordset || []).map((c) => ({
      title: String((c as { Title?: string }).Title || "بدون دسته"),
      count: Number((c as { Cnt?: number }).Cnt || 0),
    })),
    source: "armaghan",
  };
}

/** Random person who has at least one document (recent pool → random). */
export async function fetchRandomArmaghanPersonSummary(): Promise<ArmaghanPersonSummary> {
  try {
    const pool = await getPool();
    const pick = await pool.request().query(`
      SELECT TOP 1 x.Person_Id AS PersonId
      FROM (
        SELECT TOP 8000 d.Person_Id
        FROM dbo.PersonDocuments d WITH (NOLOCK)
        WHERE d.Person_Id IS NOT NULL
        ORDER BY d.Id DESC
      ) x
      ORDER BY NEWID()
    `);
    const personId = Number(pick.recordset?.[0]?.PersonId || 0);
    if (!personId) {
      return unavailable("فردی با مدرک در ارمغان برای نمونه تصادفی پیدا نشد.");
    }
    return loadPersonSummary(personId);
  } catch (error) {
    return unavailable(
      error instanceof Error ? error.message : "خواندن پایگاه ارمغان ناموفق بود.",
    );
  }
}

export async function fetchArmaghanPersonByNid(
  nid: string,
): Promise<ArmaghanPersonSummary> {
  const code = String(nid || "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/\D/g, "")
    .trim();
  if (code.length < 8 || code.length > 12) {
    return unavailable("کد ملی نامعتبر است (۸ تا ۱۲ رقم).");
  }
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input("nid", sql.NVarChar(15), code);
    const hit = await req.query(`
      SELECT TOP 1 p.ID AS PersonId
      FROM dbo.Person p WITH (NOLOCK)
      WHERE LTRIM(RTRIM(p.NID)) = @nid
    `);
    const personId = Number(hit.recordset?.[0]?.PersonId || 0);
    if (!personId) {
      return unavailable(`فردی با کد ملی داده‌شده در ارمغان یافت نشد.`, {
        nid: code,
      });
    }
    return loadPersonSummary(personId);
  } catch (error) {
    return unavailable(
      error instanceof Error ? error.message : "خواندن پایگاه ارمغان ناموفق بود.",
      { nid: code },
    );
  }
}

export function formatArmaghanPersonAnswer(
  p: ArmaghanPersonSummary,
  locale: "fa" | "en",
): string {
  if (p.source === "unavailable" || !p.personId) {
    return locale === "en"
      ? `Could not load an Armaghan person dossier.${p.note ? ` (${p.note})` : ""}`
      : `نتوانستم پرونده فرد را از ارمغان بخوانم.${p.note ? `\n\nجزئیات: ${p.note}` : ""}`;
  }

  const name =
    [p.firstName, p.lastName].filter(Boolean).join(" ").trim() ||
    (locale === "en" ? "(no name)" : "(بدون نام)");
  const cats =
    p.topDocCategories.length === 0
      ? locale === "en"
        ? "• (no documents)"
        : "• (مدرکی ثبت نشده)"
      : p.topDocCategories
          .map((c) =>
            locale === "en"
              ? `• ${c.title}: ${c.count}`
              : `• ${c.title}: ${c.count.toLocaleString("fa-IR")}`,
          )
          .join("\n");

  if (locale === "en") {
    return [
      `Armaghan person investigation (read-only summary):`,
      ``,
      `• National ID (NID): ${p.nid}`,
      `• PersonId: ${p.personId}`,
      `• Name: ${name}`,
      `• Deceased: ${p.isDead ? "yes" : "no"}`,
      `• Disabled flag: ${p.isDisabled == null ? "n/a" : p.isDisabled ? "yes" : "no"}`,
      `• Documents: ${p.docCount} · Photos: ${p.picCount}`,
      `• Social folders: ${p.socialFolderCount}`,
      `• Rehab folders: ${p.rehabCount} (open: ${p.rehabOpenCount})`,
      `• MakeOver rows: ${p.makeOverCount} · requests: ${p.makeOverRequestCount} · paid rows: ${p.payedMakeOverCount}`,
      `• Continuous pension records: ${p.continusTotalCount} (active: ${p.continusActiveCount})`,
      ``,
      `Top document categories:`,
      cats,
      ``,
      `Ask follow-ups about this person (docs, pension, MakeOver, …).`,
    ].join("\n");
  }

  return [
    `خلاصه تحقیق پرونده فرد در ارمغان (فقط‌خواندنی):`,
    ``,
    `• کد ملی: ${p.nid}`,
    `• شناسه فرد (PersonId): ${p.personId.toLocaleString("fa-IR")}`,
    `• نام: ${name}`,
    `• فوت‌شده: ${p.isDead ? "بله" : "خیر"}`,
    `• پرچم معلولیت: ${p.isDisabled == null ? "نامشخص" : p.isDisabled ? "بله" : "خیر"}`,
    `• تعداد مدارک: ${p.docCount.toLocaleString("fa-IR")} · عکس: ${p.picCount.toLocaleString("fa-IR")}`,
    `• پرونده اجتماعی: ${p.socialFolderCount.toLocaleString("fa-IR")}`,
    `• پرونده توانبخشی: ${p.rehabCount.toLocaleString("fa-IR")} (باز: ${p.rehabOpenCount.toLocaleString("fa-IR")})`,
    `• یارانه MakeOver: ${p.makeOverCount.toLocaleString("fa-IR")} · درخواست: ${p.makeOverRequestCount.toLocaleString("fa-IR")} · ردیف پرداختی: ${p.payedMakeOverCount.toLocaleString("fa-IR")}`,
    `• مستمری: ${p.continusTotalCount.toLocaleString("fa-IR")} (فعال: ${p.continusActiveCount.toLocaleString("fa-IR")})`,
    ``,
    `دسته‌های پرتکرار مدارک:`,
    cats,
    ``,
    `می‌توانید درباره همین فرد بپرسید (مدارک، مستمری، یارانه، …).`,
  ].join("\n");
}
