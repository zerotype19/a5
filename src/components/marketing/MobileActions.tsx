"use client";

import { ArrowIcon } from "@/components/ArrowIcon";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SITE } from "@config/site";
import { phoneTelHref } from "@/lib/phone";
import { requestHref } from "@/lib/intake/context";
import styles from "./Marketing.module.css";

/** Content pages supply their saved service/location; other pages use route context. */
export function MobileActions({ href: contextualHref }: { href?: string }) {
  const path = usePathname() ?? "/";
  if (/^\/(request-service|vendors|admin|check-in|opportunity)(\/|$)/.test(path)) return null;
  const parts = path.split("/");
  const href = contextualHref ?? (
    parts[1] === "cost-guides"
      ? requestHref({ service: parts[2]?.endsWith("-cost") ? parts[2].slice(0, -5) : undefined })
      : parts[1] === "services"
        ? requestHref({ service: parts[2], problem: parts[3] })
        : parts[1] === "home-services"
          ? requestHref({ location: parts[2] })
          : requestHref({ location: parts[1], service: parts[2] })
  );
  return (
    <nav className={styles.mobile} aria-label="Quick contact" data-mobile-actions={contextualHref ? "page" : "fallback"}>
      <a href={phoneTelHref(SITE.phone)}>Call A5</a>
      <Link href={href} prefetch={false}>Find a home pro <ArrowIcon /></Link>
    </nav>
  );
}
