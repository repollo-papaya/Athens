# Firebase setup (connection test)

This connects the GitHub Pages site to a Cloud Firestore database and proves it
can read and write. The test leaves no data behind.

Everything here fits in Firebase's free **Spark** plan. No billing account is needed.

## 1. Create the project

1. Go to <https://console.firebase.google.com> and sign in with the Google account
   that should own the project.
2. **Create a project.** Any name works, for example `arc-rocket-optimizer`.
   Google Analytics is not needed; you can turn it off.

## 2. Create the Firestore database

1. In the left menu: **Build > Firestore Database > Create database**.
2. Location: pick one near the team (for example `nam5 (United States)`).
   This cannot be changed later.
3. Start in **production mode**. The rules in step 4 open only what the test needs.

## 3. Turn on anonymous sign-in

The test signs in anonymously so the rules can require a signed-in user. Google
sign-in replaces this later.

1. **Build > Authentication > Get started**.
2. **Sign-in method > Anonymous > Enable > Save**.

## 4. Publish the security rules

1. **Firestore Database > Rules**.
2. Replace everything with the contents of [`firestore.rules`](../firestore.rules).
3. Click **Publish**.

These rules allow signed-in users to create, read and delete only their own
documents in `connection_tests`. Every other collection is closed.

## 5. Register the web app and copy its config

1. **Project settings** (gear icon) **> General > Your apps > Web (`</>`)**.
2. Nickname: `athens-web`. Leave **Firebase Hosting** unchecked; the site is on
   GitHub Pages.
3. Copy the values from the `firebaseConfig` object into
   [`firebase-config.js`](../firebase-config.js) and push to `main`.

These values are public by design. They identify the project; the rules are what
protect the data.

## 6. Run the test

Open <https://repollo-papaya.github.io/Athens/firebase-test.html> and click
**Run connection test**. All five steps should pass, ending with
"The database is empty again."

## Optional: auto-delete leftovers

Every test document has an `expireAt` field one hour ahead. If a test is
interrupted before its delete step, a TTL policy removes the document later:

**Firestore Database > Time-to-live > Create policy**, collection group
`connection_tests`, timestamp field `expireAt`.

## App Check (optional second lock)

The rules decide **who** may use the database. App Check adds **from where**: the website proves with
reCAPTCHA Enterprise that a request comes from the real site and not from a script using the public API key.
It is built into the app and switched off.

Turn it on:

1. Google Cloud console, same project: enable the **reCAPTCHA Enterprise API** and create a **website** key
   (score-based, no checkbox) for the domain `repollo-papaya.github.io`.
2. Firebase console: **App Check > Apps > your web app > reCAPTCHA Enterprise**, paste the site key, save.
3. In [`firebase-config.js`](../firebase-config.js) set `enabled: true` and paste the same key into
   `recaptchaEnterpriseSiteKey`. Publish the site.
4. Use the app for a few days, then look at **App Check > APIs > Cloud Firestore**. The team's browser traffic
   should show as verified.

On your own computer (`localhost`), the browser console prints a debug token the first time. Register it under
**App Check > Apps > Manage debug tokens**, and keep it private.

### Enforcement

**Enforce** (App Check > APIs > Cloud Firestore) makes Firestore refuse every request without App Check.

> **Do not press Enforce for Cloud Firestore yet: it stops the simulation worker.** `sim/worker.py` talks to
> Firestore as an ordinary account and sends no App Check token, so every check, claim and result would be
> refused. The worker first needs either a Google service account (those requests skip App Check, and the
> rules) or an App Check token of its own. Until then keep step 4's monitoring and rely on the team list.

When the worker is ready: press Enforce, wait up to 15 minutes, then test a simulation from the app. **Unenforce**
in the same place undoes it.

## Next

When the connection test passes, the next steps are Google sign-in with an
allowlist and the real collections from the design document
(`jobs`, `rockets`, `flights`, `results`, `calibration`).
