import { Resvg } from "@resvg/resvg-js";

const WIDTH = 1200;
const HEIGHT = 630;

const GOOD = "#12A373"; // --good
const CRITICAL = "#E5484D"; // --critical
const BRAND = "#3563E9"; // --series-1
const TEXT_PRIMARY = "#101828";
const TEXT_SECONDARY = "#42485C";
const MUTED = "#8A91A8";
const PAGE_BG = "#F5F6FA";

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** No real font metrics are available server-side, so this wraps on a
 * conservative estimated chars-per-line rather than measured text width —
 * fine for a share-card preview, which only needs to look reasonable, not
 * pixel-perfect. */
function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxCharsPerLine && current) {
      lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    } else {
      current = candidate;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);

  if (lines.length === maxLines) {
    const last = lines[maxLines - 1];
    const consumedWords = lines.join(" ").split(/\s+/).length;
    if (consumedWords < words.length) {
      lines[maxLines - 1] = last.length > maxCharsPerLine - 1 ? `${last.slice(0, maxCharsPerLine - 1)}…` : `${last}…`;
    }
  }
  return lines;
}

export interface ShareCardInput {
  title: string;
  category: string;
  yesWeightedPct: number;
  totalVotes: number;
  closesAt: string;
}

export function renderShareCardPng({ title, category, yesWeightedPct, totalVotes, closesAt }: ShareCardInput): Buffer {
  const yes = Math.max(0, Math.min(100, yesWeightedPct));
  const no = 100 - yes;
  const titleLines = wrapText(title, 30, 3);
  const barX = 80;
  const barWidth = WIDTH - barX * 2;
  const yesWidth = (barWidth * yes) / 100;

  const titleStartY = 300 - (titleLines.length - 1) * 32;
  const titleSvg = titleLines
    .map((line, i) => `<text x="80" y="${titleStartY + i * 64}" font-size="52" font-weight="700" fill="${TEXT_PRIMARY}">${escapeXml(line)}</text>`)
    .join("\n");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${PAGE_BG}" />
  <rect x="24" y="24" width="${WIDTH - 48}" height="${HEIGHT - 48}" rx="28" fill="#FFFFFF" />

  <circle cx="84" cy="90" r="14" fill="${BRAND}" />
  <text x="110" y="100" font-size="34" font-weight="800" fill="${TEXT_PRIMARY}">Mitro</text>

  <rect x="${WIDTH - 280}" y="68" width="200" height="44" rx="22" fill="#EEF2FF" />
  <text x="${WIDTH - 180}" y="97" font-size="20" font-weight="600" fill="${BRAND}" text-anchor="middle">${escapeXml(category)}</text>

  ${titleSvg}

  <text x="${barX}" y="430" font-size="28" font-weight="700" fill="${GOOD}">${yes.toFixed(0)}% Yes</text>
  <text x="${WIDTH - barX}" y="430" font-size="28" font-weight="700" fill="${CRITICAL}" text-anchor="end">${no.toFixed(0)}% No</text>

  <rect x="${barX}" y="450" width="${barWidth}" height="22" rx="11" fill="${CRITICAL}" />
  ${yes > 0 ? `<rect x="${barX}" y="450" width="${Math.max(22, yesWidth)}" height="22" rx="11" fill="${GOOD}" />` : ""}

  <text x="${barX}" y="520" font-size="22" fill="${TEXT_SECONDARY}">${totalVotes} vote${totalVotes === 1 ? "" : "s"} so far · closes ${escapeXml(closesAt)}</text>
  <text x="${WIDTH - barX}" y="${HEIGHT - 48}" font-size="20" fill="${MUTED}" text-anchor="end">Where Indians ask the real questions.</text>
</svg>`;

  return new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng();
}

export interface PredictionCardInput {
  title: string;
  category: string;
  direction: "YES" | "NO";
  confidence: number;
  predictedAt: string;
  resolved: boolean;
  correct: boolean | null;
}

/** Personal "I predicted X" card — distinct from the aggregate question card
 * above: this one is about a single user's own call, not the crowd's. */
export function renderPredictionCardPng({
  title,
  category,
  direction,
  confidence,
  predictedAt,
  resolved,
  correct,
}: PredictionCardInput): Buffer {
  const directionColor = direction === "YES" ? GOOD : CRITICAL;
  const titleLines = wrapText(title, 34, 2);
  const titleStartY = 230 - (titleLines.length - 1) * 28;
  const titleSvg = titleLines
    .map((line, i) => `<text x="80" y="${titleStartY + i * 56}" font-size="40" font-weight="700" fill="${TEXT_PRIMARY}">${escapeXml(line)}</text>`)
    .join("\n");

  const resultBadge = resolved
    ? `<rect x="80" y="500" width="260" height="56" rx="28" fill="${correct ? GOOD : CRITICAL}" />
       <text x="210" y="536" font-size="26" font-weight="700" fill="#FFFFFF" text-anchor="middle">${correct ? "✅ Correct" : "❌ Incorrect"}</text>`
    : "";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${PAGE_BG}" />
  <rect x="24" y="24" width="${WIDTH - 48}" height="${HEIGHT - 48}" rx="28" fill="#FFFFFF" />

  <circle cx="84" cy="90" r="14" fill="${BRAND}" />
  <text x="110" y="100" font-size="34" font-weight="800" fill="${TEXT_PRIMARY}">Mitro</text>

  <rect x="${WIDTH - 280}" y="68" width="200" height="44" rx="22" fill="#EEF2FF" />
  <text x="${WIDTH - 180}" y="97" font-size="20" font-weight="600" fill="${BRAND}" text-anchor="middle">${escapeXml(category)}</text>

  ${titleSvg}

  <rect x="80" y="340" width="420" height="110" rx="20" fill="${directionColor}" opacity="0.12" />
  <text x="110" y="400" font-size="48" font-weight="800" fill="${directionColor}">${direction}</text>
  <text x="250" y="400" font-size="48" font-weight="800" fill="${TEXT_PRIMARY}">${confidence}%</text>
  <text x="110" y="432" font-size="20" fill="${TEXT_SECONDARY}">my prediction</text>

  ${resultBadge}

  <text x="80" y="${HEIGHT - 60}" font-size="20" fill="${MUTED}">Predicted ${escapeXml(predictedAt)}</text>
  <text x="${WIDTH - 80}" y="${HEIGHT - 48}" font-size="20" fill="${MUTED}" text-anchor="end">Let's see who gets it right. · Mitro</text>
</svg>`;

  return new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng();
}
