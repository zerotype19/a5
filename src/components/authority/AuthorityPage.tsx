import { MobileActions } from "@/components/marketing/MobileActions";
import {TownServices} from "./TownServices";
import {getCountyBySlug} from "@config/counties";
import { ArrowIcon } from "@/components/ArrowIcon";
import { ContentDiscovery } from "./ContentDiscovery";
import { Button } from "@/components/Button";
import { PageIntro } from "@/components/templates/PageIntro";
import { buildPageOutline } from "@/lib/authority/outline";
import { fetchPublishedPages } from "@/lib/authority/query";
import { requestHref } from "@/lib/intake/context";
import { ServiceLanding } from "./ServiceLanding";
import type { ReactNode } from "react";
import { AuthorityBreadcrumbs } from "@/components/authority/AuthorityBreadcrumbs";
import { AuthoritySections } from "@/components/authority/AuthoritySections";
import { buildBreadcrumbs } from "@/lib/authority/breadcrumbs";
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildOrganizationSchema,
  buildServiceSchema,
  serializeJsonLd,
} from "@/lib/authority/schema";
import { buildCanonicalUrl, buildContentPathFromRecord } from "@/lib/authority/urls";
import type { PublicContentPage } from "@/lib/authority/types";
import styles from "./AuthorityPage.module.css";

type Props = {
  page: PublicContentPage;
  children?: ReactNode;
  discoveryPages?: import("@/lib/authority/types").ContentPageRecord[];
};

export async function AuthorityPage({ page, children, discoveryPages }: Props) {
  const isServicePage = page.page_type === "SERVICE" || page.page_type === "SERVICE_LOCATION";
  // Share the discovery query with the service budget link rather than fetching twice.
  const pages = discoveryPages ?? (isServicePage ? await fetchPublishedPages() : undefined);
  const townLocation = page.page_type === "LOCATION" ? page.primary_location_id : null;
  const outline = buildPageOutline(page);
  const kinds: Record<string, string> = { LOCATION: "In your neighborhood", PROBLEM: "Start with what you see", GUIDE: "Homeowner guide", COST_GUIDE: "Planning your project", COMPARISON: "Know your options", PROJECT: "Project story", CORE: "About A5" };
  const path =
    buildContentPathFromRecord(page, page.problem?.slug) ?? `/${page.slug}`;
  const crumbs = buildBreadcrumbs(page, {
    problemSlug: page.problem?.slug,
    problemName: page.problem?.name,
  });

  const schemas: Record<string, unknown>[] = [
    buildOrganizationSchema(),
    buildBreadcrumbSchema(crumbs),
  ];

  const county = page.page_type === "CORE" ? getCountyBySlug(page.slug) : undefined;
  const pageRequestHref = requestHref({
    county: county?.id,
    service: page.primary_service_id,
    location: page.primary_location_id,
    problem: page.problem?.slug,
  });
  const isArticle = ["PROBLEM", "GUIDE", "COST_GUIDE", "COMPARISON", "PROJECT"].includes(page.page_type);
  if(county) schemas.push({
    "@context":"https://schema.org", "@type":"CollectionPage",
    name:page.title, description:page.meta_description, url:buildCanonicalUrl(path),
    about:{"@type":"AdministrativeArea",name:`${county.name}, New Jersey`,containedInPlace:{"@type":"State",name:"New Jersey"}},
    isPartOf:{"@type":"CollectionPage",name:"North Jersey home services directory",url:buildCanonicalUrl('/home-services')}
  });

  if (
    page.primary_service_id &&
    (page.page_type === "SERVICE" || page.page_type === "SERVICE_LOCATION")
  ) {
    const serviceSchema = buildServiceSchema({
      serviceId: page.primary_service_id,
      path,
      description: page.meta_description,
      locationId: page.primary_location_id,
    });
    if (serviceSchema) schemas.push(serviceSchema);
  }

  if (
    page.page_type === "GUIDE" ||
    page.page_type === "COST_GUIDE" ||
    page.page_type === "COMPARISON"
  ) {
    schemas.push(
      buildArticleSchema({
        title: page.title,
        description: page.meta_description,
        path,
        datePublished: page.published_at,
        dateModified: page.updated_at,
      }),
    );
  }

  return (
    <main className={styles.main} data-kind={page.page_type}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(schemas) }}
      />
      <div className={styles.inner}>
        <AuthorityBreadcrumbs items={crumbs} />
        {page.status === "PUBLISHED" && !page.indexable && page.created_by !== "a5-municipal-directory-2026-10" ? (
          <p className={styles.fixtureNote}>
            Published for review — not indexed.
          </p>
        ) : null}
        {isServicePage ? (
          <ServiceLanding page={page} pages={pages ?? []}><AuthoritySections page={page} />{children}</ServiceLanding>
        ) : <>
          <PageIntro eyebrow={page.page_type === "CORE" && getCountyBySlug(page.slug) ? "North Jersey home services" : kinds[page.page_type]} title={page.h1} />
          {page.page_type === "CORE" && getCountyBySlug(page.slug) && <p style={{marginBottom:"2rem"}}><a href="#municipalities">Find your municipality and request service</a></p>}
          {townLocation && <>
            <div className={styles.townIntro}>
              <div>
              <p className={styles.networkIntro}>Tell us what you need, and we’ll help find a local pro for the job.</p>
              <Button href={requestHref({location: townLocation})}>Find a home pro <ArrowIcon /></Button>
              </div>
              <AuthoritySections page={page} sectionRange={[0, 0]} layout="townAnswer" />
            </div>
            <div className={styles.townProjects}><AuthoritySections page={page} sectionRange={[0, 1]} includeAnswer={false} layout="townProjects" /></div>
            <TownServices locationId={townLocation} />
          </>}
          <div className={townLocation ? styles.townDetails : styles.articleLayout}>
            {!townLocation && <aside className={styles.articleAside}>
              {outline.length > 1 && <nav aria-label="On this page"><h2>On this page</h2><ol>{outline.map(item => <li key={item.id}><a href={`#${item.id}`}>{item.label}</a></li>)}</ol></nav>}
              {outline.length > 1 && <details className={styles.mobileContents}><summary>On this page</summary><nav aria-label="Guide contents"><ol>{outline.map(item => <li key={item.id}><a href={`#${item.id}`}>{item.label}</a></li>)}</ol></nav></details>}
              <div className={styles.helpCard}><h2>Ready to get started?</h2><p>{page.page_type === "COST_GUIDE" ? "Tell us what you need, and we’ll help find a local pro for the job." : "Tell us what you need, and we’ll help find a local pro for the job."}</p><Button href={pageRequestHref}>Find a home pro <ArrowIcon /></Button></div>
            </aside>}
            <div className={styles.articleBody}><AuthoritySections page={page} sectionRange={townLocation ? [1] : undefined} includeAnswer={!townLocation} layout={townLocation ? "townDetails" : undefined} requestActionHref={isArticle ? pageRequestHref : undefined} />{children}</div>
          </div>
        </>}

        <ContentDiscovery page={page} pages={pages} />
      </div>
      <MobileActions href={pageRequestHref} />
    </main>
  );
}
