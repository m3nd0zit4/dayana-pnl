"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Search } from "lucide-react";
import {
  COUNTRY_OPTIONS_GROUPED,
  formatCountryLabel,
  getCountryByIso,
  PRIORITY_COUNTRY_COUNT,
} from "@/lib/countries";

const PANEL_Z = 120;
const PANEL_GAP = 4;
const LIST_MAX_HEIGHT = 260;
const SEARCH_BAR_HEIGHT = 44;

type Props = {
  id?: string;
  label?: string;
  value: string;
  onChange: (iso2: string) => void;
  disabled?: boolean;
  /** Light theme for use on a light/cream surface (default is the dark checkout theme). */
  light?: boolean;
  /**
   * Paleta de tokens, para superficies que **siguen el tema** (el portal y las
   * páginas de acceso). `light` y la variante oscura son dos paletas fijas: la
   * primera asume fondo crema y la segunda fondo tinta, así que en un portal
   * que puede estar en claro u oscuro una de las dos siempre queda ilegible —
   * era el caso de "País del número" en el alta de cuenta con el sistema en
   * oscuro.
   */
  themed?: boolean;
  /** Bandera de cada país (SVG propios en `public/flags`; el emoji no se ve en Windows). */
  flags?: boolean;
  /** Clases del botón en lugar de las de la paleta (para igualarlo a los otros campos del formulario). */
  triggerClassName?: string;
  /** Clases de la etiqueta en lugar de las de la paleta. */
  labelClassName?: string;
};

/** La bandera de un país (ISO-2), si tenemos su archivo. */
const Flag = ({ iso }: { iso: string }) =>
  /^[A-Z]{2}$/.test(iso) ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/flags/${iso}.svg`}
      alt=""
      aria-hidden="true"
      width={21}
      height={14}
      loading="lazy"
      className="h-3.5 w-[21px] shrink-0 rounded-[2px] object-cover shadow-[0_0_0_1px_color-mix(in_oklab,var(--color-black)_10%,transparent)]"
      onError={(e) => {
        e.currentTarget.style.display = "none";
      }}
    />
  ) : null;

const CheckoutCountrySelect = ({
  id: idProp,
  label = "País del número",
  value,
  onChange,
  disabled = false,
  light = false,
  themed = false,
  flags = false,
  triggerClassName,
  labelClassName,
}: Props) => {
  const autoId = useId();
  const id = idProp ?? autoId;

  const C = themed
    ? {
        label: "text-foreground/65",
        trigger: "border-input bg-muted/60 text-foreground",
        triggerOpen: "border-foreground/35 ring-1 ring-foreground/10",
        panel: "border-border bg-popover shadow-[0_16px_48px_color-mix(in_oklab,var(--color-black)_18%,transparent)]",
        searchBorder: "border-border",
        icon: "text-foreground/40",
        searchInput: "text-foreground placeholder:text-muted-foreground",
        empty: "text-muted-foreground",
        divider: "border-border",
        item: "text-foreground/80 hover:bg-foreground/[0.05]",
        itemSel: "bg-terracotta/15 text-terracotta",
        hint: "text-muted-foreground",
      }
    : light
    ? {
        label: "text-black/55",
        trigger: "border-black/15 bg-black/[0.03] text-black",
        triggerOpen: "border-black/35 ring-1 ring-black/10",
        panel: "border-black/10 bg-white shadow-[0_16px_48px_color-mix(in_oklab,var(--color-black)_18%,transparent)]",
        searchBorder: "border-black/10",
        icon: "text-black/40",
        searchInput: "text-black placeholder:text-black/35",
        empty: "text-black/45",
        divider: "border-black/10",
        item: "text-black/80 hover:bg-black/[0.05]",
        itemSel: "bg-terracotta/15 text-terracotta",
        hint: "text-black/40",
      }
    : {
        label: "text-white/50",
        trigger: "border-linen/20 bg-black/40 text-white",
        triggerOpen: "border-linen/40 ring-1 ring-linen/20",
        panel: "border-linen/20 bg-ink shadow-[0_16px_48px_color-mix(in_oklab,var(--color-black)_55%,transparent)]",
        searchBorder: "border-linen/15",
        icon: "text-white/40",
        searchInput: "text-white placeholder:text-white/35",
        empty: "text-white/45",
        divider: "border-linen/10",
        item: "text-white/85 hover:bg-white/5",
        itemSel: "bg-linen/15 text-linen",
        hint: "text-white/45",
      };
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
    listHeight: number;
  } | null>(null);

  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const options = useMemo(
    () =>
      COUNTRY_OPTIONS_GROUPED().map((c) => ({
        value: c.iso2,
        label: c.name,
        hint: c.dialCode,
      })),
    []
  );

  const selected = getCountryByIso(value);
  const display = selected
    ? `${selected.name} (${selected.dialCode})`
    : value
      ? formatCountryLabel(value)
      : "Selecciona un país";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        o.hint.toLowerCase().includes(q) ||
        o.hint.replace("+", "").includes(q.replace("+", ""))
    );
  }, [options, query]);

  const listOptions = query.trim() ? filtered : options;

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const estimatedHeight = LIST_MAX_HEIGHT + SEARCH_BAR_HEIGHT;
    const spaceBelow = window.innerHeight - rect.bottom - PANEL_GAP;
    const spaceAbove = rect.top - PANEL_GAP;
    const openUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const listHeight = Math.max(
      140,
      Math.min(
        LIST_MAX_HEIGHT,
        openUp ? spaceAbove - PANEL_GAP - SEARCH_BAR_HEIGHT : spaceBelow - PANEL_GAP - SEARCH_BAR_HEIGHT
      )
    );

    setPosition({
      left: rect.left,
      width: rect.width,
      listHeight,
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + PANEL_GAP }
        : { top: rect.bottom + PANEL_GAP }),
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => updatePosition();
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const pick = (next: string) => {
    setOpen(false);
    setQuery("");
    if (next !== value) onChange(next);
  };

  const panel =
    open && position ? (
      <div
        ref={panelRef}
        className={`checkout-country-panel rounded-lg border ${C.panel} flex flex-col overflow-hidden`}
        style={{
          position: "fixed",
          left: position.left,
          width: position.width,
          top: position.top,
          bottom: position.bottom,
          zIndex: PANEL_Z,
          height: position.listHeight + SEARCH_BAR_HEIGHT,
        }}
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
      >
        <div className={`flex shrink-0 items-center gap-2 border-b ${C.searchBorder} px-3 py-2 h-11`}>
          <Search className={`size-4 shrink-0 ${C.icon}`} aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar país o prefijo…"
            autoFocus
            className={`w-full bg-transparent font-[font1] text-sm ${C.searchInput} outline-none`}
          />
        </div>
        <ul
          className="checkout-country-list min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain touch-pan-y py-1"
          role="listbox"
          style={{ height: position.listHeight, maxHeight: position.listHeight }}
        >
          {query.trim() !== "" && filtered.length === 0 && (
            <li className={`px-3 py-2 font-[font1] text-sm ${C.empty}`}>
              Sin coincidencias
            </li>
          )}
          {listOptions.map((o, i) => (
            <li key={o.value}>
              {query.trim() === "" && i === PRIORITY_COUNTRY_COUNT ? (
                <div className={`my-1 border-t ${C.divider}`} aria-hidden />
              ) : null}
              <button
                type="button"
                role="option"
                aria-selected={value === o.value}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left font-[font1] text-sm transition-colors ${
                  value === o.value ? C.itemSel : C.item
                }`}
                onClick={() => pick(o.value)}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {flags ? <Flag iso={o.value.toUpperCase()} /> : null}
                  <span className="truncate">{o.label}</span>
                </span>
                <span className={`shrink-0 font-mono text-xs ${C.hint}`}>
                  {o.hint}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  return (
    <div ref={wrapRef} className="block">
      <span className={labelClassName ?? `font-[font1] text-xs ${C.label} mb-1 block`}>{label}</span>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={
          triggerClassName
            ? `flex w-full items-center justify-between gap-2 text-left disabled:opacity-50 ${triggerClassName}`
            : `flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-left font-[font1] text-sm transition-colors disabled:opacity-50 ${C.trigger} ${
                open ? C.triggerOpen : ""
              }`
        }
        onClick={() => !disabled && setOpen((o) => !o)}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          {flags && selected ? <Flag iso={selected.iso2.toUpperCase()} /> : null}
          <span className="truncate">{display}</span>
        </span>
        <ChevronDown
          className={`size-4 shrink-0 ${C.icon} transition-transform ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden
        />
      </button>

      {typeof document !== "undefined" && panel
        ? createPortal(panel, document.body)
        : null}

      <style jsx global>{`
        .checkout-country-list {
          -webkit-overflow-scrolling: touch;
          scrollbar-width: thin;
          scrollbar-color: color-mix(in oklab, var(--color-linen) 45%, transparent) rgba(255, 255, 255, 0.06);
        }
        .checkout-country-list::-webkit-scrollbar {
          width: 8px;
        }
        .checkout-country-list::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.06);
          border-radius: 999px;
          margin: 4px 0;
        }
        .checkout-country-list::-webkit-scrollbar-thumb {
          background: color-mix(in oklab, var(--color-linen) 45%, transparent);
          border-radius: 999px;
        }
        .checkout-country-list::-webkit-scrollbar-thumb:hover {
          background: color-mix(in oklab, var(--color-linen) 65%, transparent);
        }
      `}</style>
    </div>
  );
};

export default CheckoutCountrySelect;
