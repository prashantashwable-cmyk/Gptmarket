// Crawls every internal link a signed-in role can see (breadth-first) and reports pages that are not 200
// or that render the not-found / error screen. Usage: node scripts/crawl.mjs <ROLE> [maxPages]   (env BASE_URL)
import { chromium, devices } from 'playwright';
const base = process.env.BASE_URL ?? 'http://localhost:3000';
const [role, maxArg] = process.argv.slice(2);
const max = Number(maxArg ?? 400);
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['Pixel 7'] });
await ctx.addCookies([{ name: 'aiec_locale', value: 'en', url: base }]);
const page = await ctx.newPage();
await page.goto(`${base}/login`);
await page.locator(`[data-testid=demo-${role}]`).first().click();
await page.waitForURL((u) => u.pathname !== '/login', { timeout: 30000 });
await page.waitForLoadState('networkidle');
await page.waitForSelector('[data-nav], [data-testid^=portal-]', { state: 'attached', timeout: 30000 });
if (await page.locator('[data-testid^=portal-]').count()) { const href = await page.locator('[data-testid^=portal-]').first().getAttribute('href'); await page.goto(base + href, { waitUntil: 'domcontentloaded' }); }
await page.waitForSelector('[data-nav]', { state: 'attached', timeout: 30000 });
const start = new URL(page.url()).pathname;
const seen = new Set([start]); const queue = [start]; const bad = []; const from = new Map();
const skip = (p) => /^\/(api|_next)\//.test(p) || p === '/logout';
while (queue.length && seen.size <= max) {
  const path = queue.shift();
  const res = await page.goto(base + path, { waitUntil: 'domcontentloaded' }).catch(() => null);
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
  const status = res?.status?.() ?? 0;
  const landed = new URL(page.url()).pathname;
  const notFound = await page.locator('text=/^404$/').count().catch(() => 0);
  const errorScreen = await page.locator('text=/Something went wrong/i').count().catch(() => 0);
  const bounced = landed !== new URL(base + path).pathname && ['/app', '/login'].includes(landed);
  if (status !== 200 || notFound || errorScreen || bounced) {
    bad.push(`${status}${notFound ? ' NOT-FOUND' : ''}${errorScreen ? ' ERROR' : ''}${bounced ? ` BOUNCED→${landed}` : ''} ${path}  (linked from ${from.get(path) ?? '-'})`);
    continue;
  }
  let hrefs = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    try { hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href'))); break; } catch { await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => undefined); }
  }
  for (const h of hrefs) {
    if (!h || h.startsWith('#') || h.startsWith('mailto:') || h.startsWith('tel:')) continue;
    const u = new URL(h, base + path);
    if (u.origin !== new URL(base).origin) continue;
    const p = u.pathname + u.search;
    if (skip(u.pathname) || seen.has(p)) continue;
    seen.add(p); from.set(p, path); queue.push(p);
  }
}
console.log(`${role}: visited ${seen.size} links, ${bad.length} problems`);
for (const b of bad) console.log('  ' + b);
await browser.close();
