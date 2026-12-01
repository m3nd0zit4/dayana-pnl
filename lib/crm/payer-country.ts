/**
 * El país de quien pagó, para arrancar ahí el teléfono del formulario de `/pago/exito`:
 * `payerCountryIso` si el pago lo guardó, si no el de la orden de PayPal
 * (`payer.address.country_code`) o el de Mercado Pago (`payer.address.country` / `additional_info.payer`).
 * Null si no hay uno de dos letras.
 */
export const payerCountryOf = (p: { payerCountryIso: string | null; rawPayload: unknown }): string | null => {
  const iso = (v: unknown) => (typeof v === "string" && /^[A-Za-z]{2}$/.test(v.trim()) ? v.trim().toUpperCase() : null);
  if (iso(p.payerCountryIso)) return iso(p.payerCountryIso);
  const raw = (p.rawPayload ?? {}) as {
    payer?: { address?: { country_code?: unknown; country?: unknown } };
    additional_info?: { payer?: { address?: { country?: unknown } } };
  };
  return iso(raw.payer?.address?.country_code) ?? iso(raw.payer?.address?.country) ?? iso(raw.additional_info?.payer?.address?.country) ?? null;
};
