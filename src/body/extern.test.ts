// Externe Termine bearbeiten und anlegen: am Mac direkt, vom Phone als Auftrag (gegen den Beispielkalender).
import { beforeEach, describe, expect, it } from 'vitest';
import { geaendert, tageVon, zusammen } from '../basis/extern';
import { Domain } from '../domain/domain';
import { speicherAnhaenge } from '../providers/anhaenge/datei';
import { speicherEinstellungen } from '../providers/einstellungen/json';
import { SpeicherEventStore } from '../providers/eventstore/speicher';
import { zaehlerIds } from '../providers/ids/ulid';
import { ablageKalender } from '../providers/kalender/ablage';
import { kalenderCache } from '../providers/kalender/cache';
import { beispielKalender, type BeispielKalender } from '../providers/kalender/fake';
import type { ExternerTermin, KalenderStand } from '../schema/extern';
import { mitAuftraegen } from './abfragen/auftraege';
import { RundblickBody } from './body';
import type { CommandStatus } from './interface';
import { abgleich } from './spiegel/abgleich';

const uhr = { jetzt: () => new Date('2026-11-16T09:00:00Z'), heute: () => '2026-11-16', minuteDesTages: () => 600 };
let quelle: BeispielKalender, mac: RundblickBody, phone: RundblickBody, dom: Domain;
beforeEach(async () => {
  const es = new SpeicherEventStore('t', zaehlerIds('e').neu, () => uhr.jetzt());
  const m = new Map<string, KalenderStand>();
  const ablage = { veroeffentlichen: async (s: KalenderStand) => { m.set(s.geraet, structuredClone(s)); }, staende: async () => [...m.values()] };
  quelle = beispielKalender();
  dom = new Domain(es);
  const g = { uhr, anhaenge: speicherAnhaenge(), ablage };
  mac = new RundblickBody({ ...g, einstellungen: speicherEinstellungen(), domain: dom, ids: zaehlerIds('m'), kalender: quelle, cache: kalenderCache(), info: { datenordner: '/d', geraet: 'mac-a' } });
  mac.einrichten();
  phone = new RundblickBody({ ...g, einstellungen: speicherEinstellungen(), domain: new Domain(es), ids: zaehlerIds('p'), kalender: ablageKalender(ablage, 0), cache: kalenderCache(), info: { datenordner: '/d', geraet: 'iphone' } });
  await beide();
});
const ruhe = () => new Promise(r => setTimeout(r, 0));
const beide = async () => { await mac.synchronisieren(); await ruhe(); await phone.synchronisieren(); await ruhe(); };
const ext = async (b: RundblickBody, d: string) => (await b.zeitraum({ von: d, bis: d })).tage[0]!.extern;
const finde = async (b: RundblickBody, d: string, titel: string) => (await ext(b, d)).find(e => e.titel === titel);
const ids = (r: CommandStatus) => { if (!r.ok) throw new Error(r.fehler.join()); return r.ids!; };
const ids2 = (r: CommandStatus) => expect(r).toMatchObject({ ok: true });
const offene = async () => (await phone.einstellungen()).kalenderquelle.offeneAuftraege;

describe('am Mac direkt', () => {
  it('ändert Titel, Notiz und Ort – nur das Angegebene, nur dieses Vorkommen', async () => {
    const aendern = quelle.vorkommenAendern; const gesendet: unknown[] = [];
    quelle.vorkommenAendern = (v, a) => { gesendet.push(a); return aendern(v, a); };
    const jf = (await finde(mac, '2026-11-16', 'Jour fixe'))!;
    const r = ids(await mac.externAendern({ externId: jf.id, titel: ' Runde ', notiz: 'N', ort: 'Büro' }));
    expect(gesendet).toEqual([{ titel: 'Runde', notiz: 'N', ort: 'Büro' }]);
    await ruhe();
    expect(await finde(mac, '2026-11-16', 'Runde')).toMatchObject({ id: r.externId, notiz: 'N', ort: 'Büro', start: 570, dauer: 30 });
    expect(await finde(mac, '2026-11-23', 'Jour fixe')).toBeTruthy();
    expect(await mac.externAendern({ externId: r.externId!, titel: '  ' })).toMatchObject({ ok: false, fehler: ['Titel fehlt.'] });
  });

  it('über Mitternacht: Anzeige endet um 24 Uhr, Verschieben behält die volle Dauer', async () => {
    const r = ids(await mac.externAnlegen({ kalenderId: 'privat', titel: 'Feier', datum: '2026-11-20', start: '22:00', dauer: 240 }));
    expect(await finde(mac, '2026-11-20', 'Feier')).toMatchObject({ start: 1320, ende: 1440, dauer: 240 });
    ids(await mac.externVerschieben({ externId: r.externId!, datum: '2026-11-21', start: '21:00' }));
    expect(quelle.extern.alle()).toMatchObject([{ datum: '2026-11-21', start: '21:00', dauer: 240 }]);
  });

  it('ganztägig: anlegen über mehrere Tage, ziehen an einem mittleren Tag, in Uhrzeit wandeln und zurück, löschen', async () => {
    const r = ids(await mac.externAnlegen({ kalenderId: 'privat', titel: 'Urlaub', datum: '2026-11-18', start: null, tage: 3 }));
    expect(r.datum).toBe('2026-11-18');
    const mitte = (await finde(mac, '2026-11-19', 'Urlaub'))!;
    expect(mitte).toMatchObject({ start: null, erster: '2026-11-18', tage: 3 });
    ids(await mac.externVerschieben({ externId: mitte.id, datum: '2026-11-21', start: null }));
    await ruhe();
    expect(await finde(mac, '2026-11-19', 'Urlaub')).toBeUndefined();
    expect(await finde(mac, '2026-11-22', 'Urlaub')).toMatchObject({ erster: '2026-11-20', tage: 3 });
    const t = ids(await mac.externVerschieben({ externId: (await finde(mac, '2026-11-20', 'Urlaub'))!.id, datum: '2026-11-20', start: '09:00' }));
    expect(await finde(mac, '2026-11-20', 'Urlaub')).toMatchObject({ start: 540, dauer: 60 });
    expect(await finde(mac, '2026-11-21', 'Urlaub')).toBeUndefined();
    const g = ids(await mac.externAendern({ externId: t.externId!, start: null, tage: 2 }));
    expect(await finde(mac, '2026-11-21', 'Urlaub')).toMatchObject({ start: null, tage: 2 });
    expect(await mac.externAendern({ externId: g.externId!, tage: 0 })).toMatchObject({ ok: false, fehler: ['Das Ende liegt vor dem Beginn.'] });
    expect(await mac.externVerschieben({ externId: g.externId!, datum: 'x', start: null })).toMatchObject({ ok: false });
    expect(await mac.externLoeschen({ externId: g.externId! })).toEqual({ ok: true });
    expect(await finde(mac, '2026-11-21', 'Urlaub')).toBeUndefined();
  });

  it('anlegen lehnt ab: schreibgeschützt, ohne Titel, ungültige Zeit, Fehler der Quelle', async () => {
    const n = { kalenderId: 'privat', titel: 'X', datum: '2026-11-18', start: '10:00' };
    expect(await mac.externAnlegen({ ...n, kalenderId: 'familie' })).toMatchObject({ ok: false });
    expect(await mac.externAnlegen({ ...n, titel: ' ' })).toMatchObject({ ok: false, fehler: ['Titel fehlt.'] });
    expect(await mac.externAnlegen({ ...n, start: '25:00' })).toMatchObject({ ok: false });
    expect(await mac.externAnlegen({ ...n, dauer: 2000 })).toMatchObject({ ok: false });
    quelle.terminAnlegen = async () => { throw new Error('kaputt'); };
    expect(await mac.externAnlegen(n)).toMatchObject({ ok: false, fehler: [expect.stringContaining('kaputt')] });
    const fam = (await ext(mac, '2026-11-28')).find(e => e.titel === 'Familienessen')!;
    expect(await mac.externAendern({ externId: fam.id, titel: 'Y' })).toMatchObject({ ok: false });
  });

  it('Aufgabe aus Serientermin: nur dieses Vorkommen ist verknüpft, die übrigen bleiben sichtbar', async () => {
    const jf = (await finde(mac, '2026-11-16', 'Jour fixe'))!;
    ids(await mac.aufgabeAusExtern({ externId: jf.id }));
    expect(await finde(mac, '2026-11-16', 'Jour fixe')).toBeUndefined();
    const naechster = (await finde(mac, '2026-11-23', 'Jour fixe'))!;
    expect(await mac.aufgabeAusExtern({ externId: naechster.id })).toMatchObject({ ok: true });
  });
});

describe('vom Phone als Auftrag', () => {
  it('ändern: sofort sichtbar, spätere Änderungen gehen im offenen Auftrag auf, der Mac führt alles zusammen aus', async () => {
    const jf = (await finde(phone, '2026-11-16', 'Jour fixe'))!;
    let r = ids(await phone.externAendern({ externId: jf.id, titel: 'Runde', start: '11:00', dauer: 45 }));
    r = ids(await phone.externAendern({ externId: r.externId!, ort: 'Büro' }));
    r = ids(await phone.externVerschieben({ externId: r.externId!, datum: '2026-11-17', start: null }));
    expect(r.datum).toBe('2026-11-17');
    expect(await offene()).toBe(1);
    const soll = { titel: 'Runde', ort: 'Büro', start: 660, dauer: 45 };
    expect(await finde(phone, '2026-11-17', 'Runde')).toMatchObject({ ...soll, wartet: true });
    await beide();
    expect(await offene()).toBe(0);
    expect(await finde(mac, '2026-11-17', 'Runde')).toMatchObject(soll);
    expect((await finde(phone, '2026-11-17', 'Runde'))!.wartet).toBeUndefined();
  });

  it('anlegen: wartet, lässt sich vorher noch ändern; danach steht genau ein Termin im Kalender', async () => {
    let r = ids(await phone.externAnlegen({ kalenderId: 'privat', titel: 'Messe', datum: '2026-11-18', start: null, tage: 2 }));
    expect(await finde(phone, '2026-11-19', 'Messe')).toMatchObject({ wartet: true, start: null });
    r = ids(await phone.externAendern({ externId: r.externId!, tage: 3, notiz: 'Halle 4' }));
    expect(await offene()).toBe(1);
    await beide();
    expect(quelle.extern.alle()).toMatchObject([{ titel: 'Messe', notiz: 'Halle 4', start: null, datum: '2026-11-18', tage: 3 }]);
    expect(await finde(phone, '2026-11-20', 'Messe')).toMatchObject({ kalender: 'Privat' });
  });

  it('noch nicht Angelegtes löschen nimmt den Auftrag zurück', async () => {
    const r = ids(await phone.externAnlegen({ kalenderId: 'privat', titel: 'Doch nicht', datum: '2026-11-18', start: '10:00' }));
    expect(await phone.externLoeschen({ externId: r.externId! })).toEqual({ ok: true });
    await beide();
    expect(quelle.extern.alle()).toEqual([]);
  });

  it('Kalender fehlt am Mac → Fehlschlag; dauerhaft Abgelehntes wird nach drei Versuchen gemeldet', async () => {
    ids(await phone.externAnlegen({ kalenderId: 'privat', titel: 'Z', datum: '2026-11-18', start: '10:00' }));
    const echt = quelle.kalender;
    quelle.kalender = async () => (await echt()).filter(k => k.id !== 'privat');
    await mac.synchronisieren(); await ruhe();
    expect((await phone.einstellungen()).kalenderquelle.fehler).toMatchObject([{ art: 'anlegen', titel: 'Z' }]);
    quelle.kalender = echt;
    const jf = (await finde(phone, '2026-11-23', 'Jour fixe'))!;
    ids(await phone.externAendern({ externId: jf.id, titel: 'W' }));
    quelle.vorkommenAendern = async () => { throw new Error('nicht erlaubt'); };
    await mac.synchronisieren(); await ruhe(); await mac.synchronisieren(); await ruhe();
    expect(await offene()).toBe(1);
    await mac.synchronisieren(); await ruhe();
    expect(await offene()).toBe(0);
    expect((await phone.einstellungen()).kalenderquelle.fehler).toContainEqual(expect.objectContaining({ art: 'aendern', meldung: 'nicht erlaubt' }));
    // erneut beauftragt → der alte Fehlschlag ist überholt
    const f = (await phone.einstellungen()).kalenderquelle.fehler.find(x => x.art === 'aendern')!;
    expect(f).toMatchObject({ id: expect.any(String), geraet: 'mac-a', termin: { datum: expect.any(String) } });
    expect(Object.keys(f.gewuenscht).length).toBeGreaterThan(0);
    const alt = dom.kalenderauftraege().find(a => a.auftragId === f.id)!;
    dom.kalenderauftragErteilen({ auftragId: 'nochmal', art: 'loeschen', kalender: alt.kalender, termin: alt.termin! });
    expect((await phone.einstellungen()).kalenderquelle.fehler.map(x => x.art)).toEqual(['anlegen']);
  });

  it('Domain lehnt unvollständige Terminaufträge ab', () => {
    const kalender = { id: 'privat', name: 'Privat', konto: 'iCloud' };
    const neu = { titel: 'A', notiz: '', datum: '2026-11-18', start: '10:00', dauer: 30 };
    expect(dom.kalenderauftragErteilen({ auftragId: 'a', art: 'anlegen', kalender })).toMatchObject({ ok: false });
    expect(dom.kalenderauftragErteilen({ auftragId: 'a', art: 'anlegen', kalender: { ...kalender, id: '' }, neu })).toMatchObject({ ok: false });
    expect(dom.kalenderauftragErteilen({ auftragId: 'a', art: 'aendern', kalender, termin: { terminId: 't', titel: 'T', datum: '2026-11-18', start: null, dauer: 0 } })).toMatchObject({ ok: false });
  });
});

describe('Checklisten-Kurzform „! “', () => {
  it('wird in Aufgaben, Buchungen und Logbuch-Notizen beim Speichern ersetzt', async () => {
    const a = ids(await mac.aufgabeErfassen({ titel: 'A', beschreibung: '! x' })).aufgabeId!;
    expect((await mac.aufgabe({ aufgabeId: a }))!.beschreibung).toBe('- [ ] x');
    ids2(await mac.aufgabeAendern({ aufgabeId: a, aenderungen: { beschreibung: '! y\n- z' } }));
    expect((await mac.aufgabe({ aufgabeId: a }))!.beschreibung).toBe('- [ ] y\n- z');
    const b = ids(await mac.buchungEintragen({ titel: 'B', datum: '2026-11-18' })).buchungId!;
    ids2(await mac.buchungAendern({ buchungId: b, beschreibung: '! y' }));
    expect((await mac.buchung({ buchungId: b }))!.beschreibung).toBe('- [ ] y');
    const n = ids(await mac.notizErfassen({ text: '! Milch' })).notizId!;
    expect((await mac.notiz({ notizId: n }))!.text).toBe('- [ ] Milch');
    ids2(await mac.notizAendern({ notizId: n, text: '! Brot' }));
    expect((await mac.notiz({ notizId: n }))!.text).toBe('- [ ] Brot');
  });
});

describe('pure Regeln', () => {
  const t: ExternerTermin = { id: 'a', kalenderId: 'k', titel: 'T', datum: '2026-11-16', start: '22:00', dauer: 240, ort: '' };
  it('Auftrag „verschieben“ einer älteren Version kürzt nicht mehr, was die Dauer nicht ändert', () => {
    const a = { auftragId: '1', art: 'verschieben' as const, kalender: { id: 'k', name: '', konto: '' }, erteilt: '', erledigt: null, termin: { terminId: 'a', titel: 'T', datum: '2026-11-16', start: '22:00', dauer: 120 }, ziel: { datum: '2026-11-17', start: '21:00', dauer: 120 } };
    expect(mitAuftraegen([t], [a])).toMatchObject([{ datum: '2026-11-17', start: '21:00', dauer: 240, wartet: true }]);
    expect(mitAuftraegen([t], [{ ...a, ziel: { ...a.ziel, dauer: 60 } }])).toMatchObject([{ dauer: 60 }]);
  });
  it('Änderungen zusammenfassen: Länge bleibt erhalten, außer die Art wechselt', () => {
    expect(zusammen({ titel: 'A', zeit: { datum: 'd', start: null, tage: 3 } }, { zeit: { datum: 'e', start: null } })).toEqual({ titel: 'A', zeit: { datum: 'e', start: null, tage: 3 } });
    expect(zusammen({ zeit: { datum: 'd', start: null, tage: 3 } }, { zeit: { datum: 'e', start: '10:00', dauer: 30 } })).toEqual({ zeit: { datum: 'e', start: '10:00', dauer: 30 } });
    expect(geaendert(t, { zeit: { datum: '2026-11-18', start: null } })).toMatchObject({ start: null, tage: 1, dauer: 0 });
    expect(tageVon(t)).toEqual([t]);
  });
  it('Abgleich: über 24 Stunden lange externe Termine passen in keine Buchung – nichts überschreiben', () => {
    const b = { id: 'b', aufgabeId: null, titel: 'T', beschreibung: '', datum: '2026-11-16', dauer: 60, start: '22:00', belegt: true, storniert: false, hinweis: null, frueher: null, zuletzt: '', verknuepfung: { kalenderId: 'k', kalender: '', konto: '', farbe: '', externeUid: 'u', stand: '', ursprung: 'extern' as const } };
    expect(abgleich(b, { ...t, dauer: 3000 })).toEqual({ art: 'nichts' });
  });
});
