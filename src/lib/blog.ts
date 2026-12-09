// Blog helpers shared by the blog, category, trail and model pages.
import { getCollection, type CollectionEntry } from "astro:content";

export type Post = CollectionEntry<"blog">;

export const categories = [
  { name: "Road spotlight", slug: "road-spotlight", title: "Road Spotlights: Seasonal Guides to Great Driving Roads", blurb: "One road at a time, with what the season means for driving it." },
  { name: "Tech", slug: "tech", title: "{marque} Tech Explained: Systems, Maintenance and Known Issues", blurb: "Mechanical and ownership topics, explained plainly." },
  { name: "History", slug: "history", title: "{marque} History: Cars, Drivers, Races and Anniversaries", blurb: "Cars, people, races and anniversaries." },
  { name: "News", slug: "news", title: "{marque} News for Owners: Models, Recalls and Factory News", blurb: "Factory, model and recall news that matters to owners." },
  { name: "Events", slug: "events", title: "{marque} Events: Rally, Race and Gathering Previews and Results", blurb: "Rallies, races and gatherings: previews and results." },
] as const;

export const categorySlug = (name: string) => categories.find((c) => c.name === name)?.slug ?? "news";

export async function allPosts(): Promise<Post[]> {
  return (await getCollection("blog")).sort((a, b) => +b.data.date - +a.data.date);
}

/** Posts whose body links to a site path such as "/trails/stelvio-pass/", newest first. */
export async function postsLinkingTo(path: string, limit = 6): Promise<Post[]> {
  const bare = path.replace(/\/$/, "");
  const re = new RegExp(`\\]\\(${bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/?(#[^)]*)?\\)`);
  return (await allPosts()).filter((p) => re.test(p.body ?? "")).slice(0, limit);
}

export const fmtDate = (d: Date, month: "short" | "long" = "short") =>
  d.toLocaleDateString("en-GB", { day: "numeric", month, year: "numeric" });
