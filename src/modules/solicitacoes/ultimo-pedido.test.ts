import { describe, expect, it } from "vitest";
import { diasEntre } from "./limites";

describe("S34: dias entre pedidos", () => {
  const d = (s: string) => new Date(`${s}-03:00`);
  it("conta dias do calendário de Brasília, não horas", () => {
    expect(diasEntre(d("2026-12-15T08:00:00"), d("2026-12-15T23:50:00"))).toBe(0);
    expect(diasEntre(d("2026-12-14T23:30:00"), d("2026-12-15T08:00:00"))).toBe(1);
    expect(diasEntre(d("2026-12-08T10:00:00"), d("2026-12-15T09:00:00"))).toBe(7);
    expect(diasEntre(d("2026-12-30T10:00:00"), d("2027-01-02T10:00:00"))).toBe(3);
  });
});
