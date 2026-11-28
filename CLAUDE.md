# Project guide for Claude Code

VIP (Virtual Interview Patient), HackaTUM 2026 Avelios challenge. A four-person team works in this
repository in parallel. Read `docs/ARCHITECTURE.md` before changing behaviour.

## Commands

- `npm run dev` — API (3001) and web (5173)
- `npm test` — Vitest; must stay green and must not need network or an API key
- `npm run typecheck`, `npm run build`, `npm run e2e`, `npm run validate:case`

## Rules that must not be broken

1. **The server authorizes medical facts.** Never send a locked fact, a not-yet-reached fact, the
   diagnosis or clinical wording (`statement`) to a response generator or to the student interface.
2. **A fact is disclosed only when it was heard.** Do not mark facts as communicated at generation
   time; go through `PatientSession.reportPlayback`.
3. **Unknown is not negative.** Only `polarity: "negative"` facts may be answered with "no".
4. **Student views carry no instructor data.** No fact ids, no trust numbers, no `instructorOnly`,
   no clinical case title. The summary (which has the emotion timeline) exists only after the end.
5. **One audio owner.** Only the active `AvatarProvider` makes patient audio audible.
6. **No secrets in the repository or the browser.** Keys are read by `apps/api` from `.env`.
7. **Synthetic data only.** Sponsor documents stay outside the repository.
8. **Say what was verified.** Mock mode and live mode are labelled as such; never claim a feature
   works because the code exists.

## Conventions

- TypeScript strict, ES modules, imports without file extensions.
- Contracts live in `packages/shared`. Change the schema first, in its own PR, then the users.
- `packages/patient-engine` stays pure: no I/O, no network, no clock except the injected `now`.
- Each directory has an owner (see `docs/TEAM-HANDOFF.md`). Do not edit another owner's files
  without asking.
- Work on feature branches. Do not push to `main`, open pull requests, merge or deploy unless the
  user explicitly asks.
- New behaviour in the engine needs a test in `packages/patient-engine/src/engine.test.ts`.
