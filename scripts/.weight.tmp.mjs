import { chromium, devices } from 'playwright';
const base = process.argv[2];
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['Pixel 7'] });
await ctx.addCookies([{ name: 'aiec_locale', value: 'mr', url: base }]);
const page = await ctx.newPage();
const errors = []; page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
async function measure(label, fn) {
  const res = []; const h = (r) => res.push(r); page.on('response', h);
  const t0 = Date.now(); await fn(); const ms = Date.now() - t0; page.off('response', h);
  let total = 0; const byType = {};
  for (const r of res) { const b = (await r.body().catch(() => Buffer.alloc(0))).length; total += b; const t = r.request().resourceType(); byType[t] = (byType[t] ?? 0) + b; }
  console.log(`${label}: ${ms} ms, ${res.length} requests, ${Math.round(total / 1024)} KB`, JSON.stringify(Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, Math.round(v / 1024)]))));
}
await measure('home', () => page.goto(base + '/', { waitUntil: 'networkidle' }));
await measure('login', () => page.goto(base + '/login', { waitUntil: 'networkidle' }));
await measure('sign-in', async () => { await page.locator('[data-testid=demo-CUSTOMER]').first().click(); await page.waitForSelector('[data-nav]', { state: 'attached' }); await page.waitForLoadState('networkidle'); });
await measure('shop', () => page.goto(base + '/customer/shop', { waitUntil: 'networkidle' }));
await measure('tap tab', async () => { await page.locator('[data-tab=myProjects]').click(); await page.waitForURL(/\/customer$/); await page.waitForLoadState('networkidle'); });
console.log('tabs:', (await page.locator('nav').last().innerText()).replace(/\n/g, ' | ').slice(0, 80), '| errors', errors);
await browser.close();
