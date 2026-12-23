// Checks agents.json, and that the page's scripts parse, before it goes live. Run: node scripts/check-agents.mjs
// No dependencies. Exits with an error if anything needs fixing.
import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";

const problems = [];
const fail = (msg) => problems.push(msg);

let data;
try {
  data = JSON.parse(readFileSync(new URL("../agents.json", import.meta.url), "utf8"));
} catch (err) {
  console.error("agents.json can't be read as JSON: " + err.message);
  process.exit(1);
}

const depts = Array.isArray(data.departments) ? data.departments : [];
const agents = Array.isArray(data.agents) ? data.agents : [];
if (!depts.length) fail('"departments" must be a non-empty list.');
if (!agents.length) fail('"agents" must be a non-empty list.');

const deptIds = new Set();
depts.forEach((d, i) => {
  if (!d.id || !d.name) fail(`Department #${i + 1} needs an "id" and a "name".`);
  if (deptIds.has(d.id)) fail(`Department id "${d.id}" is used twice.`);
  deptIds.add(d.id);
});
const hubs = depts.filter((d) => d.hub === true);
if (hubs.length !== 1) fail(`Exactly one department needs "hub": true (found ${hubs.length}).`);
if (depts.length > 8) fail(`The city has room for 8 districts, the hub plus 7 (found ${depts.length}).`);

const agentIds = new Set();
agents.forEach((a, i) => {
  const who = a.name || `Agent #${i + 1}`;
  if (!a.id || !a.name) fail(`${who} needs an "id" and a "name".`);
  if (agentIds.has(a.id)) fail(`Agent id "${a.id}" is used twice.`);
  agentIds.add(a.id);
  if (!deptIds.has(a.department)) fail(`${who} points to a department that doesn't exist: "${a.department}".`);
  const st = a.status || {};
  ["doing", "next", "done"].forEach((k) => {
    if (st[k] !== undefined && typeof st[k] !== "string") fail(`${who}: status.${k} should be text.`);
  });
});

depts.filter((d) => d.hub !== true).forEach((d) => {
  const count = agents.filter((a) => a.department === d.id).length;
  if (count > 6) fail(`District "${d.name}" has ${count} agents. There is room for 6.`);
});

// This file is public: catch things that shouldn't be in it.
const text = JSON.stringify(data);
if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text)) fail("Looks like an email address. Keep contact details out of agents.json.");
if (/(\+\d{1,3}[\s-]?\d{2}|\b0\d{2})[\s-]?\d{3}[\s-]?\d{4}\b/.test(text)) fail("Looks like a phone number. Keep contact details out of agents.json.");
if (/http:\/\//i.test(text)) fail("Use https:// links only.");
if (/(sk|pk|ghp|gho|github_pat|xox[abp])[-_][A-Za-z0-9_]{12,}/.test(text)) fail("Looks like a key or token. Remove it and rotate it.");

// The page's scripts should at least parse. Nothing in them is run here.
["city.js", "app.js"].forEach((file) => {
  const url = new URL(`../${file}`, import.meta.url);
  if (!existsSync(url)) return fail(`${file} is missing.`);
  try {
    new vm.Script(readFileSync(url, "utf8"), { filename: file });
  } catch (err) {
    fail(`${file} doesn't parse: ${err.message}`);
  }
});

if (problems.length) {
  console.error("Some things need fixing:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log(`agents.json looks good: ${depts.length} departments, ${agents.length} agents. city.js and app.js parse.`);
