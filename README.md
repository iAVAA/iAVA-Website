# iava portfolio

Personal portfolio of Salvatore Iavarone: projects, resume, a Playground of
interactive experiments and a home page you can play as a platformer. English and Italian.

Live at <https://iavaa.github.io/iava/>.

Built with [Astro](https://astro.build), [three.js](https://threejs.org),
[Tailwind CSS](https://tailwindcss.com) and TypeScript.

## Run it with Docker (no Node needed)

Requires Docker Desktop (or Docker Engine with Compose v2).

```bash
docker compose up dev            # dev server with hot reload: http://localhost:4321
docker compose up --build web    # production build behind nginx: http://localhost:8080
```

Run any project command inside the container:

```bash
docker compose run --rm tools pnpm lint      # Biome
docker compose run --rm tools pnpm check     # types and content schemas
docker compose run --rm tools pnpm test      # unit tests (A*, game logic)
docker compose run --rm tools pnpm add <package>
```

Dependencies live in a Docker volume, so nothing is installed on your machine. After changing
`package.json` from outside the container, restart `dev` (it runs `pnpm install` on start).

The `Dockerfile` has four stages: `dev` (Astro dev server), `build` (lint, type-check, test, build),
`dist` (only the built files) and `prod` (nginx serving the site on port 8080, unprivileged, with
a `/healthz` endpoint and long-lived caching for fingerprinted assets).

### Without Docker

Node.js 22.23 or newer and pnpm 12 (`npm i -g pnpm@12`), then `pnpm install` and `pnpm dev`.
Browser tests: `pnpm exec playwright install chromium` once, then `pnpm test:e2e`.

## Project layout

```
src/
├── pages/            routes: [locale]/{index,work,resume,playground,contact}, 404, root redirect
├── layouts/          BaseLayout (head, view transitions, header, footer)
├── components/
│   ├── layout/       Header, Footer
│   ├── ui/           Icon, Timeline (small reusable pieces)
│   ├── home/         Hero, NowStrip
│   └── work/         ProjectRow
├── scripts/          browser-only modules, loaded on demand
│   ├── game/         "Play the page" platformer (renderer, sprite)
│   └── playground/   one folder per Playground experiment
├── lib/              pure TypeScript, no DOM, covered by unit tests
│   ├── game/         platformer physics, best-score storage
│   ├── playground/   algorithms behind the Playground experiments
│   └── content.ts, paths.ts, profile.ts
├── content/          projects (MDX, en/it), resume data (YAML)
├── i18n/             UI strings and locale helpers
├── assets/           photos and covers, optimised at build time
└── styles/           global.css (Tailwind 4 theme tokens)
tests/
├── unit/             Vitest, mirrors src/lib
└── e2e/              Playwright smoke tests
docker/, Dockerfile, compose.yaml   containers for dev and production
.github/workflows/    build in Docker, deploy to GitHub Pages
```

## Editing content

Everything you read on the site lives in `src/content/`:

- `projects/en/*.mdx` and `projects/it/*.mdx`: one file per project and language, same file name.
- `experience.yaml`, `education.yaml`, `skills.yaml`, `languages.yaml`, `certificates.yaml`.
- UI text: `src/i18n/ui.ts`.
- Resume PDF: `public/cv/salvatore-iavarone-resume.pdf`.

## Deploying

`.github/workflows/deploy.yml` runs lint, type checks, tests and the build in Docker on every
pull request into `main`. Nothing is published from a pull request. When a pull request is
merged, the merge commit on `main`:

1. deploys the static files to **GitHub Pages**, and
2. publishes the nginx image to `ghcr.io/iavaa/iava` (tags `latest` and the short commit
   SHA) for any container host.

A direct push to `main` that did not come from a merged pull request is built but not deployed.

One-time setup:

- Settings > Pages > Source: **GitHub Actions**.
- Settings > Rules > Rulesets: target `main`, require a pull request before merging and block
  force pushes, so `main` only changes through pull requests.
- Custom domain (optional): set the repository variables `SITE_URL` (e.g. `https://example.dev`)
  and `BASE_PATH` (`/`).

Build for another static host by hand:

```bash
docker build --target dist --output dist --build-arg SITE_URL=https://example.dev .
```

The previous jQuery version of the site is in the history of the `main` branch.
