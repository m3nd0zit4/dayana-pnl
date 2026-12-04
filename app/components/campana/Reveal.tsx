"use client";

import { useEffect, useRef } from "react";

/**
 * La entrada al bajar (`.cmp-reveal`) de las páginas de campaña, con un
 * IntersectionObserver en vez de la animación ligada al scroll
 * (`animation-timeline: view()`).
 *
 * Por qué (dueña, 4-dic: «las tarjetas donde estaban las bolitas de Navidad no
 * se ven, sólo aparecen cuando hago clic»): la animación ligada al scroll deja
 * el elemento en su primer cuadro (`opacity: 0`) en algunos navegadores
 * —WebKit en el iPhone— hasta que algo vuelve a calcular su estilo; el toque
 * activa `:hover` en `.cmp-key` y por eso «aparecían al hacer clic». Las bolas
 * se veían porque tienen su propia animación (el vaivén) en otra capa.
 *
 * Aquí cada `.cmp-reveal` queda `data-pending` (oculto) hasta que entra en
 * pantalla (o de una vez si ya está a la vista); entonces pasa a `data-shown`
 * con una animación de tiempo normal (`campana.css`, `.cmp[data-reveal="io"]`).
 * La página sólo se marca `data-reveal="io"` cuando el observador existe y hay
 * movimiento, así que sin JavaScript, sin IntersectionObserver o con
 * «movimiento: ninguna» todo se ve; un `.cmp-reveal` que se monte después
 * tampoco se oculta (nunca queda `data-pending`).
 */
/** Arranca la entrada al bajar en `root`; devuelve cómo deshacerla. */
export const startReveal = (root: HTMLElement): (() => void) => {
  if (typeof IntersectionObserver === "undefined") return () => {};
  const items = Array.from(root.querySelectorAll<HTMLElement>(".cmp-reveal"));
  if (items.length === 0) return () => {};
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        // Ya a la vista, o ya pasó por arriba (llegó con un ancla): mostrar.
        if (entry.isIntersecting || entry.boundingClientRect.bottom < 0) {
          const el = entry.target as HTMLElement;
          delete el.dataset.pending;
          el.dataset.shown = "";
          io.unobserve(entry.target);
        }
      }
    },
    { rootMargin: "0px 0px -8% 0px" }
  );
  items.forEach((el) => {
    el.dataset.pending = "";
    io.observe(el);
  });
  root.dataset.reveal = "io";
  return () => {
    io.disconnect();
    delete root.dataset.reveal;
    items.forEach((el) => {
      delete el.dataset.pending;
      delete el.dataset.shown;
    });
  };
};

export const useReveal = <T extends HTMLElement>(enabled = true) => {
  const ref = useRef<T>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || !enabled) return;
    return startReveal(root);
  }, [enabled]);
  return ref;
};

/**
 * Para páginas de servidor (el inicio): se monta dentro de la página y
 * arranca la entrada sobre el `.cmp` que la contiene.
 */
export function RevealMount({ enabled = true }: { enabled?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = ref.current?.closest<HTMLElement>(".cmp");
    if (!root || !enabled) return;
    return startReveal(root);
  }, [enabled]);
  return <span ref={ref} hidden />;
}
