import { redirect } from "next/navigation";

/**
 * Escape hatch after IdP «دولت من»: if the browser landed on dargah instead of
 * VerifySSO, opening this URL reuses the IdP session and finishes app login.
 */
export default function DolatManResumePage() {
  redirect("/LoginSSO");
}
