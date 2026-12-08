import type { Region } from "@/data/regions";

// sap.com's footer as each country site shows it. The footer markup is shared
// (src/data/site-footer.ts); only its text and its link prefix change.
// Strings were copied from the live footer of each country site.
const FOOTER_TEXT: Record<string, Record<string, string>> = {
  ar: {
    "Ask Joule": "اسأل Joule",
    Pakistan: "باكستان",
    "Or see our complete list of": "أو راجع القائمة الكاملة",
    "local country numbers": "لأرقام الدول المحلية",
    "Contact us": "تراسل معنا",
    "Quick links": "الارتباطات السريعة",
    Industries: "الصناعات",
    "Find a partner": "بحث عن شريك",
    "Trials and demos": "الإصدارات التجريبية والعروض التوضيحية",
    "Find services": "بحث عن الخدمات",
    Trending: "المتداول",
    "AI platform": "النظام الأساسي للذكاء الاصطناعي",
    "Artificial Intelligence": "الذكاء الاصطناعي",
    "Midsize business solutions": "حلول الشركات المتوسطة الحجم",
    Sustainability: "الاستدامة",
    "Partner ecosystem": "شبكة الشركاء",
    "About SAP": "نبذة مختصرة",
    "Company information": "معلومات الشركة",
    "Worldwide directory": "الدليل العالمي",
    "Investor Relations": "علاقات المستثمرين",
    Careers: "الوظائف",
    "News and press": "الأخبار والنشرات الصحفية",
    "Blogs and resources": "المدونات والموارد",
    Events: "الأحداث",
    "Customer stories": "قصص العملاء",
    Newsletter: "رسائل الأخبار",
    "Site information": "معلومات الموقع",
    Privacy: "خصوصية",
    "Terms of use": "شروط الاستخدام",
    "Legal disclosure": "الإفصاح القانوني",
    Copyright: "حق النشر",
    Trademark: "علامة تجارية",
    "Cookie statement": "بيان ملفات تعريف الارتباط",
    "Cookie preferences": "تفضيلات ملفات تعريف الارتباط",
    "© 2026 SAP SE or an SAP affiliate company. All rights reserved.":
      "حقوق النشر © 2026 لشركة SAP SE أو إحدى الشركات التابعة لشركة SAP. جميع الحقوق محفوظة.",
    "Visit our Careers site": "زيارة موقع الوظائف الخاص بنا",
    "Back to top": "العودة لأعلى",
  },
};

// Links the Arabic footer doesn't have (sap.com drops them there).
const FOOTER_HIDDEN: Record<string, string[]> = {
  ar: ["/products/mobile/applications"],
};

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The footer for the current country site: local links keep the site's
 * prefix (/mena-ar/about/company), and text is that site's language when
 * sap.com translates it.
 */
export function localizeFooterHtml(html: string, region: Region | undefined): string {
  if (!region) return html;
  let out = html;

  for (const href of FOOTER_HIDDEN[region.language] ?? []) {
    out = out.replace(new RegExp(`<li><a[^>]*href="${escapeRegExp(href)}"[\\s\\S]*?</li>`), "");
  }

  // Internal links: "/x" -> "/mena-ar/x"; sap.com MENA links -> this site.
  out = out.replace(/href="(\/[^"#]*)"/g, (match, path: string) => {
    if (path.startsWith("/captured/") || path.startsWith("/reference/")) return match;
    if (path.startsWith(`${region.href}/`) || path === region.href) return match;
    return `href="${path === "/" ? region.href : `${region.href}${path}`}"`;
  });
  out = out.replace(/href="https:\/\/www\.sap\.com\/mena\/([^"]*?)(?:\.html)?"/g, `href="${region.href}/$1"`);

  const dictionary = FOOTER_TEXT[region.language];
  if (dictionary) {
    for (const [english, local] of Object.entries(dictionary)) {
      const e = escapeRegExp(english);
      out = out
        .replace(new RegExp(`>${e}<`, "g"), `>${local}<`)
        .replace(new RegExp(`(aria-label|title|data-title)="${e}"`, "g"), `$1="${local}"`);
    }
  }
  return out;
}
