// The one place the web app connects to Firebase and signs people in.
//
// Signing in uses a Google account (a pop-up window). What an account may do is decided by the team
// allowlist in firestore.rules, not here. Signed out, the builder still works on this computer:
// only the things that need the database (simulate, save, team designs, team log) wait for a sign-in.
import { firebaseConfig, appCheckConfig } from "../firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = initializeApp(firebaseConfig);

// App Check has to start before the first database or sign-in request. A problem here is logged, not fatal:
// until enforcement is on, Firebase accepts requests without it.
if (appCheckConfig.enabled && appCheckConfig.recaptchaEnterpriseSiteKey) {
  try {
    // On a developer's own computer reCAPTCHA can't vouch for the site; this prints a debug token in the
    // browser console to register under App Check > Apps > Manage debug tokens.
    if (["localhost", "127.0.0.1"].includes(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js");
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheckConfig.recaptchaEnterpriseSiteKey), isTokenAutoRefreshEnabled: true });
  } catch (err) { console.error("App Check did not start:", err); }
}

export const auth = getAuth(app);
export const db = getFirestore(app);

export const DENIED = "The database refused the request. Either this Google account is not on the team list in firestore.rules, " +
  "or the latest firestore.rules are not published yet.";

export function explainAuth(err) {
  const code = (err && err.code) || "";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request" || code === "auth/user-cancelled") return "Sign-in was cancelled.";
  if (code === "auth/popup-blocked") return "The browser blocked the sign-in window. Allow pop-ups for this site and try again.";
  if (code === "auth/network-request-failed") return "Could not reach Google. Check your connection and try again.";
  if (code === "auth/operation-not-allowed" || code === "auth/configuration-not-found")
    return "Google sign-in is off. Turn it on in Firebase console > Authentication > Sign-in method > Google.";
  if (code === "auth/unauthorized-domain")
    return "This site is not an authorized domain. Add it in Firebase console > Authentication > Settings > Authorized domains.";
  return "Could not sign in: " + (code || (err && err.message) || String(err));
}

// Wires the "Sign in with Google" / "Sign out" button and the name next to it, and calls onChange(user)
// with the Google user, or with null when signed out.
export function watchSignIn({ button, who, onChange, onError }) {
  let user = null;
  const show = () => {
    button.hidden = false;
    button.textContent = user ? "Sign out" : "Sign in with Google";
    who.textContent = user ? user.displayName || user.email : "Not signed in";
    who.title = user ? user.email || "" : "";
  };
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      if (user) await signOut(auth);
      else {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });   // shared school computers: always ask which account
        await signInWithPopup(auth, provider);
      }
    } catch (err) { onError(explainAuth(err)); }
    finally { button.disabled = false; }
  });
  onAuthStateChanged(auth, (u) => {
    // Browsers that used the app before Google sign-in still hold an anonymous session: drop it.
    if (u && u.isAnonymous) { signOut(auth).catch(() => {}); u = null; }
    user = u;
    show();
    onChange(u);
  });
}
