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

test('a finished practice consultation is kept in this browser and can be cleared', async ({ page }) => {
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

  // Only the summary is stored: no transcript and no instructor data.
  const stored = await page.evaluate(() => window.localStorage.getItem('sentia.practice-history.v1') ?? '');
  expect(stored).toContain('"coverage"');
  expect(stored).not.toMatch(/Do you smoke\?|expectedDiagnosis|minTrust|"statement"/);

  await page.getByTestId('clear-history').click();
  await page.getByTestId('confirm-clear-history').click();
  await expect(page.getByTestId('progress-empty')).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem('sentia.practice-history.v1'))).toBeNull();
});

test('an exam is never written to the practice history', async ({ page }) => {
  await page.goto('/#/exam');
  await page.getByTestId('persona-card-anxious').click();
  await page.getByTestId('candidate-input').fill('E2E-HIST');
  await page.getByTestId('start-consultation').click();
  await expect(page.getByTestId('exam-timer')).toBeVisible();
  await say(page, 'When did it start?');
  await page.getByTestId('end-consultation').click();
  await expect(page.getByTestId('exam-submitted')).toBeVisible();
  expect(await page.evaluate(() => window.localStorage.getItem('sentia.practice-history.v1'))).toBeNull();
  await page.goto('/#/progress');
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
