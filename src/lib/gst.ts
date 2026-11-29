import { fromPaise, toPaise } from './commission';

/**
 * Splits the GST of an invoice into CGST + SGST (supply within the registration state) or IGST
 * (supply to another state). Returns null while AIEC's GST registration state is not configured,
 * so no split is ever guessed.
 */
export function gstHeads(gstAmount: string, registrationState: string, placeOfSupply: string): { cgst: string; sgst: string; igst: string } | null {
  const home = registrationState.trim().toLowerCase();
  if (!home || !placeOfSupply.trim()) return null;
  const gst = toPaise(gstAmount);
  if (home !== placeOfSupply.trim().toLowerCase()) return { cgst: '0.00', sgst: '0.00', igst: fromPaise(gst) };
  const cgst = gst / 2n; // integer paise; any odd paisa goes to SGST so the heads always add up
  return { cgst: fromPaise(cgst), sgst: fromPaise(gst - cgst), igst: '0.00' };
}

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_SHAPE = /^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** GSTIN check: 2-digit state code, PAN, entity number, "Z" and the mod-36 check character. */
export function isValidGstin(value: string): boolean {
  const g = value.trim().toUpperCase();
  if (!GSTIN_SHAPE.test(g)) return false;
  const state = Number(g.slice(0, 2));
  if (state < 1 || state > 38) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GSTIN_CHARS.indexOf(g[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36] === g[14];
}
