# Firebase setup

How the website, the database and the simulation worker fit together, and what to click in the consoles.

The website is on GitHub Pages. It keeps shared data in Cloud Firestore. People sign in with Google, and a list of
team email addresses in [`firestore.rules`](../firestore.rules) decides who may use the database. Signed out, the
builder still works on that computer; only the shared parts need a sign-in.

Everything here fits in Firebase's free **Spark** plan. No billing account is needed.

## What is in the database

| Collection | What it holds | Who can do what |
|---|---|---|
| `launch_conditions` | Conditions saved on the Conditions page | Any signed-in account creates and reads **its own**; never edited or deleted |
| `sim_jobs` | Simulation requests and their results | Team members create, and read their own; a worker reads all, claims them and writes results |
| `auto_runs` | Automatic design runs and their results | Same as `sim_jobs` |
| `design_chats` | Design chat requests (the chat is not in the app now) | Same as `sim_jobs`; the worker ignores them unless `ATHENS_ENABLE_CHAT=1` |
| `designs` | The team's saved rockets | The team reads all and can rename any; only the person who saved one can change or delete it |
| `flights` | The team launch log | The team reads all; only the person who logged one can delete it; never edited |
| `connection_tests` | Temporary documents from `firebase-test.html` | Any signed-in account creates, reads and deletes **its own** |

"Team member" means `isTeam()` in the rules: signed in with Google, on the list, with an address Google has verified.
"Worker" means `isWorker()`: an account ID on the worker list. Everything else is closed.

## 1. Create the project

1. Go to <https://console.firebase.google.com> and sign in with the Google account
   that should own the project.
2. **Create a project.** Any name works, for example `arc-rocket-optimizer`.
   Google Analytics is not needed; you can turn it off.

## 2. Create the Firestore database

1. In the left menu: **Build > Firestore Database > Create database**.
2. Location: pick one near the team (for example `nam5 (United States)`).
   This cannot be changed later.
3. Start in **production mode**. The rules in step 4 open only what the app needs.

## 3. Turn on Google sign-in

1. **Build > Authentication > Get started**.
2. **Sign-in method > Google > Enable**, choose a support email, **Save**.
3. **Settings > Authorized domains**: add `repollo-papaya.github.io`. (`localhost` is needed only to try the site on
   your own computer.)
4. **Anonymous** sign-in is not used by the website any more. `python sim/worker.py --register` still needs it for the
   moment it creates a worker's account: turn Anonymous on, register the worker, turn Anonymous off.

## 4. Publish the rules with the team's addresses

1. **Firestore Database > Rules**. Replace everything with the contents of [`firestore.rules`](../firestore.rules).
2. In `isTeam()`, replace the `@example.com` placeholders with the team's Google addresses, in lower case. School
   accounts work if the school lets students sign in to outside sites.
3. In `isWorker()`, put your worker's ID in quotes (from `python sim/worker.py --register`, see
   [`sim/README.md`](../sim/README.md)).
4. Click **Publish**.

Do steps 2 and 3 in the console, not in the repository: the repository is public. The next time `firestore.rules`
changes, copy your two lists over before publishing the new version, or everyone is locked out.

Somebody leaves the team: delete their line and publish. They lose access at once.

## 5. Register the web app and copy its config

1. **Project settings** (gear icon) **> General > Your apps > Web (`</>`)**.
2. Nickname: `athens-web`. Leave **Firebase Hosting** unchecked; the site is on
   GitHub Pages.
3. Copy the values from the `firebaseConfig` object into
   [`firebase-config.js`](../firebase-config.js) and push to `main`.

These values are public by design. They identify the project; the rules are what
protect the data.

## 6. Restrict the API key

The key in `firebase-config.js` is public, so limit what it can be used for. Google Cloud console, same project:
**APIs & Services > Credentials**.

1. **First make a key for the worker:** Create credentials > API key, name it `athens-worker`. Application
   restrictions: None (or the IP address of the worker's computer). API restrictions: **Identity Toolkit API** and
   **Token Service API**. On the worker's computer set `ATHENS_WORKER_API_KEY` to it. Never put it in the repository.
2. **Then restrict the web key** ("Browser key"). Application restrictions: Websites, with
   `https://repollo-papaya.github.io/*` and `https://athens-2509f.firebaseapp.com/*` (the sign-in window runs there).
   API restrictions: **Identity Toolkit API**, **Token Service API**, **Cloud Firestore API**, and
   **Firebase App Check API** if you use App Check.

In the other order the worker stops: it is not a website, so a key limited to websites refuses it.

## 7. Run the test

Open <https://repollo-papaya.github.io/Athens/firebase-test.html> and click
**Run connection test**. All five steps should pass, ending with
"The test document is gone again." This checks sign-in and the database. To check the team list, open the
Design page, sign in and open **My designs**.

## Reads and the free plan

The free plan allows 50,000 document reads a day. A query that finds nothing still costs one. An idle worker costs one
read per collection per check: at the default 20 s and two collections, 8,640 a day. The worker prints its own number
when it starts. Opening **My designs** costs up to 60 reads, and syncing the launch log up to 500.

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
