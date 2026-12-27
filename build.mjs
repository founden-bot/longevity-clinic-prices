// Rebuilds this repository from the open price file of Longevity Review: node build.mjs [a local copy of the file]
// It writes nothing when the file is missing or thinner than it should be, so a bad read never empties the page.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const FROM = "https://longevityfrontier.co/data/clinic-prices.json";
const AGENT = "longevity-clinic-prices/1.0 (+https://github.com/founden-bot/longevity-clinic-prices)";
/** The medicines this page is about, in this order. TRT and weight-loss medicines are in the data file and on the site. */
const PAGE = ["rapamycin", "nad", "sermorelin", "ldn", "metformin", "glutathione", "methylene-blue", "enclomiphene", "bpc-157"];
/** Compared by its first month: nobody has studied it for a year. */
const FIRST_MONTH = new Set(["bpc-157"]);

async function live() {
  const res = await fetch(FROM, { headers: { "User-Agent": AGENT } });
  if (!res.ok) throw new Error(`the price file answered ${res.status}`);
  return res.json();
}

const local = process.argv[2];
const data = local ? JSON.parse(readFileSync(local, "utf8")) : await live();
const all = data.medicines;
const byId = (id) => all.find((m) => m.id === id);
if (PAGE.some((id) => !(byId(id)?.clinics.length >= 5))) throw new Error("the price file is incomplete, nothing was written");

const usd = (n) => `$${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
const day = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const link = (url) => {
  const [page, place] = url.split("#");
  return `${page}?utm_source=github&utm_medium=readme&utm_campaign=clinic_prices${place ? `#${place}` : ""}`;
};
const cell = (s) => String(s).replaceAll("|", "/");
const states = (s) => {
  if (typeof s === "string") return s;
  if (s.only) return `only ${s.only.join(", ")}`;
  return s.not_in.length > 6 ? `not in ${s.not_in.length} states` : `not in ${s.not_in.join(", ")}`;
};
/** "Rapamycin" inside a sentence is "rapamycin"; NAD+ and BPC-157 stay as they are. */
const lower = (name) => (/^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);
const span = (m) => (FIRST_MONTH.has(m.id) ? "first month" : "first year");
const read = all.flatMap((m) => m.clinics.map((c) => c.read_on)).sort();
const clinics = new Set(all.flatMap((m) => m.clinics.map((c) => c.clinic))).size;
const page = PAGE.map(byId);

const row = (m) => (c) => {
  const price = FIRST_MONTH.has(m.id) ? c.month_usd_on_shortest_plan : c.first_year_usd;
  return `| ${[c.clinic, `${c.starting_price ? "from " : ""}${usd(price)}`, c.billing, c.blood_tests, states(c.states)].map(cell).join(" | ")} |`;
};

const section = (m) => `## ${m.medicine} cost per month

${m.summary}

${m.cheapest.map((c) => `- **Cheapest ${c.for}:** ${c.answer}`).join("\n")}

| Clinic | ${FIRST_MONTH.has(m.id) ? "First month" : "First year"} | How it is billed | Blood tests | States |
| --- | --- | --- | --- | --- |
${m.clinics.slice(0, 5).map(row(m)).join("\n")}

[All ${m.clinics_compared} clinics, with each price page's own words](${link(m.guide_url)})
`;

const others = all.filter((m) => !PAGE.includes(m.id)).map((m) => `[${lower(m.medicine)}](${link(m.guide_url)}) (${m.clinics_compared} clinics)`).join(", ");

/** Every clinic by its name, with its lowest price for each medicine: people also ask what one clinic charges. */
const byClinic = new Map();
for (const m of all) {
  for (const c of m.clinics) {
    const one = byClinic.get(c.clinic) ?? { review: null, prices: new Map() };
    const usdNow = FIRST_MONTH.has(m.id) ? c.month_usd_on_shortest_plan : c.first_year_usd;
    const had = one.prices.get(m.id);
    if (!had || usdNow < had.usd) one.prices.set(m.id, { usd: usdNow, words: `${lower(m.medicine)} ${c.starting_price ? "from " : ""}${usd(usdNow)}${FIRST_MONTH.has(m.id) ? " for the first month" : ""}` });
    one.review ??= c.review_url ?? null;
    byClinic.set(c.clinic, one);
  }
}
const clinicLines = [...byClinic].sort(([x], [y]) => x.localeCompare(y, "en", { sensitivity: "base" })).map(([name, one]) =>
  `- **${one.review ? `[${name}](${link(one.review)})` : name}:** ${[...one.prices.values()].map((x) => x.words).join(", ")}`);

const readme = `# What US online clinics charge per month: rapamycin, NAD+, sermorelin, low-dose naltrexone, metformin and more

Prices of ${all.length} longevity, hormone and weight-loss medicines at ${clinics} US online clinics, each read on the clinic's own page between ${day(read[0])} and ${day(read.at(-1))}. The lowest of the clinics compared:

${page.map((m) => `- **${m.medicine}:** ${m.cheapest[0].price.replace("From", "from")} for the ${span(m)} at ${m.cheapest[0].clinic}, the lowest of ${m.clinics_compared}`).join("\n")}

A first year counts the lowest plan a clinic sells plus its required one-time fees. Compounded medicines are not FDA-approved, and a licensed provider decides whether one is right for you.

${page.map(section).join("\n")}
## Testosterone, semaglutide and tirzepatide

They are in the same data: ${others}.

## What each clinic charges

The lowest first year at each of the ${clinics} clinics, for every medicine of these ${all.length} it sells. A clinic's name leads to our review of it where there is one.

${clinicLines.join("\n")}

## Ask it from an AI assistant (MCP server)

The prices answer through a free, read-only MCP server. No key and no account.

- Address (streamable HTTP): \`https://longevityfrontier.co/api/mcp\`
- Claude Code: \`claude mcp add --transport http longevity-prices https://longevityfrontier.co/api/mcp\`

\`\`\`json
{ "mcpServers": { "longevity-prices": { "url": "https://longevityfrontier.co/api/mcp" } } }
\`\`\`

| Tool | What it answers |
| --- | --- |
| \`compare_clinic_prices\` | What a medicine costs at every US online clinic compared, for your state |
| \`find_single_biomarker_lowest_price\` | The lowest cash price of one blood test |
| \`build_my_lab_order\` | What a set of blood tests costs at each US seller, for your state |
| \`check_state_lab_access\` | Whether you can order a blood test without a doctor in your state |
| \`lookup_longevity_evidence\` | What human trials show for a longevity treatment, with a grade |

Ask, for example: "What does low-dose naltrexone cost a month online, and which clinic is cheapest in Texas?"

## The data

- [\`data/clinic-prices.csv\`](data/clinic-prices.csv): one row for each clinic and medicine, with the words on the clinic's page and the day they were read
- [\`data/clinic-prices.json\`](data/clinic-prices.json): the same, with who is cheapest for what
- Rebuilt every Monday from [the live file](${FROM}) by [\`build.mjs\`](build.mjs)

Free to reuse under [CC BY 4.0](LICENSE) with a link to [Longevity Review](${link("https://longevityfrontier.co/treatments")}). A wrong price? Write to hello@longevityfrontier.co with the clinic's page.
`;

const quoted = (v) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const flatStates = (s) => (typeof s === "string" ? s : s.only ? `only: ${s.only.join(" ")}` : `not in: ${s.not_in.join(" ")}`);
const head = ["medicine", "clinic", "form", "first_year_usd", "month_usd_on_lowest_plan", "month_usd_on_shortest_plan", "starting_price", "billing", "shortest_plan_billing", "blood_tests", "states", "price_words", "read_on", "source_url"];
const rows = all.flatMap((m) => m.clinics.map((c) => ({ ...c, medicine: m.medicine, states: flatStates(c.states) })));

mkdirSync("data", { recursive: true });
writeFileSync("README.md", readme);
writeFileSync("data/clinic-prices.json", `${JSON.stringify(data, null, 1)}\n`);
writeFileSync("data/clinic-prices.csv", `${[head, ...rows.map((r) => head.map((h) => r[h]))].map((r) => r.map(quoted).join(",")).join("\n")}\n`);
console.log(`${all.length} medicines, ${clinics} clinics, read ${read[0]} to ${read.at(-1)}`);
