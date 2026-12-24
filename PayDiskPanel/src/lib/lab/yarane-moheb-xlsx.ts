import { MOSTAMARI_MOHEB_COLS } from "@/lib/mostamari/export-formats";
import { buildStoredZip, xmlEscape } from "@/lib/lab/stored-zip";
import {
  ensureShebaReviewTables,
  loadShebaDownloadFixes,
} from "@/lib/sayah/sheba-review-store";
import { getAppPool, getAppSql } from "@/lib/db/app-db";

type MohebExportRow = {
  centerId: string;
  money: string;
  executor: string;
  personal: string;
  birth: string;
  nid: string;
  sheba: string;
  corrected: boolean;
};

function colName(index: number) {
  return String.fromCharCode(65 + index);
}

function cellXml(
  row: number,
  col: number,
  value: string,
  style: number,
  numeric: boolean,
) {
  const ref = `${colName(col)}${row}`;
  if (numeric && /^-?\d+$/.test(value)) {
    return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  }
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`;
}

export async function loadCorrectedCenterIds(trId: number): Promise<Set<string>> {
  const ids = new Set<string>();
  try {
    await ensureShebaReviewTables();
    const pool = await getAppPool();
    const sql = await getAppSql();
    const req = pool.request();
    req.input("trId", sql.Int, trId);
    const rs = await req.query(`
      SELECT CenterId FROM dbo.ShebaPreprocess
      WHERE TransactionId = @trId AND (Family = N'yarane' OR Family IS NULL OR Family = N'')
      UNION
      SELECT CenterId FROM dbo.SayahMismatch
      WHERE TransactionId = @trId AND (Family = N'yarane' OR Family IS NULL OR Family = N'')
    `);
    for (const row of rs.recordset as Array<{ CenterId?: unknown }>) {
      const id = String(row.CenterId ?? "").trim();
      if (id) ids.add(id);
    }
  } catch {
    /* highlight is optional when the review tables are unavailable */
  }
  return ids;
}

export function buildHighlightedMohebXlsx(rows: MohebExportRow[]): Buffer {
  const header = MOSTAMARI_MOHEB_COLS.map((label, col) =>
    cellXml(1, col, label, 2, false),
  ).join("");
  const body = rows
    .map((row, index) => {
      const r = index + 2;
      const style = row.corrected ? 1 : 0;
      const values = [
        "",
        row.money,
        row.executor,
        row.personal,
        row.birth,
        row.nid,
        row.sheba,
      ];
      return `<row r="${r}">${values
        .map((value, col) => cellXml(r, col, value, style, col === 1))
        .join("")}</row>`;
    })
    .join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>
  <sheetData>
    <row r="1">${header}</row>
    ${body}
  </sheetData>
</worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor rgb="FFFFFF00"/></patternFill></fill>
  </fills>
  <borders count="1"><border/></borders>
  <cellStyleXfs count="1"><xf/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
    <xf numFmtId="0" fontId="0" fillId="2" borderId="0" applyFill="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`;
  return buildStoredZip([
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Moheb" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    },
    { name: "xl/styles.xml", data: styles },
    { name: "xl/worksheets/sheet1.xml", data: sheet },
  ]);
}

function parseCsvLine(line: string): string[] {
  const cols: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      cols.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  cols.push(current);
  return cols;
}

export async function collectYaraneMohebRows(
  trId: number,
  csv: string,
  centerIds: string[],
): Promise<MohebExportRow[]> {
  const fixes = await loadShebaDownloadFixes(trId, "yarane");
  const corrected = await loadCorrectedCenterIds(trId);
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  const rows: MohebExportRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]!);
    const centerId = centerIds[i - 1] || "";
    const saved = fixes.get(centerId);
    rows.push({
      centerId,
      money: cols[1] ?? "",
      executor: cols[2] ?? "",
      personal: cols[3] ?? "",
      birth: cols[4] ?? "",
      nid: cols[5] ?? "",
      sheba: cols[6] ?? "",
      corrected: corrected.has(centerId) || !!saved?.sheba || !!saved?.nid,
    });
  }
  return rows;
}
