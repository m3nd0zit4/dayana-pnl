import { describe, expect, test } from "bun:test";

import { EVENT_LIVE_MINUTES, eventPhase, eventPhaseFor } from "@/app/components/campana/EventPhase";

const START = Date.parse("2026-12-18T19:00:00-05:00");
const MIN = 60_000;

describe("eventPhase", () => {
  test("sin reloj (servidor / hidratación): pending", () => {
    expect(eventPhase(START, null)).toBe("pending");
  });

  test("antes de empezar: before (también un segundo antes)", () => {
    expect(eventPhase(START, START - 3 * 86_400_000)).toBe("before");
    expect(eventPhase(START, START - 1000)).toBe("before");
  });

  test("justo a la hora de inicio: live (el tic que cruza el 0 lo cambia sin recargar)", () => {
    expect(eventPhase(START, START)).toBe("live");
    expect(eventPhase(START, START + 1000)).toBe("live");
  });

  test("+119 min: sigue en vivo", () => {
    expect(eventPhase(START, START + 119 * MIN)).toBe("live");
  });

  test("+120 min exactos y +121 min: after (se retira)", () => {
    expect(EVENT_LIVE_MINUTES).toBe(120);
    expect(eventPhase(START, START + 120 * MIN)).toBe("after");
    expect(eventPhase(START, START + 121 * MIN)).toBe("after");
  });

  test("liveMinutes propio", () => {
    expect(eventPhase(START, START + 30 * MIN, 45)).toBe("live");
    expect(eventPhase(START, START + 46 * MIN, 45)).toBe("after");
  });
});

describe("eventPhaseFor", () => {
  test("sin hora o con una hora inválida: null", () => {
    expect(eventPhaseFor(null, START)).toBeNull();
    expect(eventPhaseFor("no es fecha", START)).toBeNull();
  });

  test("lee el ISO", () => {
    expect(eventPhaseFor("2026-12-18T19:00:00-05:00", START + 60 * MIN)).toBe("live");
    expect(eventPhaseFor("2026-12-18T19:00:00-05:00", START - MIN)).toBe("before");
  });
});
