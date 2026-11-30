import { type Page, expect, test } from '@playwright/test';

async function start(page: Page, persona: string): Promise<void> {
  await page.goto('/#/practice');
  expect((await (await page.request.get('/api/health')).json()).mode).toBe('mock');
  // Nothing is labelled unless a language model is used.
  await expect(page.getByTestId('mode-badge')).toHaveCount(0);
  await page.getByTestId(`persona-card-${persona}`).click();
  await page.getByTestId('start-consultation').click();
  await expect(page.getByTestId('transcript-entry-patient').first()).toBeVisible();
}

async function say(page: Page, text: string): Promise<string> {
  const replies = page.getByTestId('transcript-entry-patient');
  const before = await replies.count();
  await page.getByTestId('utterance-input').fill(text);
  await page.getByTestId('send-utterance').click();
  await expect(replies).toHaveCount(before + 1);
  return (await replies.last().innerText()).trim();
}

test('a student can run a complete consultation in mock mode', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await start(page, 'downplayer');
  await expect(page.getByTestId('transcript-entry-patient').first()).toContainText('Sorry to take up your time');
  await expect(page.getByTestId('emotion-indicator')).toBeVisible();

  // Selective disclosure: vague first, the fact on follow-up.
  expect(await say(page, 'Do you smoke?')).toContain('Now and then.');
  expect(await say(page, 'How many?')).toContain('Twenty a day');
  await expect(page.getByTestId('transcript-entry-student')).toHaveCount(2);

  // A trust-gated fact stays hidden when asked cold.
  const family = await say(page, 'Does anyone in your family have heart problems?');
  expect(family).not.toMatch(/dad|father|sixty/i);

  // Something the case does not cover gets a hedge, not an invented answer.
  expect(await say(page, 'Do you have diabetes?')).toMatch(/not that i know|nobody|couldn't tell/i);

  // The student view never shows instructor data.
  await expect(page.getByTestId('transcript')).not.toContainText(/trust|fh_father_mi|angina/i);

  await page.getByTestId('end-consultation').click();
  await expect(page.getByTestId('summary')).toBeVisible();
  await expect(page.getByTestId('summary-coverage')).toContainText('1');
  await expect(page.getByTestId('summary')).toContainText('Family history');
  await expect(page.getByTestId('summary')).not.toContainText(/sixty-one|my dad/i);

  // The finished consultation is now a stored summary with an address of its own.
  await expect(page).toHaveURL(/#\/progress\//);
  await page.getByTestId('start-new').click();
  await expect(page.getByTestId('start-consultation')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the two personas answer the same question differently', async ({ page }) => {
  await start(page, 'anxious');
  await expect(page.getByTestId('transcript-entry-patient').first()).toContainText('worried');
  const anxious = await say(page, 'Do you smoke?');
  expect(anxious).toContain('Twenty a day');
  expect(anxious).toContain("Is that what's done this?");
});

test('reset returns the consultation to its starting state', async ({ page }) => {
  await start(page, 'downplayer');
  await say(page, 'Do you smoke?');
  await page.getByTestId('reset-session').click();
  await expect(page.getByTestId('transcript-entry-student')).toHaveCount(0);
  await expect(page.getByTestId('transcript-entry-patient')).toHaveCount(1);
  expect(await say(page, 'Do you smoke?')).toContain('Now and then.');
});

test('the instructor view shows state and disclosure that the student view hides', async ({ page, context }) => {
  await start(page, 'downplayer');
  await say(page, 'Just answer the question. Does anyone in your family have heart problems?');
  await say(page, 'When did it start?');

  const [instructor] = await Promise.all([context.waitForEvent('page'), page.getByTestId('open-instructor').click()]);
  await expect(instructor.getByTestId('instructor-view')).toBeVisible();
  await expect(instructor.getByTestId('instructor-trust')).toContainText('0.2');
  await instructor.getByTestId('instructor-tab-facts').click();
  await expect(instructor.getByTestId('fact-row-pc_onset')).toHaveAttribute('data-status', 'disclosed');
  await expect(instructor.getByTestId('fact-row-fh_father_mi')).toHaveAttribute('data-status', 'locked');
  await expect(instructor.getByTestId('fact-row-lab_cholesterol')).toHaveAttribute('data-status', 'not_disclosable');
  await instructor.getByTestId('instructor-tab-conversation').click();
  await expect(instructor.getByTestId('turn-log')).toContainText(/dismissive/i);
});

test('an exam hides the mood and the summary from the candidate and lists the result for the instructor', async ({ page }) => {
  await page.goto('/#/exam?case=chest-pain-01&persona=anxious');
  await expect(page.getByTestId('assigned-scenario')).toContainText('Chosen by your instructor');
  await expect(page.getByTestId('start-consultation')).toBeDisabled();
  await page.getByTestId('candidate-input').fill('E2E-7');
  await page.getByTestId('start-consultation').click();
  await expect(page.getByTestId('transcript-entry-patient').first()).toBeVisible();
  await expect(page.getByTestId('exam-timer')).toContainText('left');
  await expect(page.getByTestId('emotion-indicator')).toBeHidden();
  await expect(page.getByTestId('reset-session')).toHaveCount(0);
  await expect(page.getByTestId('open-instructor')).toHaveCount(0);

  await say(page, 'When did it start?');
  await page.getByTestId('end-consultation').click();
  await expect(page.getByTestId('exam-submitted')).toBeVisible();
  await expect(page.getByTestId('receipt-candidate')).toHaveText('E2E-7');
  await expect(page.getByTestId('summary')).toHaveCount(0);

  await page.goto('/#/instructor/exams');
  const row = page.getByTestId('exam-row').filter({ hasText: 'E2E-7' });
  await expect(row).toContainText('Submitted');
});
