// Who is signed in. Everyone joins once with the team code from the coach, their name and a PIN, and then
// signs in with their name and PIN on any computer or phone.
//
// Under the hood each person is a Firebase email-and-password account. Someone who joins with just a name gets a
// made-up address built from it (maya.p@<authDomain>; nothing is ever sent there). Someone who joins with a real
// email signs in with that email and can reset a forgotten PIN themselves. Team membership is a document in
// "members"; firestore.rules let only members read and write team data, and check the team code when someone joins.
//
// Until those rules are published (docs/firebase-setup.md), the database refuses to read "meta/rules" and the app
// keeps signing everyone in anonymously, exactly as before, so deploying this never locks the team out.
import { firebaseConfig } from "../firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  linkWithCredential, reauthenticateWithCredential, EmailAuthProvider, updatePassword, updateProfile, signOut,
  sendPasswordResetEmail, setPersistence, browserLocalPersistence, browserSessionPersistence,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, collection, query, where, limit, getDocFromServer, getDocsFromServer, writeBatch, updateDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Sign-in with names is switched off for now: everyone is signed in anonymously, as before it existed, and the
// account button is hidden. Set this to true (and publish firestore.signin.rules as the Firestore rules) to turn it back on.
export const SIGN_IN = false;

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

const RECORDS = [["designs", "design", "designs"], ["flights", "flight", "flights"], ["launch_conditions", "set of launch conditions", "sets of launch conditions"]];
const S = { mode: null, user: null, anon: null, profile: null, members: new Map(), joining: false, opts: {}, ready: false };
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

// ------------------------------------------------------------------ names
export function cleanName(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
export function nameProblem(s) {
  const n = cleanName(s);
  if (n.length < 2) return "Type your name (at least 2 letters).";
  if (n.length > 30) return "Use 30 letters or fewer, like your first name and last initial.";
  if (!/[\p{L}\p{N}]/u.test(n)) return "Your name needs at least one letter.";
  return "";
}
function fnv(s) { let h = 0x811c9dc5; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }
// The sign-in address for a name: the same for "Maya P", "maya p." and "Maya-P", so small differences still sign in.
export function loginFor(nameOrEmail) {
  const t = cleanName(nameOrEmail);
  if (t.includes("@")) return t.toLowerCase();
  const norm = t.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  let local = norm.replace(/[^a-z0-9 ._-]/g, "").replace(/[ ._-]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 40);
  if (/[^a-z0-9 ._-]/.test(norm)) local = (local ? local + "." : "") + "u" + fnv(norm);
  return local + "@" + (firebaseConfig.authDomain || "athens.invalid");
}
const isMadeUp = (email) => !!email && email.endsWith("@" + (firebaseConfig.authDomain || "athens.invalid"));
const initials = (n) => (cleanName(n).split(" ").filter(Boolean).slice(0, 2).map(w => [...w][0]).join("") || "?").toUpperCase();

// ------------------------------------------------------------------ public helpers for the pages
export const named = () => S.mode === "named";
export const isCoach = () => named() && S.profile?.role === "coach";
export function session() {
  if (!S.user || !S.ready) return null;
  return { uid: S.user.uid, name: S.profile?.name || "Guest", coach: isCoach(), legacy: !named() };
}
// Who saved a record, for labels like "yours", "Maya P." or "before sign-in".
export function who(uid) {
  const me = S.user && uid === S.user.uid;
  if (!named()) return { mine: me, name: me ? "you" : "team", known: true };
  const m = S.members.get(uid);
  return { mine: me, name: me ? "you" : m ? m.name : "before sign-in", known: !!m };
}
export async function loadMembers() {
  if (!named() || !S.profile) return S.members;
  try {
    const snap = await getDocsFromServer(collection(db, "members"));
    S.members = new Map(snap.docs.map(d => [d.id, d.data()]));
  } catch { /* names fall back to "before sign-in"; the records still show */ }
  return S.members;
}

// ------------------------------------------------------------------ start
// opts.gate: open the sign-in window when nobody is signed in. opts.onChange(session|null), opts.onError(message).
export async function start(opts = {}) {
  S.opts = opts;
  injectChrome();
  S.mode = SIGN_IN ? await probe() : "legacy";
  paintChip();
  if (!named()) {
    onAuthStateChanged(auth, (u) => {
      if (!u) {
        signInAnonymously(auth).catch(err => { paintChip("Not connected"); opts.onError?.(explain(err)); });
        return;
      }
      S.user = u; S.anon = null; S.profile = { name: u.isAnonymous ? "Guest" : (u.displayName || "Guest"), role: "member" }; S.ready = true;
      paintChip(); emit();
    });
    return;
  }
  onAuthStateChanged(auth, (u) => { if (!S.joining) settle(u); });
}

// Which rules are published? The new rules let anyone read meta/rules (it need not exist); the old ones refuse.
async function probe() {
  try {
    await getDocFromServer(doc(db, "meta", "rules"));
    store.set("athens-rules", "named"); return "named";
  } catch (err) {
    if (err && err.code === "permission-denied") { store.set("athens-rules", "legacy"); return "legacy"; }
    return store.get("athens-rules") || "legacy";
  }
}

async function settle(u) {
  S.user = u && !u.isAnonymous ? u : null;
  S.anon = u && u.isAnonymous ? u : null;
  S.profile = null; S.ready = false;
  if (!S.user) {
    paintChip(); emit();
    if (S.opts.gate) open(S.view === "forgot" ? "forgot" : "signin");
    return;
  }
  let p = null, offline = false;
  try {
    const snap = await getDocFromServer(doc(db, "members", u.uid));
    p = snap.exists() ? snap.data() : null;
    if (p) store.set("athens-profile-" + u.uid, JSON.stringify(p));
  } catch (err) {
    offline = true;
    try { p = JSON.parse(store.get("athens-profile-" + u.uid) || "null"); } catch {}
    if (!p) p = { name: u.displayName || "Me", role: "member" };
  }
  if (auth.currentUser !== u) return;  // someone else signed in meanwhile
  // signed in but not on the team yet (a wrong team code, say): keep what they typed if "Finish joining" is already up
  if (!p) { paintChip(); emit(); if (!(dlg?.open && S.view === "finish")) open("finish"); return; }
  S.profile = p;
  if (p.role === "removed") { paintChip(); emit(); open("removed"); return; }
  S.ready = true;
  if (!offline) await loadMembers();
  paintChip(); emit();
  if (dlg?.open && ["signin", "join", "finish", "forgot"].includes(S.view)) close();
}

function emit() {
  const s = session();
  try { S.opts.onChange?.(s); } catch (err) { console.error(err); }
  dispatchEvent(new CustomEvent("athens-session", { detail: s }));
}

// ------------------------------------------------------------------ actions
function explain(err) {
  const code = (err && err.code) || "";
  if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found", "auth/invalid-email", "auth/invalid-login-credentials"].includes(code))
    return "That name and PIN don't match. Check how you spelled your name, or tap Forgot your PIN.";
  if (code === "auth/too-many-requests") return "Too many tries. Wait a few minutes, then try again.";
  if (code === "auth/network-request-failed" || code === "unavailable") return "No connection to the internet. Check Wi-Fi or data and try again.";
  if (code === "auth/operation-not-allowed" || code === "auth/admin-restricted-operation")
    return "Sign-in with a name and PIN isn't switched on yet. Ask the coach to turn on Email/Password in Firebase (docs/firebase-setup.md, step 1).";
  if (code === "auth/weak-password") return "Choose a PIN of at least 6 numbers or letters.";
  if (code === "auth/email-already-in-use" || code === "auth/credential-already-in-use")
    return "Someone already joined with that name. If it's you, sign in instead. If not, add your last initial, like Maya P.";
  if (code === "auth/user-disabled") return "This account is switched off. Ask the coach.";
  if (code === "permission-denied") return "The database refused. Publish the latest firestore.rules (docs/firebase-setup.md).";
  return (err && err.message) || String(err);
}
async function persist(stay) {
  try { await setPersistence(auth, stay ? browserLocalPersistence : browserSessionPersistence); } catch {}
}
async function doSignIn(nameOrEmail, pin, stay) {
  await persist(stay);
  await signInWithEmailAndPassword(auth, loginFor(nameOrEmail), pin);
}
async function doJoin({ code, name, pin, email, claim, stay }) {
  name = cleanName(name);
  S.joining = true;
  let u;
  try {
    u = auth.currentUser;
    if (!(u && !u.isAnonymous)) {
      await persist(stay);
      const login = email ? cleanName(email).toLowerCase() : loginFor(name);
      if (u && u.isAnonymous && claim) u = (await linkWithCredential(u, EmailAuthProvider.credential(login, pin))).user;
      else u = (await createUserWithEmailAndPassword(auth, login, pin)).user;
      try { await updateProfile(u, { displayName: name }); } catch {}
      try { await u.getIdToken(true); } catch {}
    }
    const b = writeBatch(db);
    b.set(doc(db, "joins", u.uid), { code: cleanName(code) });
    b.set(doc(db, "members", u.uid), { name, role: "member", created_at: serverTimestamp() });
    try { await b.commit(); }
    catch (err) {
      if (err && err.code === "permission-denied") {
        const e = new Error("That team code isn't right. Check it with your coach (capital letters matter). You're signed in, so just fix the code and tap Join again.");
        e.keep = true; throw e;
      }
      throw err;
    }
  } finally { S.joining = false; }
  await settle(auth.currentUser);
}
async function doSignOut() {
  close();
  await signOut(auth);
}
// Records an anonymous session on this device saved before sign-in, so joining can keep them.
async function anonCounts() {
  if (!S.anon) return null;
  const out = {};
  for (const [c] of RECORDS) {
    try { out[c] = (await getDocsFromServer(query(collection(db, c), where("uid", "==", S.anon.uid), limit(200)))).size; }
    catch { out[c] = 0; }
  }
  return out;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const countText = (c) => RECORDS.filter(([k]) => c[k]).map(([k, one, many]) => plural(c[k], one, many)).join(", ").replace(/, ([^,]*)$/, " and $1");

// Coach: hand every record saved under one account (or before sign-in) to a team member.
async function moveRecords(fromUid, toUid) {
  let n = 0;
  for (const [c] of RECORDS) {
    const snap = await getDocsFromServer(query(collection(db, c), where("uid", "==", fromUid), limit(500)));
    for (const d of snap.docs) { await updateDoc(doc(db, c, d.id), { uid: toUid }); n++; }
  }
  return n;
}

// ------------------------------------------------------------------ header chip and the sign-in window
let chip, dlg;
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === "class") e.className = v; else if (k === "text") e.textContent = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v); }
  for (const k of kids) if (k != null) e.append(k);
  return e;
};
const LOGO = '<svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><path d="M16 1c5 5 6 10 6 15v12H10V16C10 11 11 6 16 1z" fill="var(--act)"/><path d="M10 18l-7 8v5l7-3zM22 18l7 8v5l-7-3z" fill="var(--accent)"/></svg>';

function injectChrome() {
  if (chip) return;
  const nav = document.querySelector(".appnav");
  chip = h("button", { type: "button", class: "acct", id: "acct", "aria-haspopup": "dialog", onclick: () => open(!named() ? "guest" : !S.user ? "signin" : !S.profile ? "finish" : S.profile.role === "removed" ? "removed" : "account") });
  const old = document.getElementById("who");
  if (old) old.replaceWith(chip); else if (nav) nav.append(chip); else document.body.prepend(chip);
  nav?.classList.add("has-acct");
  dlg = h("dialog", { class: "auth", id: "auth-dialog", "aria-labelledby": "auth-title" });
  dlg.addEventListener("close", () => {
    const back = S.returnFocus?.isConnected && S.returnFocus !== document.body ? S.returnFocus : chip;
    if (back && !back.disabled) back.focus();
  });
  dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  paintChip();
}
function paintChip(text) {
  if (!chip) return;
  chip.hidden = !SIGN_IN;
  chip.replaceChildren();
  chip.classList.remove("in", "out");
  if (text || S.mode == null) { chip.append(h("span", { class: "acct-name", text: text || "Connecting…" })); chip.disabled = true; return; }
  chip.disabled = false;
  const p = S.user && S.profile;
  if (!named()) {
    chip.classList.add("in");
    chip.append(h("span", { class: "acct-dot", "aria-hidden": "true", text: "G" }), h("span", { class: "acct-name", text: "Guest" }));
    chip.setAttribute("aria-label", "Signed in as a guest. About sign-in");
    return;
  }
  if (!p) {
    chip.classList.add("out");
    chip.append(h("span", { class: "acct-name", text: "Sign in" }));
    chip.removeAttribute("aria-label");
    return;
  }
  chip.classList.add("in");
  chip.append(h("span", { class: "acct-dot", "aria-hidden": "true", text: initials(p.name) }), h("span", { class: "acct-name", text: p.name }));
  chip.setAttribute("aria-label", `Signed in as ${p.name}${p.role === "coach" ? ", coach" : ""}. Account`);
}

function close() { if (dlg?.open) dlg.close(); S.view = null; }
export function open(view, extra) {
  injectChrome();
  if (!dlg.open) S.returnFocus = document.activeElement;
  S.view = view;
  dlg.replaceChildren(...VIEWS[view](extra).filter(Boolean));
  if (!dlg.open) { try { dlg.showModal(); } catch { dlg.setAttribute("open", ""); } }
  const first = dlg.querySelector("[autofocus]") || dlg.querySelector("input, button.primary");
  first?.focus();
}

// Small form helpers
function field({ id, label, hint, type = "text", ...rest }) {
  const input = h("input", { id, name: id, type, "aria-describedby": hint ? id + "-hint" : null, ...rest });
  const wrap = h("div", { class: "auth-field" }, h("label", { for: id, text: label }));
  if (type === "password") {
    const show = h("button", { type: "button", class: "auth-show", "aria-controls": id, "aria-pressed": "false", text: "Show",
      onclick: () => { const on = input.type === "password"; input.type = on ? "text" : "password"; show.textContent = on ? "Hide" : "Show"; show.setAttribute("aria-pressed", String(on)); } });
    wrap.append(h("div", { class: "auth-pin" }, input, show));
  } else wrap.append(input);
  if (hint) wrap.append(h("p", { class: "auth-hint", id: id + "-hint", text: hint }));
  return wrap;
}
const check = (id, label, hint, checked = true) => h("div", { class: "auth-check" },
  h("input", { type: "checkbox", id, checked, "aria-describedby": hint ? id + "-hint" : null }),
  h("label", { for: id }, label, hint ? h("span", { class: "auth-hint", id: id + "-hint", text: hint }) : null));
const msg = () => h("p", { class: "auth-msg", role: "alert", "aria-live": "assertive" });
const head = (title, sub) => [
  h("div", { class: "auth-top" }, (() => { const s = h("span", { class: "auth-logo" }); s.innerHTML = LOGO; return s; })(), h("span", { class: "auth-brand", text: "Athens" }),
    h("button", { type: "button", class: "x auth-x", "aria-label": "Close", text: "×", onclick: close })),
  h("h2", { id: "auth-title", text: title }), sub ? h("p", { class: "auth-lede", text: sub }) : null];
const switcher = (on) => h("div", { class: "auth-switch", role: "group", "aria-label": "Sign in or join" },
  h("button", { type: "button", "aria-pressed": String(on === "signin"), text: "Sign in", onclick: () => on !== "signin" && open("signin") }),
  h("button", { type: "button", "aria-pressed": String(on === "join"), text: "Join the team", onclick: () => on !== "join" && open("join") }));
function busy(form, on, label) {
  const b = form.querySelector("button[type=submit]");
  for (const i of form.querySelectorAll("input, button")) i.disabled = on;
  if (label) { b.dataset.label ??= b.textContent; b.textContent = on ? label : b.dataset.label; }
}
const val = (form, id) => form.querySelector("#" + id)?.value ?? "";
function fail(form, m, text, focusId) {
  m.textContent = text;
  if (focusId) { const i = form.querySelector("#" + focusId); i?.setAttribute("aria-invalid", "true"); i?.focus(); }
}

const VIEWS = {
  signin() {
    const m = msg();
    const form = h("form", { class: "auth-form", novalidate: true },
      field({ id: "au-name", label: "Your name", hint: "Or the email you joined with.", autocomplete: "username", autocapitalize: "words", spellcheck: "false", autofocus: true, enterkeyhint: "next" }),
      field({ id: "au-pin", label: "PIN", type: "password", autocomplete: "current-password", enterkeyhint: "go" }),
      check("au-stay", "Stay signed in on this device", "Untick on a shared computer or a phone you pass around."),
      m,
      h("button", { type: "submit", class: "btn primary auth-go", text: "Sign in" }),
      h("button", { type: "button", class: "auth-link", text: "Forgot your PIN?", onclick: () => open("forgot", val(form, "au-name")) }));
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); m.textContent = "";
      for (const i of form.querySelectorAll("[aria-invalid]")) i.removeAttribute("aria-invalid");
      const name = val(form, "au-name"), pin = val(form, "au-pin");
      if (!cleanName(name)) return fail(form, m, "Type your name.", "au-name");
      if (!pin) return fail(form, m, "Type your PIN.", "au-pin");
      busy(form, true, "Signing in…");
      try { await doSignIn(name, pin, form.querySelector("#au-stay").checked); }
      catch (err) { busy(form, false); fail(form, m, explain(err), "au-pin"); form.querySelector("#au-pin").select(); }
    });
    return [...head("Sign in", "Your designs, flights and launch conditions are saved under your name."), switcher("signin"), form];
  },

  join() {
    const m = msg();
    const claimBox = h("div", { class: "auth-claim", hidden: true });
    const form = h("form", { class: "auth-form", novalidate: true },
      field({ id: "au-code", label: "Team code", hint: "Your coach has it.", autocomplete: "off", autocapitalize: "off", spellcheck: "false", autofocus: true, enterkeyhint: "next" }),
      field({ id: "au-newname", label: "Your name", hint: "First name and last initial, like Maya P. Teammates see it on everything you save, and you sign in with it.", autocomplete: "nickname", autocapitalize: "words", maxlength: "30", enterkeyhint: "next" }),
      field({ id: "au-newpin", label: "Choose a PIN", type: "password", hint: "At least 6 numbers or letters. Not your birthday.", autocomplete: "new-password", minlength: "6", enterkeyhint: "next" }),
      field({ id: "au-email", label: "Email (optional)", type: "email", hint: "Only if you want to reset a forgotten PIN yourself. Then you sign in with this email instead of your name.", autocomplete: "email", autocapitalize: "off", spellcheck: "false", enterkeyhint: "go" }),
      claimBox,
      check("au-stay", "Stay signed in on this device", "Untick on a shared computer or a phone you pass around."),
      m,
      h("button", { type: "submit", class: "btn primary auth-go", text: "Join the team" }));
    anonCounts().then(c => {
      const t = c && countText(c);
      if (!t || !claimBox.isConnected) return;
      claimBox.replaceChildren(check("au-claim", `Make the ${t} saved on this device before sign-in mine`, "Untick on a shared computer. The coach can hand those out later."));
      claimBox.hidden = false;
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); m.textContent = "";
      for (const i of form.querySelectorAll("[aria-invalid]")) i.removeAttribute("aria-invalid");
      const code = val(form, "au-code"), name = val(form, "au-newname"), pin = val(form, "au-newpin"), email = cleanName(val(form, "au-email"));
      if (!cleanName(code)) return fail(form, m, "Type the team code from your coach.", "au-code");
      const np = nameProblem(name); if (np) return fail(form, m, np, "au-newname");
      if (pin.length < 6) return fail(form, m, "Choose a PIN of at least 6 numbers or letters.", "au-newpin");
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(form, m, "That email doesn't look right. Leave it empty to sign in with your name.", "au-email");
      busy(form, true, "Joining…");
      try {
        await doJoin({ code, name, pin, email, claim: !!form.querySelector("#au-claim")?.checked, stay: form.querySelector("#au-stay").checked });
      } catch (err) {
        if (err.keep) { open("finish", { name, error: err.message }); return; }
        busy(form, false);
        const c = err && err.code;
        fail(form, m, explain(err), c === "auth/email-already-in-use" || c === "auth/credential-already-in-use" ? (email ? "au-email" : "au-newname") : c === "auth/weak-password" ? "au-newpin" : null);
      }
    });
    return [...head("Join the team", "You do this once. After that, sign in with your name and PIN on any computer or phone."), switcher("join"), form];
  },

  forgot(prefill) {
    const m = h("p", { class: "auth-msg", role: "status", "aria-live": "polite" });
    const form = h("form", { class: "auth-form", novalidate: true },
      field({ id: "au-reset", label: "Email you joined with", type: "email", autocomplete: "email", autocapitalize: "off", spellcheck: "false", autofocus: true, value: prefill && prefill.includes("@") ? prefill : null }),
      m,
      h("button", { type: "submit", class: "btn primary auth-go", text: "Email me a reset link" }));
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); m.className = "auth-msg";
      const email = cleanName(val(form, "au-reset")).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { m.classList.add("bad"); m.textContent = "Type the email you joined with. If you joined with just your name, see below."; return; }
      busy(form, true, "Sending…");
      try { await sendPasswordResetEmail(auth, email); m.classList.add("good"); m.textContent = `If ${email} belongs to a team account, a link to choose a new PIN is on its way. Check spam too.`; }
      catch (err) { m.classList.add("bad"); m.textContent = explain(err); }
      finally { busy(form, false); }
    });
    return [...head("Forgot your PIN?", "Joined with an email? We'll send you a link to choose a new PIN."), form,
      h("div", { class: "auth-aside" },
        h("h3", { text: "Joined with just your name?" }),
        h("p", { text: "Ask your coach. They give you a fresh sign-in and move everything you saved to it, so nothing is lost." })),
      h("button", { type: "button", class: "auth-link", text: "Back to sign in", onclick: () => open("signin") })];
  },

  finish(extra = {}) {
    const m = msg();
    const u = auth.currentUser;
    const form = h("form", { class: "auth-form", novalidate: true },
      field({ id: "au-code", label: "Team code", hint: "Your coach has it.", autocomplete: "off", autocapitalize: "off", spellcheck: "false", autofocus: true }),
      field({ id: "au-newname", label: "Your name", hint: "Teammates see it on everything you save.", autocomplete: "nickname", maxlength: "30", value: extra.name || u?.displayName || "" }),
      m,
      h("button", { type: "submit", class: "btn primary auth-go", text: "Join the team" }),
      h("button", { type: "button", class: "auth-link", text: "Sign out", onclick: doSignOut }));
    if (extra.error) queueMicrotask(() => fail(form, m, extra.error, "au-code"));
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); m.textContent = "";
      const code = val(form, "au-code"), name = val(form, "au-newname");
      if (!cleanName(code)) return fail(form, m, "Type the team code from your coach.", "au-code");
      const np = nameProblem(name); if (np) return fail(form, m, np, "au-newname");
      busy(form, true, "Joining…");
      try { await doJoin({ code, name }); }
      catch (err) { busy(form, false); fail(form, m, err.keep ? err.message : explain(err), "au-code"); }
    });
    return [...head("Finish joining", "You're signed in but not on the team list yet. Type the team code to finish."), form];
  },

  removed() {
    return [...head("You're not on the team list", `The coach took ${S.profile?.name || "this account"} off the team, so the team's designs and flights are hidden. Ask the coach if that's a mistake.`),
      h("div", { class: "auth-row" }, h("button", { type: "button", class: "btn primary", text: "Sign out", onclick: doSignOut }))];
  },

  guest() {
    return [...head("Signed in as a guest", "Everyone shares the team's data as a guest for now. Sign-in with names starts when the coach finishes the setup in docs/firebase-setup.md."),
      h("div", { class: "auth-row" }, h("button", { type: "button", class: "btn primary", text: "OK", onclick: close }))];
  },

  account() {
    const p = S.profile || {}, u = S.user;
    const how = u && isMadeUp(u.email) ? `You sign in with your name, ${p.name}.` : u?.email ? `You sign in with ${u.email}.` : "";
    return [...head(p.name || "Account", `${p.role === "coach" ? "Coach" : "Team member"}. ${how}`),
      h("div", { class: "auth-menu" },
        h("button", { type: "button", class: "btn plain", text: p.role === "coach" ? "Team and records" : "Who's on the team", onclick: () => open("team") }),
        h("button", { type: "button", class: "btn plain", text: "Change PIN", onclick: () => open("pin") }),
        h("button", { type: "button", class: "btn primary", text: "Sign out", onclick: doSignOut })),
      h("p", { class: "auth-hint", text: "On a shared computer or phone, sign out when you're done." })];
  },

  pin() {
    const m = msg();
    const form = h("form", { class: "auth-form", novalidate: true },
      h("input", { type: "text", autocomplete: "username", value: S.user?.email || "", hidden: true, "aria-hidden": "true", tabindex: "-1" }),
      field({ id: "au-old", label: "Current PIN", type: "password", autocomplete: "current-password", autofocus: true }),
      field({ id: "au-new", label: "New PIN", type: "password", hint: "At least 6 numbers or letters.", autocomplete: "new-password" }),
      m,
      h("button", { type: "submit", class: "btn primary auth-go", text: "Change PIN" }),
      h("button", { type: "button", class: "auth-link", text: "Back", onclick: () => open("account") }));
    form.addEventListener("submit", async (e) => {
      e.preventDefault(); m.className = "auth-msg"; m.textContent = "";
      const old = val(form, "au-old"), pin = val(form, "au-new");
      if (!old) return fail(form, m, "Type your current PIN.", "au-old");
      if (pin.length < 6) return fail(form, m, "Choose a new PIN of at least 6 numbers or letters.", "au-new");
      busy(form, true, "Changing…");
      try {
        await reauthenticateWithCredential(S.user, EmailAuthProvider.credential(S.user.email, old));
        await updatePassword(S.user, pin);
        busy(form, false); form.reset(); m.classList.add("good"); m.textContent = "PIN changed. Use the new one next time you sign in.";
      } catch (err) {
        busy(form, false);
        fail(form, m, ["auth/invalid-credential", "auth/wrong-password", "auth/invalid-login-credentials"].includes(err.code) ? "That isn't your current PIN." : explain(err), "au-old");
      }
    });
    return [...head("Change your PIN"), form];
  },

  team() {
    const list = h("div", { class: "auth-team", "aria-live": "polite" }, h("p", { class: "auth-hint", text: "Loading…" }));
    fillTeam(list);
    return [...head(isCoach() ? "Team and records" : "Who's on the team",
      isCoach() ? "Make someone a coach, take someone off the team, or give records to the right person." : "Everyone who has joined. Ask the coach to fix a name."),
      list, h("button", { type: "button", class: "auth-link", text: "Back", onclick: () => open("account") })];
  },
};

async function fillTeam(box, note = "") {
  await loadMembers();
  const coach = isCoach();
  const counts = new Map();
  if (coach) {
    for (const [c] of RECORDS) {
      try {
        const snap = await getDocsFromServer(query(collection(db, c), limit(1000)));
        for (const d of snap.docs) { const u = d.data().uid; const k = counts.get(u) || {}; k[c] = (k[c] || 0) + 1; counts.set(u, k); }
      } catch {}
    }
  }
  if (!box.isConnected) return;
  const people = [...S.members.entries()].sort((a, b) => (a[1].role === "removed") - (b[1].role === "removed") || String(a[1].name).localeCompare(b[1].name));
  const active = people.filter(([, m]) => m.role !== "removed");
  const status = h("p", { class: "auth-msg good", role: "status", text: note });
  const picker = (exclude) => {
    const s = h("select", { "aria-label": "Give them to" }, h("option", { value: "", text: "Give them to…" }));
    for (const [id, m] of active) if (id !== exclude) s.append(h("option", { value: id, text: m.name }));
    return s;
  };
  const moveRow = (fromUid, label) => {
    const sel = picker(fromUid);
    const go = h("button", { type: "button", class: "btn small", text: "Move", onclick: async () => {
      if (!sel.value) { sel.focus(); return; }
      const to = S.members.get(sel.value)?.name;
      if (!confirm(`Give ${label} to ${to}? They can then change and delete them.`)) return;
      go.disabled = true; status.textContent = "Moving…";
      try { const n = await moveRecords(fromUid, sel.value); fillTeam(box, `Moved ${n} record${n === 1 ? "" : "s"} to ${to}.`); }
      catch (err) { go.disabled = false; status.className = "auth-msg"; status.textContent = explain(err); }
    } });
    return h("div", { class: "auth-move" }, sel, go);
  };
  const rows = [];
  for (const [id, m] of people) {
    const c = counts.get(id), mine = id === S.user.uid;
    const li = h("li", { class: m.role === "removed" ? "off" : "" },
      h("div", { class: "auth-person" }, h("span", { class: "acct-dot", "aria-hidden": "true", text: initials(m.name) }),
        h("span", { class: "auth-pname", text: m.name + (mine ? " (you)" : "") }),
        m.role !== "member" ? h("span", { class: "pill" + (m.role === "coach" ? " done" : ""), text: m.role === "coach" ? "coach" : "off the team" }) : null));
    if (coach && c) li.append(h("p", { class: "auth-hint", text: countText(c) }));
    if (coach && !mine) {
      const acts = h("div", { class: "auth-acts" });
      const setRole = (role, text, ask) => h("button", { type: "button", class: "btn small" + (role === "removed" ? " danger" : ""), text, onclick: async (e) => {
        if (ask && !confirm(ask)) return;
        e.target.disabled = true;
        try { await updateDoc(doc(db, "members", id), { role }); fillTeam(box, `Done: ${m.name} is ${role === "coach" ? "a coach" : role === "removed" ? "off the team" : "a team member"}.`); }
        catch (err) { e.target.disabled = false; status.className = "auth-msg"; status.textContent = explain(err); }
      } });
      if (m.role === "member") acts.append(setRole("coach", "Make coach", `Make ${m.name} a coach? Coaches can delete anyone's designs and flights and move records.`), setRole("removed", "Take off the team", `Take ${m.name} off the team? They can't see or save team data until a coach adds them back.`));
      if (m.role === "coach") acts.append(setRole("member", "Make team member"));
      if (m.role === "removed") acts.append(setRole("member", "Add back to the team"));
      li.append(acts);
      if (c) li.append(moveRow(id, `${m.name}'s ${countText(c)}`));
    }
    rows.push(li);
  }
  const parts = [h("ul", { class: "auth-people" }, ...rows)];
  if (coach) {
    const orphans = [...counts.entries()].filter(([u]) => !S.members.has(u));
    const sec = h("div", { class: "auth-orphans" }, h("h3", { text: "Saved before sign-in" }));
    if (!orphans.length) sec.append(h("p", { class: "auth-hint", text: "Nothing left. Every record belongs to someone on the team." }));
    else {
      sec.append(h("p", { class: "auth-hint", text: "Each group was saved on one computer or phone before names. Give each group to whoever made it." }));
      orphans.forEach(([u, c], i) => sec.append(h("div", { class: "auth-orphan" }, h("p", { text: `Device ${i + 1}: ${countText(c)}` }), moveRow(u, countText(c)))));
    }
    sec.append(h("h3", { text: "Someone forgot their PIN" }),
      h("p", { class: "auth-hint", text: "If they joined with an email, they can reset it from Sign in. If not: have them join again with their name plus their last initial (Maya P. becomes Maya Pa.), then move their old account's records to the new one and take the old one off the team. The setup guide also shows how to delete the old sign-in in Firebase so they can keep their exact name." }));
    parts.push(sec);
  }
  box.replaceChildren(...parts, status);
}

window.athensAuth = { session, who, open, named, isCoach };
