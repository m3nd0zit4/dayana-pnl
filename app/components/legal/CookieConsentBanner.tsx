"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCookieConsent } from "../../context/CookieConsentContext";

type Toggle = {
  key: "analytics" | "marketing";
  title: string;
  detail: string;
};

const TOGGLES: Toggle[] = [
  {
    key: "analytics",
    title: "Analítica",
    detail:
      "Uso agregado del sitio con Vercel Analytics, Speed Insights y Google Analytics. Nos dice qué páginas sirven y cuáles no.",
  },
  {
    key: "marketing",
    title: "Publicidad",
    detail:
      "Meta Pixel y Google Ads. Permite medir qué anuncio trajo a cada persona y mostrar anuncios a quienes ya visitaron el sitio.",
  },
];

const CookieConsentBanner = () => {
  const pathname = usePathname();
  const { status, acceptAll, rejectAll, savePreferences } = useCookieConsent();
  const [customizing, setCustomizing] = useState(false);
  const [draft, setDraft] = useState({ analytics: false, marketing: false });

  if (pathname?.startsWith("/admin")) return null;
  if (status !== "unset") return null;

  // Minimalista (dueña): una tarjeta pequeña en la esquina que no tapa la página.
  return (
    <div
      role="dialog"
      aria-labelledby="cookie-consent-title"
      aria-describedby="cookie-consent-desc"
      className="pointer-events-none fixed bottom-0 left-0 z-[100] w-full p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:w-auto sm:p-4"
    >
      <div className="pointer-events-auto w-full max-w-[22rem] rounded-2xl border border-white/[0.1] bg-zinc-950/90 p-3.5 shadow-[0_8px_32px_color-mix(in_oklab,var(--color-black)_40%,transparent)] backdrop-blur-xl">
        <h2 id="cookie-consent-title" className="sr-only">
          Cookies
        </h2>
        <p id="cookie-consent-desc" className="font-[font1] text-[13px] leading-snug text-white/75">
          Usamos cookies para medir el sitio y nuestras campañas.{" "}
          <Link
            href="/cookies"
            className="text-linen underline decoration-linen/40 underline-offset-2 hover:text-white"
          >
            Más info
          </Link>
        </p>

        {customizing && (
          <div className="mt-3 flex flex-col gap-2 border-t border-white/[0.1] pt-3">
            {TOGGLES.map((toggle) => (
              <label key={toggle.key} className="flex cursor-pointer items-center gap-2" title={toggle.detail}>
                <input
                  type="checkbox"
                  checked={draft[toggle.key]}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      [toggle.key]: e.target.checked,
                    }))
                  }
                  className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-linen"
                />
                <span className="font-[font1] text-[13px] text-white/80">{toggle.title}</span>
              </label>
            ))}
          </div>
        )}

        <div className="mt-3 flex items-center gap-2">
          {customizing ? (
            <button
              type="button"
              onClick={() => savePreferences(draft)}
              className="font-[font1] rounded-full bg-linen px-3.5 py-1.5 text-[13px] font-medium text-zinc-950 transition-colors hover:bg-white"
            >
              Guardar
            </button>
          ) : (
            <button
              type="button"
              onClick={acceptAll}
              className="font-[font1] rounded-full bg-linen px-3.5 py-1.5 text-[13px] font-medium text-zinc-950 transition-colors hover:bg-white"
            >
              Aceptar
            </button>
          )}
          <button
            type="button"
            onClick={rejectAll}
            className="font-[font1] rounded-full px-3 py-1.5 text-[13px] text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            Solo necesarias
          </button>
          <button
            type="button"
            onClick={() => setCustomizing((v) => !v)}
            aria-expanded={customizing}
            className="font-[font1] ml-auto rounded-full px-2 py-1.5 text-[13px] text-white/55 underline-offset-2 transition-colors hover:text-white hover:underline"
          >
            {customizing ? "Cerrar" : "Elegir"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CookieConsentBanner;
