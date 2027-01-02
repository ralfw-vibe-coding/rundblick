// Kleiner, sicherer Markdown-Renderer für Notizen (pure). Unterstützt:
//   **fett**, *kursiv* / _kursiv_, ~~durchgestrichen~~, `Code`, [Link](https://…), nackte URLs (Erkennungszeichen „://“,
//   jedes Schema außer javascript/data/vbscript – z. B. obsidian://, things://),
//   - Listen / * Listen, 1. nummerierte Listen, - [ ] / - [x] Checklisten (abhakbar), # Überschriften.
// „! Punkt“ ist die Kurzform für „- [ ] Punkt“; beim Speichern wird sie ersetzt (checklistenNormalisieren).
// HTML im Text wird immer maskiert. Checklisten-Einträge tragen data-zeile = Zeilennummer im Quelltext.

// Schema mit „://“; gefährliche Schemata ausgeschlossen
const SCHEMA = String.raw`(?!(?:javascript|data|vbscript):)[a-zA-Z][a-zA-Z0-9+.-]*:\/\/`;
const MD_LINK = new RegExp(String.raw`\[([^\]]+)\]\(((?:${SCHEMA}|mailto:)[^\s)]+)\)`, 'gi');
const NACKT = new RegExp(String.raw`(^|[\s(])(${SCHEMA}[^\s<)]*[^\s<).,;:!?])`, 'gi');

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function inline(text: string): string {
  const codes: string[] = [];
  let s = esc(text).replace(/`([^`]+)`/g, (_m, c: string) => `\u0000${codes.push(c) - 1}\u0000`);
  const links: string[] = [];
  const merke = (html: string) => `\u0001${links.push(html) - 1}\u0001`;
  s = s.replace(MD_LINK, (_m, t: string, u: string) => merke(`<a href="${u}" target="_blank" rel="noopener">${t}</a>`));
  s = s.replace(NACKT, (_m, v: string, u: string) => v + merke(`<a href="${u}" target="_blank" rel="noopener">${u}</a>`));
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_(?!\s)(.+?)_(?=$|[\s.,;:!?)])/g, '$1<em>$2</em>')
    .replace(/~~(.+?)~~/g, '<del>$1</del>');
  return s.replace(/\u0001(\d+)\u0001/g, (_m, i: string) => links[Number(i)]!).replace(/\u0000(\d+)\u0000/g, (_m, i: string) => `<code>${codes[Number(i)]}</code>`);
}

// Checklisten-Zeile, großzügig gelesen: auch ohne Leerzeichen („-[]“), mit geschütztem Leerzeichen in der Klammer (eingefügter Text),
// mit Gedankenstrich (Autokorrektur) oder ganz ohne Strich; „! Punkt“ = offener Punkt. Kein Treffer bei Links „- [x](…)“.
const CHECK = /^(\s*)(?:(?:[-*•–—]\s*)?\[([ \u00a0xX]?)\](?!\()|!(?=\s+\S))\s*(.*)$/;
function checkLesen(zeile: string): { einzug: string; an: boolean; text: string } | null {
  const m = zeile.match(CHECK);
  return m ? { einzug: m[1]!, an: /x/i.test(m[2] ?? ''), text: m[3]! } : null;
}
const checkZeile = (c: { einzug: string; an: boolean; text: string }) => `${c.einzug}- [${c.an ? 'x' : ' '}] ${c.text}`;

/** Bringt Checklisten-Zeilen in die Form „- [ ] …“ bzw. „- [x] …“ – ersetzt auch die Kurzform „! …“. Alles andere bleibt. */
export const checklistenNormalisieren = (quelle: string): string => quelle.split('\n').map(z => { const c = checkLesen(z); return c ? checkZeile(c) : z; }).join('\n');

/** Entfernt Checklisten-Punkte mit diesem Text */
export const ohneChecklistenpunkt = (quelle: string, text: string): string =>
  quelle.split('\n').filter(z => checkLesen(z)?.text.trim() !== text.trim()).join('\n');

/** Titel aus einer Textzeile: ohne Überschrift- bzw. Checklisten-Zeichen davor */
export const titelzeile = (zeile: string): string => (checkLesen(zeile)?.text ?? zeile.replace(/^\s*#+\s*/, '')).trim();

/** Kurze Erklärung der unterstützten Formatierung (Popup am Notizfeld): links die Eingabe, rechts das Ergebnis */
export function markdownHilfeHtml(): string {
  const beispiele = ['! einkaufen', '- [x] erledigt', '- Listenpunkt', '1. nummeriert', '**fett**', '*kursiv*', '~~gestrichen~~', '`Code`', '# Überschrift', '[Text](https://…)', 'https://…'];
  return `<table class="md-hilfe">${beispiele.map(b => `<tr><td><code>${esc(b)}</code></td><td class="md">${markdownHtml(b).replace('<input ', '<input disabled ').replace(/<a [^>]*>/g, '<a>')}</td></tr>`).join('')}</table>
    <p>„! “ am Zeilenanfang wird beim Speichern zu „- [ ] “ – einem Punkt zum Abhaken.</p>`;
}

type Block = { art: 'p' | 'ul' | 'ol' | 'check'; zeilen: { text: string; nr: number; an?: boolean }[] };

export function markdownHtml(quelle: string): string {
  const zeilen = quelle.replace(/\r\n?/g, '\n').split('\n');
  const html: string[] = [];
  let block: Block | null = null;
  const schliessen = () => {
    if (!block) return;
    const b = block;
    if (b.art === 'p') html.push(`<p>${b.zeilen.map(z => inline(z.text)).join('<br>')}</p>`);
    if (b.art === 'ul') html.push(`<ul>${b.zeilen.map(z => `<li>${inline(z.text)}</li>`).join('')}</ul>`);
    if (b.art === 'ol') html.push(`<ol>${b.zeilen.map(z => `<li>${inline(z.text)}</li>`).join('')}</ol>`);
    if (b.art === 'check') html.push(`<ul class="checks">${b.zeilen.map(z => `<li class="${z.an ? 'an' : ''}"><input type="checkbox" data-zeile="${z.nr}"${z.an ? ' checked' : ''}><span>${inline(z.text)}</span></li>`).join('')}</ul>`);
    block = null;
  };
  const hinzu = (art: Block['art'], z: Block['zeilen'][number]) => {
    if (block?.art !== art) { schliessen(); block = { art, zeilen: [] }; }
    block!.zeilen.push(z);
  };
  zeilen.forEach((zeile, nr) => {
    let m: RegExpMatchArray | null, c: ReturnType<typeof checkLesen>;
    if (!zeile.trim()) schliessen();
    else if ((c = checkLesen(zeile))) hinzu('check', { text: c.text, nr, an: c.an });
    else if ((m = zeile.match(/^\s*[-*]\s+(.*)$/))) hinzu('ul', { text: m[1]!, nr });
    else if ((m = zeile.match(/^\s*\d+[.)]\s+(.*)$/))) hinzu('ol', { text: m[1]!, nr });
    else if ((m = zeile.match(/^(#{1,3})\s+(.*)$/))) { schliessen(); html.push(`<h${m[1]!.length + 3}>${inline(m[2]!)}</h${m[1]!.length + 3}>`); }
    else hinzu('p', { text: zeile, nr });
  });
  schliessen();
  return html.join('');
}

/** Hakt den Checklisten-Eintrag in Zeile `nr` ab bzw. wieder auf */
export function checkboxUmschalten(quelle: string, nr: number): string {
  const zeilen = quelle.split('\n');
  const z = zeilen[nr];
  if (z === undefined) return quelle;
  const c = checkLesen(z);
  if (c) zeilen[nr] = checkZeile({ ...c, an: !c.an });
  return zeilen.join('\n');
}

/** Alle Checklisten-Punkte („- [ ] …“ / „- [x] …“) eines Textes */
export function checklistenpunkte(quelle: string): { text: string; erledigt: boolean }[] {
  const r: { text: string; erledigt: boolean }[] = [];
  for (const z of quelle.split('\n')) {
    const c = checkLesen(z);
    if (c?.text.trim()) r.push({ text: c.text.trim(), erledigt: c.an });
  }
  return r;
}
