import { redirect } from "next/navigation";

/**
 * After «دولت من», the IdP often lands on dargah instead of VerifySSO.
 * Opening this URL (or /LoginSSO) reuses the IdP session and completes app login.
 */
export default function DolatManResumePage() {
  redirect("/LoginSSO");
}
