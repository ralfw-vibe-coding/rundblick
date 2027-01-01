// Pure Helfer für externe Termine: Änderungen anwenden, ganztägige auf ihre Tage verteilen.
import type { ExternerTermin, TerminAenderung, TerminZeit } from '../schema/extern';
import { plusTage } from './datum';

/** Kennung ohne Tageszusatz – alle Tage eines mehrtägigen Termins teilen sie */
export const stammId = (id: string): string => id.split('#')[0]!;

/** ein Eintrag je Tag (ganztägig), sonst genau einer */
export function tageVon(t: ExternerTermin): ExternerTermin[] {
  if (t.start) return [t];
  const erster = t.erster ?? t.datum, tage = Math.max(1, t.tage ?? 1);
  return Array.from({ length: tage }, (_, i) => { const d = plusTage(erster, i); return { ...t, id: `${stammId(t.id)}#${d}`, datum: d, erster, tage }; });
}

/** der Termin nach der Änderung (ganztägig: Eintrag des ersten Tages) */
export function geaendert(t: ExternerTermin, a: TerminAenderung): ExternerTermin {
  const { zeit, ...inhalt } = a;
  const neu = { ...t, ...inhalt };
  if (!zeit) return neu;
  const { erster: _e, tage: _t, ...rest } = neu;
  return zeit.start
    ? { ...rest, datum: zeit.datum, start: zeit.start, dauer: zeit.dauer ?? (t.start ? t.dauer : 60) }
    : { ...rest, datum: zeit.datum, start: null, dauer: 0, erster: zeit.datum, tage: zeit.tage ?? (t.start ? 1 : t.tage ?? 1) };
}

/** zwei Änderungen nacheinander zu einer zusammenfassen */
export function zusammen(alt: TerminAenderung, neu: TerminAenderung): TerminAenderung {
  const r: TerminAenderung = { ...alt, ...neu };
  if (alt.zeit && neu.zeit && !alt.zeit.start === !neu.zeit.start) {
    const z: TerminZeit = { ...neu.zeit };
    if (z.dauer === undefined && alt.zeit.dauer !== undefined) z.dauer = alt.zeit.dauer;
    if (z.tage === undefined && alt.zeit.tage !== undefined) z.tage = alt.zeit.tage;
    r.zeit = z;
  }
  return r;
}
