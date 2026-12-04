# Rival

A quiz clubhouse for CS203, with practice, live multiplayer matches, achievements, leaderboards, dark mode, and a hidden CS103 linear algebra mode. This source repository uses fabricated demonstration questions. The real course question banks and marking rubrics are private.

This is the source archive. No live deployment is configured by this repository.

[Reusable build guide and next-version UX notes](docs/building-a-gamified-quiz-site.md)

## Features

- True/false practice with accuracy, attempts, unique-question coverage and mastery tracking.
- Live true/false duels and group games with host-controlled questions and Double Down.
- CS203 written-answer arena: 74 questions, five minutes per question, private drafts, locked submissions, rubric feedback and an early-submit bonus of up to 10% of earned points.
- OpenAI grading first, with optional DeepSeek fallback. Grading runs on the server.
- Written rooms default to Exam focus when private prediction weights are loaded; hosts can choose equal chances instead. Questions do not repeat until the selected pool is exhausted.
- Shared username/password accounts, with separate course progress and written-match records.
- Achievements, cosmetic unlocks, and a hidden completion hall.

## Run locally

Use Node.js 24 or newer and npm.

```sh
npm ci
npm run build
```

On a fresh local database, apply the migrations once, in this order:

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_lucky_blue_shield.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_smooth_captain_america.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0002_numerous_squadron_sinister.sql
```

Copy `.env.example` to `.env.local` and supply your own API key to enable written-answer grading. Then run:

```sh
npm run dev
```

Open the printed localhost URL. The local database is separate from production. A fresh clone automatically prepares the fabricated sample questions under `data/demo/`; real examination material is not included.

## Private question banks

The complete banks, answer keys, marking rubrics, authored mathematics and importers are kept in the owner's separate private `rival-question-banks` repository. They are not a public submodule and no GitHub token is embedded in the app.

An authorized maintainer with a local private-bank checkout can prepare the full data with:

```sh
node scripts/prepare-question-banks.mjs ../rival-question-banks
```

To return to the fabricated examples, run:

```sh
node scripts/prepare-question-banks.mjs
```

The prepared `data/*.json` files are ignored by Git. Only `data/demo/*.json` is tracked. Keep private data out of that demo directory. The full banks are preserved separately and privately.

## Checks

```sh
node scripts/prepare-question-banks.mjs
npx tsc --noEmit --incremental false
node tests/integration.mjs
node tests/math-rendering.mjs
node tests/written-arena.mjs
node tests/question-selection.mjs
node tests/grading-evidence.mjs
```

These checks use fabricated demonstration questions. The written-arena tests mock the grading providers and make no paid API calls. The original full-bank regression checks are retained with the private banks.

## Hosting and secrets

The original implementation used ChatGPT Sites on a Cloudflare Worker, with Cloudflare D1 storage. See [hosting details](docs/hosting.md) for the retained framework and deployment guidance. Creating or pushing this GitHub repository does not redeploy the live site.

This repository contains the application source, fabricated samples and database schema. Full question banks, answer keys, course rubrics, API keys, `.env.local`, local databases, player records, sessions, generated builds and deployment archives are excluded. Production secrets remain in the hosting environment; `.env.example` contains only empty values and non-secret defaults. Never put provider keys in browser code or variables prefixed with `VITE_` or `NEXT_PUBLIC_`.
