import * as XLSX from "xlsx";
import {
  iterateMostamariPayListExport,
  mostamariExportFilename,
  type MostamariExportFormat,
  type MostamariExportIbnScope,
  type MostamariExportNationScope,
} from "@/lib/lab/mostamari-export";
import { MOSTAMARI_MOHEB_COLS } from "@/lib/mostamari/export-formats";

type ExportTableOpts = Parameters<typeof iterateMostamariPayListExport>[5];
type ZipProgressCallback = (bytesProduced: number) => void;

type ZipEntry = {
  name: Uint8Array;
  crc: number;
  size: number;
  offset: number;
};

/** Keep Iranian NID / legal id as text; restore leading zeros dropped by parsers. */
function mohebIdText(value: unknown, width: number): string {
  const s = String(value ?? "").trim();
  if (!s) return "";
  if (/^\d+$/.test(s) && s.length > 0 && s.length < width) {
    return s.padStart(width, "0");
  }
  return s;
}

function forceTextCell(
  sheet: XLSX.WorkSheet,
  row: number,
  col: number,
  value: string,
) {
  const address = XLSX.utils.encode_cell({ r: row, c: col });
  sheet[address] = { t: "s", v: value, z: "@", w: value };
}

export function mohebCsvToXlsx(csv: string): Uint8Array {
  const parsed = XLSX.read(csv, {
    type: "string",
    raw: true,
    codepage: 65001,
  });
  const source = parsed.Sheets[parsed.SheetNames[0]!];
  if (!source) throw new Error("ساخت فایل اکسل محب ناموفق بود");

  const rows: unknown[][] = XLSX.utils.sheet_to_json(source, {
    header: 1,
    raw: true,
    defval: "",
  });
  const matrix: (string | number)[][] = rows.map((row) =>
    Array.from({ length: MOSTAMARI_MOHEB_COLS.length }, (_, index) =>
      String(row[index] ?? ""),
    ),
  );
  for (let index = 1; index < matrix.length; index += 1) {
    const amount = String(matrix[index]![1] ?? "");
    if (/^-?\d+$/.test(amount)) {
      const numericAmount = Number(amount);
      if (Number.isSafeInteger(numericAmount)) {
        matrix[index]![1] = numericAmount;
      }
    }
  }

  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  for (let row = 1; row < matrix.length; row += 1) {
    // col 2 = شناسه ملی واحد مجری (۱۱ رقم)، col 5 = کد ملی گیرنده (۱۰ رقم)
    const executor = mohebIdText(matrix[row]![2], 11);
    const receiver = mohebIdText(matrix[row]![5], 10);
    matrix[row]![2] = executor;
    matrix[row]![5] = receiver;
    forceTextCell(sheet, row, 2, executor);
    forceTextCell(sheet, row, 5, receiver);
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "محب");
  const output = XLSX.write(workbook, {
    type: "buffer",
    bookType: "xlsx",
    compression: true,
  });
  return Buffer.isBuffer(output)
    ? new Uint8Array(output.buffer, output.byteOffset, output.byteLength)
    : new Uint8Array(output as ArrayBuffer);
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < table.length; i += 1) {
    let value = i;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[i] = value >>> 0;
  }
  return table;
})();

function updateCrc32(crc: number, bytes: Uint8Array) {
  let value = crc;
  for (const byte of bytes) {
    value = CRC32_TABLE[(value ^ byte) & 0xff]! ^ (value >>> 8);
  }
  return value >>> 0;
}

function zipHeader(
  signature: number,
  name: Uint8Array,
  crc: number,
  size: number,
  offset = 0,
) {
  const local = signature === 0x04034b50;
  const bytes = new Uint8Array((local ? 30 : 46) + name.length);
  const view = new DataView(bytes.buffer);

  view.setUint32(0, signature, true);
  if (local) {
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x0808, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, 0, true);
    view.setUint32(14, 0, true);
    view.setUint32(18, 0, true);
    view.setUint32(22, 0, true);
    view.setUint16(26, name.length, true);
    view.setUint16(28, 0, true);
    bytes.set(name, 30);
    return bytes;
  }

  view.setUint16(4, 20, true);
  view.setUint16(6, 20, true);
  view.setUint16(8, 0x0808, true);
  view.setUint16(10, 0, true);
  view.setUint16(12, 0, true);
  view.setUint16(14, 0, true);
  view.setUint32(16, crc, true);
  view.setUint32(20, size, true);
  view.setUint32(24, size, true);
  view.setUint16(28, name.length, true);
  view.setUint16(30, 0, true);
  view.setUint16(32, 0, true);
  view.setUint16(34, 0, true);
  view.setUint16(36, 0, true);
  view.setUint32(38, 0, true);
  view.setUint32(42, offset, true);
  bytes.set(name, 46);
  return bytes;
}

function zipDataDescriptor(crc: number, size: number) {
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x08074b50, true);
  view.setUint32(4, crc, true);
  view.setUint32(8, size, true);
  view.setUint32(12, size, true);
  return bytes;
}

function zipEndRecord(count: number, directorySize: number, directoryOffset: number) {
  const bytes = new Uint8Array(22);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(4, 0, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, count, true);
  view.setUint16(10, count, true);
  view.setUint32(12, directorySize, true);
  view.setUint32(16, directoryOffset, true);
  view.setUint16(20, 0, true);
  return bytes;
}

export async function* iterateMostamariExportZip(
  trId: number,
  format: MostamariExportFormat,
  ibnScope: MostamariExportIbnScope,
  nationScope: MostamariExportNationScope,
  partSize: number,
  parts: number,
  tableOpts?: ExportTableOpts,
  onProgress?: ZipProgressCallback,
): AsyncGenerator<Uint8Array, void, unknown> {
  if (
    !Number.isInteger(partSize) ||
    partSize <= 0 ||
    !Number.isInteger(parts) ||
    parts < 1 ||
    parts > 0xffff
  ) {
    throw new Error("تنظیمات پارتیشن‌بندی نامعتبر است");
  }

  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [];
  let archiveOffset = 0;

  for (let part = 1; part <= parts; part += 1) {
    const window = {
      offset: (part - 1) * partSize,
      limit: partSize,
      part,
      parts,
    };
    const name = encoder.encode(
      mostamariExportFilename(trId, format, ibnScope, nationScope, window),
    );
    const localHeader = zipHeader(0x04034b50, name, 0, 0);
    const entryOffset = archiveOffset;
    yield localHeader;
    archiveOffset += localHeader.length;
    onProgress?.(archiveOffset);

    let crc = 0xffffffff;
    let size = 0;
    const sourceFormat = format === "moheb-xlsx" ? "moheb-csv" : format;
    const entryBytes = async function* () {
      if (format === "moheb-xlsx") {
        const csv: string[] = [];
        for await (const text of iterateMostamariPayListExport(
          trId,
          sourceFormat,
          ibnScope,
          nationScope,
          window,
          tableOpts,
        )) {
          csv.push(text);
        }
        const workbook = mohebCsvToXlsx(csv.join(""));
        const chunkSize = 64 * 1024;
        for (let offset = 0; offset < workbook.length; offset += chunkSize) {
          yield workbook.subarray(
            offset,
            Math.min(offset + chunkSize, workbook.length),
          );
        }
        return;
      }

      for await (const text of iterateMostamariPayListExport(
        trId,
        sourceFormat,
        ibnScope,
        nationScope,
        window,
        tableOpts,
      )) {
        yield encoder.encode(text);
      }
    };
    for await (const bytes of entryBytes()) {
      size += bytes.length;
      if (size > 0xffffffff) {
        throw new Error("اندازه یکی از پارتیشن‌ها از حد مجاز فایل ZIP بیشتر است");
      }
      crc = updateCrc32(crc, bytes);
      archiveOffset += bytes.length;
      onProgress?.(archiveOffset);
      yield bytes;
    }

    crc = (crc ^ 0xffffffff) >>> 0;
    const descriptor = zipDataDescriptor(crc, size);
    archiveOffset += descriptor.length;
    onProgress?.(archiveOffset);
    yield descriptor;
    entries.push({ name, crc, size, offset: entryOffset });
  }

  const directoryOffset = archiveOffset;
  for (const entry of entries) {
    const header = zipHeader(
      0x02014b50,
      entry.name,
      entry.crc,
      entry.size,
      entry.offset,
    );
    archiveOffset += header.length;
    onProgress?.(archiveOffset);
    yield header;
  }

  const directorySize = archiveOffset - directoryOffset;
  if (archiveOffset > 0xffffffff) {
    throw new Error("حجم فایل ZIP از حد مجاز بیشتر است");
  }
  const endRecord = zipEndRecord(entries.length, directorySize, directoryOffset);
  archiveOffset += endRecord.length;
  onProgress?.(archiveOffset);
  yield endRecord;
}
