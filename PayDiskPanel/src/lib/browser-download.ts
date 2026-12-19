/**
 * Force a real file download with an explicit name/extension.
 * Prefer this over bare `<a href=api>` / iframe — those often save as
 * `export` (no extension) and Windows/Chrome then open them as PDF.
 */

function mimeFromFileName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".tsv")) return "text/tab-separated-values;charset=utf-8";
  if (lower.endsWith(".csv")) return "text/csv;charset=utf-8";
  if (lower.endsWith(".txt")) return "text/plain;charset=utf-8";
  if (lower.endsWith(".xlsx")) {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  return "application/octet-stream";
}

function filenameFromContentDisposition(cd: string | null): string | null {
  if (!cd) return null;
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(cd);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ""));
    } catch {
      /* ignore */
    }
  }
  const plain = /filename\s*=\s*("?)([^";]+)\1/i.exec(cd);
  if (plain?.[2]) return plain[2].trim();
  return null;
}

function triggerSave(blob: Blob, fileName: string) {
  const typed =
    blob.type && blob.type !== "application/octet-stream" && blob.type !== ""
      ? blob
      : new Blob([blob], { type: mimeFromFileName(fileName) });
  const obj = URL.createObjectURL(typed);
  const a = document.createElement("a");
  a.href = obj;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(obj), 60_000);
}

/** Start a server-streamed attachment without buffering its body in JavaScript. */
export function startUrlDownload(url: string, fileName?: string): void {
  const a = document.createElement("a");
  a.href = url;
  if (fileName) a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Fetch API export URL and save with a correct filename (not PDF / not `export`). */
export async function downloadUrlAsFile(
  url: string,
  fallbackName: string,
): Promise<void> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) {
    let msg = `دانلود ناموفق (${res.status})`;
    try {
      const data = (await res.json()) as { message?: string };
      if (data?.message) msg = data.message;
    } catch {
      /* keep status msg */
    }
    throw new Error(msg);
  }
  const fromHeader = filenameFromContentDisposition(
    res.headers.get("Content-Disposition"),
  );
  const fileName = fromHeader || fallbackName;
  const buf = await res.arrayBuffer();
  triggerSave(new Blob([buf]), fileName);
}

/** Fire several partition downloads sequentially (avoids iframe → nameless PDF). */
export async function downloadUrlsAsFiles(
  jobs: Array<{ url: string; fileName: string }>,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  let done = 0;
  for (const job of jobs) {
    await downloadUrlAsFile(job.url, job.fileName);
    done += 1;
    onProgress?.(done, jobs.length);
  }
}
