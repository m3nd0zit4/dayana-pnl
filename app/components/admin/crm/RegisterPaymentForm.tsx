"use client";

import { useMemo, useState } from "react";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/app/components/ui/input-group";
import { Label } from "@/app/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group";
import { useCrm } from "./CrmProvider";
import { formatMoneyMinor, majorToMinor, minorToMajor } from "@/lib/crm/money";
import { paymentProviderLabel } from "@/lib/crm/payment-labels";

const PAYMENT_METHODS = [
  { id: "transfer", label: "Transferencia" },
  { id: "cash", label: "Efectivo" },
  { id: "paypal", label: "PayPal" },
  { id: "nequi", label: "Nequi / Daviplata" },
  { id: "other", label: "Otro" },
] as const;

// COP se guarda en pesos completos (sin centavos) — ver CLAUDE.md. Los
// montos rápidos y el redondeo de minor units dependen de la moneda: mezclar
// escalas (mostrar/registrar montos USD para un servicio en COP) generaba
// pagos sin relación real con el precio del servicio.
const FALLBACK_AMOUNTS_USD = [60, 80, 100, 120, 150, 200];
const FALLBACK_AMOUNTS_COP = [50000, 100000, 150000, 200000, 280000, 350000];

export type RegisteredPayment = {
  id: string;
  amountMinor: number;
  currency: string;
  status: string;
  provider: string;
  providerOrderId?: string | null;
};

export type RegisterPaymentFormProps = {
  /**
   * El servicio al que se imputa el pago. `null` cuando todavía no existe: se
   * crea con `ensureEnrollment` justo al pedir el código, no antes, para no
   * dejar servicios a medias si se cierra el diálogo sin llegar a pagar.
   */
  enrollmentId: string | null;
  ensureEnrollment?: () => Promise<string | null>;
  productTitle: string;
  contactName: string;
  suggestedAmountMinor?: number | null;
  currency?: string;
  /** Si la moneda no viene dada por un servicio existente, se elige aquí. */
  allowCurrencyChoice?: boolean;
  onSuccess?: (payment: RegisteredPayment) => void;
  /** Cierra o vuelve atrás, según quién lo pinte. */
  onCancel: () => void;
  cancelLabel?: string;
  /**
   * Lo que ya se sabe del pago (un comprobante de WhatsApp que leyó la IA):
   * el monto y la referencia arrancan llenos. El monto solo si es de la misma
   * moneda.
   */
  prefill?: PaymentPrefill;
};

export type PaymentPrefill = {
  amountMinor?: number | null;
  currency?: string | null;
  reference?: string | null;
  /** De dónde sale, para que se vea: «Monto leído del comprobante». */
  note?: string;
};

/** Un pago de la página que entró sin identificar (lo devuelve el servidor con `UNIDENTIFIED_MATCH`). */
type UnidentifiedPayment = {
  id: string;
  provider: string;
  amountMinor: number;
  currency: string;
  paidAt: string | null;
  payerName: string | null;
  payerEmail: string | null;
};

/** El pago con el que ese taller ya figura pagado (lo devuelve el servidor con `ALREADY_PAID`). */
type PaidWith = { provider: string; amountMinor: number; currency: string; paidAt: string | null };

const paidWithLabel = (p: PaidWith): string =>
  [
    paymentProviderLabel(p.provider),
    `${formatMoneyMinor(p.amountMinor, p.currency)} ${p.currency}`,
    p.paidAt ? new Date(p.paidAt).toLocaleDateString("es-CO", { day: "numeric", month: "short" }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

export const formatMajor = (minor: number, currency: string) => {
  const major = minorToMajor(minor, currency);
  return currency === "COP" ? String(Math.round(major)) : major.toFixed(2);
};

/**
 * El formulario de un pago manual: monto, método, referencia y el código de
 * verificación que se envía por correo.
 *
 * Lo pintan el flujo de «Registrar pago» (Pagos, ficha del contacto,
 * Membresías) y el detalle de un servicio. Antes era un modal completo que
 * sólo sabía trabajar con un servicio ya elegido, y por eso no se podía
 * registrar un pago desde la pantalla de Pagos.
 */
const RegisterPaymentForm = ({
  enrollmentId: initialEnrollmentId,
  ensureEnrollment,
  productTitle,
  contactName,
  suggestedAmountMinor,
  currency: initialCurrency = "USD",
  allowCurrencyChoice = false,
  onSuccess,
  onCancel,
  cancelLabel = "Cancelar",
  prefill,
}: RegisterPaymentFormProps) => {
  const { toast, role } = useCrm();
  const [enrollmentId, setEnrollmentId] = useState(initialEnrollmentId);
  const [currency, setCurrency] = useState(initialCurrency);
  const suggestedDisplay =
    suggestedAmountMinor && suggestedAmountMinor > 0
      ? formatMajor(suggestedAmountMinor, currency)
      : null;
  const prefillDisplay =
    prefill?.amountMinor && prefill.amountMinor > 0 && prefill.currency === currency
      ? formatMajor(prefill.amountMinor, currency)
      : null;
  const [amountInput, setAmountInput] = useState(prefillDisplay ?? suggestedDisplay ?? "");
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]["id"]>("transfer");
  const [reference, setReference] = useState(prefill?.reference?.trim().slice(0, 120) ?? "");
  const [busy, setBusy] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [sendingCode, setSendingCode] = useState(false);
  // Ese taller ya está pagado: no se registra salvo que Dayana diga que es otro pago.
  const [alreadyPaid, setAlreadyPaid] = useState<PaidWith | null>(null);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  // Pagos de la página sin identificar del mismo producto (dueña, 30-nov: casi siempre son este mismo).
  const [unidentified, setUnidentified] = useState<UnidentifiedPayment[] | null>(null);
  const [linking, setLinking] = useState<string | null>(null);

  /** «Es este mismo»: el pago de la página se une a esta persona y no se registra otro. */
  const linkUnidentified = async (p: UnidentifiedPayment) => {
    if (!enrollmentId) return;
    setLinking(p.id);
    const res = await fetch("/api/admin/payments/manual/link-unidentified", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enrollmentId, paymentId: p.id }),
    }).catch(() => null);
    setLinking(null);
    if (!res?.ok) {
      toast("No se pudo unir ese pago. Recarga y vuelve a intentarlo.", "error");
      return;
    }
    toast(`Listo: el pago de la página quedó a nombre de ${contactName || "esta persona"}. No se registró otro.`);
    onSuccess?.({ id: p.id, amountMinor: p.amountMinor, currency: p.currency, status: "APPROVED", provider: p.provider });
  };

  const quickAmounts = useMemo(() => {
    const fallback = currency === "COP" ? FALLBACK_AMOUNTS_COP : FALLBACK_AMOUNTS_USD;
    const set = new Set<number>(fallback);
    if (suggestedAmountMinor && suggestedAmountMinor > 0) {
      set.add(
        currency === "COP" ? Math.round(suggestedAmountMinor) : suggestedAmountMinor / 100
      );
    }
    return [...set].sort((a, b) => a - b).slice(0, 6);
  }, [suggestedAmountMinor, currency]);

  const requestCode = async (duplicateOk = allowDuplicate) => {
    setSendingCode(true);
    let id = enrollmentId;
    if (!id && ensureEnrollment) {
      id = await ensureEnrollment();
      if (!id) {
        setSendingCode(false);
        return;
      }
      setEnrollmentId(id);
    }
    if (!id) {
      setSendingCode(false);
      return;
    }

    const res = await fetch("/api/admin/payments/manual/request-code", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enrollmentId: id, ...(duplicateOk ? { allowDuplicate: true } : {}) }),
    });
    setSendingCode(false);

    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      paidWith?: PaidWith;
      via?: string[];
      unidentified?: UnidentifiedPayment[];
    };
    if (data.error === "ALREADY_PAID" && data.paidWith) {
      setAlreadyPaid(data.paidWith);
      return;
    }
    if (data.error === "UNIDENTIFIED_MATCH" && data.unidentified?.length) {
      setUnidentified(data.unidentified);
      return;
    }
    if (!res.ok) {
      toast(
        data.error === "rate_limited"
          ? "Demasiados códigos solicitados — espera unos minutos"
          : "No se pudo enviar el código de verificación",
        "error"
      );
      return;
    }

    // «Es otro pago» cuenta solo cuando el código salió: si falló, el aviso sigue ahí.
    if (duplicateOk) setAllowDuplicate(true);
    setOtpSent(true);
    setOtpCode("");
    toast(
      data.via?.includes("push") && data.via.includes("email")
        ? "Código enviado — llega al correo de verificación y como aviso al celular de la dueña"
        : data.via?.includes("push")
          ? "El correo no salió: el código llegó como aviso al celular de la dueña"
          : "Código enviado — revisa el correo de verificación"
    );
  };

  const submit = async () => {
    const amount = Number.parseFloat(amountInput.replace(",", "."));
    if (!Number.isFinite(amount) || amount <= 0) {
      toast("Ingresa un monto válido", "error");
      return;
    }
    if (!otpCode.trim()) {
      toast("Ingresa el código de verificación", "error");
      return;
    }
    if (!enrollmentId) return;

    const methodLabel = PAYMENT_METHODS.find((m) => m.id === method)?.label ?? "Manual";
    const ref = reference.trim() || methodLabel;

    setBusy(true);
    const res = await fetch("/api/admin/payments/manual", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        enrollmentId,
        currency,
        amountMinor: majorToMinor(amount, currency),
        reference: ref,
        code: otpCode.trim(),
        ...(allowDuplicate ? { allowDuplicate: true } : {}),
      }),
    });
    setBusy(false);

    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      maxAmountMinor?: number;
      payment?: RegisteredPayment;
      paidWith?: PaidWith;
      unidentified?: UnidentifiedPayment[];
    };

    if (data.error === "ALREADY_PAID" && data.paidWith) {
      setAlreadyPaid(data.paidWith);
      setOtpSent(false);
      setOtpCode("");
      return;
    }
    if (data.error === "UNIDENTIFIED_MATCH" && data.unidentified?.length) {
      setUnidentified(data.unidentified);
      setOtpSent(false);
      setOtpCode("");
      return;
    }

    if (!res.ok) {
      const messages: Record<string, string> = {
        ACTIVE_THERAPY_EXISTS: "Este contacto ya tiene otra terapia activa",
        invalid_code: "Código incorrecto",
        expired_code: "El código venció o no se ha solicitado — pide uno nuevo",
        too_many_attempts: "Demasiados intentos — solicita un código nuevo",
        AMOUNT_EXCEEDS_SERVICE_PRICE:
          data.maxAmountMinor != null
            ? `El monto no puede superar el precio del servicio ($${formatMajor(data.maxAmountMinor, currency)} ${currency})`
            : "El monto no puede superar el precio del servicio",
      };
      toast(messages[data.error ?? ""] ?? "No se pudo registrar el pago", "error");
      if (data.error === "expired_code" || data.error === "too_many_attempts") {
        setOtpSent(false);
        setOtpCode("");
      }
      return;
    }

    if (data.payment) {
      toast({
        title: "Pago registrado",
        message: `$${formatMajor(majorToMinor(amount, currency), currency)} ${currency} · el servicio queda activo.`,
        variant: "success",
      });
      onSuccess?.(data.payment);
    }
  };

  const quickAmountLabel = (n: number) =>
    currency === "COP" ? n.toLocaleString("es-CO") : n.toFixed(0);
  const quickAmountValue = (n: number) => (currency === "COP" ? String(n) : n.toFixed(2));

  return (
    <div className="space-y-4 text-sm">
      <div className="rounded-xl border border-border bg-secondary/25 px-4 py-3">
        <p className="font-medium">{productTitle}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{contactName}</p>
        {suggestedDisplay && (
          <p className="mt-2 text-xs text-primary">
            Precio del servicio: ${suggestedDisplay} {currency}
          </p>
        )}
        {prefillDisplay && (
          <p className="mt-1 text-xs text-muted-foreground">
            {prefill?.note ?? "Monto leído"}: ${prefillDisplay} {currency}
          </p>
        )}
      </div>

      {alreadyPaid && !allowDuplicate ? (
        <div role="alert" className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3">
          <p className="font-medium">Este taller ya está pagado</p>
          <p className="text-xs text-muted-foreground">
            {contactName || "Esta persona"} ya lo pagó ({paidWithLabel(alreadyPaid)}) y está inscrita. Si el comprobante es de
            ese mismo pago, no hay nada que registrar.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void requestCode(true)}
              disabled={sendingCode}
            >
              Es otro pago: registrarlo igual
            </Button>
            <Button type="button" size="sm" onClick={onCancel}>
              Es el mismo: no registrar
            </Button>
          </div>
        </div>
      ) : null}

      {unidentified && !allowDuplicate ? (
        <div role="alert" className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3">
          <p className="font-medium">¿Es este pago de la página?</p>
          <p className="text-xs text-muted-foreground">
            Entró por la página un pago de este mismo producto que quedó sin identificar (la persona no dejó sus datos). Si es
            el de {contactName || "esta persona"}, únelo y no registres otro: así no se cuenta dos veces.
          </p>
          <ul className="space-y-2">
            {unidentified.map((u) => (
              <li key={u.id} className="flex flex-col gap-2 rounded-lg border border-border bg-background p-2 sm:flex-row sm:items-center">
                <span className="min-w-0 flex-1 text-sm">
                  {paidWithLabel({ provider: u.provider, amountMinor: u.amountMinor, currency: u.currency, paidAt: u.paidAt })}
                  {u.payerName || u.payerEmail ? (
                    <span className="block truncate text-xs text-muted-foreground">
                      {[u.payerName, u.payerEmail].filter(Boolean).join(" · ")}
                    </span>
                  ) : null}
                </span>
                <Button type="button" size="sm" disabled={linking !== null} onClick={() => void linkUnidentified(u)}>
                  {linking === u.id ? "Uniendo…" : "Es este: unirlo"}
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex justify-end">
            <Button type="button" variant="outline" size="sm" onClick={() => void requestCode(true)} disabled={sendingCode}>
              Es otro pago: registrarlo igual
            </Button>
          </div>
        </div>
      ) : null}

      {allowCurrencyChoice && !otpSent ? (
        <div>
          <Label className="mb-2">Moneda</Label>
          <ToggleGroup
            value={[currency]}
            onValueChange={(v) => {
              if (!v[0]) return;
              setCurrency(v[0]);
              setAmountInput("");
            }}
          >
            <ToggleGroupItem value="COP" className="rounded-full">COP</ToggleGroupItem>
            <ToggleGroupItem value="USD" className="rounded-full">USD</ToggleGroupItem>
          </ToggleGroup>
        </div>
      ) : null}

      <div>
        <Label className="mb-2">Monto rápido ({currency})</Label>
        <ToggleGroup
          value={amountInput ? [amountInput] : []}
          onValueChange={(v) => v[0] && setAmountInput(v[0])}
          className="flex-wrap"
        >
          {quickAmounts.map((n) => (
            <ToggleGroupItem key={n} value={quickAmountValue(n)} className="rounded-full">
              ${quickAmountLabel(n)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="reg-pay-amount">Monto ({currency})</Label>
        <InputGroup>
          <InputGroupAddon>$</InputGroupAddon>
          <InputGroupInput
            id="reg-pay-amount"
            type="text"
            inputMode="decimal"
            placeholder={currency === "COP" ? "280000" : "80.00"}
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            disabled={busy}
            autoFocus
          />
        </InputGroup>
      </div>

      <div>
        <Label className="mb-2">Método</Label>
        <ToggleGroup
          value={[method]}
          onValueChange={(v) => v[0] && setMethod(v[0] as typeof method)}
          className="flex-wrap"
        >
          {PAYMENT_METHODS.map((m) => (
            <ToggleGroupItem key={m.id} value={m.id} className="rounded-full">
              {m.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="reg-pay-ref">Referencia (opcional)</Label>
        <Input
          id="reg-pay-ref"
          placeholder="Ej. comprobante, últimos dígitos, nota breve…"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          disabled={busy}
        />
      </div>

      <p className="text-xs text-muted-foreground">
        Al guardar, el pago queda aprobado y el servicio pasa a{" "}
        <strong className="font-medium text-foreground">Activo</strong>{" "}
        automáticamente (si no hay otra terapia activa).
      </p>

      {otpSent && (
        <div className="space-y-1.5 rounded-xl border border-primary/30 bg-primary/5 p-3">
          <Label htmlFor="reg-pay-otp">Código de verificación</Label>
          <p className="text-xs text-muted-foreground">
            {role === "OWNER"
              ? "Te llegó un código de 6 dígitos al correo de verificación."
              : "Se envió un código de 6 dígitos por correo — pídeselo a Dayana para confirmar el pago."}
          </p>
          <Input
            id="reg-pay-otp"
            inputMode="numeric"
            placeholder="123456"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value)}
            disabled={busy}
            autoFocus
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="px-0 text-xs"
            onClick={() => void requestCode()}
            disabled={sendingCode}
          >
            {sendingCode ? "Reenviando…" : "Reenviar código"}
          </Button>
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={onCancel} disabled={busy || sendingCode}>
          {cancelLabel}
        </Button>
        {otpSent ? (
          <Button
            onClick={() => void submit()}
            disabled={busy || !amountInput.trim() || !otpCode.trim()}
          >
            {busy ? "Guardando…" : "Confirmar y registrar"}
          </Button>
        ) : (
          <Button
            onClick={() => void requestCode()}
            disabled={
              sendingCode || !amountInput.trim() || ((alreadyPaid !== null || unidentified !== null) && !allowDuplicate)
            }
          >
            {sendingCode ? "Enviando código…" : "Enviar código de verificación"}
          </Button>
        )}
      </div>
    </div>
  );
};

export default RegisterPaymentForm;
