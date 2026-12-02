"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "@/app/components/ui/button";

/**
 * Dictar en vez de escribir (dueña, 2-dic: «en los campos que toque llenar… ponme aunque sea un
 * micrófono para yo poder hablar y que se escriba»). Usa el reconocimiento de voz del navegador
 * (Chrome, Edge, Safari): lo dicho se agrega al final del texto. Sin soporte, no se muestra.
 */

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

const recognitionCtor = (): (new () => Recognition) | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export const DictationButton = ({
  onText,
  label = "Dictar",
}: {
  /** Recibe cada frase ya reconocida; quien llama la agrega a su campo. */
  onText: (text: string) => void;
  label?: string;
}) => {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- solo existe en el navegador
  useEffect(() => setSupported(Boolean(recognitionCtor())), []);
  useEffect(() => () => rec.current?.stop(), []);

  if (!supported) return null;

  const start = () => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "es-CO";
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) {
          const t = res[0].transcript.trim();
          if (t) onText(t);
        }
      }
    };
    r.onerror = (e) => {
      setError(e.error === "not-allowed" ? "Permite el micrófono en el navegador para dictar." : "No te pude escuchar. Inténtalo otra vez.");
      setListening(false);
    };
    r.onend = () => setListening(false);
    rec.current = r;
    setError(null);
    setListening(true);
    r.start();
  };

  const stop = () => {
    rec.current?.stop();
    setListening(false);
  };

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        variant={listening ? "default" : "outline"}
        size="sm"
        onClick={listening ? stop : start}
        aria-pressed={listening}
        title={listening ? "Dejar de dictar" : "Habla y se escribe"}
      >
        {listening ? <Square aria-hidden /> : <Mic aria-hidden />}
        {listening ? "Escuchando… toca para terminar" : label}
      </Button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </span>
  );
};

/** Agrega lo dictado al texto, con un espacio o punto si hace falta. */
export const appendDictation = (current: string, said: string): string => {
  const base = current.trimEnd();
  if (!base) return said.charAt(0).toUpperCase() + said.slice(1);
  const sep = /[.!?¿¡,:;]$/.test(base) ? " " : ". ";
  return `${base}${sep}${said.charAt(0).toUpperCase()}${said.slice(1)}`;
};
