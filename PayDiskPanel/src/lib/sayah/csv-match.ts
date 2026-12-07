/**
 * Parse uploaded CSV / TSV for Sayah Sheba ↔ NID match (no DB required).
 */
import {
  normalizeNationalId,
  normalizeShebaId,
  type SayahAccountOwnerType,
  type SayahMatchRequest,
} from "@/lib/sayah/tatbigh";

export type CsvSayahRow = SayahMatchRequest & {
  id: string;
  line: number;
  rawNationalId: string;
  rawShebaId: string;
  label: string;
};

export type CsvParseIssue = {
  line: number;
  message: string;
  raw?: string;
};

const NID_HEADERS = [
  "nid",
  "nationalid",
  "national_id",
  "national-id",
  "codemelli",
  "code_melli",
  "کدملی",
  "کد_ملی",
  "کد ملی",
  "شناسه",
  "شناسهملی",
  "شناسه ملی",
  "receivernid",
];

const SHEBA_HEADERS = [
  "ibn",
  "iban",
  "sheba",
  "shebaid",
  "sheba_id",
  "shaba",
  "شبا",
  "شمارهشبا",
  "شماره شبا",
  "accountiban",
];

const OWNER_HEADERS = [
  "accountownertype",
  "ownerType",
  "ownertype",
  "نوع",
  "نوعمالک",
];

function normalizeHeader(h: string): string {
  return h
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_\-]+/g, "");
}

function detectDelimiter(firstLine: string): string {
  const counts = [
    { d: ",", n: (firstLine.match(/,/g) || []).length },
    { d: ";", n: (firstLine.match(/;/g) || []).length },
    { d: "\t", n: (firstLine.match(/\t/g) || []).length },
  ];
  counts.sort((a, b) => b.n - a.n);
  return counts[0].n > 0 ? counts[0].d : ",";
}

/** Minimal CSV split — handles quoted fields. */
function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === delim && !inQuotes) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function findCol(headers: string[], aliases: string[]): number {
  const normalized = headers.map(normalizeHeader);
  const aliasSet = new Set(aliases.map(normalizeHeader));
  for (let i = 0; i < normalized.length; i++) {
    if (aliasSet.has(normalized[i])) return i;
  }
  // partial contains
  for (let i = 0; i < normalized.length; i++) {
    for (const a of aliasSet) {
      if (normalized[i].includes(a) || a.includes(normalized[i])) return i;
    }
  }
  return -1;
}

function guessOwnerType(raw: string): SayahAccountOwnerType {
  const t = raw.trim();
  if (t === "2" || /حقوقی|legal/i.test(t)) return "2";
  if (t === "3") return "3";
  if (t === "4") return "4";
  return "1";
}

export function parseSayahCsv(
  text: string,
  opts?: {
    defaultOwnerType?: SayahAccountOwnerType;
    maxRows?: number;
  },
): {
  rows: CsvSayahRow[];
  issues: CsvParseIssue[];
  headers: string[];
  nidColumn: string | null;
  shebaColumn: string | null;
  totalDataLines: number;
} {
  const maxRows = Math.min(500, Math.max(1, opts?.maxRows || 200));
  const defaultOwner = opts?.defaultOwnerType || "1";
  const raw = String(text || "").replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return {
      rows: [],
      issues: [{ line: 0, message: "فایل خالی است" }],
      headers: [],
      nidColumn: null,
      shebaColumn: null,
      totalDataLines: 0,
    };
  }

  const delim = detectDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delim);
  const nidIdx = findCol(headers, NID_HEADERS);
  const shebaIdx = findCol(headers, SHEBA_HEADERS);
  const ownerIdx = findCol(headers, OWNER_HEADERS);

  const issues: CsvParseIssue[] = [];
  if (nidIdx < 0) {
    issues.push({
      line: 1,
      message:
        "ستون کد ملی یافت نشد (nid / nationalId / کد ملی / ReceiverNID)",
    });
  }
  if (shebaIdx < 0) {
    issues.push({
      line: 1,
      message: "ستون شبا یافت نشد (ibn / sheba / IBAN / شبا)",
    });
  }
  if (nidIdx < 0 || shebaIdx < 0) {
    return {
      rows: [],
      issues,
      headers,
      nidColumn: nidIdx >= 0 ? headers[nidIdx] : null,
      shebaColumn: shebaIdx >= 0 ? headers[shebaIdx] : null,
      totalDataLines: Math.max(0, lines.length - 1),
    };
  }

  const rows: CsvSayahRow[] = [];
  const dataLines = lines.slice(1);
  for (let i = 0; i < dataLines.length; i++) {
    const lineNo = i + 2;
    const cols = splitCsvLine(dataLines[i], delim);
    const rawNid = cols[nidIdx] || "";
    const rawSheba = cols[shebaIdx] || "";
    if (!rawNid.trim() && !rawSheba.trim()) continue;

    const ownerType =
      ownerIdx >= 0 ? guessOwnerType(cols[ownerIdx] || "") : defaultOwner;
    const nationalId =
      ownerType === "1" || ownerType === "3"
        ? normalizeNationalId(rawNid)
        : rawNid.replace(/\D/g, "").slice(0, 11) || null;
    const shebaId = normalizeShebaId(rawSheba);

    if (!nationalId) {
      issues.push({
        line: lineNo,
        message: "کد/شناسه ملی نامعتبر",
        raw: rawNid,
      });
      continue;
    }
    if (!shebaId) {
      issues.push({
        line: lineNo,
        message: "شبا نامعتبر (IR + ۲۴ رقم)",
        raw: rawSheba,
      });
      continue;
    }

    rows.push({
      id: `L${lineNo}`,
      line: lineNo,
      accountOwnerType: ownerType,
      nationalId,
      legalId: ownerType === "1" || ownerType === "3" ? "0" : nationalId,
      shebaId,
      rawNationalId: rawNid,
      rawShebaId: rawSheba,
      label: `سطر ${lineNo}`,
    });

    if (rows.length >= maxRows) {
      issues.push({
        line: lineNo,
        message: `حداکثر ${maxRows} ردیف برای یک اجرا — بقیه نادیده گرفته شد`,
      });
      break;
    }
  }

  return {
    rows,
    issues,
    headers,
    nidColumn: headers[nidIdx],
    shebaColumn: headers[shebaIdx],
    totalDataLines: dataLines.length,
  };
}
