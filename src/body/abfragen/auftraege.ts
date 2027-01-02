// Pure Funktionen: offene Kalender-Aufträge in die Anzeige einrechnen – was beauftragt ist, erscheint schon so,
// wie es werden soll (verschoben, gelöscht, gespiegelt), mit Kennzeichen „wartet“.
import type { KalenderauftragZ } from '../../domain/interface';
import { geaendert, stammId, tageVon } from '../../basis/extern';
import type { ExternerTermin, KalenderInfo, TerminAenderung, TerminNeu } from '../../schema/extern';

export type AuftragKontext = {
  /** Buchungen, deren Spiegeln beauftragt, aber noch nicht erledigt ist → Zielkalender */
  spiegelnWartet: Map<string, { kalender: string; konto: string; farbe: string }>;
  /** Buchungen, deren letztes Spiegeln fehlschlug → Meldung */
  spiegelnFehler: Map<string, string>;
};

export const offen = (a: KalenderauftragZ[]) => a.filter(x => !x.erledigt);

export function auftragKontext(auftraege: KalenderauftragZ[], kalender: KalenderInfo[]): AuftragKontext {
  const spiegelnWartet = new Map<string, { kalender: string; konto: string; farbe: string }>(), spiegelnFehler = new Map<string, string>();
  for (const a of auftraege) {
    if (a.art !== 'spiegeln' || !a.buchungId) continue;
    if (!a.erledigt) {
      const k = kalender.find(x => x.id === a.kalender.id) ?? kalender.find(x => x.name === a.kalender.name && x.konto === a.kalender.konto);
      spiegelnWartet.set(a.buchungId, { kalender: a.kalender.name, konto: a.kalender.konto, farbe: k?.farbe ?? '#888888' });
      spiegelnFehler.delete(a.buchungId);
    } else if (!a.erledigt.ok) spiegelnFehler.set(a.buchungId, a.erledigt.meldung);
    else spiegelnFehler.delete(a.buchungId);
  }
  return { spiegelnWartet, spiegelnFehler };
}

/** fehlgeschlagene Aufträge ohne die überholten: wurde für denselben Termin bzw. dieselbe Buchung danach erneut etwas beauftragt, zählt nur das */
export function fehlgeschlagen(auftraege: KalenderauftragZ[]): KalenderauftragZ[] {
  const ziel = (a: KalenderauftragZ) => a.art === 'spiegeln' ? `b:${a.buchungId}` : a.termin?.terminId ? `t:${stammId(a.termin.terminId)}` : a.termin?.uid ? `u:${a.termin.uid}` : a.auftragId;
  const letzter = new Map(auftraege.map(a => [ziel(a), a]));
  return [...letzter.values()].filter(a => a.erledigt && !a.erledigt.ok);
}

const gleich = (t: ExternerTermin, v: NonNullable<KalenderauftragZ['termin']>) =>
  (!!v.terminId && stammId(t.id) === stammId(v.terminId)) || (!!v.uid && t.uid === v.uid && (t.start ? t.datum === v.datum && t.start === v.start : !v.start));

/** externer Termin mit offenem Auftrag (auftrag = dessen Kennung) */
export type ExternAnzeige = ExternerTermin & { wartet?: boolean; auftrag?: string };

/** Änderung eines Auftrags; „verschieben“ stammt von älteren Versionen – dort war die Dauer auf den Tag gekürzt, deshalb nur mitgeben, wenn sie sich ändert */
export const aenderungVon = (a: KalenderauftragZ): TerminAenderung =>
  a.aenderung ?? (a.ziel ? { zeit: { datum: a.ziel.datum, start: a.ziel.start, ...(a.ziel.dauer !== a.termin?.dauer ? { dauer: a.ziel.dauer } : {}) } } : {});

/** noch nicht angelegter Termin eines Auftrags „anlegen“ */
export const ausAuftrag = (auftragId: string, kalenderId: string, n: TerminNeu): ExternerTermin =>
  ({ id: `neu:${auftragId}`, kalenderId, titel: n.titel, notiz: n.notiz, ort: n.ort ?? '', datum: n.datum, start: n.start, dauer: n.dauer, ...(n.start ? {} : { erster: n.datum, tage: n.tage ?? 1 }) });

/** externe Termine mit offenen Aufträgen: Gelöschtes fehlt, Geändertes und Neues steht schon da (wartet = true) */
export function mitAuftraegen(termine: ExternerTermin[], auftraege: KalenderauftragZ[]): ExternAnzeige[] {
  const o = offen(auftraege).filter(a => a.art !== 'spiegeln');
  if (!o.length) return termine;
  const wartend = (t: ExternerTermin, a: KalenderauftragZ): ExternAnzeige[] => tageVon(t).map(x => ({ ...x, wartet: true, auftrag: a.auftragId }));
  const erledigt = new Set<string>();
  const da = termine.flatMap((t): ExternAnzeige[] => {
    const a = [...o].reverse().find(x => x.termin && gleich(t, x.termin));
    if (!a) return [t];
    // mehrtägige haben je Tag einen Eintrag – den geänderten Termin nur einmal (mit all seinen Tagen) einsetzen
    if (a.art === 'loeschen' || erledigt.has(a.auftragId)) return [];
    erledigt.add(a.auftragId);
    return wartend(geaendert(t, aenderungVon(a)), a);
  });
  return [...da, ...o.flatMap(a => (a.art === 'anlegen' ? wartend(ausAuftrag(a.auftragId, a.kalender.id, a.neu!), a) : []))];
}
