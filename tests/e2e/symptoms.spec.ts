import { type Page, expect, test } from '@playwright/test';

// Symptom Atlas in the consultation room: documenting is local, asking goes through the normal
// conversation, examining only moves the camera.

async function start(page: Page): Promise<void> {
  await page.goto('/?lens-test=1#/practice');
  await page.getByTestId('persona-card-elena').click();
  await page.getByTestId('start-consultation').click();
  await expect(page.getByTestId('transcript-entry-patient').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
}

test('a symptom can be documented without the server, asked through the conversation, and examined with the camera', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await start(page);
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });

  const replies = page.getByTestId('transcript-entry-patient');
  const before = await replies.count();
  await page.getByTestId('tab-symptoms').click();
  const atlas = page.getByTestId('symptom-atlas');
  await expect(atlas).toBeVisible();
  // The workspace keeps its edges: the atlas scrolls inside the panel instead of growing the page.
  const panel = await page.locator('#talk-panel').boundingBox();
  const box = await atlas.boundingBox();
  expect(box && panel && box.x >= panel.x - 1 && box.x + box.width <= panel.x + panel.width + 1).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await page.getByTestId('atlas-view-head').click();
  await page.getByTestId('atlas-broad-head-left').click();
  await expect(page.getByTestId('atlas-menu')).toBeVisible();
  await page.getByTestId('atlas-descriptor-throbbing').click();
  await expect(page.getByTestId('atlas-composer')).toBeVisible();

  // Document: stays in the browser, earns nothing.
  await page.getByTestId('atlas-document').click();
  await expect(page.getByTestId('atlas-observation')).toHaveCount(1);
  await expect(page.getByTestId('atlas-count')).toHaveText('1');
  expect(requests).toEqual([]);

  // Examine: camera only.
  await page.getByTestId('atlas-broad-head-left').click();
  await page.getByTestId('atlas-descriptor-throbbing').click();
  await page.getByTestId('atlas-examine').click();
  await expect(page.getByTestId('camera-controls')).toHaveAttribute('data-camera', 'face');
  expect(requests).toEqual([]);
  await testInfo.attach('symptoms-tab', { body: await page.screenshot(process.env.VIP_SHOT_DIR ? { path: `${process.env.VIP_SHOT_DIR}/symptoms-tab.png` } : {}), contentType: 'image/png' });

  // Ask: one ordinary turn; the patient answers from the case.
  await page.getByTestId('atlas-ask-open').click();
  await expect(page.getByTestId('tab-transcript')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('transcript-entry-student').last()).toContainText('left side of your head');
  await expect(replies).toHaveCount(before + 1);
  expect(requests.some((entry) => entry.startsWith('POST') && entry.endsWith('/turns'))).toBe(true);

  // The observation is still there after switching tabs.
  await page.getByTestId('tab-symptoms').click();
  await expect(page.getByTestId('atlas-observation')).toHaveCount(1);

  // It is handed in at the end: in the overview, and still there after a reload from the server.
  await page.getByTestId('end-consultation').click();
  await expect(page.getByTestId('summary')).toBeVisible();
  await expect(page.getByTestId('summary-symptom')).toHaveText(/Left side of head: throbbing pain/);
  await page.evaluate(() => {
    sessionStorage.clear();
    localStorage.removeItem('sentia.practice-history.v1');
  });
  await page.reload();
  await expect(page.getByTestId('summary-symptom')).toHaveCount(1);
  expect(errors).toEqual([]);
});
