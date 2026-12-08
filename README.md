# SkillSwap — Peer-to-Peer Student Learning Community

SkillSwap is a full-stack web application where students across academic years (Year 1–4+, Postgrad) and departments (CSE, ECE, Mechanical, Design, Commerce, etc.) earn credits by teaching peers or sharing study resources, and spend credits to learn new skills.

## Features

- **Authentication & Student Profiles**: Sign up/log in with academic year, department/branch, bio, skills offered, and skills wanted, plus 1-click demo student logins.
- **Year & Branch Communities**: Dedicated channels grouped by year and branch plus cross-branch skill hubs. Supports discussions, help requests with optional credit bounties, replies, and accepted solution rewards.
- **Peer-to-Peer Credit Economy**: Atomic SQLite credit ledger (`EARN`, `SPEND`, `HOLD`, `RELEASE`, `REFUND`). Booking a peer session places credits into escrow and releases them to the mentor on completion (or refunds on cancellation).
- **Student Library**: Searchable repository of notes, cheat sheets, project templates, past papers, and curated links. Contributing resources awards `+10` credits, upvotes award `+2` credits to authors, and premium guides transfer royalties on unlock.
- **Workflow Bot & External API Integration**: Built-in automation panel that matches learners with peer mentors, auto-tags/summarizes library submissions, surfaces upcoming session reminders, and flags low-credit balances & unanswered requests. Uses `SKILLSWAP_API_KEY` from `.env` with a deterministic local rule-engine fallback.

## Project Structure

```text
skillswap/
├── .env.example              # Environment variable template (copy to .env)
├── package.json              # Node scripts (start, seed, test)
├── public/                   # Frontend SPA (HTML, CSS, Vanilla JS)
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── server/
│   ├── index.js              # HTTP server + static file serving
│   ├── config/env.js         # Zero-dependency .env loader
│   ├── db/
│   │   ├── schema.sql        # Relational SQLite schema
│   │   ├── database.js       # Connection & transaction helpers
│   │   └── seed.js           # Realistic multi-branch seed data
│   ├── services/
│   │   ├── auth.js           # Scrypt password hashing + HMAC-SHA256 tokens
│   │   ├── credits.js        # Atomic credit & escrow ledger operations
│   │   └── workflowBot.js    # External API client + workflow automation rules
│   └── routes/api.js         # REST API endpoints
└── tests/api.test.js         # End-to-end API & economy integration tests
```

## Setup & Running Locally

**Requirements**: Node.js `>= 22.5.0` (uses built-in `node:sqlite`, `node:test`, and `node:http` with zero external npm dependencies).

1. **Configure environment variables**:
   Copy `.env.example` to `.env` (already pre-populated for local dev) and set `SKILLSWAP_API_KEY`, `EXTERNAL_API_URL`, and `SKILLSWAP_SESSION_SECRET`.

2. **Start the server** (automatically creates & seeds `data/skillswap.db` on first run):
   ```bash
   npm start
   ```
   Open [http://localhost:3000](http://localhost:3000).

3. **Reset seed data anytime**:
   ```bash
   npm run seed
   ```

4. **Run automated integration tests**:
   ```bash
   npm test
   ```

## Demo Accounts

All seeded accounts share the password `password123`:
- `aarav.cse@campus.edu` — CSE, Year 3 (45 cr, 15 cr in escrow)
- `maya.design@campus.edu` — Design, Year 4+ (65 cr)
- `rohan.ece@campus.edu` — ECE, Year 3 (12 cr — triggers Low-Credit Guard alert)
- `ishaan.mech@campus.edu` — Mechanical, Year 2 (35 cr)
- `zoya.comm@campus.edu` — Commerce, Year 4+ (55 cr)
- `diya.y1@campus.edu` — CSE, Year 1 (25 cr)
