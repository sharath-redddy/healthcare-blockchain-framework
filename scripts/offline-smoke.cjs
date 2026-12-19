const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ offline: true });
    const requests = [];
    page.on('request', r => { if (!r.url().startsWith('file:')) requests.push(r.url()); });
    page.setDefaultTimeout(10000);
    const file = 'frontend/dist/reviewer-offline.html';
    if (process.env.OFFLINE_DOCUMENT_FIXTURE === '1') {
      // Managed browsers can block file: navigation. Supply only the HTML in memory.
      const url = 'https://localhost/reviewer-offline.html';
      await page.route(url, route => route.fulfill({ path: file, contentType: 'text/html' }));
      await page.goto(url);
      assert.equal(requests.shift(), url);
    } else await page.goto(pathToFileURL(file).href);
    const click = name => page.getByRole('button', { name, exact: true }).first().click();
    await page.getByText('Offline copy').waitFor();
    assert.ok(await page.locator('.review-panel').evaluate(el => getComputedStyle(el).boxShadow !== 'none'));
    await click('Encrypt sample note');
    await click('Grant access');
    await click('Doctor');
    await click('View record');
    await page.getByText(/Haemoglobin/).waitFor();
    await click('Administrator');
    await page.getByText('3 encrypted records').waitFor();
    assert.deepEqual(requests, []);
    console.log('Offline reviewer passed without network access.');
  } finally { await browser.close(); }
}
run().catch(e => { console.error(e.message); process.exitCode = 1; });
