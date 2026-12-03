export type ConcentrationType = "PERFUME" | "ELIXIR";

export const PERFUME_PRICES_CENTS: Record<number, number> = {
  5: 10000,   // $100
  10: 12500,  // $125
  30: 22000,  // $220
  60: 29000,  // $290
  100: 38500, // $385
  120: 42000, // $420
};

export const ELIXIR_PRICES_CENTS: Record<number, number> = {
  10: 15500,  // $155
  30: 29000,  // $290
  60: 37500,  // $375
  100: 49000, // $490
  120: 55000, // $550
};

export const PERFUME_VOLUMES = [5, 10, 30, 60, 100, 120] as const;
export const ELIXIR_VOLUMES = [10, 30, 60, 100, 120] as const;

export function defaultConcentrationForName(name: string): ConcentrationType {
  return /elixir|intense/i.test(name) ? "ELIXIR" : "PERFUME";
}

export function getVolumesForConcentration(concentration: ConcentrationType): readonly number[] {
  return concentration === "ELIXIR" ? ELIXIR_VOLUMES : PERFUME_VOLUMES;
}

export function getOfficialPriceCents(
  concentration: ConcentrationType,
  volumeMl: number,
  isRefill = false,
): number {
  const table = concentration === "ELIXIR" ? ELIXIR_PRICES_CENTS : PERFUME_PRICES_CENTS;
  const base = table[volumeMl] ?? (concentration === "ELIXIR" ? 49000 : 38500);
  if (!isRefill) return base;
  const bottleDiscount = volumeMl <= 10 ? 2500 : volumeMl <= 60 ? 3500 : 4500;
  return Math.max(5000, base - bottleDiscount);
}
