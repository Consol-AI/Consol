/** Public site metadata shared by the landing page, metadata routes, and JSON-LD. */

function resolveSiteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return `https://${vercel}`;
  return "http://127.0.0.1:43123";
}

export const site = {
  name: "Consol",
  url: resolveSiteUrl(),
  title: "Consol — Run your business with AI specialists in the loop",
  shortDescription:
    "Pick a business outcome; Consol pairs SEO, outreach, engineering, and analytics expertise for you.",
  description:
    "Consol is an AI product factory and business-ops shop: capability packs pair plain-language outcomes with specialist teammates, guided flows, and human gates — so you can grow traffic, win partners, ship product, and read the numbers without being an expert in each craft.",
  keywords: [
    "AI business operations",
    "AI product management",
    "AI workspace",
    "product factory",
    "AI teammates",
    "AI agents for teams",
    "SEO automation",
    "partner outreach AI",
    "software delivery workflow",
    "cross-functional collaboration",
  ],
} as const;
