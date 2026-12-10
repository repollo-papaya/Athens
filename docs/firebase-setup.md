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

The test signs in anonymously so the rules can require a signed-in user. The simulation
workers also use anonymous accounts, so leave it on after names are switched on
(see "Sign-in with names" below).

1. **Build > Authentication > Get started**.
2. **Sign-in method > Anonymous > Enable > Save**.

## 4. Publish the security rules

1. **Firestore Database > Rules**.
2. Replace everything with the contents of [`firestore.rules`](../firestore.rules).
3. Click **Publish**.

The rules are explained at the top of `firestore.rules` and in "Who can do what" below.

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
**Run connection test**. All six steps should pass (step 6 says whether the rules with names are published), ending with
"The database is empty again."

## Optional: auto-delete leftovers

Every test document has an `expireAt` field one hour ahead. If a test is
interrupted before its delete step, a TTL policy removes the document later:

**Firestore Database > Time-to-live > Create policy**, collection group
`connection_tests`, timestamp field `expireAt`.

## Sign-in with names (team code, name and PIN)

> **Switched off for now (Dec 2026).** The app signs everyone in as a guest again and hides the account button
> (`SIGN_IN = false` in [`app/auth.js`](../app/auth.js)), and [`firestore.rules`](../firestore.rules) is back to
> the guest rules. The sign-in rules are kept in [`firestore.signin.rules`](../firestore.signin.rules). To turn
> sign-in back on: set `SIGN_IN = true`, then follow the steps below using `firestore.signin.rules` wherever they
> say `firestore.rules`.

Until this section is done, everyone uses the app as a **guest** (anonymous sign-in, step 3 above), and anyone
who finds the site can read and change the team's designs and flights. After it, every person joins once with
the **team code**, their **name** and a **PIN**, the header shows who is signed in, every design, flight and
saved launch condition shows who saved it, and the database refuses anyone who has not joined.

How it works, in short:

- Each person is a Firebase **Email/Password** account. Someone who joins with just a name gets a made-up
  address built from it (`maya.p@athens-2509f.firebaseapp.com`; nothing is ever sent there) and signs in with
  the name. Someone who also types a real email signs in with that email and can reset a forgotten PIN by email.
- Joining writes `members/{uid}` (name and role). The rules check the team code against `config/team`, a
  document nobody can read from the app, so the code can't be bypassed from a browser.
- Roles: `member` (sees all team data; renames, changes and deletes only what they saved) and `coach`
  (also deletes anyone's designs and flights, gives records to another member, changes roles).
- Workers are unchanged: they keep their own (anonymous) accounts, listed in `isWorker()` in the rules.

The app itself checks which rules are published (it reads `meta/rules`, which the new rules allow and the old
ones refuse), so the code on GitHub Pages is safe before, during and after these steps: with the old rules it
signs everyone in as a guest exactly as before; with the new rules it asks people to sign in.

Do the steps **in this order**. Each one says what the team sees afterwards and how to undo it.

### Step 1. Turn on Email/Password sign-in

1. Firebase console > project **athens-2509f** > **Build > Authentication > Sign-in method**.
2. **Add new provider > Email/Password**. Turn on **Email/Password** (the first switch).
   Leave **Email link (passwordless sign-in)** off. **Save**.
3. Leave **Anonymous** enabled. The simulation workers sign in anonymously, and people who saved things
   as guests need it to bring them along when they join.
4. **Authentication > Settings > User actions**: **Enable create (sign-up)** must be ticked (it is by default).
5. **Authentication > Settings > Password policy**: leave it off (Firebase's own minimum of 6 characters
   applies). If it is on with "require uppercase / special character", PINs made of numbers are refused.
6. **Authentication > Settings > Authorized domains**: nothing to add. Signing in with a name and PIN, and the
   reset email, work from any domain. (`repollo-papaya.github.io` is only needed for Google sign-in.)

*Team sees:* no change. The app still runs on the old rules, so it stays in guest mode.
*Undo:* switch Email/Password off again.

### Step 2. Choose the team code

1. **Build > Firestore Database > Data**. Click **+ Start collection**.
2. Collection ID: `config`. **Next**.
3. Document ID: `team` (type it; don't use Auto-ID).
4. Add one field: name `join_code`, type **string**, value: your code, for example `blue-falcon-27`.
   Pick something that isn't easy to guess (at least 8 characters, two or three words is good). Capital
   letters matter; spaces at the start and end are ignored.
5. **Save**.

Nobody can read this document from the app; only the rules look at it. To change the code later, edit
`join_code` here. People who already joined stay on the team; only new joins need the new code.

`meta/rules` does **not** need to be created. The app only checks whether it is allowed to read it.

*Team sees:* no change.
*Undo:* delete the `config` collection.

### Step 3. Publish the new rules

1. **Firestore Database > Rules**.
2. Replace everything with the whole contents of [`firestore.rules`](../firestore.rules) (from
   `rules_version = '2';` to the last `}`). **Publish**.

*Team sees:* on the next page load the app asks everyone to sign in. Signed-out visitors still read the home
page and can keep building a rocket, but can't see or save team data. Guests' existing designs, flights and
conditions are kept and become visible to everyone who joins.
*Undo:* **Rules** tab > the version history list on the left > pick the previous version > **Publish**
(or paste `firestore.rules` from git commit `36f0b54`). The app notices on the next load and goes back to guest
mode; nothing is lost, including accounts made in the meantime.

### Step 4. Join, and make yourself coach

1. Open <https://repollo-papaya.github.io/Athens/app/>, choose **Join the team**, type the team code, your name
   and a PIN. Joining with an email lets you reset your own PIN; do that for the coach account.
2. Back in the console: **Firestore Database > Data > members**. Find the document whose `name` is yours
   (its ID is your user ID). Change the field `role` from `member` to `coach`. **Update**.
3. Reload the app. Your header menu now says **Coach** and shows **Team and records**.

*Team sees:* nothing yet. *Undo:* set `role` back to `member`.

### Step 5. Everyone joins, on the device they used before

Ask each student to open the app **on the computer or phone they usually used** and choose **Join the team**.
If that device saved designs, flights or conditions as a guest, the join form shows
"Make the 3 designs and 2 flights saved on this device before sign-in mine", ticked. Keeping it ticked turns
the guest account into their named account, so those records are theirs right away. On a shared computer,
untick it; the coach hands those records out in step 6.

*Team sees:* names in the header and on every saved design, flight and condition.

### Step 6. Hand out what's left (coach)

In the app: header > your name > **Team and records**. Under **Saved before sign-in**, each "Device" group is
everything one guest session saved. Pick who made it in **Give them to…** and tap **Move**. The same screen
lets a coach make someone a coach, take someone off the team (they can no longer read or save team data;
**Add back to the team** undoes it) and move all of one person's records to someone else.

Records nobody claims stay visible to the whole team, labelled "before sign-in"; teammates can open them
and save a copy. Old simulation requests from guest sessions are not moved (they are only a history).

*Undo:* move the records back.

### Adding a simulation worker

1. On the worker computer: `python sim/worker.py --register`. It prints `Registered worker <ID>`.
2. In `firestore.rules`, add the ID to the list in `isWorker()`, with a comment saying which computer it is.
3. **Firestore Database > Rules**: paste the whole file again and **Publish**. Commit the change too.
4. Start the worker: `python sim/worker.py`.

Remove a worker by deleting its line and publishing again. Workers never need the team code.

### When someone forgets their PIN

- **Joined with an email:** on the sign-in window, **Forgot your PIN?**, type the email, follow the link.
- **Joined with just a name:** a coach resets it.
  1. Console: **Authentication > Users**, search for the made-up address (`maya.p@athens-2509f.firebaseapp.com`
     for "Maya P."), **⋮ > Delete account**.
  2. The student chooses **Join the team** again with the same name and a new PIN.
  3. In the app, **Team and records**: the old "Maya P." now has the records and the new one has none. On the
     old one, **Give them to… Maya P.** (the new one) > **Move**, then **Take off the team**.

  Without the console: have them join as "Maya Pa." instead, then do step 3 the same way.

### Who can do what (summary of the rules)

| | Signed out / guest | Member | Coach | Worker |
|---|---|---|---|---|
| Home page | read | read | read | — |
| Designs, flights, conditions | only their own, from before names | read all; create; change and delete their own | also delete any design or flight, give any record to a member | — |
| Simulation requests | read their own | create; read their own | same as member | read all, claim, answer |
| members | their own | read all; rename themselves | change anyone else's name or role | — |
| config/team | never | never | never (console only) | never |

## Next

The real collections from the design document (`jobs`, `rockets`, `flights`, `results`, `calibration`).
