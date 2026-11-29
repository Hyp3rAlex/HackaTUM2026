import { readFileSync } from 'node:fs';
import { type Page, expect, test } from '@playwright/test';

async function say(page: Page, text: string): Promise<void> {
  const replies = page.getByTestId('transcript-entry-patient');
  const before = await replies.count();
  await page.getByTestId('utterance-input').fill(text);
  await page.getByTestId('send-utterance').click();
  await expect(replies).toHaveCount(before + 1);
}

async function practise(page: Page, questions: string[]): Promise<void> {
  await page.goto('/#/practice');
  await page.getByTestId('persona-card-anxious').click();
  await page.getByTestId('start-consultation').click();
  await expect(page.getByTestId('transcript-entry-patient').first()).toBeVisible();
  for (const question of questions) await say(page, question);
  await page.getByTestId('end-consultation').click();
  await expect(page.getByTestId('summary')).toBeVisible();
}

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('the workspace navigation reaches every student screen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await expect(page).toHaveTitle(/Sentia/);
  await expect(page.getByTestId('dashboard')).toBeVisible();
  await expect(page.getByTestId('dashboard')).toContainText('Understand people');
  // A new user sees no statistics: nothing is invented.
  await expect(page.getByTestId('dashboard-stats')).toHaveCount(0);
  await expect(page.getByTestId('next-step')).toHaveCount(0);

  await page.getByTestId('nav-cases').first().click();
  await expect(page.getByTestId('case-library')).toBeVisible();
  await expect(page.getByTestId('library-case-chest-pain-01')).toContainText('Klaus Becker');
  // The library never shows the clinical title or the diagnosis.
  await expect(page.getByTestId('case-library')).not.toContainText(/angina|exertional|chest tightness/i);

  await page.getByTestId('nav-practice').first().click();
  await expect(page.getByTestId('start-consultation')).toBeEnabled();
  await page.getByTestId('nav-exam').first().click();
  await expect(page.getByTestId('candidate-input')).toBeVisible();
  await expect(page.getByTestId('start-consultation')).toBeDisabled();

  await page.getByTestId('nav-progress').first().click();
  await expect(page.getByTestId('progress-empty')).toBeVisible();

  await page.getByTestId('nav-instructor').click();
  await expect(page.getByTestId('exam-results')).toBeVisible();
  await page.getByTestId('nav-student').click();
  await expect(page.getByTestId('dashboard')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a finished practice consultation is kept in the history and can be cleared', async ({ page }) => {
  await practise(page, ['Do you smoke?', 'When did it start?']);
  await expect(page).toHaveURL(/#\/progress\//);
  await expect(page.getByTestId('summary-coverage')).toHaveAttribute('data-found', '2');

  // The summary survives a reload because it is stored, not held in memory.
  await page.reload();
  await expect(page.getByTestId('summary-coverage')).toHaveAttribute('data-found', '2');

  await page.goto('/#/');
  await expect(page.getByTestId('dashboard-stats')).toContainText('1');
  await expect(page.getByTestId('next-step')).toBeVisible();

  await page.goto('/#/progress');
  await expect(page.getByTestId('session-row')).toHaveCount(1);
  await expect(page.getByTestId('session-row')).toContainText('Klaus Becker');

  // The browser's fallback copy holds the summary: no transcript and no instructor data.
  const stored = await page.evaluate(() => window.localStorage.getItem('sentia.practice-history.v1') ?? '');
  expect(stored).toContain('"coverage"');
  expect(stored).not.toMatch(/Do you smoke\?|expectedDiagnosis|minTrust|"statement"/);

  await page.getByTestId('clear-history').click();
  await page.getByTestId('confirm-clear-history').click();
  await expect(page.getByTestId('progress-empty')).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem('sentia.practice-history.v1'))).toBeNull();
  // Cleared on the server as well: it does not come back.
  await page.reload();
  await expect(page.getByTestId('progress-empty')).toBeVisible();
});

test('an exam is kept as a receipt only, and survives a reload', async ({ page }) => {
  await page.goto('/#/exam');
  await page.getByTestId('persona-card-anxious').click();
  await page.getByTestId('candidate-input').fill('E2E-HIST');
  await page.getByTestId('start-consultation').click();
  await expect(page.getByTestId('exam-timer')).toBeVisible();
  await say(page, 'When did it start?');
  await page.getByTestId('end-consultation').click();
  await expect(page.getByTestId('exam-submitted')).toBeVisible();
  // No practice record, and nothing about the result reaches the browser.
  expect(await page.evaluate(() => window.localStorage.getItem('sentia.practice-history.v1'))).toBeNull();

  await page.goto('/#/progress');
  await expect(page.getByTestId('exam-run-row')).toContainText('E2E-HIST');
  await expect(page.getByTestId('exam-run-row')).toContainText('Submitted');
  await expect(page.getByTestId('progress')).not.toContainText(/key facts found|Since Tuesday/);

  // Drop the browser's copy but keep its anonymous id: the server still has the run.
  await page.evaluate(() => window.localStorage.removeItem('sentia.exam-history.v1'));
  await page.reload();
  await expect(page.getByTestId('exam-run-row')).toContainText('E2E-HIST');
  await expect(page.getByTestId('history-storage')).toHaveAttribute('data-source', 'server');
});

test('practice runs live on the server: notes and transcript come back after the browser copy is gone', async ({ page }) => {
  await page.goto('/#/practice');
  await page.getByTestId('persona-card-anxious').click();
  await page.getByTestId('start-consultation').click();
  await expect(page.getByTestId('transcript-entry-patient').first()).toBeVisible();
  await say(page, 'Do you smoke?');

  // Sticky notes (Max's board) sit beside the transcript.
  await page.getByTestId('tab-notes').click();
  await page.getByTestId('add-note').click();
  await page.getByTestId('sticky-note').locator('textarea').fill('Smokes twenty a day');
  await expect(page.getByTestId('tab-notes')).toContainText('1/50');
  await page.getByTestId('tab-transcript').click();
  await expect(page.getByTestId('transcript-entry-student')).toHaveCount(1);

  await page.getByTestId('end-consultation').click();
  await expect(page.getByTestId('summary')).toBeVisible();
  await expect(page.getByTestId('summary-notes')).toContainText('Smokes twenty a day');

  // The feedback can be taken away as real files, generated in the browser.
  // Download is a button with a small menu: PDF or CSV.
  await page.getByTestId('export-toggle').click();
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-pdf').click()]);
  expect(pdf.suggestedFilename()).toMatch(/^sentia-feedback-.*\.pdf$/);
  const pdfBytes = readFileSync(await pdf.path());
  expect(pdfBytes.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
  expect(pdfBytes.toString('latin1').trimEnd().endsWith('%%EOF')).toBe(true);
  await page.getByTestId('export-toggle').click();
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-csv').click()]);
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);
  const csvText = readFileSync(await csv.path(), 'utf8');
  expect(csvText).toContain('section,item,value,detail');
  expect(csvText).toContain('Smokes twenty a day');

  // Wipe the cached copy, keep the anonymous id, reload: everything is read from the server.
  await page.evaluate(() => window.localStorage.removeItem('sentia.practice-history.v1'));
  await page.reload();
  await expect(page.getByTestId('summary-coverage')).toHaveAttribute('data-found', '1');
  await expect(page.getByTestId('summary-notes')).toContainText('Smokes twenty a day');
  await page.getByTestId('summary-transcript').locator('summary').click();
  await expect(page.getByTestId('summary-transcript')).toContainText('Do you smoke?');

  // A different browser (new anonymous id) sees none of it.
  await page.evaluate(() => window.localStorage.clear());
  await page.goto('/#/progress');
  await page.reload();
  await expect(page.getByTestId('progress-empty')).toBeVisible();
});

test('the instructor can filter clinical facts and exam results', async ({ page, context }) => {
  await page.goto('/#/practice');
  await page.getByTestId('persona-card-downplayer').click();
  await page.getByTestId('start-consultation').click();
  await expect(page.getByTestId('transcript-entry-patient').first()).toBeVisible();
  await say(page, 'When did it start?');
  await say(page, 'Does anyone in your family have heart problems?');

  const [instructor] = await Promise.all([context.waitForEvent('page'), page.getByTestId('open-instructor').click()]);
  await instructor.getByTestId('instructor-tab-facts').click();
  await expect(instructor.getByTestId('fact-row-pc_onset')).toBeVisible();

  await instructor.getByTestId('fact-filter-disclosed').click();
  await expect(instructor.getByTestId('fact-row-pc_onset')).toBeVisible();
  await expect(instructor.getByTestId('fact-row-fh_father_mi')).toHaveCount(0);

  await instructor.getByTestId('fact-filter-all').click();
  await instructor.getByTestId('fact-search').fill('father');
  await expect(instructor.getByTestId('fact-row-fh_father_mi')).toHaveAttribute('data-status', 'locked');
  await expect(instructor.getByTestId('fact-row-pc_onset')).toHaveCount(0);

  // The view keeps updating while the consultation continues, and stays on the chosen tab.
  await instructor.getByTestId('fact-search').fill('');
  await say(page, 'Do you have any allergies?');
  await expect(instructor.getByTestId('fact-row-allergy')).toHaveAttribute('data-status', 'disclosed');

  await instructor.getByTestId('instructor-tab-diagnostics').click();
  await expect(instructor.getByTestId('instructor-latency')).toBeVisible();
  await expect(instructor.getByTestId('instructor-flags')).toContainText('No flags raised');

  await instructor.goto('/#/instructor/exams');
  await expect(instructor.getByTestId('exam-results')).toBeVisible();
  await instructor.getByTestId('exam-search').fill('no-such-candidate-zzz');
  await expect(instructor.getByTestId('exam-row')).toHaveCount(0);

  // Every finished run is listed for the instructor, across learners.
  await page.getByTestId('end-consultation').click();
  await expect(page.getByTestId('summary')).toBeVisible();
  await instructor.getByTestId('nav-run-history').first().click();
  await expect(instructor.getByTestId('run-row').first()).toBeVisible();
  await instructor.getByTestId('run-filter-practice').click();
  await expect(instructor.getByTestId('run-row').first()).toHaveAttribute('data-kind', 'practice');
  await instructor.getByTestId('run-search').fill('no-such-learner-zzz');
  await expect(instructor.getByTestId('run-row')).toHaveCount(0);
});

test('two personalities of one case can be compared side by side from stored runs', async ({ page }) => {
  // Nothing to compare yet: an honest empty state, no invented data.
  await page.goto('/#/instructor/compare');
  await expect(page.getByTestId('compare')).toBeVisible();

  const questions = ['When did it start?', "I'm sorry, that sounds worrying. Do you smoke?", 'Does anyone in your family have heart problems?'];
  for (const persona of ['anxious', 'downplayer']) {
    await page.goto('/#/practice');
    await page.getByTestId(`persona-card-${persona}`).click();
    await page.getByTestId('start-consultation').click();
    await expect(page.getByTestId('transcript-entry-patient').first()).toBeVisible();
    for (const question of questions) await say(page, question);
    await page.getByTestId('end-consultation').click();
    await expect(page.getByTestId('summary')).toBeVisible();
  }

  await page.goto('/#/instructor/compare');
  await expect(page.getByTestId('compare-grid')).toBeVisible();
  const heads = [page.getByTestId('compare-head-0'), page.getByTestId('compare-head-1')];
  const labels = await Promise.all(heads.map((head) => head.locator('h2').innerText()));
  expect(new Set(labels).size).toBe(2);
  // Same questions, same facts available, different patient: the stored excerpts differ.
  const excerpts = await Promise.all([0, 1].map((index) => page.getByTestId(`compare-excerpt-${index}`).innerText()));
  expect(excerpts[0]).toContain('When did it start?');
  expect(excerpts[1]).toContain('When did it start?');
  expect(excerpts[0]).not.toBe(excerpts[1]);
  // The two columns are one grid: paired panels share their top and bottom edges.
  for (const id of ['compare-head', 'compare-coverage', 'compare-excerpt']) {
    const [a, b] = await Promise.all([0, 1].map((index) => page.getByTestId(`${id}-${index}`).boundingBox()));
    expect(Math.abs((a?.y ?? 0) - (b?.y ?? 99))).toBeLessThanOrEqual(1);
    expect(Math.abs((a?.height ?? 0) - (b?.height ?? 99))).toBeLessThanOrEqual(1);
    expect(Math.abs((a?.width ?? 0) - (b?.width ?? 99))).toBeLessThanOrEqual(1);
  }
  await expect(page.getByTestId('compare-acts')).toContainText(/empathy/i);
});

test('student screens never receive instructor data', async ({ page }) => {
  const bodies: string[] = [];
  page.on('response', async (response) => {
    const url = response.url();
    if (url.includes('/api/') && !url.includes('/api/instructor/') && !url.includes('/audio/')) {
      bodies.push(await response.text().catch(() => ''));
    }
  });
  await practise(page, ['Does anyone in your family have heart problems?', 'Do you smoke?']);
  await page.goto('/#/');
  await page.goto('/#/cases');
  await expect(page.getByTestId('case-library')).toBeVisible();
  const all = bodies.join('\n');
  expect(all.length).toBeGreaterThan(100);
  expect(all).not.toMatch(/expectedDiagnosis|"statement"|minTrust|leakTerms|fh_father_mi|angina/i);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('navigation and the consultation fit the screen and stay usable', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('dashboard')).toBeVisible();
    expect(await noSidewaysScroll(page)).toBe(true);

    // The bottom tab bar replaces the sidebar.
    await page.locator('.tabbar').getByTestId('nav-practice').click();
    await page.getByTestId('persona-card-downplayer').click();
    expect(await noSidewaysScroll(page)).toBe(true);
    await page.getByTestId('start-consultation').click();
    await expect(page.getByTestId('transcript-entry-patient').first()).toBeVisible();
    expect(await noSidewaysScroll(page)).toBe(true);

    // The send button must be reachable by touch, not covered by the transcript.
    await say(page, 'Do you smoke?');
    await expect(page.getByTestId('transcript-entry-patient').last()).toContainText('Now and then.');
    await expect(page.getByTestId('mic-toggle')).toBeVisible();
    await expect(page.getByTestId('end-consultation')).toBeVisible();
    await page.getByTestId('end-consultation').click();
    await expect(page.getByTestId('summary')).toBeVisible();
    expect(await noSidewaysScroll(page)).toBe(true);
  });
});
