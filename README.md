# iAVA, portfolio v2

Personal portfolio of Salvatore Iavarone: projects, resume, a 3D Lab built with three.js and two
small games on the home page. English and Italian.

Built with [Astro](https://astro.build), [React](https://react.dev),
[three.js](https://threejs.org) and [React Three Fiber](https://r3f.docs.pmnd.rs),
[Tailwind CSS](https://tailwindcss.com) and TypeScript.

## Run it

Requires Node.js 22.23 or newer and pnpm 12 (`corepack enable` installs it).

```bash
pnpm install
pnpm dev          # http://localhost:4321
pnpm build        # static site in dist/
pnpm preview
```

## Checks

```bash
pnpm check       # types and content schemas
pnpm lint        # Biome
pnpm test        # unit tests (A*, game logic)
pnpm exec playwright install chromium   # once
pnpm test:e2e    # browser smoke tests
```

## Editing content

Everything you read on the site lives in `src/content/`:

- `projects/en/*.mdx` and `projects/it/*.mdx`: one file per project and language, same file name.
- `experience.yaml`, `education.yaml`, `skills.yaml`, `languages.yaml`, `certificates.yaml`.
- UI text: `src/i18n/ui.ts`.
- Resume PDF: `public/cv/salvatore-iavarone-resume.pdf`.

## Deploying

The output is a static folder, so any static host works. Set `SITE_URL` (and `BASE_PATH` when the
site is served from a sub-folder) at build time:

```bash
# GitHub Pages, project repository
SITE_URL=https://iavaa.github.io BASE_PATH=/iAVA-Website pnpm build
# Vercel, Netlify, Cloudflare Pages or a custom domain
SITE_URL=https://your-domain.dev pnpm build
```

The previous jQuery version of the site is in the history of the `main` branch.
