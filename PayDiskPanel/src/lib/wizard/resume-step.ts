/** Remember the wizard step a transaction was last opened on. */

export function rememberWizardStep(
  family: "yarane" | "mostamari",
  trId: number,
  step: string,
) {
  if (!trId || !step || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`paydisk-step-${family}-${trId}`, step);
  } catch {
    /* private mode */
  }
}

export function readWizardStep(
  family: "yarane" | "mostamari",
  trId: number,
): string {
  if (!trId || typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(`paydisk-step-${family}-${trId}`) || "";
  } catch {
    return "";
  }
}
