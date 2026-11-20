// One-off: renders the per-category fallback photos shown while a question's
// own image is pending, into the web app's public folder (committed).
//   npx tsx --env-file=.env src/categoryImages.ts [slug…]
import { existsSync } from "node:fs";
import path from "node:path";
import { renderJpeg } from "./lib/imageGen.js";

const STYLE = "Photorealistic editorial photograph, natural light, shallow depth of field, landscape composition, no text, no letters, no logos";

const SCENES: Record<string, string> = {
  cricket: "A packed Indian cricket stadium at night under floodlights, green outfield, fans waving Indian flags, seen from the stands",
  sports: "An Indian athlete seen from behind sprinting on a red running track in a stadium at golden hour, plain kit, crowd blurred",
  politics: "The Parliament House of India in New Delhi at dusk, wide shot, soft orange sky, a few people walking",
  business: "The glass towers of a Mumbai business district at blue hour, office lights on, busy road below with light trails",
  finance: "A trader's desk in Mumbai with several screens showing green and red candlestick charts, blurred, cool blue light",
  tech: "A modern Bengaluru tech office at night, young engineers seen from behind working at laptops, warm desk lamps, glass walls",
  bollywood: "A crowded single-screen cinema hall in Mumbai, audience cheering at a film premiere, warm golden light from the screen",
  entertainment: "A huge outdoor music concert in India at night, crowd with raised hands, colourful stage lights and haze",
  science: "An Indian rocket on its launch pad at dawn, tall service towers, soft mist, wide landscape",
  health: "A bright, clean Indian hospital corridor with a doctor in a white coat seen from behind, soft daylight",
  education: "A sunlit Indian school classroom with wooden desks and a blackboard, students seen from behind",
  environment: "India Gate in New Delhi shrouded in grey winter smog at dawn, a pale orange sun, people in masks walking",
  weather: "Heavy monsoon rain on a Mumbai street, people with umbrellas, reflections on the wet road, moody grey sky",
  law: "The Supreme Court of India building in New Delhi on a clear morning, lawns and pathway, wide shot",
  world: "A world map glowing on a large screen in a dark newsroom, silhouettes of journalists working at desks",
  college: "Students seen from behind walking through a leafy Indian university campus with red-brick buildings, golden afternoon light",
  default: "A wide view over an Indian city skyline at golden hour from a rooftop, hazy warm light, kites in the sky, sense of anticipation",
};

const outDir = path.resolve("../web/public/img/categories");
const only = process.argv.slice(2);

for (const [slug, scene] of Object.entries(SCENES)) {
  if (only.length ? !only.includes(slug) : existsSync(path.join(outDir, `${slug}.jpg`))) continue;
  const started = Date.now();
  await renderJpeg(`${scene}. ${STYLE}.`, path.join(outDir, `${slug}.jpg`), { seed: 42 });
  console.log(`${slug}: ${Math.round((Date.now() - started) / 1000)}s`);
}
