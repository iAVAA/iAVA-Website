import { describe, expect, it } from "vitest";
import { breadcrumbLd, ldJson, pageTitle, projectLd } from "@/lib/seo";

describe("seo", () => {
  it("titles the home page iava and sections iava - <section>", () => {
    expect(pageTitle()).toBe("iava");
    expect(pageTitle("Resume")).toBe("iava - Resume");
  });

  it("numbers breadcrumbs from 1", () => {
    const b = breadcrumbLd([
      { name: "iava", url: "https://x/en/" },
      { name: "Work", url: "https://x/en/work/" },
    ]);
    expect(b.itemListElement.map((i) => i.position)).toEqual([1, 2]);
    expect(b.itemListElement[1]?.item).toBe("https://x/en/work/");
  });

  it("marks projects with a repository as source code", () => {
    const base = {
      name: "A",
      description: "d",
      url: "https://x/en/work/a/",
      inLanguage: "en",
      datePublished: new Date("2026-05-01"),
      keywords: ["Python", "Docker"],
      authorUrl: "https://x/",
    };
    expect(projectLd({ ...base, codeRepository: "https://github.com/a/b" })["@type"]).toBe(
      "SoftwareSourceCode",
    );
    expect(projectLd(base)["@type"]).toBe("CreativeWork");
    expect(projectLd(base).datePublished).toBe("2026-05-01");
  });

  it("escapes < so JSON-LD can't close its script tag", () => {
    expect(ldJson({ a: "</script>" })).not.toContain("</script>");
  });
});
