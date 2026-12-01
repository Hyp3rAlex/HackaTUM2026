import { type Page, expect, test } from '@playwright/test';

// Clinical Lens: camera views and doctor-requested examination. The browser tests run with the
// audio-only avatar, so `?lens-test` adds a camera that only records what it was asked to show.

async function start(page: Page, persona: string, mode: 'practice' | 'exam' = 'practice'): Promise<void> {
  // The sidebar entry decides practice or exam; the setup page has no mode switch.
  // Elena's headache case is the one with something to show. In an exam the instructor's link names it.
  await page.goto(`/?lens-test=1#/${mode}${mode === 'exam' ? `?case=headache-primock-06&persona=${persona}` : ''}`);
  if (mode === 'exam') await page.getByTestId('candidate-input').fill('Candidate 7');
  else await page.getByTestId(`persona-card-${persona}`).click();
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

const lens = (page: Page) => page.evaluate(() => (window as unknown as { __vipLens?: string[] }).__vipLens ?? []);

test('camera buttons change the view, are keyboard accessible and send nothing to the server', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await start(page, 'elena');
  const controls = page.getByTestId('camera-controls');
  await expect(controls).toBeVisible();
  await expect(controls).toHaveAttribute('data-camera', 'patient');
  await expect(page.getByTestId('camera-patient')).toHaveAttribute('aria-pressed', 'true');
  // The opening line has been reported; from here on nothing may reach the API.
  await page.waitForLoadState('networkidle');
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(`${request.method()} ${request.url()}`);
  });
  const summaryBefore = await page.getByTestId('transcript-entry-patient').count();

  for (const view of ['face', 'eyes', 'mouth', 'hands'] as const) {
    const button = page.getByTestId(`camera-${view}`);
    await expect(button).toHaveAttribute('title', /.+/);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(controls).toHaveAttribute('data-camera', view);
  }
  await expect(page.getByTestId('camera-patient')).toHaveAttribute('aria-pressed', 'false');

  // More views: opens a popover, Escape closes it and gives the focus back.
  const more = page.getByTestId('camera-more');
  await more.click();
  await expect(page.getByTestId('camera-menu')).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('camera-menu')).toBeHidden();
  await expect(more).toBeFocused();

  // Keyboard only: open with Enter, move to an entry, choose it.
  await page.keyboard.press('Enter');
  await page.getByTestId('camera-chest').focus();
  await page.keyboard.press('Enter');
  await expect(controls).toHaveAttribute('data-camera', 'chest');
  await expect(page.getByTestId('camera-menu')).toBeHidden();
  await expect(more).toHaveAttribute('aria-pressed', 'true');

  // Practice has the automatic-focus preference, on by default.
  await more.click();
  await expect(page.getByTestId('camera-auto-focus')).toBeChecked();
  await page.getByTestId('camera-auto-focus').uncheck();
  await page.keyboard.press('Escape');

  // "Return to patient" always works.
  await page.getByTestId('camera-patient').focus();
  await page.keyboard.press('Space');
  await expect(controls).toHaveAttribute('data-camera', 'patient');

  expect(await lens(page)).toEqual(['camera:face', 'camera:eyes', 'camera:mouth', 'camera:hands', 'camera:chest', 'camera:patient']);
  await page.waitForTimeout(300);
  expect(requests).toEqual([]);
  // Looking is not a finding: the conversation is unchanged.
  await expect(page.getByTestId('transcript-entry-patient')).toHaveCount(summaryBefore);
  expect(errors).toEqual([]);
});

test('"show me where it hurts" shows the side the case supports, and only that', async ({ page }) => {
  await start(page, 'elena');
  // Not disclosed yet: she tells it and shows it in the same answer.
  expect(await say(page, 'Can you show me where it hurts?')).toMatch(/left side/i);
  expect(await lens(page)).toContain('gesture:touch-head-left');
  expect(await lens(page)).not.toContain('gesture:touch-head-right');

  // An examination the case does not have: an honest limitation and nothing shown.
  const before = (await lens(page)).length;
  expect(await say(page, 'Can I see your hands?')).toMatch(/camera/i);
  expect((await lens(page)).slice(before).filter((call) => call !== 'gesture:stop')).toEqual([]);

  // Automatic focus follows a requested look at the eyes, and "that's enough" returns to the patient.
  await say(page, "I'd like a closer look at your eyes.");
  await expect(page.getByTestId('camera-controls')).toHaveAttribute('data-camera', 'eyes');
  await say(page, "That's enough, thank you.");
  await expect(page.getByTestId('camera-controls')).toHaveAttribute('data-camera', 'patient');
  // The student view carries no instructor data.
  await expect(page.getByTestId('consultation-room')).not.toContainText(/pc_site|trust/i);
});

test('in an exam there is no automatic focus, and the camera only moves by hand', async ({ page }) => {
  await start(page, 'elena', 'exam');
  await expect(page.getByTestId('camera-controls')).toBeVisible();
  await say(page, "I'd like a closer look at your eyes.");
  await expect(page.getByTestId('camera-controls')).toHaveAttribute('data-camera', 'patient');
  await page.getByTestId('camera-more').click();
  await expect(page.getByTestId('camera-auto-focus')).toHaveCount(0);
  await page.getByTestId('camera-neck').click();
  await expect(page.getByTestId('camera-controls')).toHaveAttribute('data-camera', 'neck');
});
