import type { CSSProperties } from "react";
import { colorForCategory, iconForCategory } from "../lib/categoryColors.js";

export function CategoryTag({ category }: { category: string }) {
  const color = colorForCategory(category);
  return (
    <span className="category-tag" style={{ "--c": color } as CSSProperties}>
      <span className="category-tag__dot" aria-hidden="true" />
      <span aria-hidden="true">{iconForCategory(category)}</span> {category}
    </span>
  );
}
