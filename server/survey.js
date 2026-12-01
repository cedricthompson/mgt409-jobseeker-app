// Feedback and outcomes, saved to The Chart Academy's Smartsheet (not to ForeSIGHT's own database):
// - the end-of-session survey  -> "ForeSIGHT Class Survey" (one row per participant)
// - weekly job updates          -> "ForeSIGHT Weekly Job Updates" (one row per interview, offer or new job); a new job also
//                                  ticks "Landed a job" on their survey row, which stops the weekly reminder emails
// - the quick question after each job search -> "ForeSIGHT Match Feedback" (one row per search)
// Needs SMARTSHEET_API_TOKEN. The sheet IDs default to the pilot's sheets; override with SMARTSHEET_SURVEY_SHEET_ID and
// SMARTSHEET_UPDATES_SHEET_ID. Only known fields are written, each cut to a safe length, so the public form can't be
// used to put anything else into the sheets.
const API = process.env.SMARTSHEET_API_URL || "https://api.smartsheet.com/2.0"; // the URL can be changed for tests
const SHEETS = {
  survey: () => process.env.SMARTSHEET_SURVEY_SHEET_ID || "4070518874656644",
  updates: () => process.env.SMARTSHEET_UPDATES_SHEET_ID || "2975705941102468",
  feedback: () => process.env.SMARTSHEET_FEEDBACK_SHEET_ID || "1357224825016196",
};
export const surveyEnabled = () => !!process.env.SMARTSHEET_API_TOKEN;
export const surveyStatus = { last_ok: null, last_error: null };
const auth = () => ({ Authorization: `Bearer ${process.env.SMARTSHEET_API_TOKEN}`, "Content-Type": "application/json" });

// Column IDs by title, read once per sheet.
const columns = {};
async function columnIds(sheet) {
  columns[sheet] ??= (async () => {
    const res = await fetch(`${API}/sheets/${SHEETS[sheet]()}/columns?includeAll=true`, { headers: auth(), signal: AbortSignal.timeout(15e3) });
    if (!res.ok) throw new Error(`Smartsheet columns ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const { data = [] } = await res.json();
    return Object.fromEntries(data.map((c) => [c.title, c.id]));
  })().catch((err) => { delete columns[sheet]; throw err; });
  return columns[sheet];
}

async function addRows(sheet, rows) {
  try {
    const ids = await columnIds(sheet);
    const body = rows.map((r) => ({
      toBottom: true,
      cells: Object.entries(r).filter(([t, v]) => ids[t] && v !== undefined && v !== null && v !== "").map(([t, v]) => ({ columnId: ids[t], value: v })),
    }));
    const res = await fetch(`${API}/sheets/${SHEETS[sheet]()}/rows`, { method: "POST", headers: auth(), body: JSON.stringify(body), signal: AbortSignal.timeout(20e3) });
    if (!res.ok) throw new Error(`Smartsheet rows ${res.status}: ${(await res.text()).slice(0, 200)}`);
    surveyStatus.last_ok = new Date().toISOString();
  } catch (err) {
    surveyStatus.last_error = { at: new Date().toISOString(), message: String(err.message).slice(0, 300) };
    console.error("Smartsheet save failed:", err.message);
    throw Object.assign(new Error("We couldn't save your answers just now. Please try again in a minute."), { status: 502 });
  }
}

// When someone reports a new job, tick "Landed a job" on their survey row(s), found by email, so Smartsheet stops their
// weekly reminder emails. A failure here is logged but doesn't fail their update.
async function markLanded(mail, on) {
  const ids = await columnIds("survey");
  const res = await fetch(`${API}/sheets/${SHEETS.survey()}?columnIds=${ids.Email},${ids["Landed a job"]}&pageSize=5000`, { headers: auth(), signal: AbortSignal.timeout(20e3) });
  if (!res.ok) throw new Error(`Smartsheet read ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const { rows = [] } = await res.json();
  const mine = rows.filter((r) => r.cells?.some((c) => c.columnId === ids.Email && String(c.value || "").toLowerCase() === mail));
  if (!mine.length) return 0;
  const put = await fetch(`${API}/sheets/${SHEETS.survey()}/rows`, { method: "PUT", headers: auth(), signal: AbortSignal.timeout(20e3),
    body: JSON.stringify(mine.map((r) => ({ id: r.id, cells: [{ columnId: ids["Landed a job"], value: true }, { columnId: ids["Job landed on"], value: on }] }))) });
  if (!put.ok) throw new Error(`Smartsheet update ${put.status}: ${(await put.text()).slice(0, 200)}`);
  return mine.length;
}

// ---- Cleaning what the browser sends ----
const text = (v, n = 300) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, n) : typeof v === "number" ? String(v) : undefined);
const pick = (v, allowed) => (allowed.includes(String(v)) ? String(v) : undefined);
const num = (v, max = 1e6) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 10) / 10 : undefined; };
const email = (v) => { const e = text(v, 120)?.toLowerCase(); return e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : undefined; };
const date = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
const today = () => new Date().toISOString().slice(0, 10);
const weekOf = () => { const d = new Date(); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); }; // Monday
// Open to everyone, not only the pilot's cohorts.
const PROGRAMS = ["Certified Community Practitioner", "Certified Women's Healing Facilitator", "Security+", "CompTIA A+", "Custodial", "Not in a program"];
const LIKED = ["Real jobs near me", "Seeing my chances of an interview and offer", "Why this score? explanations", "Finding my hidden skills",
  "Practice interview with Marcus", "Resume and cover letter help", "Speaking instead of typing", "Jobs that use my lived experience", "Planning my own business or nonprofit with Nia", "It was fast", "Other"];
const COACHES = ["Maya (getting started)", "Theo (hidden skills)", "Jordan (finding jobs)", "Priya (my chances)", "Marcus (applying and interview practice)", "Nia (starting a business or nonprofit)", "Not sure"];
const program = (b) => pick(b.program ?? b.cohort, PROGRAMS);
const ONE_TO_FIVE = ["1", "2", "3", "4", "5"];

function person(b) {
  const name = text(b.name, 80);
  if (!name) throw Object.assign(new Error("Please add your name."), { status: 400 });
  const mail = email(b.email);
  if (b.email && !mail) throw Object.assign(new Error("That email doesn't look right. Please check it."), { status: 400 });
  return { Name: name, Email: mail, Program: program(b), "Session ID": text(b.session, 40) };
}

export async function submitSurvey(b = {}) {
  if (b.website) return { ok: true }; // spam trap: a hidden field only bots fill in
  if (!surveyEnabled()) throw Object.assign(new Error("The survey isn't connected yet. Please tell a staff member."), { status: 503 });
  const f = b.facts || {};
  await addRows("survey", [{
    ...person(b),
    Submitted: today(),
    "Weekly check-ins OK": b.consent === true && !!email(b.email),
    "Usefulness (1-5)": pick(b.usefulness, ONE_TO_FIVE),
    "User-friendly (1-5)": pick(b.friendly ?? b.ease, ONE_TO_FIVE),
    // What they liked most, in their order of priority ("1. ...; 2. ..."), and their #1 on its own for easy counting.
    ...(() => {
      const ranked = Array.isArray(b.liked) ? [...new Set(b.liked.map(String))].filter((x) => LIKED.includes(x)) : [];
      return { "Liked most (ranked)": ranked.map((x, i) => `${i + 1}. ${x}`).join("; ") || undefined, "Top pick": ranked[0] };
    })(),
    "Coach of most support": pick(b.coach, COACHES),
    "Match speed": pick(b.speed, ["Fast", "About right", "Too slow"]),
    "Matches fit lived experience": pick(b.fit, ["Yes", "Some of them", "No"]),
    "Marcus practice helpful (1-5)": pick(b.marcus, [...ONE_TO_FIVE, "Didn't try"]),
    "Plan to apply (next 2 weeks)": pick(b.plan, ["0", "1", "2-3", "4 or more"]),
    "Would recommend": pick(b.recommend, ["Yes", "Maybe", "No"]),
    "Most helpful": text(b.helpful, 1000),
    "What to fix": text(b.fix, 1000),
    "Seconds to first matches": num(f.seconds_to_matches, 3600),
    "Matches shown": num(f.matches_shown, 500),
    "Top match": text(f.top_match, 200),
    "Top match interview chance %": num(f.top_interview, 100),
    "Top match offer chance %": num(f.top_offer, 100),
    "Jobs saved": num(f.jobs_saved, 500),
    "Saved jobs": text(f.saved_jobs, 1000),
    "Practice questions answered": num(f.practice_answered, 500),
    "Avg practice score (of 5)": num(f.practice_avg, 5),
    Device: text(f.device, 60),
  }]);
  return { ok: true };
}

const UPDATES = ["Interview", "Offer", "Started job"];
export async function submitUpdate(b = {}) {
  if (b.website) return { ok: true };
  if (!surveyEnabled()) throw Object.assign(new Error("Updates aren't connected yet. Please tell a staff member."), { status: 503 });
  const who = person(b);
  const shared = { ...who, "Week of": weekOf(), Source: "Participant",
    "Marcus practice helped": pick(b.marcus, [...ONE_TO_FIVE, "Didn't use"]), Comments: text(b.comments, 1000) };
  const applied = num(b.jobs_applied, 200);
  const events = (Array.isArray(b.events) ? b.events : []).slice(0, 10).map((e) => ({
    ...shared,
    Update: pick(e.update, UPDATES),
    "Job title": text(e.job_title, 120),
    Employer: text(e.employer, 120),
    "From ForeSIGHT?": pick(e.from_foresight, ["One of my ForeSIGHT matches", "Found it elsewhere"]),
    "Predicted interview chance %": num(e.predicted_interview, 100),
    "Predicted offer chance %": num(e.predicted_offer, 100),
    "Offer received": pick(e.offer_received, ["Yes", "No", "Still waiting"]),
    Pay: num(e.pay, 1e6),
    "Pay per": pick(e.pay_per, ["Hour", "Year"]),
    "Accepted offer": pick(e.accepted, ["Yes", "No", "Still deciding"]),
    "Start date": date(e.start_date),
  })).filter((r) => r.Update);
  // The weekly count of applications goes on the first row; with no interviews or offers it gets its own row.
  const rows = events.length ? events.map((r, i) => (i === 0 ? { ...r, "Jobs applied this week": applied } : r))
    : [{ ...shared, Update: applied ? "Applied only" : "No news this week", "Jobs applied this week": applied }];
  await addRows("updates", rows);
  const job = events.find((r) => r.Update === "Started job" || r["Accepted offer"] === "Yes");
  let landed = false;
  if (job && who.Email) {
    try { landed = (await markLanded(who.Email, job["Start date"] || today())) > 0; }
    catch (err) { surveyStatus.last_error = { at: new Date().toISOString(), message: `Landed a job: ${String(err.message).slice(0, 250)}` }; }
  }
  return { ok: true, rows: rows.length, landed };
}

// The quick question at the end of each job search. Name and email only if they've already given them in the survey.
export async function submitMatchFeedback(b = {}) {
  if (b.website) return { ok: true };
  if (!surveyEnabled()) throw Object.assign(new Error("Feedback isn't connected yet."), { status: 503 });
  const f = b.facts || {};
  await addRows("feedback", [{
    Name: text(b.name, 80) || "(not given)", Email: email(b.email), Program: program(b), Date: today(),
    "Matches fit (1-5)": pick(b.fit, ONE_TO_FIVE), "Wait was": pick(b.wait, ["Fast", "About right", "Too slow"]),
    Comment: text(b.comment, 1000),
    "Seconds to matches": num(f.seconds, 3600), "Matches shown": num(f.shown, 500), "Top match": text(f.top_match, 200),
    "Top match interview chance %": num(f.top_interview, 100), "Top match offer chance %": num(f.top_offer, 100),
    "Jobs that fit their goals": num(f.wanted, 500), Device: text(f.device, 60), "Session ID": text(b.session, 40),
  }]);
  return { ok: true };
}
