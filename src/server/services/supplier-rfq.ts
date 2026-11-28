// Supplier requests for quotation (brief section 8). AIEC invites approved suppliers to quote for a
// component category; suppliers answer their own invitation; AIEC compares and awards or closes.
// An award never changes catalogue prices: the supplier submits the price through the approval flow.
import { z } from 'zod';
import { COMPONENT_CATEGORY } from '@/lib/enums';
import { AppError } from '@/lib/errors';
import { isoDateIST } from '@/lib/format';
import { zDate, zEnum, zInt, zMoney, zOptText, zText, zUuid } from '@/lib/validation';
import { audit, notifyCompany } from '../audit';
import { requireCompany, requirePerm, type Ctx } from '../ctx';
import { withCtx, type Rec } from '../db';
import { emitEvent } from './automation';

export const rfqSchema = z.object({
  categoryCode: zEnum(COMPONENT_CATEGORY), title: zText(200), requirements: zText(4000), quantity: zInt(1, 100000), dueDate: zDate,
  companyIds: z.array(zUuid).min(1, 'REQUIRED').max(20, 'TOO_LONG'),
});

/** Creates an RFQ and invites the selected suppliers, which must be approved or preferred and active. */
export async function createRfq(ctx: Ctx, input: z.infer<typeof rfqSchema>): Promise<string> {
  requirePerm(ctx, 'catalogue.approve');
  if (input.dueDate < isoDateIST()) throw new AppError('VALIDATION', undefined, { dueDate: 'INVALID_DATE' });
  return withCtx(ctx, async (tx) => {
    const ids = [...new Set(input.companyIds)];
    const ok = (await tx.one<{ n: number }>(
      `select count(*) as n from companies where id = any($1) and category in ('SUPPLIER','MANUFACTURER') and status = 'ACTIVE'
          and marketplace_status in ('APPROVED','PREFERRED')`, [ids])).n;
    if (ok !== ids.length) throw new AppError('SUPPLIER_NOT_ELIGIBLE');
    const rfq = await tx.one<{ id: string; rfq_number: string }>(
      `insert into supplier_rfqs (category_code, title, requirements, quantity, due_date, created_by) values ($1,$2,$3,$4,$5,$6) returning id, rfq_number`,
      [input.categoryCode, input.title, input.requirements, input.quantity, input.dueDate, ctx.userId]);
    for (const companyId of ids) {
      await tx.exec('insert into supplier_rfq_invites (rfq_id, company_id) values ($1,$2)', [rfq.id, companyId]);
      await notifyCompany(tx, companyId, 'SUPPLIER_RFQ_INVITED', { number: rfq.rfq_number }, '/partner/rfqs');
    }
    await audit(tx, ctx, 'supplier_rfq.create', 'supplier_rfq', rfq.id, { category: input.categoryCode, suppliers: ids.length });
    await emitEvent(tx, ctx, 'SUPPLIER_RFQ_SENT', `rfq-create:${rfq.id}`, { type: 'supplier_rfq', id: rfq.id }, { suppliers: ids.length });
    return rfq.id;
  });
}

export const rfqQuoteSchema = z.object({
  inviteId: zUuid, decision: zEnum(['QUOTE', 'DECLINE'] as const), unitPrice: zMoney.optional(), deliveryDays: zInt(0, 365).optional(),
  validUntil: zDate.optional(), note: zOptText(1000),
});
/** The invited supplier quotes (or declines) before the due date; a quote can be revised while the RFQ is open. */
export async function respondRfq(ctx: Ctx, input: z.infer<typeof rfqQuoteSchema>): Promise<void> {
  requirePerm(ctx, 'catalogue.manage');
  const companyId = requireCompany(ctx);
  await withCtx(ctx, async (tx) => {
    const v = await tx.one<Rec>(
      `select v.*, r.status as rfq_status, r.due_date, r.rfq_number from supplier_rfq_invites v join supplier_rfqs r on r.id = v.rfq_id
        where v.id = $1 and v.company_id = $2 for update of v`, [input.inviteId, companyId]);
    if (v.rfq_status !== 'OPEN' || !['INVITED', 'QUOTED'].includes(v.status)) throw new AppError('INVALID_TRANSITION');
    if (v.due_date < isoDateIST()) throw new AppError('RFQ_CLOSED');
    if (input.decision === 'DECLINE') {
      await tx.exec(`update supplier_rfq_invites set status = 'DECLINED', note = $2, responded_at = now(), responded_by = $3 where id = $1`, [v.id, input.note ?? null, ctx.userId]);
    } else {
      const missing: Record<string, string> = {};
      if (!input.unitPrice || Number(input.unitPrice) <= 0) missing.unitPrice = 'INVALID_AMOUNT';
      if (input.deliveryDays === undefined) missing.deliveryDays = 'REQUIRED';
      if (!input.validUntil || input.validUntil < isoDateIST()) missing.validUntil = 'INVALID_DATE';
      if (Object.keys(missing).length) throw new AppError('VALIDATION', undefined, missing);
      await tx.exec(
        `update supplier_rfq_invites set status = 'QUOTED', unit_price = $2, delivery_days = $3, valid_until = $4, note = $5, responded_at = now(), responded_by = $6 where id = $1`,
        [v.id, input.unitPrice, input.deliveryDays, input.validUntil, input.note ?? null, ctx.userId]);
    }
    await audit(tx, ctx, `supplier_rfq.${input.decision.toLowerCase()}`, 'supplier_rfq', v.rfq_id, { price: input.unitPrice ?? null }, companyId);
  });
}

export const rfqDecisionSchema = z.object({ id: zUuid, action: zEnum(['AWARD', 'CLOSE'] as const), inviteId: zUuid.optional(), note: zText(1000) });
/** AIEC awards one quoted supplier (others become not awarded) or closes the RFQ without an award. */
export async function decideRfq(ctx: Ctx, input: z.infer<typeof rfqDecisionSchema>): Promise<void> {
  requirePerm(ctx, 'catalogue.approve');
  await withCtx(ctx, async (tx) => {
    const r = await tx.one<Rec>('select * from supplier_rfqs where id = $1 for update', [input.id]);
    if (r.status !== 'OPEN') throw new AppError('INVALID_TRANSITION');
    let winner: Rec | null = null;
    if (input.action === 'AWARD') {
      if (!input.inviteId) throw new AppError('VALIDATION', undefined, { inviteId: 'REQUIRED' });
      winner = await tx.one<Rec>('select * from supplier_rfq_invites where id = $1 and rfq_id = $2', [input.inviteId, r.id]);
      if (winner.status !== 'QUOTED') throw new AppError('RFQ_NOT_QUOTED');
      if (winner.valid_until < isoDateIST()) throw new AppError('QUOTATION_EXPIRED');
    }
    await tx.exec(`update supplier_rfqs set status = $2, awarded_invite_id = $3, decision_note = $4, decided_by = $5, decided_at = now() where id = $1`,
      [r.id, input.action === 'AWARD' ? 'AWARDED' : 'CLOSED', winner?.id ?? null, input.note, ctx.userId]);
    const invites = await tx.query<Rec>('select id, company_id, status from supplier_rfq_invites where rfq_id = $1', [r.id]);
    for (const v of invites) {
      const next = winner && v.id === winner.id ? 'AWARDED' : v.status === 'QUOTED' ? 'NOT_AWARDED' : v.status;
      if (next !== v.status) await tx.exec('update supplier_rfq_invites set status = $2 where id = $1', [v.id, next]);
      const outcome = next === 'AWARDED' ? 'AWARDED' : winner ? 'NOT_AWARDED' : 'CLOSED';
      await notifyCompany(tx, v.company_id, 'SUPPLIER_RFQ_DECIDED', { number: r.rfq_number, status: outcome }, '/partner/rfqs');
    }
    await audit(tx, ctx, `supplier_rfq.${input.action.toLowerCase()}`, 'supplier_rfq', r.id, { winner: winner?.company_id ?? null, note: input.note });
  });
}

export async function listRfqsAdmin(ctx: Ctx) {
  requirePerm(ctx, 'catalogue.approve', 'market.view');
  return withCtx(ctx, async (tx) => {
    const rfqs = await tx.query<Rec>('select * from supplier_rfqs order by created_at desc limit 100');
    const invites = rfqs.length ? await tx.query<Rec>(
      `select v.*, c.legal_name as supplier from supplier_rfq_invites v join companies c on c.id = v.company_id where v.rfq_id = any($1)
        order by v.unit_price nulls last, c.legal_name`, [rfqs.map((r) => r.id)]) : [];
    const suppliers = await tx.query<Rec>(
      `select id, legal_name from companies where category in ('SUPPLIER','MANUFACTURER') and status = 'ACTIVE' and marketplace_status in ('APPROVED','PREFERRED') order by legal_name`);
    return { rfqs: rfqs.map((r) => ({ ...r, invites: invites.filter((v) => v.rfq_id === r.id) }) as Rec), suppliers };
  });
}

/** The supplier's own invitations (other suppliers' quotes are never visible). */
export async function listMyRfqs(ctx: Ctx) {
  requirePerm(ctx, 'catalogue.manage');
  const companyId = requireCompany(ctx);
  return withCtx(ctx, async (tx) => {
    const company = await tx.one<Rec>('select category from companies where id = $1', [companyId]);
    if (!['SUPPLIER', 'MANUFACTURER'].includes(company.category)) throw new AppError('NOT_A_SUPPLIER');
    return tx.query<Rec>(
    `select v.*, r.rfq_number, r.title, r.requirements, r.category_code, r.quantity, r.due_date, r.status as rfq_status
       from supplier_rfq_invites v join supplier_rfqs r on r.id = v.rfq_id where v.company_id = $1 order by r.created_at desc`, [companyId]);
  });
}
