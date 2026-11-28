# Sentia design system

**Sentia — Where medicine meets human connection.** *Practise medicine. Understand people.*

An educational prototype for clinical history-taking. Sentia is an independent hackathon project:
it is not an Avelios product and does not use the Avelios logo. Its palette is a blue family in the
same professional register.

Source of truth: the `:root` block in `apps/web/src/styles/app.css`. This page explains how to use it.

## Brand

- **Symbol** (`BrandSymbol`): two overlapping circles on a blue tile. The shared lens is the
  brightest part: the conversation between clinician and patient. Original artwork, legible at 16 px.
- **Wordmark** (`BrandMark`): the symbol plus "Sentia" in Inter 680, tight tracking.
- **Assets**: `apps/web/public/favicon.svg`, `docs/brand/sentia-cover.svg` (1500 × 1000, Devpost cover).
- **Copy**: plain, calm, second person. Say "practice indicator", never "grade" or "score of
  competence". Always state that cases are synthetic and the patient is AI-generated.

## Colour tokens

| Token | Value | Use |
|-------|-------|-----|
| `--brand` | `#204ECF` | Primary actions, links, selected state, the trust series |
| `--brand-strong` | `#173AA3` | Hover and pressed states |
| `--brand-ink` | `#142341` | Headings, body text, the "end" action |
| `--brand-accent` | `#559BFA` | Focus halos, highlights |
| `--brand-tint` / `--brand-faint` | `#DCEBFF` / `#EEF4FF` | Soft fills, selected rows |
| `--canvas` | `#F4F7FC` | Page background |
| `--surface` / `--surface-sunken` | `#FFFFFF` / `#EEF2F8` | Content surfaces / wells and tracks |
| `--border` / `--border-strong` | `#DFE5EF` / `#B9C3D4` | Hairlines / input borders |
| `--text-muted` / `--text-faint` | `#5A6880` / `#7D8AA0` | Secondary text / hints (large or non-essential only) |
| `--success`, `--warning`, `--error` (+ `-bg`, `-text`, `-border`) | green `#159A81`, amber, red | Status, always with text |
| `--series-trust`, `--series-anxiety`, `--series-openness` | blue, orange, green | Chart series, also told apart by line style |

Text on `--surface` or `--canvas` uses `--text` (≈ 14:1) or `--text-muted` (≈ 5.5:1). `--text-faint`
is below 4.5:1 on the canvas: use it only for hints that repeat information available elsewhere.

## Typography

Inter Variable, self-hosted (`@fontsource-variable/inter`), with a system-font fallback so the app
works offline. Scale: `--text-xs` 12 · `--text-sm` 14 · `--text-md` 16 · `--text-lg` 18 ·
`--text-xl` 24 · `--text-2xl` 32. Headings 660–680 weight with slight negative tracking; body 400;
labels 550–620. Numbers that change use `font-variant-numeric: tabular-nums`.

## Layout

- Spacing on a 4 px base: `--space-1` (4) to `--space-7` (48).
- Radii: `--radius-small` 10 (controls), `--radius-card` 14 (content), `--radius` 20 (shell panels),
  `--radius-pill`.
- **Student and instructor workspaces** use `AppShell`: a 15 rem glass sidebar on desktop; below
  900 px a top bar and a bottom tab bar.
- **Consultation studio** is full-viewport without the sidebar: patient stage about 60 %,
  conversation about 40 %; stacked below 900 px.
- A page has one `h1` (from `SectionHeader`); sections use `h2`.
- Avoid a wall of equal cards. Give each screen one focal element and let the rest recede into
  rows, lists and expandable detail.

## Glass ("clinical liquid glass")

`.glass` = translucent white, `backdrop-filter: blur(18px) saturate(160%)`, a light inner highlight
and a soft shadow.

Use it for: navigation, the floating consultation dock, small status pills over the avatar, dialogs.

Do not use it for: transcripts, tables, charts, long text, repeated list rows. Those sit on `.card`
(solid white, hairline border).

Fallbacks are built in: opaque white where `backdrop-filter` is unsupported and under
`prefers-reduced-transparency`. Keep the number of blurred elements per screen small; the avatar
needs the GPU.

## Components (`apps/web/src/ui`)

| Component | Use |
|-----------|-----|
| `AppShell` | Wraps every workspace screen; pass `area` and the `active` nav key |
| `BrandMark`, `BrandSymbol`, `BRAND` | Logo and the fixed brand strings |
| `SectionHeader` | Page or section title with eyebrow, lead and actions |
| `GlassPanel` | The glass material as a component |
| `StatusBadge` | Status with tone **and** text (optionally an icon) |
| `MetricCard`, `ProgressBar`, `ProgressRing` | Real figures only; never placeholder numbers |
| `EmptyState`, `Skeleton` | Honest "nothing yet" and loading states |
| `Tabs` + `TabPanel` | Arrow-key navigable tabs |
| `Accordion` | Secondary detail, on native `<details>` |
| `Dialog` | Confirmation, on native `<dialog>` |
| `Icon` | One line-icon family, 1.75 stroke; decorative unless labelled by its control |
| `ModeBadge` | MOCK MODE / LIVE · AI-assisted |

Existing utility classes still apply: `.btn` (`--primary`, `--soft`, `--dark`, `--pill`, `--large`,
`--small`), `.card`, `.notice` (`--info`, `--warning`, `--error`), `.table`, `.tag`, `.muted`,
`.visually-hidden`.

Styles are split by owner: `app.css` (tokens, base, shared classes), `ui.css` (primitives),
`consultation.css`, `student.css`, `analytics.css`.

## Motion

`--fast` 140 ms for hover and press, `--slow` 280 ms for progress and entering content, both with
`--ease`. Motion must explain a state change (speaking bars, a message arriving, progress filling).
Nothing loops except the speaking and typing indicators. All of it is disabled under
`prefers-reduced-motion`.

## Accessibility

- Focus ring: 2 px white + 2 px brand (`--focus`), visible on every interactive element.
- Status is never colour alone: text always, icon or shape where it helps.
- Controls are native elements (`button`, `a`, `input`, `details`, `dialog`); targets are at least
  40 px.
- Charts have labels and a data-table alternative.
- Live regions: transcript `role="log"`, state pills `role="status"`, errors `role="alert"`. The exam
  clock announces "one minute left" once rather than every second.
- Emotion values (trust, anxiety, openness) are labelled as simulation variables, not measurements.
