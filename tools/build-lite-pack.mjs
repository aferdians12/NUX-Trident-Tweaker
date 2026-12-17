import fs from "node:fs";
import path from "node:path";

const ENRICHED_DIR = path.resolve("data/seed/enriched");
const OUT_FILE = path.resolve("public/tonedb-lite.json");

function inferAmpMapping(gearNames) {
  const joined = gearNames.join(" ").toLowerCase();
  if (/rectifier|mesa|diezel|5150|peavey|soldano|eng|bogner|metal/.test(joined)) {
    return { ampModelId: 17, ampName: "Mesa/Boogie Dual Rectifier", cabModelId: 14, cabName: "4x12 Recto", gainLevel: "high-gain" };
  }
  if (/jcm800|plexi|marshall|1959|jtm45|friedman/.test(joined)) {
    return { ampModelId: 12, ampName: "Marshall JCM800 2203", cabModelId: 7, cabName: "4x12 Greenback", gainLevel: "crunch" };
  }
  if (/vox|ac30|ac15|matchless/.test(joined)) {
    return { ampModelId: 9, ampName: "Vox AC30 Top Boost", cabModelId: 5, cabName: "2x12 Blue", gainLevel: "crunch" };
  }
  if (/jc-120|jazz chorus|twin reverb|deluxe reverb|bassman/.test(joined)) {
    return { ampModelId: 5, ampName: "Fender '65 Twin Reverb", cabModelId: 3, cabName: "2x12 Twin", gainLevel: "clean" };
  }
  return { ampModelId: 12, ampName: "Marshall JCM800 2203", cabModelId: 7, cabName: "4x12 Greenback", gainLevel: "crunch" };
}

const files = fs
  .readdirSync(ENRICHED_DIR)
  .filter((f) => f.endsWith(".json") && !f.startsWith("_"))
  .sort();

const entries = [];
for (const file of files) {
  const raw = JSON.parse(fs.readFileSync(path.join(ENRICHED_DIR, file), "utf8"));
  const band = raw.band || file.replace(/\.json$/, "");
  const guitarists = (raw.guitarists || []).map((g) => g.name).filter(Boolean);
  const songs = (raw.songs || [])
    .map((s) => (typeof s === "string" ? s : s.title))
    .filter(Boolean)
    .slice(0, 12);

  const gearList = [];
  for (const era of raw.eras || []) {
    for (const g of era.gear || []) {
      if (g.name && !gearList.includes(g.name)) gearList.push(g.name);
    }
  }
  const mapping = inferAmpMapping(gearList);
  const toneSummary =
    gearList.length > 0
      ? `${gearList.slice(0, 4).join(" · ")}`
      : `${mapping.ampName} + ${mapping.cabName}`;

  entries.push({
    slug: file.replace(/\.json$/, ""),
    band,
    guitarists,
    songs,
    gainLevel: mapping.gainLevel,
    toneSummary,
    trident: {
      ampModelId: mapping.ampModelId,
      ampName: mapping.ampName,
      cabModelId: mapping.cabModelId,
      cabName: mapping.cabName,
    },
  });
}

const pack = {
  version: "0.5.0-lite",
  generatedAt: new Date().toISOString(),
  count: entries.length,
  entries,
};

fs.writeFileSync(OUT_FILE, JSON.stringify(pack));
const stats = fs.statSync(OUT_FILE);
console.log(`Generated ${OUT_FILE}: ${entries.length} bands (${(stats.size / 1024).toFixed(1)} KB)`);
