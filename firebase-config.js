// Firebase web app settings for the ARC Rocket Design Optimizer.
//
// Paste the values from Firebase console > Project settings > General >
// Your apps > (web app) > SDK setup and configuration > Config.
//
// These values are public by design: they identify the project, they do not
// grant access. Access is controlled by the Firestore security rules in
// firestore.rules.
export const firebaseConfig = {
  apiKey: "AIzaSyAj_T53uFOPKnbnK2nC3F9QgRRaB6v_aNs",
  authDomain: "athens-2509f.firebaseapp.com",
  projectId: "athens-2509f",
  storageBucket: "athens-2509f.firebasestorage.app",
  messagingSenderId: "24927244001",
  appId: "1:24927244001:web:834f88227d11473f4031a0"
};

// Firebase App Check (reCAPTCHA Enterprise): proves to Firebase that a request comes from this website and
// not from a script. Off until you have made a site key; see "App Check" in docs/firebase-setup.md.
// The site key is public by design, like the values above.
export const appCheckConfig = {
  enabled: false,
  recaptchaEnterpriseSiteKey: ""
};
