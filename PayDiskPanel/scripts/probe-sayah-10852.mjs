import { createRequire } from "module";
import { loadEnvLocal } from "./_load-env-local.mjs";
import { pathToFileURL } from "url";
import { join } from "path";

loadEnvLocal(import.meta.url);

const href = pathToFileURL(
  join(process.cwd(), "src/lib/sayah/tatbigh.ts"),
).href;

// Prefer compiled JS path — load via dynamic import of built next isn't easy.
// Call REST/SOAP directly like the lib does.
const username = process.env.PAYDISK_SAYAH_USERNAME || "";
const password = process.env.PAYDISK_SAYAH_PASSWORD || "";
const userKey = process.env.PAYDISK_SAYAH_USER_KEY || "";
const bundleId = process.env.PAYDISK_SAYAH_BUNDLE_ID || "";
const mode = (process.env.PAYDISK_SAYAH_MODE || "auto").toLowerCase();

const nationalId = "0072223669";
const shebaId = "IR030130100000000436286490";

console.log({ mode, hasUser: !!username, hasKey: !!userKey, hasBundle: !!bundleId });

const auth = "Basic " + Buffer.from(`${username}:${password}`).toString("base64");

async function tryRest() {
  if (!userKey || !bundleId) {
    console.log("REST skip — no NIX keys");
    return null;
  }
  const url =
    "https://gservices.nix.gov.ir/ctx/gw/cbiir/tatbigh/1.0/SayahEstelam/CustomerHasShebaId";
  const body = JSON.stringify({
    accountOwnerType: "1",
    nationalId,
    legalId: "0",
    shebaId,
  });
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      USER_KEY: userKey,
      "bundle-id": bundleId,
      X_Authorization: auth,
    },
    body,
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  console.log("REST status", res.status);
  console.log("REST body", text.slice(0, 2000));
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function trySoap() {
  const soapUrl =
    process.env.PAYDISK_SAYAH_SOAP_URL ||
    "https://gsbservices.iran.gov.ir/BankMarkazi/SayahEstelam/TatbighService.svc";
  const envelope = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
  <s:Body>
    <CustomerHasShebaId xmlns="http://tempuri.org/">
      <accountOwnerType>1</accountOwnerType>
      <nationalId>${nationalId}</nationalId>
      <legalId>0</legalId>
      <shebaId>${shebaId}</shebaId>
    </CustomerHasShebaId>
  </s:Body>
</s:Envelope>`;
  const res = await fetch(soapUrl, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: '"http://tempuri.org/ITatbighService/CustomerHasShebaId"',
      Authorization: auth,
    },
    body: envelope,
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  console.log("SOAP status", res.status);
  console.log("SOAP body", text.slice(0, 2000));
  return text;
}

const rest = await tryRest();
const soap = await trySoap();
console.log("done");
