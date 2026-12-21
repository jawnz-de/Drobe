// Gebühren im Checkout, alles in Cent. Das ist die einzige Stelle, an der sie berechnet werden:
// die Funktion „kauf“ (index.ts) und die Tests (tests/run.js) benutzen genau diese Datei.
//   Verkäufer:       zahlt 0 %
//   Plattformgebühr: Pflicht, 2 % + 0,25 € vom Kaufpreis (ohne Versand), mindestens 1,00 €
//   Käuferschutz:    freiwillig, 1,5 % vom Kaufpreis, mindestens 1,00 €
//   Gesamt für den Käufer = Kaufpreis + Plattformgebühr + (Käuferschutz) + Versand
export const PLATTFORM_BP = 200;   // 2 % in Basispunkten
export const PLATTFORM_FIX = 25;   // 0,25 €
export const PLATTFORM_MIN = 100;  // 1,00 €
export const SCHUTZ_BP = 150;      // 1,5 %
export const SCHUTZ_MIN = 100;     // 1,00 €

// Prozent vom Betrag, auf ganze Cent kaufmännisch gerundet (ab 0,5 Cent aufwärts), nur mit ganzen Zahlen gerechnet
const anteil = (cent, bp) => Math.floor((cent * bp + 5000) / 10000);

export const plattformGebuehr = (preis) => Math.max(PLATTFORM_MIN, anteil(preis, PLATTFORM_BP) + PLATTFORM_FIX);
export const schutzBetrag = (preis) => Math.max(SCHUTZ_MIN, anteil(preis, SCHUTZ_BP));

export function rechnen(preis, versand, mitSchutz) {
  const schutz = mitSchutz ? schutzBetrag(preis) : 0;
  const plattform = plattformGebuehr(preis);
  const gesamt = preis + plattform + schutz + versand;
  // gebuehr: was bei JAWNZ bleibt (kauf.fee_cents); davon geht noch Stripes Gebühr ab
  return { schutz, plattform, gesamt, gebuehr: plattform + schutz };
}
