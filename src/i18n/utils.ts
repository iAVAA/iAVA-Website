import { defaultLocale, type Locale, locales, type UIKey, ui } from "./ui";

export function isLocale(value: string | undefined): value is Locale {
  return locales.includes(value as Locale);
}

export function getLocale(currentLocale: string | undefined): Locale {
  return isLocale(currentLocale) ? currentLocale : defaultLocale;
}

export function useTranslations(locale: Locale) {
  return (key: UIKey) => ui[locale][key];
}

export function otherLocale(locale: Locale): Locale {
  return locale === "en" ? "it" : "en";
}

const base = import.meta.env.BASE_URL.replace(/\/$/, "");

/** Absolute path that respects the deploy base, always with a trailing slash. */
export function withBase(path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  const joined = `${base}${clean}`;
  return /\.[a-z0-9]+$/i.test(joined) || joined.endsWith("/") ? joined : `${joined}/`;
}

/** Localized page path, e.g. localizedPath("it", "/work") -> "/it/work/". */
export function localizedPath(locale: Locale, path = "/"): string {
  const clean = path === "/" ? "" : path.replace(/^\/?/, "/");
  return withBase(`/${locale}${clean}`);
}

/** Same page in the other language. Pathname must include the base. */
export function switchLocalePath(pathname: string, to: Locale): string {
  const rest = pathname.slice(base.length);
  const swapped = rest.replace(/^\/(en|it)(?=\/|$)/, `/${to}`);
  return `${base}${swapped === rest ? `/${to}/` : swapped}`;
}

export function formatMonth(value: string | null, locale: Locale, presentLabel: string): string {
  if (!value) return presentLabel;
  const [y, m] = value.split("-").map(Number);
  if (!m) return String(y);
  return new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", {
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(y ?? 2000, m - 1, 1)));
}
