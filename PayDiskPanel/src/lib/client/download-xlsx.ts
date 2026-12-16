/** Browser-side Excel download (xlsx). */
import * as XLSX from "xlsx";

export function downloadRowsAsXlsx(opts: {
  filename: string;
  sheetName?: string;
  /** Column keys in order */
  columns: string[];
  /** Optional Persian / display titles */
  columnTitles?: Record<string, string>;
  rows: Array<Record<string, unknown>>;
}) {
  const titles = opts.columnTitles || {};
  const header = opts.columns.map((c) => titles[c] || c);
  const body = opts.rows.map((r) =>
    opts.columns.map((c) => {
      const v = r[c];
      if (v == null) return "";
      if (typeof v === "number" || typeof v === "boolean") return v;
      return String(v);
    }),
  );
  const sheet = XLSX.utils.aoa_to_sheet([header, ...body]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    sheet,
    (opts.sheetName || "مغایرت").slice(0, 31),
  );
  const out = XLSX.write(book, {
    type: "array",
    bookType: "xlsx",
    compression: true,
  });
  const blob = new Blob([out], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = opts.filename.endsWith(".xlsx")
    ? opts.filename
    : `${opts.filename}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
