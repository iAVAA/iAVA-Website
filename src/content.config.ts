import { defineCollection } from "astro:content";
import { file, glob } from "astro/loaders";
import { z } from "astro/zod";

const localized = z.object({ en: z.string(), it: z.string() });
const yearMonth = z.string().regex(/^\d{4}(-\d{2})?$/, "Use YYYY or YYYY-MM");

export const projectKinds = [
  "ai",
  "software",
  "web",
  "game",
  "mobile",
  "3d",
  "music",
  "nft",
] as const;

const projects = defineCollection({
  loader: glob({ pattern: "**/*.mdx", base: "./src/content/projects" }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      summary: z.string(),
      kinds: z.array(z.enum(projectKinds)).min(1),
      date: z.coerce.date(),
      ongoing: z.boolean().default(false),
      tags: z.array(z.string()),
      cover: image().optional(),
      coverAlt: z.string().optional(),
      gallery: z.array(image()).optional(),
      links: z
        .object({
          repo: z.url().optional(),
          live: z.url().optional(),
          spotify: z.url().optional(),
          youtube: z.url().optional(),
          marketplace: z.url().optional(),
        })
        .default({}),
      featured: z.boolean().default(false),
      order: z.number().default(100),
      scene: z.enum(["gray-matter", "pathfinding", "particles"]).optional(),
      private: z.boolean().default(false),
    }),
});

const experience = defineCollection({
  loader: file("src/content/experience.yaml"),
  schema: z.object({
    role: localized,
    company: z.union([z.string(), localized]),
    companyUrl: z.url().optional(),
    location: localized.optional(),
    start: yearMonth,
    end: yearMonth.nullable(),
    type: z.enum(["full-time", "part-time", "freelance", "internship", "research", "student-team"]),
    description: localized,
    tags: z.array(z.string()).default([]),
  }),
});

const education = defineCollection({
  loader: file("src/content/education.yaml"),
  schema: z.object({
    institution: z.string(),
    institutionUrl: z.url().optional(),
    degree: localized,
    location: localized,
    start: yearMonth,
    end: yearMonth.nullable(),
    grade: z.string().optional(),
    description: localized.optional(),
    courses: z.array(localized).default([]),
  }),
});

const certificates = defineCollection({
  loader: file("src/content/certificates.yaml"),
  schema: z.object({
    name: z.string(),
    issuer: z.string(),
    date: yearMonth,
    url: z.url().optional(),
  }),
});

const skills = defineCollection({
  loader: file("src/content/skills.yaml"),
  schema: z.object({
    label: localized,
    items: z.array(z.object({ name: z.string(), icon: z.string().optional() })),
  }),
});

const languages = defineCollection({
  loader: file("src/content/languages.yaml"),
  schema: z.object({
    name: localized,
    level: localized,
    cefr: z.string().optional(),
  }),
});

export const collections = { projects, experience, education, certificates, skills, languages };
