// @ts-check
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

// Hosting is not decided yet (GitHub Pages, Vercel, ...).
// SITE_URL and BASE_PATH let any host build the same code:
//   GitHub Pages project repo: SITE_URL=https://iavaa.github.io BASE_PATH=/iAVA-Website
//   Vercel / custom domain:    SITE_URL=https://your-domain       (no BASE_PATH)
const site = process.env.SITE_URL ?? "https://iavaa.github.io";
const base = process.env.BASE_PATH ?? "/";

export default defineConfig({
  site,
  base,
  trailingSlash: "always",
  build: { format: "directory" },
  i18n: {
    locales: ["en", "it", "es"],
    defaultLocale: "en",
    routing: { prefixDefaultLocale: true, redirectToDefaultLocale: false },
  },
  integrations: [
    mdx(),
    sitemap({
      i18n: { defaultLocale: "en", locales: { en: "en", it: "it", es: "es" } },
      // Leave out the language redirect at the root and the 404 page.
      filter: (page) => {
        const path = new URL(page).pathname.slice(base.replace(/\/$/, "").length);
        return path !== "/" && path !== "" && !path.startsWith("/404");
      },
      changefreq: "monthly",
      lastmod: new Date(),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    // Inside Docker on Windows/macOS, file events don't cross the bind mount: poll instead.
    server: process.env.CHOKIDAR_USEPOLLING ? { watch: { usePolling: true, interval: 300 } } : {},
  },
});
