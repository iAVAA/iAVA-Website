export const profile = {
  name: "Salvatore Iavarone",
  handle: "iAVA",
  email: "lorenzoiava11@gmail.com",
  resumePdf: "/cv/salvatore-iavarone-resume.pdf",
  links: [
    { id: "github", label: "GitHub", href: "https://github.com/iAVAA", handle: "iAVAA" },
    {
      id: "linkedin",
      label: "LinkedIn",
      href: "https://www.linkedin.com/in/salvatoreiavarone/",
      handle: "salvatoreiavarone",
    },
    {
      id: "instagram",
      label: "Instagram",
      href: "https://www.instagram.com/iava_a_/",
      handle: "iava_a_",
    },
    { id: "x", label: "X", href: "https://x.com/iavaa__", handle: "iavaa__" },
  ],
} as const;

export type SocialId = (typeof profile.links)[number]["id"];
