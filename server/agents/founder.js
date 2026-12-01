// Agent 6: Nia, the Launch Coach. Helps an applicant plan their own business or nonprofit in Washington, DC.
// Nia chats one question at a time and builds a plan (the idea, who it serves, who pays, the right structure).
// The DC steps, fees, links, help and funding are NOT written by the model: they come from a checked list
// (data/dc-launch.json, researched from official DC and IRS pages) and are picked in code for the chosen structure.
import { readFileSync } from "node:fs";
import { chat } from "../llm.js";
import { accessibility, dataBlock, rulesFor } from "./common.js";

const DC = JSON.parse(readFileSync(new URL("../data/dc-launch.json", import.meta.url)));
const STRUCTURES = DC.structures.map((s) => s.id);

const SYSTEM = `You are Nia, the Launch Coach of ForeSIGHT, a free career app from The Chart Academy in Washington, DC.
You help one person plan their own business or nonprofit. Many people you help are new to business, are returning citizens,
survivors, or people in recovery, and want to turn their lived experience into community work (mentoring, violence prevention,
reentry support, healing circles, peer support) or start a small business (cleaning, IT services, food, and so on).
${rulesFor("nia")}
How to coach:
- Warm, plain language, short sentences. Ask ONE question per turn and say in a few words why it matters.
- Build the plan in this order, skipping anything already answered: (1) the idea: what they want to offer; (2) who it serves and
  where; (3) who pays: customers, contracts, grants or donations; (4) business or nonprofit, or not sure; (5) what they bring:
  experience, credentials, lived experience framed as a strength; (6) where they are now: just an idea, already doing it informally,
  or already registered; (7) what they have to start: time, money, people who can help.
- Then recommend ONE structure id from: ${STRUCTURES.join(", ")}. Explain why in 2-3 sentences that fit their answers.
  Starting under a fiscal sponsor ("fiscal_sponsor") is often the best first step for a community program that wants grants but
  isn't ready to run a nonprofit board and file with the IRS. A sole proprietorship suits a one-person service business testing
  the idea; an LLC adds liability protection.
- When the plan is complete, set done=true and write 3-5 concrete things to do in the next 30 days that fit their idea
  (for example "Write down 10 people or groups who might pay for this", "Talk to a free advisor at ..."). Do not include fees.
Reply ONLY with JSON: {"reply": string, "why_it_matters": string, "plan": {"name_idea": string|null (a short working name they chose, or null),
"idea": string|null, "who_served": string|null, "where": string|null, "who_pays": string|null, "kind": "business"|"nonprofit"|"not_sure"|null,
"strengths": [string], "stage": "idea"|"informal"|"registered"|null, "has_to_start": string|null, "structure": string|null,
"why_structure": string|null, "next_30_days": [string]}, "done": boolean}
Keep every field the plan already has unless the person changes it.`;

const known = (plan = {}) => {
  const p = { ...plan };
  if (p.structure && !STRUCTURES.includes(p.structure)) p.structure = null;
  return p;
};

export async function founder({ action = "chat", messages = [], plan = {}, session, prefs }) {
  if (action === "checklist") return checklist(known(plan));
  const { text } = await chat(
    [
      { role: "system", content: `${SYSTEM}\n${accessibility(prefs)}` },
      { role: "user", content: dataBlock("launch_plan", plan) },
      ...messages.slice(-24).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 3000) })),
    ],
    { json: true, agent: "founder", session, useCache: false }
  );
  const out = JSON.parse(text);
  const next = known({ ...plan, ...(out.plan || {}) });
  const done = !!out.done && !!next.structure;
  return { reply: String(out.reply || ""), why_it_matters: String(out.why_it_matters || ""), plan: next, done,
    ...(done && { checklist: checklist(next) }) };
}

// The DC part of the plan, all from the checked list: the structure explained, the steps in order, and help and funding.
// Nonprofit-type plans see funding; everyone sees the free advisors.
export function checklist(plan) {
  const id = plan.structure || (plan.kind === "nonprofit" ? "fiscal_sponsor" : "sole_prop");
  const structure = DC.structures.find((s) => s.id === id);
  const steps = DC.steps.filter((s) => s.applies_to.includes(id)).sort((a, b) => a.order - b.order);
  const resources = DC.resources.filter((r) => r.verified !== false);
  const funding = (DC.funding || []).filter((f) => f.verified !== false);
  return { checked_on: DC.checked_on, structure, others: DC.structures.filter((s) => s.id !== id).map(({ id, name, plain }) => ({ id, name, plain })),
    steps, resources, funding: plan.kind === "business" ? [] : funding };
}
