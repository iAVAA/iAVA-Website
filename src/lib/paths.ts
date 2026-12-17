import { locales } from "@/i18n/ui";

export function localeStaticPaths() {
  return locales.map((locale) => ({ params: { locale } }));
}
