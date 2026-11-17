export const CATEGORY_ICONS: Record<string, string> = {
  sports: "🏆",
  cricket: "🏏",
  politics: "🏛️",
  business: "💼",
  busienss: "💼", // tolerate the existing seed-data typo rather than silently showing the fallback
  finance: "💰",
  weather: "🌦️",
  climate: "🌦️",
  tech: "💻",
  technology: "💻",
  science: "🔬",
  entertainment: "🎬",
  bollywood: "🎥",
  health: "🩺",
  education: "📚",
  college: "🎓",
  environment: "🌱",
  law: "⚖️",
  world: "🌍",
};

// Hand-picked, same family as the "v2 tiles" mockup's CATEGORIES map (Sports/Politics/
// Business/Tech/Entertainment use its exact hex values) extended to cover the rest of
// our existing categories.
export const CATEGORY_COLORS: Record<string, string> = {
  sports: "#F2553F",
  cricket: "#F2553F",
  politics: "#E39A0B",
  business: "#3563E9",
  busienss: "#3563E9",
  finance: "#3563E9",
  tech: "#8B5CF6",
  technology: "#8B5CF6",
  entertainment: "#DB2777",
  bollywood: "#DB2777",
  education: "#6366F1",
  college: "#6366F1",
  environment: "#16A34A",
  law: "#78716C",
  world: "#0891B2",
  weather: "#0EA5E9",
  climate: "#0EA5E9",
  science: "#14B8A6",
  health: "#F97316",
};

export const DEFAULT_CATEGORY_ICON = "🔮";
export const DEFAULT_CATEGORY_COLOR = "#64748B";

function normalize(category: string): string {
  return category.trim().toLowerCase();
}

export function iconForCategory(category: string): string {
  return CATEGORY_ICONS[normalize(category)] ?? DEFAULT_CATEGORY_ICON;
}

export function colorForCategory(category: string): string {
  return CATEGORY_COLORS[normalize(category)] ?? DEFAULT_CATEGORY_COLOR;
}
