import { type CollectionEntry, getCollection } from "astro:content";
import { type Locale, locales } from "@/i18n/ui";

export type Project = CollectionEntry<"projects">;

/** "en/agentforge" -> "agentforge" */
export function projectSlug(entry: Project): string {
  return entry.id.split("/").slice(1).join("/");
}

export function sortProjects(a: Project, b: Project): number {
  return a.data.order - b.data.order || b.data.date.getTime() - a.data.date.getTime();
}

export async function getProjects(locale: Locale): Promise<Project[]> {
  const all = await getCollection("projects");
  assertPaired(all);
  return all.filter((p) => p.id.startsWith(`${locale}/`)).sort(sortProjects);
}

/** Fails the build when a project is missing in any language. */
function assertPaired(all: Project[]) {
  const by = new Map<string, Set<string>>();
  for (const p of all) {
    const [loc] = p.id.split("/");
    const slug = projectSlug(p);
    by.set(slug, (by.get(slug) ?? new Set()).add(loc ?? ""));
  }
  const missing = [...by]
    .filter(([, l]) => l.size < locales.length)
    .map(([s, l]) => `${s} (only ${[...l]})`);
  if (missing.length) throw new Error(`Projects missing a translation: ${missing.join(", ")}`);
}

/** Sort by start date, most recent first, ongoing entries on top. */
export function byRecency<T extends { data: { start: string; end: string | null } }>(a: T, b: T) {
  if (!a.data.end !== !b.data.end) return a.data.end ? 1 : -1;
  return b.data.start.localeCompare(a.data.start);
}
