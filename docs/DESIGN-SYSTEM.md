# Sentia design system

**Sentia — Where medicine meets human connection.** *Practise medicine. Understand people.*

An educational prototype for clinical history-taking. Sentia is an independent hackathon project:
it is not an Avelios product and does not use the Avelios logo. Its palette is navy on white with soft blue,
teal and peach blends.

Source of truth: the `:root` block in `apps/web/src/styles/app.css`. This page explains how to use it.

## Brand

- **Symbol** (`BrandSymbol`): two overlapping circles on a navy tile. The shared lens is the
  brightest part: the conversation between clinician and patient. Original artwork, legible at 16 px.
- **Wordmark** (`BrandMark`): the symbol plus "Sentia" in Geist 620, tight tracking.
- **Assets**: `apps/web/public/favicon.svg`, `docs/brand/sentia-cover.svg` (1500 × 1000, Devpost cover).
- **Copy**: plain, calm, second person. Say "practice indicator", never "grade" or "score of
  competence". Always state that cases are synthetic and the patient is AI-generated.

## Colour tokens

| Token | Value | Use |
|-------|-------|-----|
| `--brand` | `#16294F` | Primary actions, links, selected state, the trust series |
| `--brand-strong` | `#0F1E3C` | Hover and pressed states |
| `--brand-ink` | `#131F38` | Headings, body text, the "end" action |
| `--brand-accent` | `#7F98C8` | Focus halos, highlights |
| `--brand-tint` / `--brand-faint` | `#E8EDF6` / `#F6F8FB` | Soft fills, selected rows |
| `--canvas` | `#EEF0F4` | Page background |
| `--surface` / `--surface-sunken` | `#FFFFFF` / `#F2F4F7` | Content surfaces / wells and tracks |
| `--border` / `--border-strong` | `#E4E7ED` / `#B9C3D4` | Hairlines / input borders |
| `--text-muted` / `--text-faint` | `#5D6678` / `#7D8AA0` | Secondary text / hints (large or non-essential only) |
| `--success`, `--warning`, `--error` (+ `-bg`, `-text`, `-border`) | green `#159A81`, amber, red | Status, always with text |
| `--series-trust`, `--series-anxiety`, `--series-openness` | blue, orange, green | Chart series, also told apart by line style |

Text on `--surface` or `--canvas` uses `--text` (≈ 14:1) or `--text-muted` (≈ 5.5:1). `--text-faint`
is below 4.5:1 on the canvas: use it only for hints that repeat information available elsewhere.

## Theme layer

`styles/theme.css` is loaded last and sets the current look: white inset content panel, hairlines with
a soft outer frame, navy buttons, tabs and chat bubbles with a quiet gradient (`--navy`, no rims or shadows), colour blends on the hero and "next
step" cards, banners on the learning-mode cards. Navy is for actions and selection; `--accent-blue`,
`--accent-teal` and `--accent-peach` are for blends and icons only, never text. Controls that float over the patient are liquid
glass (`features/consultation/liquidGlass.ts` bends the backdrop at the rim in Chromium; other
browsers, reduced transparency and forced colours get a frosted or solid fill).

## Typography

Geist Variable, self-hosted (`@fontsource-variable/geist`), with a system-font fallback so the app
works offline. Scale: `--text-xs` 12 · `--text-sm` 14 · `--text-md` 16 · `--text-lg` 18 ·
`--text-xl` 24 · `--text-2xl` 32. Headings 660–680 weight with slight negative tracking; body 400;
labels 550–620. Numbers that change use `font-variant-numeric: tabular-nums`. Roles: page title
`h1` from `SectionHeader`; section title `--text-lg` 650 (`.stu-heading`); card title `--text-md`
650; body and descriptions 400, never bold; secondary text `--text-sm` in `--text-muted`; metric
figures `--text-xl` 680 with tabular numerals.

## Layout

- Spacing on a 4 px base: `--space-1` (4) to `--space-7` (48).
- Radii: `--radius-small` 10 (controls), `--radius-card` 14 (content), `--radius` 20 (shell panels),
  `--radius-pill`.
- **Student and instructor workspaces** use `AppShell`: a 14 rem glass sidebar on desktop
  (`--sidebar-width`, 13 px labels, each on one line); below 900 px a top bar and a bottom tab bar.
- **Overview** is one grid of three equal tracks (`.dash-grid`). The hero spans all three; the
  learning-mode cards take one track each and share their rows (subgrid), so titles, texts and
  actions line up; recent consultations span two tracks beside the progress panel. Two tracks
  below 1000 px of content width, one below 720 px (container queries on `.dash`). Overview cards
  and panels are opaque `--surface` with a hairline and no shadow; the hero is the one glass panel.
  `tests/e2e/layout.spec.ts` measures these alignments.
- **Consultation studio** is full-viewport without the sidebar: patient stage about 60 %,
  conversation about 40 %; stacked below 900 px.
- A page has one `h1` (from `SectionHeader`); sections use `h2`.
- Avoid a wall of equal cards. Give each screen one focal element and let the rest recede into
  rows, lists and expandable detail.

## Glass ("clinical liquid glass")

One material in the spirit of Liquid Glass, built from five parts: a translucent tinted **fill**, a
backdrop **blur + saturation** (only where something sharp can sit behind), a **rim** that is bright
on the top-left edge and faintly darker bottom-right, a soft inner **glow** with layered contact and
ambient shadows, and a diagonal **sheen**. Tokens live in `:root` in `app.css`; `.glass` and its
tiers are defined there; `styles/glass.css` (loaded last) says which existing surfaces wear which
tier.

| Tier | Class | Fill | Blur | Use |
|------|-------|------|------|-----|
| Regular | `.glass` | `--glass` white 56 % | 18 px | Sidebar, mobile top bar, bottom tab bar, studio top bar; the overview hero (no blur) |
| Thick | `.glass--thick` | `--glass-thick` white 86 % | 8 px, or none | Anything that holds text: `.card`, metric cards, lists, accordions, the conversation panel, default buttons, the active tab pill. Dialogs use 90 % with the regular blur |
| Clear | `.glass--clear` | `--glass-clear` white 42 % | 12 px, or none | Small chips over imagery (activity and mood pills), tab and segmented tracks, `.btn--soft`, hover states. The studio dock uses `--glass-dock` with a 22 px blur and a 1.5 px gradient rim |
| Tint | `.glass--tint` | `--glass-tint` pale brand 72 % | none | Selected and "this one" states: selected setup cards, active filter chips, the practice mode card, the next-objective and download cards, the active mobile tab. `--glass-tint-strong` (brand 90 %) is the live microphone; `--glass-ink` is the dark next-step card |

Shared tokens: `--glass-rim`, `--glass-rim-bright` (hover), `--glass-rim-gradient` (dock), `--glass-glow`,
`--glass-sheen`, `--glass-sheen-soft`, `--glass-sheen-dark`, `--glass-shadow`, `--glass-shadow-float`,
`--glass-border`, `--glass-edge`, `--glass-filter*`.

**Backdrop.** `--backdrop-fields` paints two very large, static, faint fields of clinical blue (a
light brand blue top right, an azure bottom left) on a fixed layer behind the app and inside the
studio; the rest stays on the neutral `--canvas`. They give the glass something to pick up without
tinting the page. Do not raise their alpha without measuring `--text-muted` against the peak.

**Rules.**

- Readability first. Long text, tables, charts, transcript bubbles and form inputs sit on fills of
  85 % or more. Text on clear or regular glass is `--text` or a brand colour, never `--text-faint`.
- `backdrop-filter` is for the few fixed or floating elements listed above. Never on repeated rows,
  table rows or ordinary cards (they are thick fills without blur), never above 24 px, never
  animated. The studio has four blurred elements (top bar, activity pill, mood pill, dock), five
  while the "latest message" chip shows, six with a dialog open. The avatar needs the GPU.
- Hover and press only brighten the rim and fill (140 ms). Nothing moves.
- Primary buttons stay solid brand for contrast and only gain a top highlight.
- Focus stays the 2 px brand outline on every glass control; shadows never replace it.

**Fallbacks** swap the tokens, so they cover every tier at once: without `backdrop-filter` support
and under `prefers-reduced-transparency: reduce` all fills become opaque (`--surface`,
`--brand-faint`, `--brand`), the sheen and the backdrop fields are removed and blurs are off; under
`forced-colors: active` there are no fills, sheens, blurs or shadows and borders carry the shape;
under `prefers-reduced-motion` the transitions are off.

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
| `ModeBadge` | LIVE · AI-assisted; nothing in mock mode |

Existing utility classes still apply: `.btn` (`--primary`, `--soft`, `--dark`, `--pill`, `--large`,
`--small`), `.card`, `.notice` (`--info`, `--warning`, `--error`), `.table`, `.tag`, `.muted`,
`.visually-hidden`.

Styles are split by owner: `app.css` (tokens, base, shared classes, the glass material), `ui.css`
(primitives), `consultation.css`, `student.css`, `analytics.css`, and `glass.css` (where the glass
tiers are applied; loaded last).

## Motion

`--fast` 140 ms for hover and press, `--slow` 280 ms for progress and entering content, both with
`--ease`. Motion must explain a state change (speaking bars, a message arriving, progress filling).
Nothing loops except the speaking and typing indicators. All of it is disabled under
`prefers-reduced-motion`.

## Accessibility

- Focus ring: a 2 px brand outline with a 2 px offset, visible on every interactive element,
  including every glass control.
- Status is never colour alone: text always, icon or shape where it helps.
- Controls are native elements (`button`, `a`, `input`, `details`, `dialog`); targets are at least
  40 px.
- Charts have labels and a data-table alternative.
- Live regions: transcript `role="log"`, state pills `role="status"`, errors `role="alert"`. The exam
  clock announces "one minute left" once rather than every second.
- Emotion values (trust, anxiety, openness) are labelled as simulation variables, not measurements.
