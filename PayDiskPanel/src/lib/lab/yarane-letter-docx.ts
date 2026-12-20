import { getReadPool, sql } from "@/lib/db/pool";
import { formatFaDateForTitle } from "@/lib/format";
import { yaraneLiveHasRows } from "@/lib/lab/calc-draft";
import { buildStoredZip, xmlEscape } from "@/lib/lab/stored-zip";
import { yaraneSupply2OverlapExcludeSql } from "@/lib/lab/persons-with-multiple-supply-id";

function fa(value: number | string) {
  return String(value).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]!);
}

function moneyFa(value: number) {
  return fa(Math.round(value).toLocaleString("en-US")).replace(/,/g, "٬");
}

function letterDateFa(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const ymd = `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
    return formatFaDateForTitle(ymd);
  }
  const text = String(value ?? "").trim();
  if (!text) return "—";
  const iso = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return formatFaDateForTitle(iso[1]!);
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    const ymd = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
    return formatFaDateForTitle(ymd);
  }
  return fa(text);
}

function p(text: string, opts?: { bold?: boolean; size?: number; center?: boolean }) {
  const size = opts?.size ?? 28;
  const jc = opts?.center ? "center" : "right";
  return `<w:p>
    <w:pPr>
      <w:bidi/>
      <w:jc w:val="${jc}"/>
      <w:spacing w:after="120"/>
    </w:pPr>
    <w:r>
      <w:rPr>
        <w:rFonts w:ascii="B Nazanin" w:hAnsi="B Nazanin" w:cs="B Nazanin"/>
        <w:sz w:val="${size}"/>
        <w:szCs w:val="${size}"/>
        <w:rtl/>
        ${opts?.bold ? "<w:b/><w:bCs/>" : ""}
      </w:rPr>
      <w:t xml:space="preserve">${xmlEscape(text)}</w:t>
    </w:r>
  </w:p>`;
}

function cell(text: string, bold = false) {
  return `<w:tc>
    <w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>
    ${p(text, { bold, size: 26 })}
  </w:tc>`;
}

export async function buildYaraneLetterDocx(trId: number): Promise<Buffer> {
  const live = await yaraneLiveHasRows(trId);
  const payTable = live ? "dbo.PayedMakeOvers" : "dbo.PayedMakeOvers_Draft";
  const pool = await getReadPool();
  const header = await pool.request().input("id", sql.Int, trId).query(`
    SELECT Id, Title, Date
    FROM dbo.MakeOverTransactions
    WHERE Id = @id
  `);
  const txn = header.recordset[0] as
    | { Id: number; Title?: string; Date?: string }
    | undefined;
  if (!txn) throw new Error("تراکنش یافت نشد");

  const { mohebReturnDraftFilter } = await import("@/lib/lab/moheb-return");
  const mohebPred = await mohebReturnDraftFilter("yarane", payTable, "p");
  const overlapPred = await yaraneSupply2OverlapExcludeSql(payTable, "p");
  const supplies = await pool.request().input("id", sql.Int, trId).query(`
    SELECT
      p.MakeOverSupplyLocationId AS Id,
      ISNULL(s.MakeOverSupplyLocationTitle, N'(نامشخص)') AS Title,
      COUNT_BIG(*) AS cnt,
      SUM(CONVERT(bigint, ISNULL(p.UniverseSubsidy, 0))) AS subsidySum
    FROM ${payTable} p WITH (NOLOCK)
    LEFT JOIN dbo.MakeOverSupplyLocation s WITH (NOLOCK)
      ON s.MakeOverSupplyLocationId = p.MakeOverSupplyLocationId
    WHERE p.TransactionId = @id
      ${mohebPred}
      ${overlapPred}
    GROUP BY p.MakeOverSupplyLocationId, s.MakeOverSupplyLocationTitle
    ORDER BY p.MakeOverSupplyLocationId
  `);

  const rows = supplies.recordset as Array<{
    Id: number;
    Title: string;
    cnt: number;
    subsidySum: number;
  }>;
  const totalCount = rows.reduce((sum, row) => sum + Number(row.cnt || 0), 0);
  const totalMoney = rows.reduce((sum, row) => sum + Number(row.subsidySum || 0), 0);

  const tableRows = [
    `<w:tr>${cell("کد محل تأمین", true)}${cell("عنوان", true)}${cell("تعداد", true)}${cell("مبلغ (ریال)", true)}</w:tr>`,
    ...rows.map(
      (row) =>
        `<w:tr>${cell(fa(row.Id))}${cell(String(row.Title || ""))}${cell(fa(Number(row.cnt || 0).toLocaleString("en-US")).replace(/,/g, "٬"))}${cell(moneyFa(Number(row.subsidySum || 0)))}</w:tr>`,
    ),
    `<w:tr>${cell("جمع", true)}${cell("")}${cell(fa(totalCount.toLocaleString("en-US")).replace(/,/g, "٬"), true)}${cell(moneyFa(totalMoney), true)}</w:tr>`,
  ].join("");

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${p("بسمه تعالی", { bold: true, size: 32, center: true })}
    ${p("خلاصه پرداخت یارانه", { bold: true, size: 36, center: true })}
    ${p(`شماره تراکنش: ${fa(trId)}`)}
    ${p(`عنوان: ${String(txn.Title || "—")}`)}
    ${p(`تاریخ: ${letterDateFa(txn.Date)}`)}
    ${p(live ? "وضعیت: نوشته‌شده در جدول اصلی" : "وضعیت: پیش‌نویس")}
    ${p("مبالغ محل‌های تأمین که باید پرداخت شوند:", { bold: true })}
    <w:tbl>
      <w:tblPr>
        <w:bidiVisual/>
        <w:tblW w:w="9600" w:type="dxa"/>
        <w:jc w:val="right"/>
        <w:tblBorders>
          <w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/>
          <w:left w:val="single" w:sz="4" w:space="0" w:color="000000"/>
          <w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/>
          <w:right w:val="single" w:sz="4" w:space="0" w:color="000000"/>
          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/>
          <w:insideV w:val="single" w:sz="4" w:space="0" w:color="000000"/>
        </w:tblBorders>
      </w:tblPr>
      ${tableRows}
    </w:tbl>
    ${p(`جمع کل قابل پرداخت: ${moneyFa(totalMoney)} ریال`, { bold: true })}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/>
      <w:bidi/>
      <w:rtlGutter/>
    </w:sectPr>
  </w:body>
</w:document>`;

  return buildStoredZip([
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    },
    { name: "word/document.xml", data: document },
  ]);
}
