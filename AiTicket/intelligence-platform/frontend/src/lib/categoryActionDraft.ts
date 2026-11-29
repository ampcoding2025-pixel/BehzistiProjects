import type { FishboneCategory } from "@/types/fishbone";

export type CategoryActionDraft = {
  title: string;
  owner: string;
  notes: string;
  expectedImpact: string;
};

/** Deterministic AI-style draft for a corrective action from a fishbone category. */
export function draftCategoryCorrectiveAction(
  category: FishboneCategory,
  problem?: string,
): CategoryActionDraft {
  const preferred = [
    ...category.causes.filter((c) => c.status === "verified"),
    ...category.causes.filter((c) => c.status === "hypothesis"),
  ];
  const focus = preferred.slice(0, 3);
  const causeLines = focus.map((c, i) => `${i + 1}) ${c.text}`).join("\n");
  const deptHint = focus.find((c) => c.departmentName)?.departmentName;

  let owner = "مسئول فرآیند مربوط";
  const name = category.name || "";
  if (name.includes("واحد") || category.id === "org-unit") owner = deptHint || "اداره کل / واحد سازمانی مربوط";
  else if (name.includes("نیرو") || category.id === "workforce") owner = "مدیر منابع انسانی / سرپرست مستقیم";
  else if (name.includes("روش") || name.includes("فرایند") || category.id === "process-stage")
    owner = "مسئول فرآیند / پشتیبانی گردش کار";
  else if (name.includes("جغراف") || name.includes("محیط") || category.id === "geography")
    owner = "ستاد استان / هماهنگی مناطق";
  else if (name.includes("ورودی") || name.includes("موضوع") || category.id === "intake")
    owner = "مرکز ورودی / کارشناس موضوعی";
  else if (name.includes("اندازه") || category.id === "measurement") owner = "واحد پایش و ارزیابی عملکرد";

  return {
    title: `اقدام اصلاحی — دسته «${category.name}»`,
    owner,
    notes: [
      problem ? `مسئله: ${problem}` : null,
      category.description ? `زمینه دسته: ${category.description}` : null,
      causeLines ? `علل مرتبط:\n${causeLines}` : "علل این دسته هنوز تکمیل نشده است.",
      "این پیش‌نویس بر اساس شواهد استخوان ماهی پیشنهاد شده؛ قبل از اجرا بازبینی کنید.",
    ]
      .filter(Boolean)
      .join("\n\n"),
    expectedImpact: `کاهش اثر علل دسته «${category.name}» بر انحراف شاخص و بهبود قابل اندازه‌گیری در دوره بعد`,
  };
}
