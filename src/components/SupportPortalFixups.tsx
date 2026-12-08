"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

// support.sap.com ships UDEX masthead/footer components whose shadow CSS keeps
// header/logo/nav `visibility:hidden` until its (stripped) JS reveals them.
// This static clone re-applies the revealed state. No layout change.
const REVEAL_SEL =
  "header,nav,img,a,.udex-masthead-shell,.udex-masthead-shell__logo-image,.udex-masthead-shell__landing-wrap,.udex-masthead-shell__main-content,.udex-masthead-shell__menu,.udex-masthead-shell__nav";

export default function SupportPortalFixups() {
  const pathname = usePathname();

  useEffect(() => {
    const apply = () => {
      document
        .querySelectorAll<HTMLElement>("udex-masthead-shell, udex-masthead-item, udex-footer, udex-avatar")
        .forEach((el) => {
          el.style.visibility = "visible";
          el.style.opacity = "1";
          const sr = el.shadowRoot;
          if (!sr) return;
          sr.querySelectorAll<HTMLElement>(REVEAL_SEL).forEach((n) => {
            n.style.visibility = "visible";
            n.style.opacity = "1";
          });
        });
    };
    apply();
    const a = window.setTimeout(apply, 300);
    const b = window.setTimeout(apply, 1000);
    return () => { window.clearTimeout(a); window.clearTimeout(b); };
  }, [pathname]);

  return null;
}
