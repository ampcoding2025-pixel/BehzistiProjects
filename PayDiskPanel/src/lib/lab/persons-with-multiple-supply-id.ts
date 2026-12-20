/**
 * یارانه محل تأمین ۲: people who also have an open مستمری enrollment in
 * 37, 40, or 43 are moved to dbo.PersonsWithMultipleSupplyId and kept out of
 * the supply-2 pay draft, diskette, and main pay table.
 */
import { getReadPool, getWritePool, sql, targetAllowsWrites } from "@/lib/db/pool";
import { MOSTAMARI_TYPES } from "@/lib/mostamari/types";

export const YARANE_OVERLAP_SUPPLY_ID = 2;
export const MOSTAMARI_OVERLAP_SUPPLY_IDS = [37, 40, 43] as const;
export const PERSONS_WITH_MULTIPLE_SUPPLY_TABLE =
  "dbo.PersonsWithMultipleSupplyId";

const DRAFT = "dbo.PayedMakeOvers_Draft";
const LIVE = "dbo.PayedMakeOvers";
const SUPPLY_LIST = MOSTAMARI_OVERLAP_SUPPLY_IDS.join(",");

const PAGE_SIZES = new Set([10, 20, 50]);

export type YaraneMostamariOverlapRow = {
  personId: number;
  firstName: string;
  lastName: string;
  nid: string;
  center: string;
  mostamariSupplies: string;
};

export type MoveMultiSupplyResult = {
  movedPeople: number;
  removedRows: number;
  savedPeople: number;
  wrote: boolean;
};

function supplyLabel(id: number): string {
  const hit = MOSTAMARI_TYPES.find((t) => t.supplyLocationId === id);
  return hit ? `#${id} ${hit.shortFa}` : `#${id}`;
}

function clampPage(page: number) {
  return Math.max(1, Number(page) || 1);
}

function clampPageSize(pageSize: number) {
  const n = Number(pageSize) || 10;
  return PAGE_SIZES.has(n) ? n : 10;
}

function openMostamariExists(personExpr: string) {
  return `EXISTS (
    SELECT 1
    FROM dbo.ContinusPayment AS cp WITH (NOLOCK)
    WHERE cp.PersonId = ${personExpr}
      AND cp.ContinusPaymentSupplyLocationId IN (${SUPPLY_LIST})
      AND (cp.EndDate IS NULL OR cp.EndDate >= CAST(GETDATE() AS date))
  )`;
}

async function tableExists(): Promise<boolean> {
  const pool = await getReadPool();
  const rs = await pool.request().query(`
    SELECT CASE WHEN OBJECT_ID(N'${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE}', N'U') IS NULL
      THEN 0 ELSE 1 END AS ok
  `);
  return Number(rs.recordset[0]?.ok) === 1;
}

async function ensureTable(): Promise<void> {
  if (!targetAllowsWrites()) {
    throw new Error("نوشتن جدول افراد دارای چند محل تأمین روی این پایگاه مجاز نیست");
  }
  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = 60_000;
  await req.query(`
    IF OBJECT_ID(N'${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE}', N'U') IS NULL
    BEGIN
      CREATE TABLE ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} (
        Id bigint IDENTITY(1,1) NOT NULL
          CONSTRAINT PK_PersonsWithMultipleSupplyId PRIMARY KEY,
        TransactionId int NOT NULL,
        PersonId int NOT NULL,
        YaraneSupplyId int NOT NULL,
        MostamariSupplyIds nvarchar(40) NOT NULL,
        FirstName nvarchar(200) NULL,
        LastName nvarchar(200) NULL,
        NID nvarchar(50) NULL,
        CenterId int NULL,
        CenterTitle nvarchar(400) NULL,
        PayRowCount int NOT NULL
          CONSTRAINT DF_PersonsWithMultipleSupplyId_Rows DEFAULT (0),
        UniverseSubsidy bigint NULL,
        MovedAt datetime NOT NULL
          CONSTRAINT DF_PersonsWithMultipleSupplyId_At DEFAULT (GETDATE())
      );
      CREATE UNIQUE INDEX UX_PersonsWithMultipleSupplyId_TrPerson
        ON ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} (TransactionId, PersonId);
    END
    IF COL_LENGTH(N'${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE}', N'CenterId') IS NULL
      ALTER TABLE ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} ADD CenterId int NULL;
  `);
}

/** Fill CenterId for rows saved before that column existed. */
async function backfillCenterIds(trId: number): Promise<void> {
  if (!targetAllowsWrites()) return;
  await ensureTable();
  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = 60_000;
  req.input("id", sql.Int, trId);
  await req.query(`
    IF COL_LENGTH(N'${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE}', N'CenterId') IS NOT NULL
    BEGIN
      UPDATE x
      SET CenterId = src.CenterId,
          CenterTitle = CASE
            WHEN LTRIM(RTRIM(ISNULL(x.CenterTitle, N''))) = N''
              THEN LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N'')))
            ELSE x.CenterTitle
          END
      FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} AS x
      CROSS APPLY (
        SELECT TOP 1 mo.CenterId
        FROM dbo.MakeOver AS mo WITH (NOLOCK)
        WHERE mo.PersonId = x.PersonId
          AND mo.MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
          AND mo.CenterId IS NOT NULL
        ORDER BY mo.CenterId
      ) AS src
      LEFT JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = src.CenterId
      WHERE x.TransactionId = @id
        AND x.CenterId IS NULL;
    END
  `);
}

export async function countMultiSupplyCenters(trId: number): Promise<number> {
  if (!(await tableExists())) return 0;
  await backfillCenterIds(trId);
  const pool = await getReadPool();
  const rs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT COUNT_BIG(DISTINCT ISNULL(CenterId, 0)) AS c
    FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} WITH (NOLOCK)
    WHERE TransactionId = @id
  `);
  return Number(rs.recordset[0]?.c || 0);
}

async function supply2State(trId: number) {
  const pool = await getReadPool();
  const rs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT
      CASE WHEN OBJECT_ID(N'${DRAFT}', N'U') IS NOT NULL AND EXISTS (
        SELECT 1 FROM ${DRAFT} WITH (NOLOCK)
        WHERE TransactionId = @id AND MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
      ) THEN 1 ELSE 0 END AS draftSupply2,
      CASE WHEN EXISTS (
        SELECT 1 FROM ${LIVE} WITH (NOLOCK)
        WHERE TransactionId = @id AND MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
      ) THEN 1 ELSE 0 END AS liveSupply2,
      CASE WHEN EXISTS (
        SELECT 1 FROM dbo.MakeOverTransactions WITH (NOLOCK)
        WHERE Id = @id
          AND Key2 IS NOT NULL
          AND LTRIM(RTRIM(Key2)) <> N''
      ) THEN 1 ELSE 0 END AS approved
  `);
  const row = rs.recordset[0] || {};
  return {
    draftSupply2: Number(row.draftSupply2) === 1,
    liveSupply2: Number(row.liveSupply2) === 1,
    approved: Number(row.approved) === 1,
  };
}

/**
 * SQL predicate that drops supply-2 pay rows for people saved in the
 * multi-supply table. Draft reads also drop people who currently have an
 * open مستمری 37/40/43 enrollment, so a diskette cannot pay them even
 * before the move finishes.
 */
export async function yaraneSupply2OverlapExcludeSql(
  payTable: string,
  alias = "p",
): Promise<string> {
  const saved = await tableExists();
  const savedPred = saved
    ? `EXISTS (
        SELECT 1
        FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} AS x WITH (NOLOCK)
        WHERE x.TransactionId = ${alias}.TransactionId
          AND x.PersonId = ${alias}.PersonId
      )`
    : "1 = 0";
  const live = payTable === LIVE;
  const currentPred = live ? "1 = 0" : openMostamariExists(`${alias}.PersonId`);
  return `
    AND NOT (
      ${alias}.MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
      AND (${savedPred} OR ${currentPred})
    )
  `;
}

/** Promote predicate. Draft alias is the table itself, so columns are unqualified. */
export async function yaraneDraftPromoteExcludeSql(): Promise<string> {
  const saved = await tableExists();
  const savedPred = saved
    ? `EXISTS (
        SELECT 1
        FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} AS x WITH (NOLOCK)
        WHERE x.TransactionId = dbo.PayedMakeOvers_Draft.TransactionId
          AND x.PersonId = dbo.PayedMakeOvers_Draft.PersonId
      )`
    : "1 = 0";
  return `
    AND NOT (
      dbo.PayedMakeOvers_Draft.MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
      AND (${savedPred} OR ${openMostamariExists("dbo.PayedMakeOvers_Draft.PersonId")})
    )
  `;
}

export async function countSavedMultiSupplyPersons(trId: number): Promise<number> {
  if (!(await tableExists())) return 0;
  const pool = await getReadPool();
  const rs = await pool.request().input("id", sql.Int, trId).query(`
    SELECT COUNT_BIG(*) AS c
    FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} WITH (NOLOCK)
    WHERE TransactionId = @id
  `);
  return Number(rs.recordset[0]?.c || 0);
}

export async function deleteSavedMultiSupplyPersons(trId: number): Promise<void> {
  if (!targetAllowsWrites()) return;
  if (!(await tableExists())) return;
  const pool = await getWritePool();
  await pool.request().input("id", sql.Int, trId).query(`
    DELETE FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE}
    WHERE TransactionId = @id
  `);
}

/**
 * Save supply-2 people who also have open مستمری 37/40/43, then remove those
 * supply-2 rows from the draft. Unapproved live rows are removed too.
 * Approved live rows stay in place and are excluded from later payment reads.
 */
export async function moveSupply2MultiSupplyPersons(
  trId: number,
  opts?: { rebuild?: boolean },
): Promise<MoveMultiSupplyResult> {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  if (!targetAllowsWrites()) {
    return { movedPeople: 0, removedRows: 0, savedPeople: 0, wrote: false };
  }

  const state = await supply2State(trId);
  if (!state.draftSupply2 && !state.liveSupply2) {
    return {
      movedPeople: 0,
      removedRows: 0,
      savedPeople: await countSavedMultiSupplyPersons(trId),
      wrote: false,
    };
  }

  await ensureTable();
  const source = state.draftSupply2 ? DRAFT : LIVE;
  const deleteLive = state.liveSupply2 && !state.approved ? 1 : 0;
  const rebuild = opts?.rebuild ? 1 : 0;

  const pool = await getWritePool();
  const req = pool.request();
  req.timeout = 180_000;
  req.input("id", sql.Int, trId);
  req.input("rebuild", sql.Bit, rebuild);
  req.input("deleteLive", sql.Bit, deleteLive);

  const rs = await req.query(`
    SET XACT_ABORT ON;
    BEGIN TRAN;

    IF @rebuild = 1
      DELETE FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE}
      WHERE TransactionId = @id;

    SELECT DISTINCT src.PersonId
    INTO #overlap
    FROM (
      SELECT CAST(NULL AS int) AS PersonId WHERE 1 = 0
      ${
        state.draftSupply2
          ? `UNION
      SELECT PersonId
      FROM ${DRAFT} WITH (NOLOCK)
      WHERE TransactionId = @id
        AND MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
        AND PersonId IS NOT NULL`
          : ""
      }
      UNION
      SELECT PersonId
      FROM ${LIVE} WITH (NOLOCK)
      WHERE TransactionId = @id
        AND MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
        AND PersonId IS NOT NULL
    ) AS src
    WHERE src.PersonId IS NOT NULL
      AND ${openMostamariExists("src.PersonId")};

    CREATE UNIQUE CLUSTERED INDEX IX_overlap_person ON #overlap (PersonId);

    INSERT INTO ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} (
      TransactionId, PersonId, YaraneSupplyId, MostamariSupplyIds,
      FirstName, LastName, NID, CenterId, CenterTitle, PayRowCount, UniverseSubsidy, MovedAt
    )
    SELECT
      @id,
      o.PersonId,
      ${YARANE_OVERLAP_SUPPLY_ID},
      ISNULL(STUFF((
        SELECT N',' + CAST(s.SupplyId AS nvarchar(10))
        FROM (
          SELECT DISTINCT cp.ContinusPaymentSupplyLocationId AS SupplyId
          FROM dbo.ContinusPayment AS cp WITH (NOLOCK)
          WHERE cp.PersonId = o.PersonId
            AND cp.ContinusPaymentSupplyLocationId IN (${SUPPLY_LIST})
            AND (cp.EndDate IS NULL OR cp.EndDate >= CAST(GETDATE() AS date))
        ) AS s
        ORDER BY s.SupplyId
        FOR XML PATH(N''), TYPE
      ).value(N'.', N'nvarchar(40)'), 1, 1, N''), N''),
      LTRIM(RTRIM(ISNULL(per.FirstName, N''))),
      LTRIM(RTRIM(ISNULL(per.LastName, N''))),
      LTRIM(RTRIM(ISNULL(per.NID, N''))),
      (
        SELECT MIN(pay.CenterId)
        FROM ${source} AS pay WITH (NOLOCK)
        WHERE pay.TransactionId = @id
          AND pay.PersonId = o.PersonId
          AND pay.MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
      ),
      ISNULL(STUFF((
        SELECT N'، ' + LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N'')))
        FROM ${source} AS pay WITH (NOLOCK)
        INNER JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = pay.CenterId
        WHERE pay.TransactionId = @id
          AND pay.PersonId = o.PersonId
          AND pay.MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
          AND LTRIM(RTRIM(ISNULL(cntr.CenterTitle, N''))) <> N''
        FOR XML PATH(N''), TYPE
      ).value(N'.', N'nvarchar(400)'), 1, 2, N''), N''),
      (
        SELECT COUNT(*)
        FROM ${source} AS pay WITH (NOLOCK)
        WHERE pay.TransactionId = @id
          AND pay.PersonId = o.PersonId
          AND pay.MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
      ),
      (
        SELECT SUM(CONVERT(bigint, ISNULL(pay.UniverseSubsidy, 0)))
        FROM ${source} AS pay WITH (NOLOCK)
        WHERE pay.TransactionId = @id
          AND pay.PersonId = o.PersonId
          AND pay.MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
      ),
      GETDATE()
    FROM #overlap AS o
    INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = o.PersonId
    WHERE NOT EXISTS (
      SELECT 1
      FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} AS x WITH (NOLOCK)
      WHERE x.TransactionId = @id AND x.PersonId = o.PersonId
    );

    DECLARE @moved int = @@ROWCOUNT;

    DECLARE @draftRemoved int = 0;
    IF OBJECT_ID(N'${DRAFT}', N'U') IS NOT NULL
    BEGIN
      DELETE pay
      FROM ${DRAFT} AS pay
      INNER JOIN ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} AS x
        ON x.TransactionId = pay.TransactionId
       AND x.PersonId = pay.PersonId
      WHERE pay.TransactionId = @id
        AND pay.MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID};
      SET @draftRemoved = @@ROWCOUNT;
    END
    DECLARE @liveRemoved int = 0;

    IF @deleteLive = 1
    BEGIN
      DELETE pay
      FROM ${LIVE} AS pay
      INNER JOIN ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} AS x
        ON x.TransactionId = pay.TransactionId
       AND x.PersonId = pay.PersonId
      WHERE pay.TransactionId = @id
        AND pay.MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID};
      SET @liveRemoved = @@ROWCOUNT;
    END

    DECLARE @saved int = (
      SELECT COUNT(*)
      FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} WITH (NOLOCK)
      WHERE TransactionId = @id
    );

    COMMIT;

    SELECT
      @moved AS movedPeople,
      @draftRemoved + @liveRemoved AS removedRows,
      @saved AS savedPeople;
  `);

  const row = rs.recordset[0] || {};
  return {
    movedPeople: Number(row.movedPeople || 0),
    removedRows: Number(row.removedRows || 0),
    savedPeople: Number(row.savedPeople || 0),
    wrote: true,
  };
}

export async function listYaraneMostamariOverlap(
  trId: number,
  opts?: { page?: number; pageSize?: number },
) {
  if (!Number.isFinite(trId) || trId <= 0) {
    throw new Error("TransactionId نامعتبر");
  }
  const page = clampPage(opts?.page ?? 1);
  const pageSize = clampPageSize(opts?.pageSize ?? 10);
  const started = Date.now();

  const moved = await moveSupply2MultiSupplyPersons(trId);
  const state = await supply2State(trId);
  const saved = await countSavedMultiSupplyPersons(trId);
  if (!state.draftSupply2 && !state.liveSupply2 && saved <= 0) {
    throw new Error("این گزارش فقط برای محل تأمین یارانه ۲ است");
  }
  if (saved > 0) await backfillCenterIds(trId);

  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 60_000;
  req.input("id", sql.Int, trId);
  req.input("offset", sql.Int, (page - 1) * pageSize);
  req.input("pageSize", sql.Int, pageSize);

  const rs =
    saved > 0
      ? await req.query(`
          SELECT
            COUNT_BIG(*) AS peopleTotal,
            COUNT_BIG(DISTINCT ISNULL(CenterId, 0)) AS centerCount
          FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} WITH (NOLOCK)
          WHERE TransactionId = @id;

          SELECT
            ISNULL(CenterId, 0) AS CenterId,
            MAX(NULLIF(LTRIM(RTRIM(CenterTitle)), N'')) AS CenterTitle,
            COUNT_BIG(*) AS personCount
          INTO #centers
          FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} WITH (NOLOCK)
          WHERE TransactionId = @id
          GROUP BY ISNULL(CenterId, 0);

          SELECT
            c.CenterId,
            c.CenterTitle,
            c.personCount,
            LTRIM(RTRIM(ISNULL(city.CityTitle, N''))) AS CityTitle,
            LTRIM(RTRIM(ISNULL(cntr.Tel, N''))) AS Tel
          FROM #centers AS c
          LEFT JOIN dbo.Center AS cntr WITH (NOLOCK) ON cntr.CenterId = c.CenterId
          LEFT JOIN dbo.City AS city WITH (NOLOCK) ON city.CityId = cntr.CityID
          ORDER BY c.CenterTitle, c.CenterId
          OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;

          SELECT
            ISNULL(x.CenterId, 0) AS CenterId,
            x.PersonId,
            x.FirstName,
            x.LastName,
            x.NID,
            x.MostamariSupplyIds
          FROM ${PERSONS_WITH_MULTIPLE_SUPPLY_TABLE} AS x WITH (NOLOCK)
          INNER JOIN (
            SELECT CenterId
            FROM #centers
            ORDER BY CenterTitle, CenterId
            OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
          ) AS pageCenters
            ON pageCenters.CenterId = ISNULL(x.CenterId, 0)
          WHERE x.TransactionId = @id
          ORDER BY x.LastName, x.FirstName, x.PersonId;
        `)
      : await listComputedOverlap(trId, page, pageSize);

  const sets = (rs.recordsets || []) as Array<Array<Record<string, unknown>>>;
  const peopleTotal = Number(sets[0]?.[0]?.peopleTotal || sets[0]?.[0]?.total || 0);
  const centerCount = Number(sets[0]?.[0]?.centerCount || 0);
  const total = centerCount || peopleTotal;
  const totalPages = Math.max(1, Math.ceil(Math.max(total, 1) / pageSize));

  const peopleByCenter = new Map<number, YaraneMostamariOverlapRow[]>();
  for (const row of sets[2] || sets[1] || []) {
    const centerId = Number(row.CenterId || 0);
    const supplyIds = String(row.MostamariSupplyIds || "")
      .split(",")
      .map((part) => Number(part))
      .filter((n) => MOSTAMARI_OVERLAP_SUPPLY_IDS.includes(n as 37 | 40 | 43));
    const person: YaraneMostamariOverlapRow = {
      personId: Number(row.PersonId),
      firstName: String(row.FirstName || ""),
      lastName: String(row.LastName || ""),
      nid: String(row.NID || ""),
      center: String(row.CenterTitle || ""),
      mostamariSupplies: supplyIds.map(supplyLabel).join("، "),
    };
    const list = peopleByCenter.get(centerId) || [];
    list.push(person);
    peopleByCenter.set(centerId, list);
  }

  const rows = (sets[1] && sets[2] ? sets[1] : []).map((row) => {
    const centerId = Number(row.CenterId || 0);
    return {
      centerId,
      center: String(row.CenterTitle || "") || "بدون مرکز",
      city: String(row.CityTitle || ""),
      tel: String(row.Tel || ""),
      personCount: Number(row.personCount || 0),
      people: peopleByCenter.get(centerId) || [],
    };
  });

  return {
    ok: true as const,
    page,
    pageSize,
    total,
    totalPages,
    rows,
    columns: ["center", "personCount"],
    centerCount: centerCount || rows.length,
    peopleTotal,
    movedPeople: moved.movedPeople,
    removedRows: moved.removedRows,
    savedPeople: saved || peopleTotal,
    ms: Date.now() - started,
    message:
      peopleTotal === 0
        ? "فردی از محل تأمین ۲ که هم‌زمان در مستمری ۳۷، ۴۰ یا ۴۳ باشد پیدا نشد"
        : `${peopleTotal.toLocaleString("fa-IR")} نفر در ${ (centerCount || rows.length).toLocaleString("fa-IR") } مرکز از محل تأمین ۲ به جدول افراد دارای چند محل تأمین منتقل شدند و در پرداخت محل تأمین ۲ نیستند`,
  };
}

async function listComputedOverlap(
  trId: number,
  page: number,
  pageSize: number,
) {
  const { resolveYaranePayTable } = await import("@/lib/lab/calc-draft");
  const payTable = await resolveYaranePayTable(trId);
  const pool = await getReadPool();
  const req = pool.request();
  req.timeout = 60_000;
  req.input("id", sql.Int, trId);
  req.input("offset", sql.Int, (page - 1) * pageSize);
  req.input("pageSize", sql.Int, pageSize);
  const rs = await req.query(`
    SELECT DISTINCT p.PersonId
    INTO #overlap
    FROM ${payTable} AS p WITH (NOLOCK)
    WHERE p.TransactionId = @id
      AND p.MakeOverSupplyLocationId = ${YARANE_OVERLAP_SUPPLY_ID}
      AND p.PersonId IS NOT NULL
      AND ${openMostamariExists("p.PersonId")};

    SELECT COUNT_BIG(*) AS total FROM #overlap;

    SELECT
      o.PersonId,
      LTRIM(RTRIM(ISNULL(per.FirstName, N''))) AS FirstName,
      LTRIM(RTRIM(ISNULL(per.LastName, N''))) AS LastName,
      LTRIM(RTRIM(ISNULL(per.NID, N''))) AS NID,
      CAST(N'' AS nvarchar(400)) AS CenterTitle,
      CAST(N'' AS nvarchar(40)) AS MostamariSupplyIds
    FROM #overlap AS o
    INNER JOIN dbo.Person AS per WITH (NOLOCK) ON per.ID = o.PersonId
    ORDER BY o.PersonId
    OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;
  `);
  return rs;
}
