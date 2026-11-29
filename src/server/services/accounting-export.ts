// Accounting / GST exports for the chartered accountant (brief sections 12 and 14). Read-only CSV
// ledgers of AIEC Contract money: customer invoices with the GST split, verified receipts and
// refunds, supplier payments and partner payouts. Every export is written to the audit log.
import { z } from 'zod';
import type { TFunction } from '@/i18n';
import { toCsv } from '@/lib/csv';
import { AppError } from '@/lib/errors';
import { gstHeads } from '@/lib/gst';
import { zDate, zEnum } from '@/lib/validation';
import { audit, getSetting } from '../audit';
import { requirePerm, type Ctx } from '../ctx';
import { withCtx, type Rec } from '../db';

export const EXPORT_KINDS = ['SALES_INVOICES', 'RECEIPTS', 'SUPPLIER_PAYMENTS', 'PARTNER_PAYOUTS'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];
export const exportSchema = z.object({ kind: zEnum(EXPORT_KINDS), from: zDate, to: zDate });

const COLUMNS: Record<ExportKind, string[]> = {
  SALES_INVOICES: ['invoiceNo', 'invoiceDate', 'status', 'supplyType', 'customer', 'buyerGstin', 'buyerAddress', 'customerType', 'orderNo', 'projectNo', 'milestone', 'placeOfSupply',
    'taxable', 'gstRate', 'cgst', 'sgst', 'igst', 'gstTotal', 'invoiceTotal', 'cancelReason'],
  RECEIPTS: ['date', 'entryType', 'invoiceNo', 'customer', 'orderNo', 'mode', 'reference', 'amount', 'note'],
  SUPPLIER_PAYMENTS: ['date', 'supplier', 'gstin', 'poNo', 'orderNo', 'reference', 'amount'],
  PARTNER_PAYOUTS: ['date', 'partner', 'gstin', 'orderNo', 'projectNo', 'milestone', 'reference', 'amount'],
};
const PERMISSION: Record<ExportKind, 'payment.reconcile' | 'payout.approve'> = {
  SALES_INVOICES: 'payment.reconcile', RECEIPTS: 'payment.reconcile', SUPPLIER_PAYMENTS: 'payout.approve', PARTNER_PAYOUTS: 'payout.approve',
};

export function canExport(ctx: Ctx, kind: ExportKind): boolean {
  return ctx.permissions.has(PERMISSION[kind]);
}

/** Builds one ledger for an inclusive date range (at most one year). Headers and codes are in the reader's language. */
export async function buildAccountingExport(ctx: Ctx, input: z.infer<typeof exportSchema>, t: TFunction): Promise<{ filename: string; csv: string; rows: number }> {
  requirePerm(ctx, PERMISSION[input.kind]);
  if (input.from > input.to) throw new AppError('VALIDATION', undefined, { to: 'INVALID_DATE' });
  if ((Date.parse(input.to) - Date.parse(input.from)) / 86_400_000 > 366) throw new AppError('EXPORT_RANGE_TOO_LONG');
  return withCtx(ctx, async (tx) => {
    const range = [input.from, input.to];
    let rows: unknown[][] = [];
    if (input.kind === 'SALES_INVOICES') {
      const state = await getSetting(tx, 'gst_registration_state');
      const list = await tx.query<Rec>(
        `select i.invoice_number, i.issue_date, i.status, coalesce(i.buyer_name, c.name) as customer, i.buyer_gstin, i.buyer_address, c.customer_type, o.order_number, p.project_number, m.name as milestone,
                z.state as place_of_supply, i.taxable_amount, i.gst_percent, i.gst_amount, i.total_amount, i.cancel_reason
           from customer_invoices i join customers c on c.id = i.customer_id join orders o on o.id = i.order_id
           left join projects p on p.id = i.project_id left join project_milestones m on m.id = i.milestone_id
           left join leads l on l.id = o.lead_id left join zones z on z.id = l.zone_id
          where i.issue_date between $1 and $2 order by i.issue_date, i.invoice_number`, range);
      rows = list.map((r) => {
        const heads = gstHeads(r.gst_amount, state, r.place_of_supply ?? '');
        return [r.invoice_number, r.issue_date, t(`e.customerInvoiceStatus.${r.status}`), r.buyer_gstin ? 'B2B' : 'B2C', r.customer, r.buyer_gstin, r.buyer_address, r.customer_type ? t(`e.customerType.${r.customer_type}`) : '',
          r.order_number, r.project_number, r.milestone, r.place_of_supply, r.taxable_amount, r.gst_percent,
          heads?.cgst ?? '', heads?.sgst ?? '', heads?.igst ?? '', r.gst_amount, r.total_amount, r.cancel_reason];
      });
    } else if (input.kind === 'RECEIPTS') {
      const list = await tx.query<Rec>(
        `select * from (
           select p.paid_on as date, 'PAYMENT' as entry, i.invoice_number, c.name as customer, o.order_number, p.payment_mode, p.reference, p.amount::text as amount, null as note
             from customer_payments p join customer_invoices i on i.id = p.invoice_id join customers c on c.id = p.customer_id join orders o on o.id = p.order_id
            where p.status = 'VERIFIED' and p.paid_on between $1 and $2
           union all
           select (r.created_at at time zone 'Asia/Kolkata')::date, 'REFUND', i.invoice_number, c.name, o.order_number, p.payment_mode, r.reference, (-r.amount)::text, r.reason
             from customer_refunds r join customer_payments p on p.id = r.payment_id join customer_invoices i on i.id = p.invoice_id
             join customers c on c.id = p.customer_id join orders o on o.id = r.order_id
            where (r.created_at at time zone 'Asia/Kolkata')::date between $1 and $2) x
          order by date, invoice_number`, range);
      rows = list.map((r) => [r.date, t(`mk.acct.entry.${r.entry}`), r.invoice_number, r.customer, r.order_number, t(`e.customerPaymentMode.${r.payment_mode}`), r.reference, r.amount, r.note]);
    } else if (input.kind === 'SUPPLIER_PAYMENTS') {
      const list = await tx.query<Rec>(
        `select s.paid_on, c.legal_name, c.gstin, po.po_number, po.order_number, s.reference, s.amount
           from supplier_payments s join supplier_purchase_orders po on po.id = s.po_id join companies c on c.id = s.company_id
          where s.paid_on between $1 and $2 order by s.paid_on, po.po_number`, range);
      rows = list.map((r) => [r.paid_on, r.legal_name, r.gstin, r.po_number, r.order_number, r.reference, r.amount]);
    } else {
      const list = await tx.query<Rec>(
        `select pp.paid_on, c.legal_name, c.gstin, o.order_number, p.project_number, m.name as milestone, pp.paid_reference, pp.amount
           from partner_payouts pp join companies c on c.id = pp.company_id join orders o on o.id = pp.order_id
           left join projects p on p.id = pp.project_id left join project_milestones m on m.id = pp.milestone_id
          where pp.status = 'PAID' and pp.paid_on between $1 and $2 order by pp.paid_on, o.order_number`, range);
      rows = list.map((r) => [r.paid_on, r.legal_name, r.gstin, r.order_number, r.project_number, r.milestone, r.paid_reference, r.amount]);
    }
    await audit(tx, ctx, 'accounting.export', 'accounting_export', null, { kind: input.kind, from: input.from, to: input.to, rows: rows.length });
    const header = COLUMNS[input.kind].map((c) => t(`mk.acct.col.${c}`));
    return { filename: `aiec-${input.kind.toLowerCase().replace(/_/g, '-')}-${input.from}-to-${input.to}.csv`, csv: toCsv(header, rows), rows: rows.length };
  });
}

/** What the export screen needs: the ledgers this user may download and the configured GST state. */
export async function getExportSetup(ctx: Ctx): Promise<{ kinds: ExportKind[]; gstState: string }> {
  const kinds = EXPORT_KINDS.filter((k) => canExport(ctx, k));
  if (!kinds.length) throw new AppError('FORBIDDEN');
  return withCtx(ctx, async (tx) => ({ kinds, gstState: await getSetting(tx, 'gst_registration_state') }));
}
