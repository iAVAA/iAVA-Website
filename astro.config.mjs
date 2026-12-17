// @ts-check
import mdx from "@astrojs/mdx";
import react from "@astrojs/react";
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
    locales: ["en", "it"],
    defaultLocale: "en",
    routing: { prefixDefaultLocale: true, redirectToDefaultLocale: false },
  },
  integrations: [
    react(),
    mdx(),
    sitemap({
      i18n: { defaultLocale: "en", locales: { en: "en", it: "it" } },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    // Inside Docker on Windows/macOS, file events don't cross the bind mount: poll instead.
    server: process.env.CHOKIDAR_USEPOLLING ? { watch: { usePolling: true, interval: 300 } } : {},
  },
});
