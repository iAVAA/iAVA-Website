import type { APIRoute } from "astro";

export const GET: APIRoute = () => {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
  const manifest = {
    name: "iava",
    short_name: "iava",
    description: "Salvatore Iavarone, software engineer in Rome.",
    start_url: `${base}en/`,
    scope: base,
    display: "standalone",
    background_color: "#2b2422",
    theme_color: "#2b2422",
    icons: [{ src: `${base}favicon.svg`, sizes: "any", type: "image/svg+xml" }],
  };
  return new Response(JSON.stringify(manifest, null, 2), {
    headers: { "Content-Type": "application/manifest+json" },
  });
};
