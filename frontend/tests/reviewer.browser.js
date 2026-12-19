/* global window, document, innerWidth, Event */
import console from "node:console";
// Optional independent browser check. Run after npm run build with Playwright available.
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { preview } from 'vite';
import assert from 'node:assert/strict';

const server = await preview({ preview: { host: '127.0.0.1', port: 4173, strictPort: true } });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const ctx = await browser.newContext();
  await ctx.route('https://**/*', route => route.abort());
  const errors = [], traffic = [];
  const click = (p, name, n = 0) => p.getByRole('button', { name, exact: true }).nth(n).click();
  const see = (p, text) => p.getByText(text, { exact: false }).first().waitFor();
  async function tab(mobile) {
    const p = await ctx.newPage();
    p.setDefaultTimeout(6000);
    if (mobile) await p.setViewportSize({ width: 375, height: 812 });
    p.on('pageerror', error => errors.push(error.message));
    await p.goto('http://127.0.0.1:4173/');
    await p.getByRole('link', { name: /Reviewer Demo/ }).waitFor();
    p.on('request', req => {
      if (['fetch', 'xhr', 'websocket', 'ping'].includes(req.resourceType()) || req.method() !== 'GET') traffic.push(req.url());
    });
    await p.getByRole('link', { name: /Reviewer Demo/ }).click();
    await see(p, 'Blood count');
    assert.ok(await p.evaluate(() => !window.ethereum && document.body.scrollWidth <= innerWidth));
    return p;
  }
  const a = await tab(false), b = await tab(true);
  await click(a, 'Encrypt sample note');
  await see(a, 'Clinical note 1');
  await a.locator('input[type=file]').setInputFiles({ name: 'synthetic.txt', mimeType: 'text/plain',
    buffer: Buffer.from('Synthetic case <b>42</b>') });
  await see(a, 'Clinical note 2');
  await click(a, 'Doctor');
  await click(a, 'Test denied access');
  await see(a, 'Access denied.');
  await click(a, 'Patient');
  await click(a, 'Grant access');
  await click(a, 'Doctor');
  await click(a, 'View record', 2);
  await see(a, 'Synthetic case <b>42</b>');
  await click(a, 'Test denied access');
  await see(a, 'Access denied.');
  await a.getByLabel('Profile').selectOption('1');
  assert.equal(await a.getByText('View record').count(), 0);
  await click(a, 'Patient');
  await click(a, 'Revoke access');
  await click(a, 'Doctor');
  await click(a, 'Test denied access');
  await see(a, 'Access denied.');
  await click(a, 'Administrator');
  await see(a, '4 encrypted records');
  await see(a, 'revoked access');
  assert.equal(await a.locator('.review-panel :is(button,input,select,a)').count(), 0);
  assert.equal(await a.locator('pre').count(), 0);
  console.log('PASS three roles, encrypted uploads, consent, denial and read-only overview');
  await click(b, 'Grant access');
  await click(b, 'Doctor');
  await click(b, 'View record');
  await see(b, 'Haemoglobin');
  a.once('dialog', d => d.accept());
  await click(a, 'Reset demo');
  await see(a, 'Blood count');
  await click(a, 'Administrator');
  await see(a, '2 encrypted records');
  await see(a, '0 active grants');
  await see(b, 'Haemoglobin');
  // Playwright clock controls every tab. Advance just this document and simulate resume.
  await a.evaluate(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + 901000;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await see(a, 'Session ended');
  await click(a, 'Start new demo');
  await see(a, 'Blood count');
  await see(b, 'Haemoglobin');
  await b.reload();
  await see(b, 'Blood count');
  await click(b, 'Administrator');
  await see(b, '0 active grants');
  assert.ok(await b.evaluate(() => document.body.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  assert.deepEqual(traffic, []);
  assert.deepEqual(await ctx.cookies(), []);
  console.log('PASS two tabs, mobile, reset, reload, expiry, no demo API traffic or credentials');
} finally {
  await browser.close();
  server.httpServer.close();
}
