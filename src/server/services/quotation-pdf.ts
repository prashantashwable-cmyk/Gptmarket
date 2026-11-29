import 'server-only';
// fontkit's Indic shaper (Devanagari syllables, matra reordering, conjuncts) needs the regenerator runtime.
import 'regenerator-runtime/runtime';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { TFunction } from '@/i18n';
import { fromPaise, percentOf, toPaise } from '@/lib/commission';
import type { Locale } from '@/lib/enums';
import { findingText } from '@/lib/finding-text';
import { formatDate, formatINR } from '@/lib/format';
import { localized } from '@/lib/localized';
import type { Rec } from '../db';

// Noto Sans Devanagari (SIL OFL 1.1, assets/fonts/OFL.txt) covers Devanagari, Latin and ₹, so the same
// document renders in English, Hindi and Marathi. Fonts are subset into each PDF.
let fontBytes: { regular: Buffer; bold: Buffer } | null = null;
function fonts() {
  if (!fontBytes) {
    const dir = join(process.cwd(), 'assets', 'fonts');
    fontBytes = { regular: readFileSync(join(dir, 'NotoSansDevanagari-Regular.ttf')), bold: readFileSync(join(dir, 'NotoSansDevanagari-Bold.ttf')) };
  }
  return fontBytes;
}

const NAVY = rgb(0.06, 0.14, 0.3);
const GREY = rgb(0.35, 0.38, 0.42);
const PAGE: [number, number] = [595, 842];

/**
 * Package quotation PDF in the reader's language, generated only from the immutable version snapshot
 * (never live prices, supplier costs or margins).
 */
export async function renderQuotationPdf(q: Rec, v: Rec, approvals: Rec[], t: TFunction, locale: Locale): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${q.quotation_number} v${v.version_no}`);
  pdf.setAuthor('ALL INDIA ELEVATORS COMPANY (AIEC)');
  pdf.setLanguage({ en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' }[locale]);
  const font = await pdf.embedFont(fonts().regular, { subset: true });
  const bold = await pdf.embedFont(fonts().bold, { subset: true });
  const snap = v.snapshot as Rec;
  const inr = (x: unknown) => formatINR(x as string, locale);
  let page: PDFPage = pdf.addPage(PAGE);
  let y = 800;
  const M = 40; const W = 515;

  const newPageIfNeeded = (h: number) => { if (y - h < 60) { page = pdf.addPage(PAGE); y = 800; } };
  const text = (s: string, x: number, size = 9, f: PDFFont = font, color = rgb(0, 0, 0)) => page.drawText(s, { x, y, size, font: f, color });
  const wrap = (s: string, size: number, width: number, f: PDFFont = font): string[] => {
    const lines: string[] = [];
    for (const paragraph of String(s).split('\n')) {
      let cur = '';
      for (const w of paragraph.split(/\s+/).filter(Boolean)) {
        const next = cur ? `${cur} ${w}` : w;
        if (f.widthOfTextAtSize(next, size) > width && cur) { lines.push(cur); cur = w; } else cur = next;
      }
      if (cur) lines.push(cur);
    }
    return lines;
  };
  const lh = (size: number) => size * 1.45; // Devanagari needs taller lines than Latin (matras above and below)
  const para = (s: string, size = 9, f: PDFFont = font, color = rgb(0, 0, 0), indent = 0) => {
    for (const line of wrap(s, size, W - indent, f)) { newPageIfNeeded(lh(size)); text(line, M + indent, size, f, color); y -= lh(size); }
  };
  const heading = (s: string) => { y -= 8; newPageIfNeeded(34); text(s, M, 11, bold, NAVY); y -= 7; page.drawLine({ start: { x: M, y }, end: { x: M + W, y }, thickness: 0.5, color: NAVY }); y -= 15; };
  const row = (l: string, r: string, f: PDFFont = font) => {
    newPageIfNeeded(16); const w = f.widthOfTextAtSize(r, 9);
    const left = wrap(l, 9, W - w - 12, f);
    left.forEach((part, i) => { text(part, M, 9, f); if (i === 0) text(r, M + W - w, 9, f); y -= lh(9); });
  };

  // Header band
  page.drawRectangle({ x: 0, y: 768, width: 595, height: 74, color: NAVY });
  y = 812; text('ALL INDIA ELEVATORS COMPANY (AIEC)', M, 14, bold, rgb(1, 1, 1)); y -= 20;
  text(t('mk.pdf.subtitle'), M, 10, font, rgb(0.85, 0.87, 0.9));
  y = 744;
  text(t('mk.pdf.version', { number: q.quotation_number, version: v.version_no }), M, 13, bold); y -= 18;
  text(t(`mk.price.basis.${v.price_basis}`), M, 10, bold, v.price_basis === 'FINAL' ? rgb(0.05, 0.45, 0.2) : rgb(0.7, 0.35, 0)); y -= 15;
  para(`${t('mk.pdf.status', { status: t(`e.marketQuotationStatus.${q.status}`) })} · ${t('mk.quote.issued', { date: formatDate(v.created_at, locale) })} · ${t('mk.quote.validUntil', { date: formatDate(v.valid_until, locale) })}`, 9, font, GREY);
  if (v.price_basis !== 'FINAL') para(t('mk.quote.estimateNote'), 9, font, rgb(0.7, 0.35, 0));

  heading(`${t('mk.quote.customer')} · ${t('mk.quote.project')}`);
  para(`${t('mk.quote.customer')}: ${snap.customer.name} (${snap.customer.phone})`);
  para(`${t('mk.quote.project')}: ${snap.project.projectName} (${snap.project.leadNumber}), ${snap.project.address}, ${t('mk.pdf.zone', { zone: t(`zone.${snap.project.zoneCode}`) })}`);
  para(`${t('mk.quote.package')}: ${t('mk.pdf.pkg', { title: localized(snap.package, 'title', locale) ?? '', version: snap.package.versionNo })}`);
  para(`${t('mk.quote.rules')}: ${t('mk.quote.rulesValue', { p: snap.rules.pricingVersion, c: snap.rules.compatibilityVersion })}`, 8, font, GREY);

  heading(t('mk.quote.spec'));
  const s = snap.spec as Rec;
  const mm = (x: unknown) => (x === null || x === undefined ? '—' : `${x} mm`);
  const spec: Array<[string, string]> = [
    ['purpose', t(`e.liftPurpose.${s.purpose}`)], ['persons', String(s.persons ?? '—')], ['ratedLoadKg', s.ratedLoadKg ? `${s.ratedLoadKg} kg` : '—'],
    ['speedMps', s.speedMps ? `${s.speedMps} m/s` : '—'], ['floors', String(s.floors ?? '—')], ['stops', String(s.stops ?? '—')],
    ['shaftWidthMm', mm(s.shaftWidthMm)], ['shaftDepthMm', mm(s.shaftDepthMm)], ['pitDepthMm', mm(s.pitDepthMm)], ['overheadMm', mm(s.overheadMm)],
    ['powerSupply', s.powerSupply ? t(`e.powerSupply.${s.powerSupply}`) : '—'], ['accessibility', s.accessibility ? t('common.yes') : t('common.no')],
  ];
  const colW = W / 3;
  for (let i = 0; i < spec.length; i += 3) {
    newPageIfNeeded(30);
    spec.slice(i, i + 3).forEach(([k, val], j) => { page.drawText(t(`mk.spec.${k}`), { x: M + j * colW, y, size: 7.5, font, color: GREY }); page.drawText(val, { x: M + j * colW, y: y - 11, size: 9, font: bold }); });
    y -= 28;
  }
  para(t(`e.specSource.${s.source}`), 8, font, GREY);

  heading(t('mk.quote.breakdown'));
  for (const l of snap.lines as Rec[]) {
    newPageIfNeeded(32);
    const price = inr(l.customerPrice);
    const pw = font.widthOfTextAtSize(price, 9);
    text(`${t(`e.componentCategory.${l.category}`)}${l.isSafetyCritical ? ` (${t('mk.pdf.safety')})` : ''}`, M, 9, bold);
    text(price, M + W - pw, 9); y -= lh(9);
    const detail = t('mk.pdf.line', { product: l.productName, brand: l.brand, model: l.model, supplier: l.supplierName, qty: l.quantity, warranty: t('mk.cart.warranty', { months: l.warrantyMonths }) })
      + (Number(l.upgradeCharge) > 0 ? ` · ${t('mk.quote.upgradeIncl', { amount: inr(l.upgradeCharge) })}` : '');
    para(detail, 8, font, GREY, 8);
    y -= 3;
  }

  heading(t('mk.quote.charges'));
  row(t('mk.price.materials'), inr(v.charge_materials));
  row(t('mk.price.installation'), inr(v.charge_installation));
  row(t('mk.price.transport'), inr(v.charge_transport));
  row(t('mk.price.siteWork'), inr(v.charge_site_work));
  if (Number(v.discount_amount) > 0) row(t('mk.price.discount', { percent: Number(v.discount_percent) }), `− ${inr(v.discount_amount)}`);
  row(t('mk.price.subtotal'), inr(v.selling_price));
  row(t('mk.price.gst', { percent: Number(v.gst_percent) }), inr(v.gst_amount));
  row(v.price_basis === 'FINAL' ? t('mk.price.totalFinal') : t('mk.price.totalEstimated'), inr(v.total_payable), bold);

  heading(t('mk.quote.milestones'));
  const total = toPaise(v.total_payable); let used = 0n;
  (snap.paymentMilestones as Array<{ name: string; percent: number }>).forEach((m, i, all) => {
    const amt = i === all.length - 1 ? total - used : percentOf(total, BigInt(Math.round(m.percent * 10000))); used += amt;
    row(`${m.name} (${m.percent}%)`, inr(fromPaise(amt)));
  });
  para(t('mk.quote.milestonesNote'), 8, font, GREY);

  heading(t('mk.quote.warrantyTitle'));
  para(t('mk.quote.warrantyText', { months: snap.package.warrantyMonths }));
  const exclusions = localized(snap.package, 'exclusions', locale);
  if (exclusions) {
    para(t('mk.cat.excluded'), 9, bold);
    for (const x of String(exclusions).split('\n').filter(Boolean)) para(`• ${x}`, 9, font, rgb(0, 0, 0), 8);
  }
  para(t('mk.quote.statutory'), 8, font, GREY);

  heading(t('mk.quote.technical'));
  const c = snap.compat as Rec;
  para(t('mk.pdf.compat', { status: t(`e.compatLevel.${c.status}`) }), 9, bold);
  const findings = c.findings as Array<{ code: string; level: string; params?: Record<string, string | number> }>;
  if (findings.length === 0) para(t('mk.pdf.noFindings'));
  for (const f of findings) para(`• ${t(`e.compatLevel.${f.level}`)}: ${findingText(t, f)}`, 8.5, font, rgb(0, 0, 0), 8);
  const eng = approvals.find((a) => a.version_id === v.id && a.kind === 'ENGINEERING');
  para(eng ? t(`mk.quote.eng.${eng.decision}`, { name: eng.decided_by_name, date: formatDate(eng.created_at, locale) })
    : v.price_basis === 'FINAL' ? t('mk.quote.eng.PENDING') : t('mk.quote.eng.SURVEY'));
  if (eng?.note) para(`“${eng.note}”`, 8, font, GREY);

  heading(t('mk.pdf.important'));
  para(t('mk.pdf.importantText'), 8, font, GREY);

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const footer = `${q.quotation_number} v${v.version_no} · ${t('mk.pdf.page', { page: i + 1, pages: pages.length })}`;
    p.drawText(footer, { x: M, y: 28, size: 7.5, font, color: GREY });
    const note = t('mk.pdf.generated');
    p.drawText(note, { x: M + W - font.widthOfTextAtSize(note, 7.5), y: 28, size: 7.5, font, color: GREY });
  });
  return pdf.save();
}
