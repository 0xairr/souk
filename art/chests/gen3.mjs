// Souk Mystery Chests: a carved chest whose lid is the Souk arch. Flat, graphic, no text. Deterministic per number.
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = process.argv[2] ?? "out";
const ONLY = process.argv[3] ? process.argv[3].split(",").map(Number) : null;
mkdirSync(OUT, { recursive: true });

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const weighted = (r, items) => {
  const total = items.reduce((n, i) => n + i.w, 0);
  let x = r() * total;
  for (const i of items) if ((x -= i.w) < 0) return i;
  return items[items.length - 1];
};

const BODIES = [
  { name: "Walnut", w: 28, body: "#6e4529", dark: "#4a2c18", panel: "#3a2213" },
  { name: "Cedar", w: 24, body: "#a86b3a", dark: "#7a4a24", panel: "#5c3418" },
  { name: "Oxblood lacquer", w: 18, body: "#7a1f1c", dark: "#521210", panel: "#3a0b0a" },
  { name: "Teal lacquer", w: 14, body: "#1d5b5a", dark: "#123e3d", panel: "#0b2b2a" },
  { name: "Ebony", w: 11, body: "#2e2421", dark: "#1c1513", panel: "#120d0c" },
  { name: "Bone inlay", w: 5, body: "#e8dcc4", dark: "#bfae8c", panel: "#2e2421" },
];
const METALS = [
  { name: "Brass", w: 60, m: "#d4a23c", hi: "#f0c766", lo: "#9a7020" },
  { name: "Copper", w: 25, m: "#c0703f", hi: "#e09464", lo: "#8a4a24" },
  { name: "Silver", w: 12, m: "#c9cdd2", hi: "#eef0f2", lo: "#8e949b" },
  { name: "Gold", w: 3, m: "#f2c230", hi: "#ffe27a", lo: "#b88a0a" },
];
const LIGHTS = [
  { name: "Amber", w: 55, c: "#ffc456" },
  { name: "Rose", w: 22, c: "#ff9e9e" },
  { name: "Mint", w: 15, c: "#8ff0c8" },
  { name: "White", w: 8, c: "#fffaf0" },
];
const SCENES = [
  { name: "Oxblood", w: 1, bg: "#3a1113", arch: "#47181a", floor: "#2c0c0e" },
  { name: "Night", w: 1, bg: "#14233d", arch: "#1b2e4f", floor: "#0e1a2e" },
  { name: "Garden", w: 1, bg: "#123b33", arch: "#184b41", floor: "#0c2a24" },
  { name: "Dusk", w: 1, bg: "#2a1838", arch: "#36204a", floor: "#1d1027" },
  { name: "Clay", w: 1, bg: "#5a2e17", arch: "#6b3a1e", floor: "#40200f" },
  { name: "Sand", w: 1, bg: "#d9c49a", arch: "#cbb385", floor: "#bda374" },
];
const INLAYS = ["Star", "Lattice", "Chevron", "Rosette"];

// tileable inlay patterns, drawn in `fg` on `bg`
function pattern(id, kind, fg, bg) {
  const P = (w, body) => `<pattern id="${id}" width="${w}" height="${w}" patternUnits="userSpaceOnUse"><rect width="${w}" height="${w}" fill="${bg}"/>${body}</pattern>`;
  if (kind === "Star") {
    const s = (x, y) => `<g transform="translate(${x} ${y})"><rect x="-11" y="-11" width="22" height="22" fill="${fg}"/><rect x="-11" y="-11" width="22" height="22" fill="${fg}" transform="rotate(45)"/><rect x="-5" y="-5" width="10" height="10" fill="${bg}" transform="rotate(45)"/></g>`;
    return P(40, s(0, 0) + s(40, 0) + s(0, 40) + s(40, 40) + s(20, 20));
  }
  if (kind === "Lattice") return P(28, `<path d="M0 14L14 0L28 14L14 28Z" fill="none" stroke="${fg}" stroke-width="4"/><circle cx="14" cy="14" r="3" fill="${fg}"/>`);
  if (kind === "Chevron") return P(32, `<path d="M0 10l16 10 16-10M0 26l16 10 16-10" fill="none" stroke="${fg}" stroke-width="5"/>`);
  return P(44, `<circle cx="22" cy="22" r="13" fill="none" stroke="${fg}" stroke-width="4"/><circle cx="22" cy="22" r="5" fill="${fg}"/><circle cx="0" cy="0" r="6" fill="${fg}"/><circle cx="44" cy="0" r="6" fill="${fg}"/><circle cx="0" cy="44" r="6" fill="${fg}"/><circle cx="44" cy="44" r="6" fill="${fg}"/>`);
}

const TOTAL = Number(process.env.SUPPLY ?? 599);
// rarity per token: every block of 100 numbers holds exactly 5 Legendary, 20 Rare, 75 Common (shuffled inside the
// block), so any 100 consecutive mints (like the team reserve) get the same odds as everyone else
const TIER = (() => {
  const out = [];
  const r = rng(20261203);
  for (let b = 0; b < TOTAL; b += 100) {
    const size = Math.min(100, TOTAL - b);
    const leg = Math.round((size * 5) / 100), rare = Math.round((size * 20) / 100);
    const block = [...Array(leg).fill("Legendary"), ...Array(rare).fill("Rare"), ...Array(size - leg - rare).fill("Common")];
    for (let i = block.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [block[i], block[j]] = [block[j], block[i]]; }
    out.push(...block);
  }
  return out;
})();
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const by = (list, names) => list.filter((x) => names.includes(x.name));

function chest(n) {
  const r = rng(n * 2654435761 + 17);
  const tier = TIER[n - 1];
  const body = tier === "Legendary" ? pick(r, by(BODIES, ["Bone inlay"])) : tier === "Rare" ? pick(r, by(BODIES, ["Oxblood lacquer", "Teal lacquer", "Ebony"])) : pick(r, by(BODIES, ["Walnut", "Cedar"]));
  const metal = tier === "Legendary" ? by(METALS, ["Gold"])[0] : tier === "Rare" ? by(METALS, ["Silver"])[0] : pick(r, by(METALS, ["Brass", "Copper"]));
  const light = tier === "Legendary" ? by(LIGHTS, ["White"])[0] : tier === "Rare" ? pick(r, by(LIGHTS, ["Mint", "Rose"])) : by(LIGHTS, ["Amber"])[0];
  const scene = weighted(r, SCENES);
  const lidInlay = INLAYS[Math.floor(r() * INLAYS.length)];
  const frontInlay = INLAYS[Math.floor(r() * INLAYS.length)];
  const inlayFg = body.name === "Bone inlay" ? metal.m : metal.lo;

  // geometry: body 280..720 x 540..800, arch lid rising to y=250
  const X0 = 280, X1 = 720, Y0 = 540, Y1 = 800, CX = 500;
  const lid = `M${X0} ${Y0}V445C${X0} 345 ${CX - 110} 285 ${CX} 240C${CX + 110} 285 ${X1} 345 ${X1} 445V${Y0}Z`;
  const lidPanel = `M${X0 + 46} ${Y0 - 22}V452C${X0 + 46} 372 ${CX - 84} 322 ${CX} 288C${CX + 84} 322 ${X1 - 46} 372 ${X1 - 46} 452V${Y0 - 22}Z`;

  const defs = `<defs>${pattern("lp", lidInlay, inlayFg, body.panel)}${pattern("fp", frontInlay, inlayFg, body.panel)}</defs>`;

  // backdrop: a tall doorway arch (the Souk mark, huge and faint) and a floor
  const goldDoor = tier === "Legendary" ? `<path d="M210 900V430C210 250 360 140 500 90C640 140 790 250 790 430V900" fill="none" stroke="${metal.m}" stroke-width="8"/>` : "";
  const door = `<path d="M210 900V430C210 250 360 140 500 90C640 140 790 250 790 430V900Z" fill="${scene.arch}"/><path d="M262 900V448C262 300 380 210 500 168C620 210 738 300 738 448V900Z" fill="${scene.bg}" opacity=".55"/>`;

  const feet = [X0 + 18, X1 - 78].map((x) => `<path d="M${x} ${Y1}h60l-10 34h-40z" fill="${body.dark}"/>`).join("");
  const corners = [
    `M${X0} ${Y1}v-52l14 0v38h38v14z`,
    `M${X1} ${Y1}v-52l-14 0v38h-38v14z`,
  ].map((d) => `<path d="${d}" fill="${metal.m}"/>`).join("");
  const straps = [X0 + 108, X1 - 108].map((x) => `<rect x="${x - 13}" y="${Y0}" width="26" height="${Y1 - Y0}" fill="${metal.m}"/><circle cx="${x}" cy="${Y0 + 40}" r="5" fill="${metal.lo}"/><circle cx="${x}" cy="${Y1 - 40}" r="5" fill="${metal.lo}"/>`).join("");
  const lidStraps = [X0 + 108, X1 - 108].map((x) => {
    const top = x < CX ? 330 : 330;
    return `<path d="M${x - 13} ${Y0}V${top + 40}l13 -22l13 22V${Y0}Z" fill="${metal.m}"/>`;
  }).join("");
  // the seam with light escaping, and the band
  const GAP = 24;
  const seam = `<rect x="${X0 + 4}" y="${Y0 - GAP}" width="${X1 - X0 - 8}" height="${GAP + 4}" fill="${light.c}"/><rect x="${X0 - 10}" y="${Y0 + 1}" width="${X1 - X0 + 20}" height="22" fill="${metal.m}"/><rect x="${X0 - 10}" y="${Y0 + 1}" width="${X1 - X0 + 20}" height="5" fill="${metal.hi}"/>`;
  const rays =
    `<path d="M${X0 + 6} ${Y0 - GAP}L${X0 - 150} ${Y0 - 150}L${X0 - 175} ${Y0 - 95}L${X0 + 6} ${Y0}Z" fill="${light.c}" opacity=".22"/>` +
    `<path d="M${X1 - 6} ${Y0 - GAP}L${X1 + 150} ${Y0 - 150}L${X1 + 175} ${Y0 - 95}L${X1 - 6} ${Y0}Z" fill="${light.c}" opacity=".22"/>`;
  const f = (v) => v.toFixed(1);
  const spark = (x, y, s, o) => `<path d="M${f(x)} ${f(y - s)}L${f(x + s * 0.7)} ${f(y)}L${f(x)} ${f(y + s)}L${f(x - s * 0.7)} ${f(y)}Z" fill="${light.c}" opacity="${o.toFixed(2)}"/>`;
  let sparks = "";
  for (let i = 0; i < (tier === "Legendary" ? 14 : tier === "Rare" ? 10 : 6); i++) {
    const side = i % 2 ? 1 : -1;
    const x = CX + side * (250 + r() * 140), y = 300 + r() * 260;
    sparks += spark(x, y, 6 + r() * 12, 0.5 + r() * 0.5);
  }
  // lock plate: a small Souk arch with the diamond keyhole
  const lock = `<g transform="translate(${CX - 34} ${Y0 - 4})"><path d="M0 92V40C0 18 16 6 34 0C52 6 68 18 68 40V92Z" fill="${metal.m}"/><path d="M0 92V40C0 18 16 6 34 0" fill="none" stroke="${metal.hi}" stroke-width="4"/><path d="M34 40l11 11-11 11-11-11z" fill="${body.panel}"/><rect x="31" y="58" width="6" height="18" fill="${body.panel}"/></g>`;
  const highlight = `<path d="${lid}" fill="none" stroke="${metal.m}" stroke-width="10" stroke-linejoin="round"/>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">${defs}
<rect width="1000" height="1000" fill="${scene.bg}"/>${door}${goldDoor}
<rect y="834" width="1000" height="166" fill="${scene.floor}"/>
<g transform="translate(500 600) scale(1.14) translate(-500 -600)"><ellipse cx="500" cy="840" rx="290" ry="26" fill="#000" opacity=".3"/>
${rays}${sparks}
<g transform="translate(0 -${GAP})"><path d="${lid}" fill="${body.body}"/><path d="${lidPanel}" fill="url(#lp)"/>
<path d="${lidPanel}" fill="none" stroke="${body.dark}" stroke-width="6"/>
${lidStraps}${highlight}</g>
<rect x="${X0}" y="${Y0}" width="${X1 - X0}" height="${Y1 - Y0}" fill="${body.body}"/>
<rect x="${X0 + 40}" y="${Y0 + 46}" width="${X1 - X0 - 80}" height="${Y1 - Y0 - 86}" fill="url(#fp)"/>
<rect x="${X0 + 40}" y="${Y0 + 46}" width="${X1 - X0 - 80}" height="${Y1 - Y0 - 86}" fill="none" stroke="${body.dark}" stroke-width="6"/>
${straps}${feet}${corners}${seam}${lock}</g>
</svg>`;
  return { svg, traits: { Tier: tier, Body: body.name, Fittings: metal.name, Glow: light.name, Scene: scene.name, "Lid inlay": lidInlay, "Front inlay": frontInlay } };
}

const list = ONLY ?? Array.from({ length: TOTAL }, (_, i) => i + 1);
const traits = {};
for (const n of list) {
  const { svg, traits: t } = chest(n);
  writeFileSync(`${OUT}/${n}.svg`, svg);
  traits[n] = t;
}
writeFileSync(`${OUT}/_traits.json`, JSON.stringify(traits));
console.log(`wrote ${list.length}`);
