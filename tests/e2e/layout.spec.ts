import { type Page, expect, test } from '@playwright/test';

// Layout regressions: measured boxes, not screenshots. Desktop sizes must hold the shared grid;
// the two smaller sizes must stack without sideways scroll.

const DESKTOP = [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];
const STACKED = [
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
];

function record(id: string, endedAt: string, personaId: string, persona: string, found: number) {
  return {
    version: 1,
    id,
    endedAt,
    caseId: 'headache-primock-06',
    personaId,
    patientName: 'Elena Ruiz',
    notes: [],
    transcript: [],
    summary: {
      sessionId: id,
      caseTitle: 'Elena Ruiz',
      persona,
      turns: 8,
      found: [],
      partiallyElicited: [],
      missedTopics: [{ category: 'medication', topic: 'Current medication' }],
      withheldTopics: [],
      coverage: { found, total: 25 },
      communication: { acts: { open_question: 3, empathy: 1 }, jargonTerms: [], interruptions: 0 },
      emotion: { start: { trust: 0.4, anxiety: 0.6, openness: 0.4 }, end: { trust: 0.5, anxiety: 0.5, openness: 0.5 }, endLabel: 'worried', timeline: [] },
      tips: [],
    },
  };
}

const HISTORY = [record('layout-2', '2026-11-27T10:30:00.000Z', 'elena', 'The worrier', 9), record('layout-1', '2026-11-26T09:00:00.000Z', 'minimizer', 'The minimizer', 4)];

const seedHistory = (page: Page) => page.addInitScript((records) => window.localStorage.setItem('sentia.practice-history.v1', JSON.stringify(records)), HISTORY);

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

async function box(page: Page, selector: string): Promise<Box> {
  const found = await page.locator(selector).boundingBox();
  if (!found) throw new Error(`${selector} has no box`);
  return { ...found, right: found.x + found.width, bottom: found.y + found.height };
}

const tid = (id: string) => `[data-testid="${id}"]`;
const near = (actual: number, expected: number, tolerance: number) => expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(tolerance);
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function openDashboard(page: Page, seeded: boolean): Promise<void> {
  if (seeded) await seedHistory(page);
  await page.goto('/');
  // The exam card gets its duration from the server: wait for the final text, then for the fonts.
  await expect(page.getByTestId('mode-card-exam')).toContainText('Timed:');
  if (seeded) await expect(page.getByTestId('next-step')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const CARDS = ['mode-card-practice', 'mode-card-exam', 'mode-card-next'] as const;

for (const seeded of [false, true]) {
  const state = seeded ? 'with history' : 'without history';

  for (const viewport of DESKTOP) {
    test(`dashboard grid holds at ${viewport.width}×${viewport.height}, ${state}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openDashboard(page, seeded);

      // Honest states: the figures and the recommendation exist only with history.
      await expect(page.getByTestId('dashboard-stats')).toHaveCount(seeded ? 1 : 0);
      await expect(page.getByTestId('next-step')).toHaveCount(seeded ? 1 : 0);
      await expect(page.getByTestId('dash-progress-empty')).toHaveCount(seeded ? 0 : 1);
      if (seeded) await expect(page.getByTestId('dashboard-stats')).toContainText('9 of 25 clinical facts discovered');

      const hero = await box(page, tid('dash-hero'));
      const [practice, exam, next] = await Promise.all(CARDS.map((id) => box(page, tid(id))));
      if (!practice || !exam || !next) throw new Error('mode cards missing');

      // One row: same top, same height, same bottom, same width, equal gaps.
      for (const card of [exam, next]) {
        near(card.y, practice.y, 1);
        near(card.height, practice.height, 2);
        near(card.bottom, practice.bottom, 2);
        near(card.width, practice.width, 1);
      }
      near(next.x - exam.right, exam.x - practice.right, 1);

      // Titles, texts and actions sit at corresponding positions in the three cards.
      for (const part of ['.dash-card-title', '.dash-card-text', '.dash-card-action']) {
        const parts = await Promise.all(CARDS.map((id) => box(page, `${tid(id)} ${part}`)));
        for (const item of parts) near(item.y, parts[0]?.y ?? NaN, part === '.dash-card-action' ? 2 : 1);
        if (part === '.dash-card-action') for (const item of parts) near(item.bottom, parts[0]?.bottom ?? NaN, 2);
      }

      // The row runs from edge to edge of the hero.
      near(practice.x, hero.x, 2);
      near(next.right, hero.right, 2);

      // Second row: headings on one line, panels with shared top and bottom, on the same tracks.
      const recentHeading = await box(page, tid('dash-heading-recent'));
      const progressHeading = await box(page, tid('dash-heading-progress'));
      near(recentHeading.y, progressHeading.y, 1);
      const recentTitle = await box(page, `${tid('dash-heading-recent')} h2`);
      const progressTitle = await box(page, `${tid('dash-heading-progress')} h2`);
      near(recentTitle.y, progressTitle.y, 1);

      const recent = await box(page, tid('dash-recent-panel'));
      const progress = await box(page, tid('dash-progress-panel'));
      near(recent.y, progress.y, 2);
      near(recent.bottom, progress.bottom, 2);
      near(recent.x, practice.x, 1);
      near(recent.right, exam.right, 1);
      near(progress.x, next.x, 1);
      near(progress.right, next.right, 1);

      expect(await noSidewaysScroll(page)).toBe(true);
    });
  }

  for (const viewport of STACKED) {
    test(`dashboard stacks naturally at ${viewport.width}×${viewport.height}, ${state}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openDashboard(page, seeded);

      const [practice, exam, next] = await Promise.all(CARDS.map((id) => box(page, tid(id))));
      if (!practice || !exam || !next) throw new Error('mode cards missing');
      const recent = await box(page, tid('dash-recent-panel'));
      const progress = await box(page, tid('dash-progress-panel'));

      // Reading order top to bottom, nothing overlapping, nothing wider than the viewport.
      expect(exam.y).toBeGreaterThanOrEqual(practice.y);
      expect(next.y).toBeGreaterThanOrEqual(exam.bottom);
      expect(recent.y).toBeGreaterThanOrEqual(next.bottom);
      expect(progress.y).toBeGreaterThanOrEqual(recent.bottom);
      for (const item of [practice, exam, next, recent, progress]) expect(item.right).toBeLessThanOrEqual(viewport.width);
      // One column on a phone: full-width cards, each as tall as its own content needs.
      if (viewport.width < 720) {
        expect(exam.y).toBeGreaterThanOrEqual(practice.bottom);
        near(exam.width, practice.width, 1);
        near(next.width, practice.width, 1);
      }
      expect(await noSidewaysScroll(page)).toBe(true);
    });
  }
}

for (const viewport of [...DESKTOP, ...STACKED]) {
  test(`practice setup: patient cards are equal at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    // The cards a student sees: the test server also lists hidden cases and personalities.
    await page.route('**/api/cases', async (route) => {
      const body = await (await route.fetch()).json();
      const cases = body.cases.filter((item: { caseId: string }) => item.caseId !== 'chest-pain-01');
      for (const item of cases) item.personas = item.personas.filter((persona: { id: string }) => persona.id !== 'minimizer');
      await route.fulfill({ json: { cases } });
    });
    await page.goto('/#/practice');
    const cards = page.locator('[data-testid^="persona-card-"]');
    await expect(cards.first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const count = await cards.count();
    expect(count).toBe(6);

    const boxes: Box[] = [];
    for (let index = 0; index < count; index += 1) {
      const found = await cards.nth(index).boundingBox();
      if (!found) throw new Error('personality card has no box');
      boxes.push({ ...found, right: found.x + found.width, bottom: found.y + found.height });
    }
    const first = boxes[0];
    if (!first) throw new Error('no personality cards');
    const sameRow = (row: Box[]) => row.every((item) => Math.abs(item.y - (row[0]?.y ?? 0)) <= 1);
    const stacked = (list: Box[]) => list.every((item, index) => index === 0 || item.y >= (list[index - 1]?.bottom ?? 0));
    const desktop = viewport.width >= 1024;
    // The three people who share one case: one row of equal cards. Then one case per row, full width.
    const shared = boxes.slice(0, 3);
    const own = boxes.slice(3);
    for (const item of shared) {
      near(item.width, first.width, 1);
      near(item.height, first.height, 1);
    }
    if (desktop) expect(sameRow(shared)).toBe(true);
    else expect(stacked(shared)).toBe(true);
    expect(stacked([shared[shared.length - 1] as Box, ...own])).toBe(true);
    for (const item of own) {
      near(item.x, first.x, 1);
      near(item.width, (own[0] as Box).width, 1);
      if (desktop) near(item.right, (shared[2] as Box).right, 1);
    }

    await expect(cards).toContainText([
      /Easy.*Elena Ruiz.*The worrier/, /Medium.*Lucia Ferri.*The rambler/, /Hard.*Daniela Weber.*The challenger/,
      /Easy.*Ben Hartmann.*The fixer/, /Medium.*Paulo Mendes.*The embarrassed one/, /Hard.*Viktor Hartmann.*The stoic/,
    ]);
    await expect(page.getByRole('heading', { name: 'Case selection' })).toBeVisible();
    // The heading sits directly above the row of the three who share the case.
    const label = await page.getByTestId('shared-case-label').boundingBox();
    expect(await page.getByTestId('shared-case-label').innerText()).toMatch(/^same medical case, different personalities$/i);
    expect(label !== null && label.y + label.height <= first.y + 1).toBe(true);
    expect((await page.getByTestId('own-case-label').boundingBox())?.y ?? 0).toBeGreaterThan((boxes[2] as Box).bottom - 1);

    expect(await noSidewaysScroll(page)).toBe(true);
  });
}
// The student chooses nothing in an exam, and the page must not give the patient away.
test('exam setup: the instructor chooses the scenario', async ({ page }) => {
  await page.goto('/#/practice');
  await page.getByTestId('persona-card-elena').click();
  await page.getByTestId('nav-exam').first().click();
  await expect(page.getByTestId('assigned-scenario')).toContainText('Chosen by your instructor');
  await expect(page.locator('[data-testid^="persona-card-"]')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/Elena|Daniela|Lucia|Ben|Paulo|Viktor|Easy|Medium|Hard|Scenario [A-Z]\b/, { useInnerText: true });
  // A case picked in practice is not carried over: the scenario differs between visits.
  const patients = new Set<string>();
  for (let visit = 0; visit < 8 && patients.size < 2; visit += 1) {
    await page.reload();
    await page.getByTestId('candidate-input').fill('E2E-DRAW');
    const started = page.waitForRequest((request) => request.url().endsWith('/api/sessions') && request.method() === 'POST');
    await page.getByTestId('start-consultation').click();
    patients.add((await started).postDataJSON().personaId);
    await page.goto('/#/exam');
  }
  expect(patients.size).toBeGreaterThan(1);
});

for (const viewport of [...DESKTOP, ...STACKED]) {
  test(`no student screen scrolls sideways at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await seedHistory(page);
    for (const route of ['#/', '#/cases', '#/practice', '#/exam', '#/progress']) {
      await page.goto(`/${route}`);
      await expect(page.locator('#main h1').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await noSidewaysScroll(page), `${route} at ${viewport.width}`).toBe(true);
    }
  });
}
