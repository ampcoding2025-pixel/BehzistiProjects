import sql from "mssql";
import {
  fetchArmaghanPersonByNid,
  fetchRandomArmaghanPersonSummary,
  type ArmaghanPersonSummary,
} from "@/lib/armaghan/person";
import {
  getConfiguredArmaghanDatabaseName,
  getConfiguredArmaghanServerIp,
} from "@/lib/didban-sources";

export type ArmaghanStoryEvent = {
  at: string; // ISO-ish sortable
  kind: string;
  titleFa: string;
  titleEn: string;
  detailFa: string;
  detailEn: string;
};

export type ArmaghanPersonStory = {
  person: ArmaghanPersonSummary;
  events: ArmaghanStoryEvent[];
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
    requestTimeout: 60_000,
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

function toIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  const s = String(value).trim();
  if (!s) return null;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString();
  return s;
}

function faDate(iso: string | null): string {
  if (!iso) return "تاریخ نامشخص";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleDateString("fa-IR");
  } catch {
    return iso.slice(0, 10);
  }
}

function enDate(iso: string | null): string {
  if (!iso) return "unknown date";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

async function loadTimeline(personId: number): Promise<ArmaghanStoryEvent[]> {
  const pool = await getPool();
  const events: ArmaghanStoryEvent[] = [];

  const personReq = pool.request();
  personReq.input("pid", sql.BigInt, personId);
  const personRs = await personReq.query(`
    SELECT RegistrationDateTime, AcceptandeDateTime, BirthDate, IsDead, IsDisabled, IsVerifiedBySABT
    FROM dbo.Person WITH (NOLOCK) WHERE ID = @pid
  `);
  const prow = personRs.recordset?.[0] as Record<string, unknown> | undefined;
  if (prow) {
    const reg = toIso(prow.RegistrationDateTime);
    if (reg) {
      events.push({
        at: reg,
        kind: "person_registered",
        titleFa: "ثبت فرد در ارمغان",
        titleEn: "Person registered in Armaghan",
        detailFa: `پرونده هویتی در سامانه ثبت شد${prow.IsVerifiedBySABT ? " (تأیید ثبت‌احوال)" : ""}.`,
        detailEn: `Identity record created${prow.IsVerifiedBySABT ? " (SABT verified)" : ""}.`,
      });
    }
    const acc = toIso(prow.AcceptandeDateTime);
    if (acc) {
      events.push({
        at: acc,
        kind: "person_accepted",
        titleFa: "پذیرش رکورد فرد",
        titleEn: "Person record accepted",
        detailFa: "رکورد فرد توسط پذیرنده تأیید شد.",
        detailEn: "Person record was accepted.",
      });
    }
    if (prow.IsDisabled) {
      events.push({
        at: reg || "1970-01-02T00:00:00.000Z",
        kind: "disability_flag",
        titleFa: "وضعیت معلولیت",
        titleEn: "Disability flag",
        detailFa: "پرچم معلولیت روی پرونده فرد فعال است.",
        detailEn: "Disability flag is set on the person record.",
      });
    }
    if (prow.IsDead) {
      events.push({
        at: "2099-01-01T00:00:00.000Z",
        kind: "deceased",
        titleFa: "فوت",
        titleEn: "Deceased",
        detailFa: "وضعیت فوت‌شده روی پرونده ثبت شده است.",
        detailEn: "Person is marked deceased.",
      });
    }
  }

  const docReq = pool.request();
  docReq.input("pid", sql.BigInt, personId);
  const docs = await docReq.query(`
    SELECT TOP 40
      MIN(d.RegistrationDateTime) AS At,
      ISNULL(c.Title, N'بدون دسته') AS Title,
      COUNT(*) AS Cnt
    FROM dbo.PersonDocuments d WITH (NOLOCK)
    LEFT JOIN dbo.PersonDocumentCategories c WITH (NOLOCK) ON c.Id = d.Category_Id
    WHERE d.Person_Id = @pid
    GROUP BY CAST(d.RegistrationDateTime AS date), c.Title
    ORDER BY MIN(d.RegistrationDateTime)
  `);
  for (const row of docs.recordset || []) {
    const r = row as { At?: unknown; Title?: string; Cnt?: number };
    const at = toIso(r.At);
    if (!at) continue;
    const cnt = Number(r.Cnt || 0);
    const title = String(r.Title || "بدون دسته");
    events.push({
      at,
      kind: "document",
      titleFa: "بارگذاری مدرک",
      titleEn: "Document uploaded",
      detailFa: `${cnt.toLocaleString("fa-IR")} مورد در دسته «${title}».`,
      detailEn: `${cnt} file(s) in category “${title}”.`,
    });
  }

  const picReq = pool.request();
  picReq.input("pid", sql.BigInt, personId);
  const pics = await picReq.query(`
    SELECT TOP 5 RegistrtionDateTime AS At
    FROM dbo.PersonPicture WITH (NOLOCK)
    WHERE PersonId = @pid
    ORDER BY RegistrtionDateTime
  `);
  for (const row of pics.recordset || []) {
    const at = toIso((row as { At?: unknown }).At);
    if (!at) continue;
    events.push({
      at,
      kind: "photo",
      titleFa: "ثبت عکس فرد",
      titleEn: "Person photo",
      detailFa: "تصویر پرسنلی در پرونده ذخیره شد.",
      detailEn: "Portrait photo stored on the dossier.",
    });
  }

  const socialReq = pool.request();
  socialReq.input("pid", sql.BigInt, personId);
  const socials = await socialReq.query(`
    SELECT TOP 20
      s.RegistrationDateTime,
      s.FolderCreationDate,
      s.ReceptionDate,
      s.FolderNumber,
      k.SocialFolderKindTitle
    FROM dbo.SocialFolder s WITH (NOLOCK)
    LEFT JOIN dbo.SocialFolderKind k WITH (NOLOCK)
      ON k.SocialFolderKindId = s.SocialFolderKindId
    WHERE s.PersonId = @pid
    ORDER BY ISNULL(s.FolderCreationDate, s.RegistrationDateTime)
  `);
  for (const row of socials.recordset || []) {
    const r = row as Record<string, unknown>;
    const at =
      toIso(r.FolderCreationDate) ||
      toIso(r.ReceptionDate) ||
      toIso(r.RegistrationDateTime);
    if (!at) continue;
    const kind = String(r.SocialFolderKindTitle || "اجتماعی");
    const num = r.FolderNumber ? String(r.FolderNumber) : "";
    events.push({
      at,
      kind: "social_folder",
      titleFa: "پرونده اجتماعی",
      titleEn: "Social folder",
      detailFa: `تشکیل پرونده «${kind}»${num ? ` · شماره ${num}` : ""}.`,
      detailEn: `Social folder “${kind}” opened${num ? ` · #${num}` : ""}.`,
    });
  }

  const rehabReq = pool.request();
  rehabReq.input("pid", sql.BigInt, personId);
  const rehabs = await rehabReq.query(`
    SELECT TOP 20
      RegistrationDate,
      FolderCreationDate,
      FolderId,
      IsClosed,
      LastUpdateTime,
      Description
    FROM dbo.Rehabilitation WITH (NOLOCK)
    WHERE PersonId = @pid
    ORDER BY ISNULL(FolderCreationDate, RegistrationDate)
  `);
  for (const row of rehabs.recordset || []) {
    const r = row as Record<string, unknown>;
    const at = toIso(r.FolderCreationDate) || toIso(r.RegistrationDate);
    if (!at) continue;
    const closed = Boolean(r.IsClosed);
    events.push({
      at,
      kind: "rehab",
      titleFa: closed ? "پرونده توانبخشی (بسته)" : "پرونده توانبخشی (باز)",
      titleEn: closed ? "Rehab folder (closed)" : "Rehab folder (open)",
      detailFa: `شناسه پوشه: ${String(r.FolderId || "—")}${r.Description ? ` · ${String(r.Description)}` : ""}.`,
      detailEn: `Folder id: ${String(r.FolderId || "—")}${r.Description ? ` · ${String(r.Description)}` : ""}.`,
    });
    const upd = toIso(r.LastUpdateTime);
    if (upd && upd !== at) {
      events.push({
        at: upd,
        kind: "rehab_update",
        titleFa: "به‌روزرسانی توانبخشی",
        titleEn: "Rehab update",
        detailFa: closed ? "وضعیت بسته ثبت/به‌روز شد." : "پرونده توانبخشی به‌روز شد.",
        detailEn: closed ? "Closed status recorded/updated." : "Rehab folder updated.",
      });
    }
  }

  const xferReq = pool.request();
  xferReq.input("pid", sql.BigInt, personId);
  const xferts = await xferReq.query(`
    SELECT TOP 15 RegistrationDateTime, FromCenterId, ToCenterId, Detail
    FROM dbo.RehabilationFolderTransfer WITH (NOLOCK)
    WHERE PersonId = @pid
    ORDER BY RegistrationDateTime
  `);
  for (const row of xferts.recordset || []) {
    const r = row as Record<string, unknown>;
    const at = toIso(r.RegistrationDateTime);
    if (!at) continue;
    events.push({
      at,
      kind: "rehab_transfer",
      titleFa: "انتقال پرونده توانبخشی",
      titleEn: "Rehab folder transfer",
      detailFa: `از مرکز ${String(r.FromCenterId || "—")} به ${String(r.ToCenterId || "—")}${r.Detail ? ` · ${String(r.Detail)}` : ""}.`,
      detailEn: `From center ${String(r.FromCenterId || "—")} to ${String(r.ToCenterId || "—")}${r.Detail ? ` · ${String(r.Detail)}` : ""}.`,
    });
  }

  const reqReq = pool.request();
  reqReq.input("pid", sql.BigInt, personId);
  const mreqs = await reqReq.query(`
    SELECT TOP 30
      r.RegistrationDateTime,
      r.AcceptanceDateTime,
      r.FromDate,
      r.UniverseSubsidy,
      r.LocalSubsidy,
      r.IsFinal,
      r.Detail,
      s.MakeOverSupplyLocationTitle
    FROM dbo.MakeOverRequest r WITH (NOLOCK)
    LEFT JOIN dbo.MakeOverSupplyLocation s WITH (NOLOCK)
      ON s.MakeOverSupplyLocationId = r.MakeOverSupplyLocationId
    WHERE r.PersonId = @pid
    ORDER BY r.RegistrationDateTime
  `);
  for (const row of mreqs.recordset || []) {
    const r = row as Record<string, unknown>;
    const at = toIso(r.RegistrationDateTime) || toIso(r.AcceptanceDateTime);
    if (!at) continue;
    const supply = String(r.MakeOverSupplyLocationTitle || "یارانه");
    const uni = Number(r.UniverseSubsidy || 0);
    events.push({
      at,
      kind: "makeover_request",
      titleFa: "درخواست یارانه (MakeOver)",
      titleEn: "MakeOver subsidy request",
      detailFa: `${supply} · مبلغ کشوری ${uni.toLocaleString("fa-IR")}${r.IsFinal ? " · نهایی‌شده" : ""}${r.Detail ? ` · ${String(r.Detail)}` : ""}.`,
      detailEn: `${supply} · universe ${uni.toLocaleString("en-US")}${r.IsFinal ? " · finalized" : ""}${r.Detail ? ` · ${String(r.Detail)}` : ""}.`,
    });
  }

  const moReq = pool.request();
  moReq.input("pid", sql.BigInt, personId);
  const mos = await moReq.query(`
    SELECT TOP 30
      m.RegistrationDateTime,
      m.FromDate,
      m.UniverseSubsidy,
      m.LocalSubsidy,
      s.MakeOverSupplyLocationTitle
    FROM dbo.MakeOver m WITH (NOLOCK)
    LEFT JOIN dbo.MakeOverSupplyLocation s WITH (NOLOCK)
      ON s.MakeOverSupplyLocationId = m.MakeOverSupplyLocationId
    WHERE m.PersonId = @pid
    ORDER BY ISNULL(m.FromDate, m.RegistrationDateTime)
  `);
  for (const row of mos.recordset || []) {
    const r = row as Record<string, unknown>;
    const at = toIso(r.FromDate) || toIso(r.RegistrationDateTime);
    if (!at) continue;
    const supply = String(r.MakeOverSupplyLocationTitle || "یارانه");
    const uni = Number(r.UniverseSubsidy || 0);
    events.push({
      at,
      kind: "makeover",
      titleFa: "برقراری/ثبت یارانه MakeOver",
      titleEn: "MakeOver subsidy row",
      detailFa: `${supply} از تاریخ مربوط · مبلغ کشوری ${uni.toLocaleString("fa-IR")}.`,
      detailEn: `${supply} · universe ${uni.toLocaleString("en-US")}.`,
    });
  }

  const payReq = pool.request();
  payReq.input("pid", sql.BigInt, personId);
  const pays = await payReq.query(`
    SELECT TOP 25
      t.Id AS TxnId,
      t.Title,
      t.Date AS TxnDate,
      MIN(p.RegistrationDateTime) AS FirstPayedAt,
      COUNT(*) AS RowCnt,
      SUM(ISNULL(p.UniverseSubsidy, 0)) AS SubsidySum,
      MAX(CASE WHEN NULLIF(LTRIM(RTRIM(t.Key2)), '') IS NOT NULL THEN 1 ELSE 0 END) AS HasList,
      MAX(CASE WHEN NULLIF(LTRIM(RTRIM(t.Key3)), '') IS NOT NULL THEN 1 ELSE 0 END) AS HasBank
    FROM dbo.PayedMakeOvers p WITH (NOLOCK)
    INNER JOIN dbo.MakeOverTransactions t WITH (NOLOCK) ON t.Id = p.TransactionId
    WHERE p.PersonId = @pid
    GROUP BY t.Id, t.Title, t.Date
    ORDER BY ISNULL(t.Date, MIN(p.RegistrationDateTime))
  `);
  for (const row of pays.recordset || []) {
    const r = row as Record<string, unknown>;
    const at = toIso(r.TxnDate) || toIso(r.FirstPayedAt);
    if (!at) continue;
    const stage = Number(r.HasBank)
      ? "بانک انجام‌شده"
      : Number(r.HasList)
        ? "لیست افراد آماده‌شده"
        : "محاسبه در تراکنش";
    const stageEn = Number(r.HasBank)
      ? "bank done"
      : Number(r.HasList)
        ? "person list ready"
        : "calculated in txn";
    events.push({
      at,
      kind: "payed_makeover",
      titleFa: "حضور در تراکنش یارانه",
      titleEn: "Included in subsidy transaction",
      detailFa: `تراکنش ${Number(r.TxnId).toLocaleString("fa-IR")} · ${String(r.Title || "").slice(0, 80)} · ${Number(r.RowCnt || 0).toLocaleString("fa-IR")} ردیف · جمع ${Number(r.SubsidySum || 0).toLocaleString("fa-IR")} · مرحله: ${stage}.`,
      detailEn: `Txn ${r.TxnId} · ${String(r.Title || "").slice(0, 80)} · ${r.RowCnt} row(s) · sum ${Number(r.SubsidySum || 0).toLocaleString("en-US")} · ${stageEn}.`,
    });
  }

  const cpReq = pool.request();
  cpReq.input("pid", sql.BigInt, personId);
  const cps = await cpReq.query(`
    SELECT TOP 30
      StartDate, EndDate, RegistrationDate, Money, FamilyCount, IsActive, AccountNumber
    FROM dbo.ContinusPayment WITH (NOLOCK)
    WHERE PersonId = @pid
    ORDER BY ISNULL(StartDate, RegistrationDate)
  `);
  for (const row of cps.recordset || []) {
    const r = row as Record<string, unknown>;
    const at = toIso(r.StartDate) || toIso(r.RegistrationDate);
    if (!at) continue;
    const active = Boolean(r.IsActive);
    const money = Number(r.Money || 0);
    const end = toIso(r.EndDate);
    events.push({
      at,
      kind: "continus",
      titleFa: active ? "برقراری مستمری (فعال)" : "ثبت مستمری",
      titleEn: active ? "Continuous pension (active)" : "Continuous pension recorded",
      detailFa: `مبلغ ${money.toLocaleString("fa-IR")} · بعد خانوار ${Number(r.FamilyCount || 0).toLocaleString("fa-IR")}${end ? ` · پایان ${faDate(end)}` : ""}.`,
      detailEn: `Amount ${money.toLocaleString("en-US")} · family ${r.FamilyCount || 0}${end ? ` · end ${enDate(end)}` : ""}.`,
    });
  }

  events.sort((a, b) => a.at.localeCompare(b.at));
  return events;
}

export async function buildArmaghanPersonStory(opts: {
  nationalId?: string | null;
  random?: boolean;
}): Promise<ArmaghanPersonStory> {
  const person = opts.nationalId
    ? await fetchArmaghanPersonByNid(opts.nationalId)
    : await fetchRandomArmaghanPersonSummary();

  if (person.source !== "armaghan" || !person.personId) {
    return {
      person,
      events: [],
      source: "unavailable",
      note: person.note,
    };
  }

  try {
    const events = await loadTimeline(person.personId);
    return { person, events, source: "armaghan" };
  } catch (error) {
    return {
      person,
      events: [],
      source: "armaghan",
      note:
        error instanceof Error
          ? `خلاصه آماده شد ولی خط زمانی کامل نشد: ${error.message}`
          : "خلاصه آماده شد ولی خط زمانی کامل نشد.",
    };
  }
}

function narrativeFa(story: ArmaghanPersonStory): string {
  const p = story.person;
  const name =
    [p.firstName, p.lastName].filter(Boolean).join(" ").trim() || "بدون نام";
  const lines: string[] = [
    `گزارش داستانی پرونده ارمغان (فقط‌خواندنی)`,
    ``,
    `هویت: ${name} · کد ملی ${p.nid} · PersonId ${p.personId.toLocaleString("fa-IR")}`,
    `وضعیت: ${p.isDead ? "فوت‌شده" : "در قید حیات"}${p.isDisabled ? " · دارای پرچم معلولیت" : ""}`,
    `جمع مدارک ${p.docCount.toLocaleString("fa-IR")} · عکس ${p.picCount.toLocaleString("fa-IR")} · اجتماعی ${p.socialFolderCount.toLocaleString("fa-IR")} · توانبخشی ${p.rehabCount.toLocaleString("fa-IR")} (باز ${p.rehabOpenCount.toLocaleString("fa-IR")}) · مستمری فعال ${p.continusActiveCount.toLocaleString("fa-IR")} · یارانه MakeOver ${p.makeOverCount.toLocaleString("fa-IR")}`,
    ``,
  ];

  if (!story.events.length) {
    lines.push(
      `تاریخچه رویداد ثبت‌شده‌ای برای روایت پیدا نشد؛ فقط آمار بالا در دسترس است.`,
    );
    if (story.note) lines.push(``, `یادداشت: ${story.note}`);
    return lines.join("\n");
  }

  lines.push(`داستان به‌ترتیب زمان:`);
  lines.push(``);

  const first = story.events[0];
  lines.push(
    `۱) ${faDate(first.at)} — ${first.titleFa}: ${first.detailFa}`,
  );

  let n = 2;
  for (const ev of story.events.slice(1)) {
    lines.push(
      `${n.toLocaleString("fa-IR")}) ${faDate(ev.at)} — ${ev.titleFa}: ${ev.detailFa}`,
    );
    n += 1;
    if (n > 45) {
      lines.push(
        `… و ${(story.events.length - 44).toLocaleString("fa-IR")} رویداد دیگر در پایگاه هست که برای خوانایی کوتاه شد.`,
      );
      break;
    }
  }

  lines.push(``);
  lines.push(`جمع‌بندی روایی:`);
  const hasRehab = story.events.some((e) => e.kind.startsWith("rehab"));
  const hasSocial = story.events.some((e) => e.kind === "social_folder");
  const hasPension = story.events.some((e) => e.kind === "continus");
  const hasYarane = story.events.some(
    (e) =>
      e.kind === "makeover" ||
      e.kind === "makeover_request" ||
      e.kind === "payed_makeover",
  );
  const parts: string[] = [];
  parts.push(
    `فرد ابتدا در ارمغان شناسایی/ثبت شده و مدارک لازم در پرونده‌اش انباشته شده است`,
  );
  if (hasSocial) parts.push(`پرونده اجتماعی برایش تشکیل شده`);
  if (hasRehab) parts.push(`مسیر توانبخشی را طی کرده است`);
  if (hasPension) parts.push(`مستمری برایش ثبت/برقرار شده`);
  if (hasYarane) parts.push(`در جریان یارانه مراکز (MakeOver) دیده می‌شود`);
  lines.push(parts.join("؛ ") + ".");

  if (story.note) {
    lines.push(``, `یادداشت: ${story.note}`);
  }
  lines.push(
    ``,
    `می‌توانید درباره همین فرد بپرسید (مدارک، مستمری، یارانه، توانبخشی، …).`,
  );
  return lines.join("\n");
}

function narrativeEn(story: ArmaghanPersonStory): string {
  const p = story.person;
  const name =
    [p.firstName, p.lastName].filter(Boolean).join(" ").trim() || "(no name)";
  const lines: string[] = [
    `Armaghan person story report (read-only)`,
    ``,
    `Identity: ${name} · NID ${p.nid} · PersonId ${p.personId}`,
    `Status: ${p.isDead ? "deceased" : "alive"}${p.isDisabled ? " · disability flag" : ""}`,
    `Docs ${p.docCount} · photos ${p.picCount} · social ${p.socialFolderCount} · rehab ${p.rehabCount} (open ${p.rehabOpenCount}) · active pension ${p.continusActiveCount} · MakeOver ${p.makeOverCount}`,
    ``,
    `Chronological story:`,
    ``,
  ];
  let n = 1;
  for (const ev of story.events.slice(0, 45)) {
    lines.push(`${n}) ${enDate(ev.at)} — ${ev.titleEn}: ${ev.detailEn}`);
    n += 1;
  }
  if (story.events.length > 45) {
    lines.push(`… ${story.events.length - 45} more events truncated.`);
  }
  lines.push(
    ``,
    `Ask follow-ups about this person (documents, pension, MakeOver, rehab, …).`,
  );
  return lines.join("\n");
}

export function formatArmaghanPersonStory(
  story: ArmaghanPersonStory,
  locale: "fa" | "en",
): string {
  if (story.source === "unavailable" || !story.person.personId) {
    return locale === "en"
      ? `Could not build an Armaghan person story.${story.note ? ` (${story.note})` : ""}`
      : `نتوانستم گزارش داستانی پرونده ارمغان را بسازم.${story.note ? `\n\nجزئیات: ${story.note}` : ""}`;
  }
  return locale === "en" ? narrativeEn(story) : narrativeFa(story);
}
