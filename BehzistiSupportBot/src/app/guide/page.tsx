import Link from "next/link";
import { PublicSiteHeader } from "@/components/PublicSiteHeader";
import "../login/login.css";

const STEPS = [
  {
    title: "ورود به سامانه",
    body: "با ورود سازمانی (SSO) یا ثبت‌نام/ورود وارد شوید. پس از تأیید، به فضای کاری دستیار هدایت می‌شوید.",
  },
  {
    title: "افزودن دانش سازمانی",
    body: "در بخش دانش، FAQ، بخشنامه‌ها، وب‌سایت و فایل‌ها را اضافه کنید تا پاسخ‌ها بر اساس منابع سازمان باشد.",
  },
  {
    title: "فعال‌سازی مهارت‌ها",
    body: "مهارت‌هایی مثل جمع‌آوری اطلاعات تماس، پیگیری درخواست و انتقال به کارشناس را متناسب با نیاز واحد روشن کنید.",
  },
  {
    title: "آزمایش در پلی‌گراند",
    body: "قبل از انتشار، گفتگوها را در پلی‌گراند بسنجید، مدل را انتخاب کنید و کیفیت پاسخ را بررسی کنید.",
  },
  {
    title: "انتشار و پایش",
    body: "دستیار را روی کانال‌های موردنظر فعال کنید و از نمای کلی وضعیت گفتگوها، منابع و آمادگی را پایش کنید.",
  },
];

const FEATURES = [
  {
    title: "پاسخ‌گویی شبانه‌روزی",
    body: "مراجعان در هر ساعت سؤال می‌پرسند و دستیار بر اساس دانش سازمانی پاسخ می‌دهد؛ در صورت نیاز گفتگو به کارشناس منتقل می‌شود.",
  },
  {
    title: "پایگاه دانش یکپارچه",
    body: "منابع پراکنده (FAQ، بخشنامه، فایل) را متمرکز کنید تا پاسخ‌ها دقیق، یکدست و قابل‌اتکا بمانند.",
  },
  {
    title: "مهارت‌های عملیاتی",
    body: "جمع‌آوری اطلاعات تماس، پیگیری درخواست، خوش‌آمدگویی و انتقال به کارشناس بدون توسعهٔ سفارشی پیچیده.",
  },
  {
    title: "پلی‌گراند ایمن",
    body: "محیط آزمایشی برای سنجش کیفیت قبل از انتشار؛ مدل و رفتار دستیار را با خیال راحت تنظیم کنید.",
  },
  {
    title: "نمای عملیاتی سازمان",
    body: "وضعیت منابع دانش، گفتگوها و آمادگی دستیار را در یک نگاه ببینید و تصمیم‌های راه‌اندازی را سریع‌تر بگیرید.",
  },
  {
    title: "ورود سازمانی و ورود",
    body: "SSO برای کاربران سازمان و ورود/ثبت‌نام برای کسانی که به SSO دسترسی ندارند.",
  },
];

export default function GuidePage() {
  return (
    <main className="mg-login mg-guide" dir="rtl" lang="fa">
      <PublicSiteHeader active="guide" />

      <div className="mg-login__page">
        <section className="mg-guide__intro" aria-labelledby="mg-guide-title">
          <p className="mg-guide__eyebrow">راهنمای استفاده</p>
          <h1 id="mg-guide-title" className="mg-login__title">
            چگونه با دستیار کار کنید
          </h1>
          <p className="mg-login__subtitle">
            مسیر راه‌اندازی، کار روزمره و امکاناتی که سازمان شما برای پاسخ‌گویی
            هوشمند در اختیار دارد.
          </p>
          <div className="mg-guide__cta-row">
            <Link href="/login#login" className="mg-login__cta mg-login__cta--sso">
              رفتن به ورود
            </Link>
            <a href="#features" className="mg-login__cta mg-login__cta--local">
              مشاهده امکانات
            </a>
          </div>
        </section>

        <section
          className="mg-guide__block"
          aria-labelledby="mg-guide-how"
        >
          <h2 id="mg-guide-how" className="mg-guide__heading">
            نحوه کار با سامانه
          </h2>
          <ol className="mg-guide__steps">
            {STEPS.map((step, i) => (
              <li key={step.title} className="mg-guide__step">
                <span className="mg-guide__step-num" aria-hidden="true">
                  {i + 1}
                </span>
                <div>
                  <h3 className="mg-guide__step-title">{step.title}</h3>
                  <p className="mg-guide__step-body">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section
          id="features"
          className="mg-guide__block"
          aria-labelledby="mg-guide-features"
        >
          <h2 id="mg-guide-features" className="mg-guide__heading">
            امکانات و ارزش برای سازمان
          </h2>
          <ul className="mg-guide__features">
            {FEATURES.map((f) => (
              <li key={f.title} className="mg-guide__feature">
                <h3 className="mg-guide__feature-title">{f.title}</h3>
                <p className="mg-guide__feature-body">{f.body}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
