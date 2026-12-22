import { createHash } from "node:crypto";
import { Resvg } from "@resvg/resvg-js";
import jpeg from "jpeg-js";

/** WhatsApp shows a link preview's PNG unreliably (it fetches it, then drops it); an opaque JPEG always shows. */
export type CardFormat = "png" | "jpg";

// Loading the system fonts makes each render take most of a second, and link-preview apps
// give up on a slow image, so identical cards are served from memory.
const CARD_CACHE_LIMIT = 300;
const cardCache = new Map<string, Buffer>();

function rasterize(svg: string, format: CardFormat): Buffer {
  const key = `${format}:${createHash("sha1").update(svg).digest("base64")}`;
  const cached = cardCache.get(key);
  if (cached) return cached;

  const image = new Resvg(svg, { font: { loadSystemFonts: true } }).render();
  const card = format === "png" ? image.asPng() : jpeg.encode({ data: image.pixels, width: image.width, height: image.height }, 88).data;
  if (cardCache.size >= CARD_CACHE_LIMIT) cardCache.delete(cardCache.keys().next().value!);
  cardCache.set(key, card);
  return card;
}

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
  /** "Yes"/"No", or an A/B question's option names. */
  yesLabel: string;
  noLabel: string;
  /** A/B questions use neutral colours — neither option is "right". */
  neutral: boolean;
  status?: "OPEN" | "CLOSED" | "RESOLVED" | "WITHDRAWN" | "DISPUTED";
  resolutionLabel?: string | null;
  resolvedAt?: string | null;
}

const OPTION_B = "#8B5CF6";
const AMBER = "#D97706";

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function renderShareCard(
  { title, category, yesWeightedPct, totalVotes, closesAt, yesLabel, noLabel, neutral, status = "OPEN", resolutionLabel, resolvedAt }: ShareCardInput,
  format: CardFormat = "png",
): Buffer {
  const yesColor = neutral ? BRAND : GOOD;
  const noColor = neutral ? OPTION_B : CRITICAL;
  const yes = Math.max(0, Math.min(100, yesWeightedPct));
  const no = 100 - yes;
  const titleLines = wrapText(title, 30, 3);
  const barX = 80;
  const barWidth = WIDTH - barX * 2;
  const yesWidth = (barWidth * yes) / 100;

  const isResolved = status === "RESOLVED" && Boolean(resolutionLabel);
  const isVoid = status === "WITHDRAWN";
  const isDisputed = status === "DISPUTED";

  const badgeText = isResolved
    ? `RESOLVED: ${truncate(resolutionLabel!.toUpperCase(), 16)}`
    : isVoid
      ? "VOID · POINTS RETURNED"
      : isDisputed
        ? "UNDER DISPUTE"
        : category;
  const badgeBg = isResolved ? "#ECFDF5" : isVoid ? "#F3F4F6" : isDisputed ? "#FEF3C7" : "#EEF2FF";
  const badgeFg = isResolved ? GOOD : isVoid ? TEXT_SECONDARY : isDisputed ? AMBER : BRAND;
  const badgeW = Math.min(420, Math.max(200, badgeText.length * 13 + 56));

  const titleStartY = 300 - (titleLines.length - 1) * 32;
  const titleSvg = titleLines
    .map((line, i) => `<text x="80" y="${titleStartY + i * 64}" font-size="52" font-weight="700" fill="${TEXT_PRIMARY}">${escapeXml(line)}</text>`)
    .join("\n");

  const metaLine = isResolved
    ? `Crowd called ${yes >= no ? `${yes.toFixed(0)}% ${truncate(yesLabel, 18)}` : `${no.toFixed(0)}% ${truncate(noLabel, 18)}`} · ${totalVotes} call${totalVotes === 1 ? "" : "s"}${resolvedAt ? ` · Resolved ${resolvedAt}` : ""}`
    : isVoid
      ? `Voided · points returned · ${totalVotes} call${totalVotes === 1 ? "" : "s"}`
      : isDisputed
        ? `Result under review · ${totalVotes} call${totalVotes === 1 ? "" : "s"}`
        : `${totalVotes} call${totalVotes === 1 ? "" : "s"} so far · closes ${closesAt}`;

  const footerLine = isResolved
    ? "Call the next one · Mitro"
    : isVoid
      ? "No points lost · Mitro"
      : isDisputed
        ? "Final score pending · Mitro"
        : "Where Indians ask the real questions.";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${PAGE_BG}" />
  <rect x="24" y="24" width="${WIDTH - 48}" height="${HEIGHT - 48}" rx="28" fill="#FFFFFF" />

  <circle cx="84" cy="90" r="14" fill="${BRAND}" />
  <text x="110" y="100" font-size="34" font-weight="800" fill="${TEXT_PRIMARY}">Mitro</text>

  <rect x="${WIDTH - 80 - badgeW}" y="68" width="${badgeW}" height="44" rx="22" fill="${badgeBg}" />
  <text x="${WIDTH - 80 - badgeW / 2}" y="97" font-size="20" font-weight="700" fill="${badgeFg}" text-anchor="middle">${escapeXml(badgeText)}</text>

  ${titleSvg}

  <text x="${barX}" y="430" font-size="28" font-weight="700" fill="${yesColor}">${yes.toFixed(0)}% ${escapeXml(truncate(yesLabel, 26))}</text>
  <text x="${WIDTH - barX}" y="430" font-size="28" font-weight="700" fill="${noColor}" text-anchor="end">${no.toFixed(0)}% ${escapeXml(truncate(noLabel, 26))}</text>

  <rect x="${barX}" y="450" width="${barWidth}" height="22" rx="11" fill="${noColor}" />
  ${yes > 0 ? `<rect x="${barX}" y="450" width="${Math.max(22, yesWidth)}" height="22" rx="11" fill="${yesColor}" />` : ""}

  <text x="${barX}" y="520" font-size="22" fill="${TEXT_SECONDARY}">${escapeXml(metaLine)}</text>
  <text x="${WIDTH - barX}" y="${HEIGHT - 48}" font-size="20" fill="${MUTED}" text-anchor="end">${escapeXml(footerLine)}</text>
</svg>`;

  return rasterize(svg, format);
}

export interface PredictionCardInput {
  title: string;
  category: string;
  direction: "YES" | "NO";
  /** What to print for the pick: "YES"/"NO", or an A/B option name. */
  directionLabel: string;
  neutral: boolean;
  confidence: number;
  predictedAt: string;
  status?: "OPEN" | "CLOSED" | "RESOLVED" | "WITHDRAWN" | "DISPUTED";
  resolved: boolean;
  correct: boolean | null;
  /** 100 × (1 − Brier), shown once resolved if points isn't provided. */
  score: number | null;
  /** Forecast points gained/lost (+18 / -12). */
  points?: number | null;
  /** Crowd consensus for contrast, e.g. "Crowd said 54% Yes". */
  crowdSummary?: string | null;
  hotTake: string | null;
}

/** Personal "I predicted X" card — distinct from the aggregate question card
 * above: this one is about a single user's own call, not the crowd's. Once
 * resolved it carries the result, points, crowd contrast, and a hot take. */
export function renderPredictionCard({
  title,
  category,
  direction,
  directionLabel,
  neutral,
  confidence,
  predictedAt,
  status,
  resolved,
  correct,
  score,
  points,
  crowdSummary,
  hotTake,
}: PredictionCardInput, format: CardFormat = "png"): Buffer {
  const directionColor = direction === "YES" ? (neutral ? BRAND : GOOD) : neutral ? OPTION_B : CRITICAL;
  // Option names can be long; shrink then truncate so the pick stays inside its 420px box.
  const pick = truncate(directionLabel, 18);
  const pickFontSize = pick.length <= 6 ? 46 : pick.length <= 11 ? 36 : 26;
  const titleLines = wrapText(title, 38, 2);
  const titleSvg = titleLines
    .map((line, i) => `<text x="80" y="${190 + i * 50}" font-size="38" font-weight="700" fill="${TEXT_PRIMARY}">${escapeXml(line)}</text>`)
    .join("\n");

  const isVoid = status === "WITHDRAWN";
  const isDisputed = status === "DISPUTED";
  const boxY = titleLines.length > 1 ? 280 : 240;

  let resultSvg = "";
  if (isVoid) {
    resultSvg = `<rect x="540" y="${boxY + 10}" width="320" height="56" rx="28" fill="#E5E7EB" />
       <text x="700" y="${boxY + 47}" font-size="24" font-weight="700" fill="${TEXT_SECONDARY}" text-anchor="middle">Void · points returned</text>`;
  } else if (isDisputed) {
    resultSvg = `<rect x="540" y="${boxY + 10}" width="260" height="56" rx="28" fill="#FEF3C7" />
       <text x="670" y="${boxY + 47}" font-size="24" font-weight="700" fill="${AMBER}" text-anchor="middle">Under dispute</text>`;
  } else if (resolved) {
    const ptsSvg =
      points !== null && points !== undefined
        ? `<text x="800" y="${boxY + 40}" font-size="20" fill="${TEXT_SECONDARY}">points</text>
       <text x="800" y="${boxY + 78}" font-size="40" font-weight="800" fill="${points >= 0 ? GOOD : CRITICAL}">${points >= 0 ? "+" : ""}${points}<tspan font-size="22" fill="${MUTED}"> pts</tspan></text>`
        : score !== null
          ? `<text x="800" y="${boxY + 40}" font-size="20" fill="${TEXT_SECONDARY}">score</text>
       <text x="800" y="${boxY + 78}" font-size="40" font-weight="800" fill="${TEXT_PRIMARY}">${Math.round(score)}<tspan font-size="24" fill="${MUTED}">/100</tspan></text>`
          : "";
    resultSvg = `<rect x="540" y="${boxY + 10}" width="230" height="56" rx="28" fill="${correct ? GOOD : CRITICAL}" />
       <text x="655" y="${boxY + 47}" font-size="26" font-weight="700" fill="#FFFFFF" text-anchor="middle">${correct ? "I called it" : "I got it wrong"}</text>
       ${ptsSvg}
       ${crowdSummary ? `<text x="540" y="${boxY + 102}" font-size="20" fill="${TEXT_SECONDARY}">${escapeXml(truncate(crowdSummary, 48))}</text>` : ""}`;
  }

  const takeY = boxY + 125;
  // Whatever room a wrapped title takes comes out of the quote, so the card never overflows the footer.
  const takeLines = hotTake ? wrapText(`“${hotTake}”`, 62, titleLines.length > 1 ? 2 : 3) : [];
  const takeSvg = hotTake
    ? `<rect x="80" y="${takeY}" width="${WIDTH - 160}" height="${36 + takeLines.length * 38 + 24}" rx="20" fill="#FFF4E5" />
       <text x="110" y="${takeY + 34}" font-size="18" font-weight="800" fill="#C2410C" letter-spacing="2">HOT TAKE</text>
       ${takeLines
         .map((line, i) => `<text x="110" y="${takeY + 74 + i * 38}" font-size="28" font-style="italic" fill="${TEXT_PRIMARY}">${escapeXml(line)}</text>`)
         .join("\n")}`
    : "";

  const footerLine = isVoid
    ? "Voided · no points lost · Mitro"
    : isDisputed
      ? "Result under dispute · Mitro"
      : resolved
        ? correct
          ? "Think you can call better? · Mitro"
          : "Call the next one. · Mitro"
        : "Let's see who gets it right. · Mitro";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${PAGE_BG}" />
  <rect x="24" y="24" width="${WIDTH - 48}" height="${HEIGHT - 48}" rx="28" fill="#FFFFFF" />

  <circle cx="84" cy="90" r="14" fill="${BRAND}" />
  <text x="110" y="100" font-size="34" font-weight="800" fill="${TEXT_PRIMARY}">Mitro</text>

  <rect x="${WIDTH - 280}" y="68" width="200" height="44" rx="22" fill="#EEF2FF" />
  <text x="${WIDTH - 180}" y="97" font-size="20" font-weight="600" fill="${BRAND}" text-anchor="middle">${escapeXml(category)}</text>

  ${titleSvg}

  <rect x="80" y="${boxY}" width="420" height="100" rx="20" fill="${directionColor}" opacity="0.12" />
  <text x="110" y="${boxY + 56}" font-size="${pickFontSize}" font-weight="800" fill="${directionColor}">${escapeXml(pick)}<tspan dx="20" fill="${TEXT_PRIMARY}">${confidence}%</tspan></text>
  <text x="110" y="${boxY + 84}" font-size="18" fill="${TEXT_SECONDARY}">my prediction</text>

  ${resultSvg}

  ${takeSvg}

  <text x="80" y="${HEIGHT - 48}" font-size="20" fill="${MUTED}">Predicted ${escapeXml(predictedAt)}</text>
  <text x="${WIDTH - 80}" y="${HEIGHT - 48}" font-size="20" fill="${MUTED}" text-anchor="end">${escapeXml(footerLine)}</text>
</svg>`;

  return rasterize(svg, format);
}

export interface StandingsCardInput {
  totalMembers: number;
  activePlayers: number;
  leadMargin: number | null;
  resolvedThisWeek: number;
  closingThisWeek: number;
  openQuestions?: number;
}

/** Public aggregates-only weekly standings card. Zero member names, scores, or invite codes. */
export function renderStandingsCard(
  { totalMembers, activePlayers, leadMargin, resolvedThisWeek, closingThisWeek, openQuestions = 0 }: StandingsCardInput,
  format: CardFormat = "jpg",
): Buffer {
  const playersVal = activePlayers > 0 ? String(activePlayers) : String(totalMembers);
  const playersLabel = activePlayers > 0 ? "Players on the board" : "Members in the race";
  const leadVal = leadMargin !== null ? (leadMargin === 0 ? "Tied" : `+${leadMargin} pts`) : "Open";
  const headline =
    activePlayers > 0
      ? leadMargin !== null && leadMargin > 0
        ? `#1 leads by +${leadMargin} pts this week`
        : leadMargin === 0
          ? "Tied at the top this week"
          : "Weekly race is underway"
      : "This week's race is open";
  const subline =
    activePlayers > 0
      ? "Aggregates-only snapshot · member names stay private inside the circle"
      : "No calls settled yet this week · member names stay private inside the circle";
  const fourthVal = closingThisWeek > 0 ? closingThisWeek : openQuestions;
  const fourthLabel = closingThisWeek > 0 ? "Closing by Sunday IST" : "Open calls live";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <rect width="${WIDTH}" height="${HEIGHT}" fill="${PAGE_BG}" />
  <rect x="24" y="24" width="${WIDTH - 48}" height="${HEIGHT - 48}" rx="28" fill="#FFFFFF" />

  <circle cx="84" cy="90" r="14" fill="${BRAND}" />
  <text x="110" y="100" font-size="34" font-weight="800" fill="${TEXT_PRIMARY}">Mitro</text>

  <rect x="${WIDTH - 370}" y="68" width="290" height="44" rx="22" fill="#FEF3C7" />
  <text x="${WIDTH - 225}" y="97" font-size="20" font-weight="700" fill="${AMBER}" text-anchor="middle">WEEKLY CIRCLE RACE</text>

  <text x="80" y="195" font-size="46" font-weight="800" fill="${TEXT_PRIMARY}">${escapeXml(headline)}</text>
  <text x="80" y="238" font-size="23" fill="${TEXT_SECONDARY}">${escapeXml(subline)}</text>

  <rect x="80" y="280" width="245" height="175" rx="20" fill="${PAGE_BG}" />
  <text x="108" y="365" font-size="52" font-weight="800" fill="${TEXT_PRIMARY}">${escapeXml(playersVal)}</text>
  <text x="108" y="415" font-size="20" fill="${TEXT_SECONDARY}">${escapeXml(playersLabel)}</text>

  <rect x="345" y="280" width="245" height="175" rx="20" fill="${PAGE_BG}" />
  <text x="373" y="365" font-size="52" font-weight="800" fill="${GOOD}">${escapeXml(leadVal)}</text>
  <text x="373" y="415" font-size="20" fill="${TEXT_SECONDARY}">#1 lead margin</text>

  <rect x="610" y="280" width="245" height="175" rx="20" fill="${PAGE_BG}" />
  <text x="638" y="365" font-size="52" font-weight="800" fill="${TEXT_PRIMARY}">${resolvedThisWeek}</text>
  <text x="638" y="415" font-size="20" fill="${TEXT_SECONDARY}">Settled this week</text>

  <rect x="875" y="280" width="245" height="175" rx="20" fill="${PAGE_BG}" />
  <text x="903" y="365" font-size="52" font-weight="800" fill="${BRAND}">${fourthVal}</text>
  <text x="903" y="415" font-size="20" fill="${TEXT_SECONDARY}">${escapeXml(fourthLabel)}</text>

  <text x="80" y="${HEIGHT - 48}" font-size="20" fill="${MUTED}">Private circle · forwarding never grants join access</text>
  <text x="${WIDTH - 80}" y="${HEIGHT - 48}" font-size="20" fill="${MUTED}" text-anchor="end">Start your circle on Mitro</text>
</svg>`;

  return rasterize(svg, format);
}

export interface GroupInviteCardInput {
  groupName: string;
  /** Set when the invite was shared from one of the circle's questions. */
  question?: string;
  inviterName: string | null;
  memberInitials: string[];
  memberCount: number;
  totalVotes?: number;
}

const AVATAR_COLORS = ["#F59E0B", "#10B981", "#EC4899", "#06B6D4", "#F97316"];

/** The card behind a circle invite link, with or without a question attached. */
export function renderGroupInviteCard(
  { groupName, question, inviterName, memberInitials, memberCount, totalVotes }: GroupInviteCardInput,
  format: CardFormat = "png",
): Buffer {
  const inviter = inviterName ? escapeXml(wrapText(inviterName, 24, 1)[0] ?? inviterName) : null;
  const group = escapeXml(wrapText(groupName, 34, 1)[0] ?? groupName);

  let body: string;
  if (question) {
    const lines = wrapText(question, 30, 3);
    body = `<text x="80" y="214" font-size="28" fill="#FFFFFF" fill-opacity="0.82">${inviter ? `<tspan font-weight="800" fill-opacity="1">${inviter}</tspan> wants your call in ` : "Your call is wanted in "}<tspan font-weight="800" fill-opacity="1">${group}</tspan></text>
  ${lines.map((line, i) => `<text x="80" y="${296 + i * 68}" font-size="56" font-weight="800" fill="#FFFFFF">${escapeXml(line)}</text>`).join("\n  ")}`;
  } else {
    const big = groupName.length <= 18;
    const lines = wrapText(groupName, big ? 18 : 26, 2);
    const size = big ? 92 : 68;
    body = `<text x="80" y="226" font-size="30" fill="#FFFFFF" fill-opacity="0.82">${inviter ? `<tspan font-weight="800" fill-opacity="1">${inviter}</tspan> invited you to join` : "You're invited to join"}</text>
  ${lines.map((line, i) => `<text x="76" y="${226 + size + 8 + i * (size + 8)}" font-size="${size}" font-weight="800" fill="#FFFFFF">${escapeXml(line)}</text>`).join("\n  ")}
  <text x="80" y="${226 + (size + 8) * (lines.length + 1) - 6}" font-size="26" fill="#FFFFFF" fill-opacity="0.75">Predict together. Keep receipts. See who really called it.</text>`;
  }

  const shown = memberInitials.slice(0, 5);
  const extra = memberCount - shown.length;
  const avatars = shown
    .map(
      (initials, i) => `<circle cx="${110 + i * 54}" cy="532" r="30" fill="${AVATAR_COLORS[i % AVATAR_COLORS.length]}" stroke="#FFFFFF" stroke-width="4" />
  <text x="${110 + i * 54}" y="540" font-size="20" font-weight="800" fill="#FFFFFF" text-anchor="middle">${escapeXml(initials)}</text>`,
    )
    .join("\n  ");
  const extraX = 110 + shown.length * 54;
  const extraBubble =
    extra > 0
      ? `<circle cx="${extraX}" cy="532" r="30" fill="#1E2A78" stroke="#FFFFFF" stroke-width="4" />
  <text x="${extraX}" y="540" font-size="19" font-weight="800" fill="#FFFFFF" text-anchor="middle">+${extra}</text>`
      : "";
  const statsX = 110 + (shown.length + (extra > 0 ? 1 : 0)) * 54 - 54 + 30 + 22;
  const stats = `${memberCount} member${memberCount === 1 ? "" : "s"}${totalVotes === undefined ? "" : ` · ${totalVotes} call${totalVotes === 1 ? "" : "s"} so far`}`;
  const cta = question ? "Make your call" : "Join the circle";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1E2A78" />
      <stop offset="0.55" stop-color="${BRAND}" />
      <stop offset="1" stop-color="#7C3AED" />
    </linearGradient>
  </defs>
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#bg)" />
  <circle cx="1090" cy="96" r="250" fill="none" stroke="#FFFFFF" stroke-opacity="0.08" stroke-width="56" />
  <circle cx="1150" cy="600" r="180" fill="#FFFFFF" fill-opacity="0.06" />

  <circle cx="94" cy="92" r="14" fill="#FFFFFF" />
  <text x="120" y="103" font-size="34" font-weight="800" fill="#FFFFFF">Mitro</text>

  <rect x="${WIDTH - 316}" y="66" width="236" height="48" rx="24" fill="#FFFFFF" fill-opacity="0.16" />
  <rect x="${WIDTH - 290}" y="89" width="20" height="15" rx="3" fill="#FFFFFF" />
  <path d="M${WIDTH - 286} 90 v-5 a6 6 0 0 1 12 0 v5" fill="none" stroke="#FFFFFF" stroke-width="3" />
  <text x="${WIDTH - 260}" y="97" font-size="18" font-weight="800" fill="#FFFFFF" letter-spacing="2">PRIVATE CIRCLE</text>

  ${body}

  ${avatars}
  ${extraBubble}
  <text x="${statsX}" y="541" font-size="24" font-weight="600" fill="#FFFFFF" fill-opacity="0.9">${stats}</text>

  <rect x="${WIDTH - 384}" y="498" width="304" height="68" rx="34" fill="#FFFFFF" />
  <text x="${WIDTH - 250}" y="542" font-size="26" font-weight="800" fill="${BRAND}" text-anchor="middle">${cta}</text>
  <path d="M${WIDTH - 140} 532 h26 m-10 -10 l10 10 l-10 10" fill="none" stroke="${BRAND}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
</svg>`;

  return rasterize(svg, format);
}
