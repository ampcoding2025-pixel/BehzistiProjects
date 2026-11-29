import type { Metadata } from "next";
import { Vazirmatn } from "next/font/google";
import "./globals.css";

const vazir = Vazirmatn({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-vazir",
  display: "swap",
});

export const metadata: Metadata = {
  title: "پنل دیسکت پرداخت | سازمان بهزیستی",
  description: "پنل داخلی تهیه دیسکت مستمری و یارانه مراکز — فقط اینترانت ستاد",
};

/** Older intranet browsers (pre-Chrome 119) lack Promise.withResolvers; Next/React 19 need it. */
const PROMISE_WITH_RESOLVERS_POLYFILL = `
if (typeof Promise !== "undefined" && typeof Promise.withResolvers !== "function") {
  Promise.withResolvers = function withResolvers() {
    var resolve, reject;
    var promise = new Promise(function (res, rej) {
      resolve = res;
      reject = rej;
    });
    return { promise: promise, resolve: resolve, reject: reject };
  };
}
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl" className={vazir.variable}>
      <head>
        {/* Sync in <head> so it runs before async Next/React chunks. */}
        <script
          dangerouslySetInnerHTML={{ __html: PROMISE_WITH_RESOLVERS_POLYFILL }}
        />
      </head>
      <body className={`${vazir.className} antialiased`}>{children}</body>
    </html>
  );
}
