// Hand-written validators that mirror schemas/*.schema.json (kept dependency-free).
export const CATEGORIES = { auth: "A", core: "C", security: "D", payments: "P", responsive: "R", errors: "E", seo: "S" };
export const SURFACES = ["auth", "database", "payments", "deploy", "platform", "performance", "seo"];
export const SEVERITIES = ["critical", "important", "minor", "accepted-risk"];
export const STATUSES = ["candidate", "open", "withdrawn", "fixed", "accepted", "manual"];
export const TRANSITIONS = {
  candidate: ["open", "withdrawn"],
  open: ["fixed", "accepted", "manual", "withdrawn"],
  fixed: ["open"],
  accepted: ["open"],
  manual: ["open", "fixed"],
  withdrawn: ["candidate"],
};
const str = (v) => typeof v === "string" && v.trim().length > 0;
const strs = (v) => Array.isArray(v) && v.every(str);

export function validateUseCases(doc) {
  const errs = [];
  if (!doc || !Array.isArray(doc.cases)) return ["use-cases.json must be { app, cases: [...] }"];
  const seen = new Set();
  doc.cases.forEach((c, i) => {
    const at = `cases[${i}]${c && c.id ? ` (${c.id})` : ""}`;
    if (!c || typeof c !== "object") return errs.push(`${at}: not an object`);
    if (!str(c.id) || !/^[A-Z][0-9]{1,3}$/.test(c.id)) errs.push(`${at}: id must be a capital letter and a number, e.g. D2`);
    else if (seen.has(c.id)) errs.push(`${at}: duplicate id`); else seen.add(c.id);
    if (!Object.hasOwn(CATEGORIES, c.category)) errs.push(`${at}: category must be one of ${Object.keys(CATEGORIES).join(", ")}`);
    else if (str(c.id) && c.id[0] !== CATEGORIES[c.category]) errs.push(`${at}: id should start with ${CATEGORIES[c.category]} for category ${c.category}`);
    if (!str(c.title)) errs.push(`${at}: title required`);
    if (!str(c.actor)) errs.push(`${at}: actor required`);
    if (!strs(c.steps) || c.steps.length === 0) errs.push(`${at}: steps must be a non-empty list of strings`);
    if (!c.expect || !str(c.expect.ui) || !str(c.expect.data)) errs.push(`${at}: expect.ui and expect.data are required (say what the database should look like afterwards)`);
    if (c.preconditions !== undefined && !strs(c.preconditions)) errs.push(`${at}: preconditions must be strings`);
    if (c.tests !== undefined && !strs(c.tests)) errs.push(`${at}: tests must be file paths`);
  });
  return errs;
}

export function validateMachines(doc) {
  const errs = [];
  if (!doc || !Array.isArray(doc.machines)) return ["state-machines.json must be { machines: [...] }"];
  doc.machines.forEach((m, i) => {
    const at = `machines[${i}]${m && m.name ? ` (${m.name})` : ""}`;
    if (!m || typeof m !== "object") return errs.push(`${at}: not an object`);
    if (!str(m.name)) errs.push(`${at}: name required`);
    if (!str(m.entity)) errs.push(`${at}: entity required (where the state is stored, e.g. profiles.plan)`);
    if (!strs(m.states) || m.states.length < 2) errs.push(`${at}: at least two states`);
    const states = new Set(Array.isArray(m.states) ? m.states : []);
    for (const key of ["transitions", "illegal"]) {
      if (m[key] === undefined && key === "illegal") continue;
      if (!Array.isArray(m[key])) { errs.push(`${at}: ${key} must be a list`); continue; }
      m[key].forEach((t, j) => {
        if (!t || !states.has(t.from) || !states.has(t.to)) errs.push(`${at}: ${key}[${j}] from/to must be declared states`);
        if (key === "transitions" && !str(t?.on)) errs.push(`${at}: transitions[${j}].on required (the event that causes it)`);
      });
    }
    if (Array.isArray(m.transitions) && m.transitions.length === 0) errs.push(`${at}: at least one transition`);
  });
  return errs;
}

export function validateFinding(f) {
  const errs = [];
  if (!f || typeof f !== "object") return ["finding must be an object"];
  if (!str(f.id) || !/^F-\d{3,}$/.test(f.id)) errs.push("id must look like F-001");
  if (!SURFACES.includes(f.surface)) errs.push(`surface must be one of ${SURFACES.join(", ")}`);
  if (!SEVERITIES.includes(f.severity)) errs.push(`severity must be one of ${SEVERITIES.join(", ")}`);
  if (!STATUSES.includes(f.status)) errs.push(`status must be one of ${STATUSES.join(", ")}`);
  if (!str(f.title)) errs.push("title required");
  if (!str(f.scenario)) errs.push("scenario required: one concrete failure, who does what and what happens");
  if (!str(f.location)) errs.push("location required (file:line, URL or setting)");
  if (f.evidence !== undefined && !strs(f.evidence)) errs.push("evidence must be a list of file paths");
  if (f.useCase !== undefined && !str(f.useCase)) errs.push("useCase must be a use-case id");
  return errs;
}
