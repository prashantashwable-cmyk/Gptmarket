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
