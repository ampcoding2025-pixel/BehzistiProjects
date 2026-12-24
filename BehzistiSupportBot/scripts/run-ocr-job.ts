import { runUploadOcrJob } from "../src/lib/ingest/ocr-job";
import { getUploadById } from "../src/lib/knowledge-uploads";

const id = process.argv[2];
if (!id) {
  console.error("Usage: npx tsx scripts/run-ocr-job.ts <uploadId>");
  process.exit(1);
}

async function main() {
  console.log("OCR start", id);
  await runUploadOcrJob(id, { force: process.argv.includes("--force") });
  const item = await getUploadById(id);
  console.log(
    JSON.stringify(
      {
        id: item?.id,
        extractionStatus: item?.extractionStatus,
        ocrJobStatus: item?.ocrJobStatus,
        textLen: (item?.text || "").length,
        mismatch: item?.ocrMismatchPercent,
        pages: `${item?.ocrPagesDone ?? "?"}/${item?.ocrPagesTotal ?? "?"}`,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
