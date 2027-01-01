# Gimnasio

[![Tests](https://github.com/franMenem/app-gim/actions/workflows/tests.yml/badge.svg?event=pull_request)](https://github.com/franMenem/app-gim/actions/workflows/tests.yml)

A web app for following a gym routine set by set. You load the routine from a CSV file, log weight and reps, and it keeps the history of every exercise. It needs an account, and once you are signed in it works offline.

The interface is in Spanish. Screen and button names appear here as the app shows them, with a translation the first time.

**Built for phones only.** It installs as a PWA (on an iPhone: Safari, Share, Add to Home Screen). It opens on a computer, but it is not designed for one.

| Home | Workout in progress | Rest |
|---|---|---|
| <img src="docs/screenshots/home.png" width="240" alt="Home screen with the suggested day"> | <img src="docs/screenshots/day.png" width="240" alt="Session in progress with a couple of exercises"> | <img src="docs/screenshots/rest.png" width="240" alt="Rest timer"> |
| **How to do it** | **History** | **Full routine** |
| <img src="docs/screenshots/how-to.png" width="240" alt="Animated figure and safety cues for an exercise"> | <img src="docs/screenshots/history.png" width="240" alt="History and chart of an exercise"> | <img src="docs/screenshots/routine.png" width="240" alt="Every day of the routine"> |

| Sign in | My routines | Add a routine | Account |
|---|---|---|---|
| <img src="docs/screenshots/sign-in.png" width="180" alt="Username and password to sign in"> | <img src="docs/screenshots/my-routines.png" width="180" alt="The routine in use and the saved ones"> | <img src="docs/screenshots/add-routine.png" width="180" alt="Choosing a routine file"> | <img src="docs/screenshots/account.png" width="180" alt="Sync, password, backup and sign out"> |

The screenshots use the demo routine and made-up data.

## What it does

- Imports routines from CSV and reports errors row by row. You can keep several, with one of them in use.
- Suggests which day is next and shows which week of the routine you are on. You pick the week in **Rutina** (routine) and it does not advance on its own: each workout is recorded with the week that was showing, and when you have completed every day it asks whether to move on to the next week or stay on the same one.
- Logs each set with last time's weight and reps already filled in.
- Handles pairs and supersets, and lets you group exercises for one session only.
- Swaps an exercise for one of its alternatives.
- Has a rest timer and keeps the screen on during the session.
- Shows an animated figure and safety cues for the exercises in its catalog.
- When you close a session, it asks how each injury listed in your profile felt (optional) and lets you write a note.
- **Perfil** (profile), inside **Cuenta** (account), holds your injuries and your body weight. For an exercise marked **Con peso corporal** (uses bodyweight), such as pull-ups or dips, percentages are calculated on your body weight plus the added weight, and the app shows only the weight you need to add.
- Shows the history of each exercise, with a chart.
- Stores your 1RM for each exercise and suggests raising it. If the load is a percentage, it works out the kilos. **Progreso** (progress) shows, for each exercise, what you did last time, how much it changed and the 1RM.
- In **Avisos** (reminders) you set up supplement reminders, with days and up to 6 times per reminder. They reach the phone with the app closed (on an iPhone, from iOS 16.4 and with the app installed), and what you take is kept in a history, which reads 2/3 if a dose was missed. If you turn on stock counting, with the dose and how much you have, it subtracts each dose, shows how many days are left and warns you when you are running low.
- Logs **runs**, continuous or in intervals, with distance, time and pace. You enter them by hand: it does not use GPS or read data from a watch. Runs started from a day also mark that exercise's sets as done, and **Carrera** (running, reached from **Progreso**) shows the week's kilometers and how your pace is going.
- In **Comida** (food) you log what you eat, see the day's calories and protein against a goal you set yourself, and see how you have been doing over 2 weeks or 3 months.
- When you change an exercise's name, it asks whether it is the same exercise. If it is, the name changes in every routine, and the history, the 1RM and the drawing carry over to the new name without touching any logged set. **Separar** (split), on the exercise's screen, undoes it.
- Lets you edit the routine, export it to CSV, and back up or restore all your data, including 1RMs, reminders, food, the diet and runs. Restoring a backup made before one of those features existed leaves that part as it is.

## Food

You can search a table of 300 foods that ships with the app, add your own from the label, or scan the barcode of a packaged product. What you search for never leaves the phone. Days already logged do not change if a food is corrected later.

- **Barcode:** use the camera, a photo of the barcode, or type the number. The data comes from [Open Food Facts](https://world.openfoodfacts.org/). It is entered by the public ([ODbL](https://opendatacommons.org/licenses/odbl/1-0/) license), so it is worth checking against the label. If the product is missing or has no calories, you enter it once from the label and it is saved with its barcode.
- **What a scan sends out:** this is the exception to the above. Open Food Facts receives the barcode number, your internet address, the app's domain and the browser type, and never your account or what you eat.
- Everything works offline except looking up a new product and reading a label from a photo. Products you have already eaten or added can be logged either way.
- The barcode is read on the phone with [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT), which uses [zxing-cpp](https://github.com/zxing-cpp/zxing-cpp) (Apache-2.0). The image is not sent anywhere.
- **Label photo:** when you add your own food you can take a photo of the nutrition table. The AI fills in the numbers, you compare them with the package, and nothing is saved until you tap **Guardar** (save). Each reading costs money, so it is for the owner account only, with a monthly cap of 100 photos and USD 5.
- **What the photo sends out:** unlike the barcode image, the label photo does leave the phone. It is shrunk, its location and other metadata are removed, and the server sends it to Anthropic to be read. It is not stored on the phone or in the database. Anthropic does not train on it and deletes it within 30 days, save for legal or safety exceptions.

- The values come from two [USDA FoodData Central](https://fdc.nal.usda.gov/) databases (public domain): **SR Legacy** (April 2018) and **FNDDS** (October 2024). The food names are the project's own. Where USDA does not have a food, a similar one or a home recipe is used, and the app says so.
- They are averages and vary with the recipe and the size. They are no substitute for a professional.
- The app does not calculate or recommend a calorie goal. It works with the one you set, or with none.
- **Tu dieta** (your diet): you can enter your own diet (options for each meal and free-text guidelines) and log from it with one tap. The app does not put diets together or give advice. Anything logged without an amount has no calories, so that day's total reads "al menos" (at least) and does not say how much is missing.

The table is built from `data/foods.csv`, a hand-picked list. To regenerate it, download the SR Legacy CSV ZIP (April 2018) and the FNDDS JSON ZIP (October 2024, the one containing `surveyDownload.json`) from the [USDA download page](https://fdc.nal.usda.gov/download-datasets). Do not unzip them or add them to the repo:

```bash
python3 -I scripts/build_foods.py <SR Legacy zip> <FNDDS zip>
```

The script checks that those are the right files and, if something does not add up, lists the errors and writes nothing. Otherwise it writes `src/data/foods.json` and `data/foods-review.md`. Before deploying, go through that list and check that each name matches the USDA description next to it, that the stated origin (direct match, similar food or recipe) is true, and that the kcal and the unit weight are reasonable.

## Water

On **Hoy** (today) one tap adds a glass or a bottle, and you can undo the last one. `/agua` shows today's intake and the last 14 days, and **Ajustes** (settings) has the daily goal and the size of the glass and the bottle. It works offline and syncs with your account.

- The app does not calculate or recommend how much water to drink. It works with the goal you set, or with none.
- It stores what you log: how many milliliters, on which day and at what time.

## How it is built

React, TypeScript, Vite, Tailwind, Dexie (IndexedDB), Papa Parse and vite-plugin-pwa. Tests use Vitest and Playwright.

Data lives on the phone first, in IndexedDB: gyms tend to have poor reception, and logging a set cannot depend on a server. The code is split into three layers: rules (`src/domain`), data access (`src/data`) and screens (`src/app`, `src/components`).

Accounts and sync go through a Python server built with FastAPI and a Postgres database on Neon. The app and the server are deployed together on Vercel.

## Accounts

You need an account to use the app: signed out, all you see is the **Entrar** (sign in) screen. Your history is stored on the server, so it is the same on all your devices. **Cuenta** opens from the circle with your initial, on **Mis rutinas** (my routines), and holds sync, password, backup and **Salir** (sign out).

- You sign in with a username and a password. No email is asked for.
- There is no open sign-up: each person creates an account from a single-use invitation link. The owner account sends invitations, hands out password reset links and can suspend someone.
- Each account has its own local database. Two people can share a phone and each sees only their own data.
- Earlier versions could be used without an account. If a phone still has data from then, it is not deleted: **Entrar** says so and lets you download a backup, and after you sign in the app asks whether the data is yours before adding it to your account. A workout that was left open gets finished or discarded right there.
- On an iPhone it is best to install the app before signing in, because the installed app and Safari keep their data separately.
- Signing in needs a connection, also after signing out. Once you are in, you can train offline and whatever is pending is uploaded later.

### What is stored and who can see it

| Where | What |
|---|---|
| Server | The username, the password hash (`scrypt`, never the password), whether it is the owner account or suspended, and each account's data: routines, sessions, sets, 1RMs, runs, reminders and the log of what was taken (with the times, doses and supplement purchases), and everything from **Comida** (logged entries, your own foods, calorie goals, the diet and its guidelines). Also the health data in the profile: injuries and how they felt, body weight and the exercises marked as using bodyweight. For the owner account, also its lab reports: date, lab, note and each result with its unit, reference range and the lab's flag. Photos and files are not stored, the server does not accept lab reports from other accounts, and deleting one empties its contents (its identifier and the upload and deletion dates remain). If a phone has reminders turned on, also its notification address and time zone. For each label reading, the feature, month, model, cost, state, date and account; never the photo or what was read. When an account is deleted, those rows remain without saying whose they were |
| Server, temporarily | The hash of each single-use link, and failed sign-in attempts (username and a hash of the network address; anything older than a day is deleted) |
| Device | The data of every account that has signed in there, plus whatever is left from when the app was used without an account. No password is stored. For lab reports, also an unfinished entry. Lab reports are not encrypted in the backup you download |

- In the app, each account sees only its own data. The owner account sees usernames on screen, not workouts, reminders or food. But because it can generate a password link, it could use one to get into someone else's account. That person would find out, because their password would stop working.
- Whoever administers the database can read everything in it, including workouts, reminders, what you eat, your injuries, your weight and the lab reports.
- **Signing out does not erase the copy on the device.** The app will not show it without the password, but someone with the know-how and the unlocked phone could read it.
- There is no recovery by email: if you forget your password, ask whoever invited you for a link.

## Running it locally

You need Node (tested with Node 24).

```bash
npm ci
npm run dev        # development, at http://localhost:5173
npm run build      # production build
npm run preview    # serves the build
```

That runs only the app, which stops at **Entrar**: getting past it takes the server and an account. The easiest way is `npm run local-cloud`, which starts everything with test accounts (see [Trying accounts on your machine](#trying-accounts-on-your-machine)).

To try the demo routine, import `data/rutina-demo.csv` from **Mis rutinas** → **Agregar rutina** (add a routine).

## Tests

```bash
npm test                          # unit and screen tests
npx playwright install webkit     # once
npm run build && npm run e2e      # full run in a headless browser
```

For faster runs while working:

```bash
npm test -- src/data/sync         # only the files whose path matches
npm run e2e -- food               # a single e2e test (after `npm run build`)
npm run e2e -- --workers=2        # on a busy machine: slower, with less memory
```

The randomized account runs are split across `src/data/accounts/random1.test.ts` to `random4.test.ts`. To explore other seeds: `FUZZ_RUNS=2000 FUZZ_SEED=1000 npm test -- src/data/accounts/random`.

The server also needs [uv](https://docs.astral.sh/uv/), Python 3.14 and PostgreSQL 15:

```bash
uv sync
npm run test:api       # server tests, in 4 processes
npm run local-cloud    # app and server locally, with their own database
```

To run or debug a single server test, without splitting the work: `npm run test:api -- -n0 -k part_of_the_name`.

`npm run e2e` needs all of that too, because the specs in `e2e/` start the real server.

### On GitHub

Each pull request against `main` runs only two jobs: **App** and **Server** (with Postgres 18, like the deployed database). `main` is deployed to Vercel automatically, so a ruleset blocks any merge unless the branch is up to date and three jobs pass: `App`, `Server` and `Browser` (a skipped `Browser` counts as passed). The browser tests do not run on pull requests. You start them by hand from Actions (**Tests** → **Run workflow**) or run them on your computer with `npm run e2e`. If a browser test fails, the `e2e-results` folder of that run has the recording, which opens with `npx playwright show-trace`.

```bash
git fetch origin && git rebase origin/main    # bring the branch up to date
git push origin <tested commit>:main          # merge: deploys the app
```

The GitHub buttons that create commits ("Merge", "Update branch") sign them with the account's email address. Before using them, turn on "Keep my email addresses private" under Settings → Emails.

In an emergency, the protection can be switched off under Settings → Rules → Rulesets by setting the ruleset to "Disabled". It has to be turned back on afterwards.

If the server dependencies change, regenerate `api/requirements.txt`, which is what Vercel installs, with the command the test prints when it fails.

## Trying accounts on your machine

```bash
npm run local-cloud               # at http://localhost:4300
npm run local-cloud -- --lan      # also from a phone on the same Wi-Fi network
```

The script (`scripts/local_cloud.py`) builds the app, starts its own Postgres in the `.local-cloud/` folder, creates two test accounts (`duenia`, the owner, and `ana`) and prints the address and the sign-in details once it is up. It does not use `.env.local`, Neon or any Postgres you already have running. Stop it with Ctrl+C. To start over, delete `.local-cloud/`.

To see the whole flow: sign in as `duenia`, open **Cuenta** and then **Personas** (people), invite someone and open the link in a private window.

## Secrets and account commands

A real database needs `DATABASE_URL`, `DATABASE_URL_UNPOOLED` and `COOKIE_SECRET`. For reminders to reach the phone, it also needs `VAPID_PRIVATE_KEY`. Reading labels from a photo needs `ANTHROPIC_API_KEY`, which is optional: without it the app works the same and the reading shows as unavailable (see `.env.example`). You set them yourself, by hand: in Vercel for the deployed app, and on your machine in `.env.local`, which git ignores. They never go into the code or get pasted into a chat.

Whatever cannot be done from the app is done with a command, which shows the target database and asks for confirmation:

```bash
uv run --env-file .env.local python -m server.migrate                                     # creates the tables: run it first
uv run --env-file .env.local python -m server.accounts first-account --app <app URL>      # link to create the owner account
uv run --env-file .env.local python -m server.accounts reset-link <username> --app <URL>  # password link
uv run --env-file .env.local python -m server.accounts delete <username>                  # deletes the account and its server data
```

### If you ever have to change the database by hand

- **If you restore the database** (from a copy or an earlier point), you must change its identifier before opening it to devices again, from the Neon SQL editor: `update server_identity set id = gen_random_uuid()::text;`. That makes every phone upload its data again. The app cannot always detect the restore on its own, and if one phone syncs before the change, another may never upload what the database lost. Accounts created after the restore point are gone and have to be created again.
- **If you rebuild it from scratch** (without the accounts), you have to create the accounts again and then, on each phone, sign in and answer yes to "Tu cuenta se creó de nuevo. ¿Sumarle lo que hay en este teléfono?" (your account was created again; add what is on this phone to it?).

## CSV format

One row per exercise, with a header row. Full example: [`data/rutina-demo.csv`](data/rutina-demo.csv).

| Column | Required | Contents |
|---|---|---|
| `dia` | yes | Groups the exercises of a day |
| `titulo_dia` | no | Day title |
| `aviso_dia` | no | Day notice |
| `bloque` | yes | Section within the day |
| `ejercicio` | yes | Name |
| `series` | yes | Whole number, 1 or more |
| `reps` | yes | Reps or time: `5`, `8-10`, `30 seg` |
| `tempo` | no | Tempo |
| `carga` | no | Target load: free text, or a percentage of your 1RM (one-rep max) so the app works out the kilos: `75%`, `70/75/80%` (one per set) or `Sem 1-2: 70% · Sem 3-4: 75%` |
| `descanso_seg` | no | Seconds; empty means no timer |
| `grupo` | no | Consecutive rows with the same value form a pair or superset |
| `notas` | no | Technique notes |
| `alternativas` | no | Separated by `\|`, each with an optional note after `::` |

## Disclaimer

This is not medical or nutritional advice, and it does not replace a professional. The demo routine is only an example of the format.
