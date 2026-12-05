import type { Metadata } from "next";
import { LocaleProvider } from "@/lib/i18n/locale";
import "./globals.css";

export const metadata: Metadata = {
  title: "دستیار هوش مدیریتی | سازمان بهزیستی کشور",
  description:
    "دستیار هوش مدیریتی سازمان بهزیستی کشور — دانش سازمانی، بخشنامه‌ها، قوانین و پشتیبانی تصمیم با احراز هویت سازمانی",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <LocaleProvider>
          <div className="app-shell app-shell--agent">{children}</div>
        </LocaleProvider>
      </body>
    </html>
  );
}
