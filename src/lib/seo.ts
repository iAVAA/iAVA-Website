/**
 * Search-engine metadata: page titles and schema.org JSON-LD. Pure functions so the shapes
 * can be unit-tested; BaseLayout turns them into <head> tags.
 */

export const SITE_NAME = "iava";

/** "iava" on the home page, "iava - <section>" everywhere else. */
export function pageTitle(section?: string): string {
  return section ? `${SITE_NAME} - ${section}` : SITE_NAME;
}

export interface Crumb {
  name: string;
  url: string;
}

export interface PersonInput {
  name: string;
  alternateName: string;
  url: string;
  image: string;
  jobTitle: string;
  description: string;
  email: string;
  sameAs: readonly string[];
  knowsLanguage: readonly string[];
  alumniOf: { name: string; url: string };
  worksFor: { name: string; url?: string }[];
  knowsAbout: readonly string[];
}

export function personLd(p: PersonInput) {
  return {
    "@context": "https://schema.org",
    "@type": "Person",
    "@id": `${p.url}#person`,
    name: p.name,
    alternateName: p.alternateName,
    url: p.url,
    image: p.image,
    jobTitle: p.jobTitle,
    description: p.description,
    email: `mailto:${p.email}`,
    sameAs: [...p.sameAs],
    knowsLanguage: [...p.knowsLanguage],
    knowsAbout: [...p.knowsAbout],
    address: { "@type": "PostalAddress", addressLocality: "Rome", addressCountry: "IT" },
    alumniOf: { "@type": "CollegeOrUniversity", name: p.alumniOf.name, url: p.alumniOf.url },
    worksFor: p.worksFor.map((o) => ({ "@type": "Organization", ...o })),
  };
}

export function websiteLd(url: string, inLanguage: string, personUrl: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${url}#website`,
    name: SITE_NAME,
    url,
    inLanguage,
    author: { "@id": `${personUrl}#person` },
  };
}

export function breadcrumbLd(crumbs: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: c.url,
    })),
  };
}

export interface ProjectInput {
  name: string;
  description: string;
  url: string;
  inLanguage: string;
  datePublished: Date;
  keywords: readonly string[];
  codeRepository?: string | undefined;
  image?: string | undefined;
  authorUrl: string;
}

export function projectLd(p: ProjectInput) {
  return {
    "@context": "https://schema.org",
    "@type": p.codeRepository ? "SoftwareSourceCode" : "CreativeWork",
    name: p.name,
    description: p.description,
    url: p.url,
    inLanguage: p.inLanguage,
    datePublished: p.datePublished.toISOString().slice(0, 10),
    keywords: p.keywords.join(", "),
    ...(p.codeRepository ? { codeRepository: p.codeRepository } : {}),
    ...(p.image ? { image: p.image } : {}),
    author: { "@id": `${p.authorUrl}#person` },
  };
}

/** JSON for a <script type="application/ld+json">, safe against closing the tag early. */
export function ldJson(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
