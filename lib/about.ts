import fs from "fs";
import path from "path";
import matter from "gray-matter";
import { remark } from "remark";
import html from "remark-html";
import { cache } from "react";

export interface AboutContent {
  heading: string;
  image: string | null;
  imageAlt: string;
  /** Body rendered from markdown (italics, bold, links). */
  html: string;
}

// Bio copy lives in _data/about.md: frontmatter for the heading and photo,
// body is markdown, paragraphs separated by blank lines.
export const getAbout = cache((): AboutContent | null => {
  const filePath = path.join(process.cwd(), "_data", "about.md");
  if (!fs.existsSync(filePath)) return null;
  const { data, content } = matter(fs.readFileSync(filePath, "utf-8"));
  return {
    heading: data.heading || "Biography",
    image: data.image || null,
    imageAlt: data.image_alt || "",
    html: String(remark().use(html).processSync(content)),
  };
});
