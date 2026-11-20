import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { INTEREST_OPTIONS, aiDraftSchema, type AiCheckDTO, type AiEnhanceDTO } from "@predictor/shared";
import { prisma } from "../lib/prisma.js";
import { enforce } from "../lib/rateLimit.js";
import { aiEnabled, generateJson } from "../lib/ai.js";

type Draft = z.infer<typeof aiDraftSchema>;

/** Model output is trimmed to the form's limits rather than rejected for running long. */
const text = (max: number) => z.string().transform((s) => s.trim().replace(/\s+\n/g, "\n").slice(0, max));

const BASE = `You help people write questions for Mitro, an Indian community prediction platform where
people predict real-world outcomes (cricket, politics, business, Bollywood, weather, tech, etc.) and earn
accuracy for calling them right. Write in clear, natural Indian English (₹, lakh/crore and IST are fine).
If the draft is in Hindi or Hinglish, write the result in English. Plain text only: no markdown, no emoji,
no hashtags. Never invent facts, numbers, dates or names that aren't in the draft or aren't common
knowledge; if something important is missing, write around it rather than guessing.`;

const nowIst = () => `${formatIst(new Date())} (${istStamp(new Date())})`;

/** "YYYY-MM-DD HH:MM" in IST — the format the model is asked to answer in. */
const istStamp = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 16).replace("T", " ");

function formatIst(d: Date): string {
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function describeDraft(d: Draft): string {
  const lines = [
    `Type: ${d.type === "AB" ? "A/B (people pick one of two options)" : "Yes/No"}`,
    `Question: ${d.title}`,
  ];
  if (d.type === "AB") lines.push(`Option A: ${d.optionA || "(not given)"}`, `Option B: ${d.optionB || "(not given)"}`);
  lines.push(`Description: ${d.description || "(empty)"}`);
  if (d.category) lines.push(`Category: ${d.category}`);
  lines.push(`Voting closes: ${d.closesAt ? `${formatIst(new Date(d.closesAt))} IST (${istStamp(new Date(d.closesAt))})` : "(not set yet)"}`);
  lines.push(`Resolution criteria: ${d.resolutionCriteria ? `\n${d.resolutionCriteria}` : "(empty)"}`);
  return lines.join("\n");
}

const enhanceOutput = z.object({
  titles: z.array(text(200)).min(1).max(3),
  description: text(800),
  optionA: text(40).nullable().optional(),
  optionB: text(40).nullable().optional(),
  resolvesFirst: text(220),
  resolvesSecond: text(220),
  source: text(160),
  closesAt: z.string().nullable().optional(),
  voidIf: text(200),
  category: text(40),
});

const checkOutput = z.object({
  issues: z
    .array(
      z.object({
        field: z.enum(["title", "description", "options", "resolutionCriteria", "closesAt", "category"]),
        severity: z.enum(["warning", "suggestion"]),
        message: text(240),
      }),
    )
    .max(6),
});

/** "YYYY-MM-DD HH:MM" in IST to ISO; null unless it's a sensible future closing time. */
function parseIstClose(value: string | null | undefined): string | null {
  const m = value?.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+05:30`);
  const ms = d.getTime() - Date.now();
  return Number.isNaN(ms) || ms < 10 * 60_000 || ms > 5 * 365 * 86_400_000 ? null : d.toISOString();
}

/** Mitro's fixed resolution-criteria format; built here so it holds whatever the model writes. */
function formatCriteria(names: [string, string], parts: z.infer<typeof enhanceOutput>): string {
  // Models like to echo the label ("The question resolves to Yes if …"); keep only the condition.
  const strip = (s: string) => {
    const bare = s
      .replace(/^(resolves\s+.+?\s+if|source|deadline|void if)\s*:\s*/i, "")
      .replace(/^(the question\s+)?(resolves|is\s+(voided|void|cancelled))(\s+\S+){0,6}?\s+if\s*:?\s*/i, "");
    return bare.charAt(0).toUpperCase() + bare.slice(1);
  };
  return [
    `Resolves ${names[0]} if: ${strip(parts.resolvesFirst)}`,
    `Resolves ${names[1]} if: ${strip(parts.resolvesSecond)}`,
    `Source: ${strip(parts.source)}`,
    `Void if: ${strip(parts.voidIf)}`,
  ]
    .join("\n")
    .slice(0, 1000);
}

export async function aiRoutes(app: FastifyInstance): Promise<void> {
  /** Every AI call costs quota, so each signed-in user gets a daily allowance. */
  const guard = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!aiEnabled()) return reply.code(503).send({ error: "AI help isn't set up on this server." });
    const userId = request.authUser!.sub;
    const ok = await enforce(
      reply,
      [
        { key: `ai:user:${userId}:min`, limit: 8, windowSeconds: 60 },
        { key: `ai:user:${userId}:day`, limit: 40, windowSeconds: 24 * 60 * 60 },
      ],
      "You've used AI help a lot today. It resets in a while — you can keep writing on your own meanwhile.",
    );
    if (!ok) return reply;
  };
  const opts = { preHandler: [app.authenticate, guard] };

  /** One call rewrites the whole question page: title, description, options, criteria, plus a category. */
  app.post("/ai/question/enhance", opts, async (request): Promise<AiEnhanceDTO> => {
    const draft = aiDraftSchema.parse(request.body);
    const ab = draft.type === "AB";
    const used = await prisma.question.findMany({
      where: { status: { in: ["OPEN", "CLOSED", "RESOLVED"] } },
      distinct: ["category"],
      select: { category: true },
    });
    const categories = [...new Set([...INTEREST_OPTIONS, ...used.map((r) => r.category)])];

    const out = await generateJson({
      system: `${BASE}

Improve the user's whole draft so it is grammatical, specific, interesting to predict, and impossible
to dispute later — keeping their subject and intent. Return:

titles: exactly 3 distinct versions of the question, each a single question ending in "?", ideally
under 110 characters (never over 200). Version 1 is the one to use: the user's question with grammar,
clarity and specificity fixed. Version 2 is more specific (who, what, by when). Version 3 is the most
engaging, but never clickbait, loaded or leading. ${
        ab
          ? `This is an A/B question: each title must read naturally as a choice between the two options.`
          : `This is a Yes/No question: each title must be answerable with a plain Yes or No.`
      }

description: 2–4 short sentences (under 600 characters) giving the context a predictor needs — what's
happening, why it matters, what to watch. Keep any facts the user gave. Don't reveal or argue for an
answer. If the user's description is empty, write one from the question.

${
  ab
    ? `optionA, optionB: short (under 30 characters), parallel in wording, mutually exclusive, same order
as the user's. Keep the user's options if they're already good.`
    : `optionA, optionB: null.`
}

Resolution criteria parts — the exact rules a moderator will use, concrete and checkable, each one
sentence consistent with version 1 of the title. Write only the condition itself (e.g. "India wins the
final as per the official result"), never "The question resolves…" or a label prefix:
- resolvesFirst: when it resolves ${ab ? "to option A" : "YES"} — a precise, measurable condition.
- resolvesSecond: when it resolves ${ab ? "to option B" : "NO"} — the precise complementary condition.
- source: specific, real, well-known authoritative source(s) that decide it (e.g. "Official result on
  ESPNcricinfo", "Election Commission of India results", "NSE closing price").
- voidIf: when the question is cancelled instead (event cancelled or postponed past the date in the
  question, result not published, sources unavailable or contradictory).
Put any date the outcome depends on inside the conditions themselves (e.g. "on or before 31 March 2027").

closesAt: when voting should close, as "YYYY-MM-DD HH:MM" in IST (24-hour) — the last moment before the
outcome could become known: the scheduled start of the match/event/announcement, or for "by <date>"
questions 23:59 on that date. It must be after today. If the user already set a closing time that
fits, return it unchanged; if nothing in the question pins a date, return null.
If the user already wrote criteria, keep their rules and sources and just make them precise.

category: the single best category. Strongly prefer one from this list, spelled exactly:
${categories.join(", ")}. Only if none fits, propose a new one (1–2 words, Title Case).`,
      prompt: `Today is ${nowIst()} IST.\n\n${describeDraft(draft)}`,
      schema: {
        type: "OBJECT",
        properties: {
          titles: { type: "ARRAY", items: { type: "STRING" }, maxItems: 3 },
          description: { type: "STRING" },
          optionA: { type: "STRING", nullable: true },
          optionB: { type: "STRING", nullable: true },
          resolvesFirst: { type: "STRING" },
          resolvesSecond: { type: "STRING" },
          source: { type: "STRING" },
          closesAt: { type: "STRING", nullable: true },
          voidIf: { type: "STRING" },
          category: { type: "STRING" },
        },
        required: [
          "titles",
          "description",
          "optionA",
          "optionB",
          "resolvesFirst",
          "resolvesSecond",
          "source",
          "closesAt",
          "voidIf",
          "category",
        ],
      },
      parse: enhanceOutput,
      temperature: 0.6,
    });

    const titles = [...new Set(out.titles.filter((t) => t.length >= 10))];
    const optionA = ab ? out.optionA || draft.optionA || "Option A" : null;
    const optionB = ab ? out.optionB || draft.optionB || "Option B" : null;
    const category = categories.find((c) => c.toLowerCase() === out.category.toLowerCase()) ?? out.category;
    return {
      title: titles[0] ?? draft.title,
      altTitles: titles.slice(1),
      description: out.description,
      optionA,
      optionB,
      resolutionCriteria: formatCriteria(ab ? [`"${optionA}"`, `"${optionB}"`] : ["YES", "NO"], out),
      closesAt: parseIstClose(out.closesAt),
      category,
    };
  });

  app.post("/ai/question/check", opts, async (request): Promise<AiCheckDTO> => {
    const draft = aiDraftSchema.parse(request.body);
    const out = await generateJson({
      system: `${BASE}

Review the draft question before it's published and list only real problems (at most 6; an empty list
is the right answer for a good question). Look for:
- the question is vague, ambiguous or has more than one reasonable reading;
- the outcome can't be objectively verified, or is a matter of opinion;
- voting closes after the outcome would already be known (people could vote knowing the answer), or
  the outcome looks already decided as of today;
${draft.type === "AB" ? "- the two options overlap, or a likely outcome fits neither;\n" : ""}- the resolution criteria contradict the question, miss a source, or leave edge cases open;
- the wording is loaded, leading, offensive, or targets a private person;
- the category doesn't fit.
severity "warning" = likely to cause disputes or moderator rejection; "suggestion" = would make it
better. Each message is one short, specific, friendly sentence telling the asker what to change.
Note that your knowledge has a cutoff; only say something is already decided if you're confident.`,
      prompt: `Today is ${nowIst()} IST.\n\n${describeDraft(draft)}`,
      schema: {
        type: "OBJECT",
        properties: {
          issues: {
            type: "ARRAY",
            maxItems: 6,
            items: {
              type: "OBJECT",
              properties: {
                field: {
                  type: "STRING",
                  enum: ["title", "description", "options", "resolutionCriteria", "closesAt", "category"],
                },
                severity: { type: "STRING", enum: ["warning", "suggestion"] },
                message: { type: "STRING" },
              },
              required: ["field", "severity", "message"],
            },
          },
        },
        required: ["issues"],
      },
      parse: checkOutput,
      temperature: 0.2,
    });
    const issues = out.issues.filter((i) => draft.type === "AB" || i.field !== "options");
    return { issues: issues.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "warning" ? -1 : 1)) };
  });
}
