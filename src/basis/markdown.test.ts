import { describe, expect, it } from 'vitest';
import { checkboxUmschalten, checklistenNormalisieren, checklistenpunkte, inline, markdownHilfeHtml, markdownHtml, ohneChecklistenpunkt, titelzeile } from './markdown';

describe('Markdown für Notizen', () => {
  it('Auszeichnungen inline', () => {
    expect(inline('**fett** und *kursiv* und _auch_ und ~~weg~~ und `code *nicht*`'))
      .toBe('<strong>fett</strong> und <em>kursiv</em> und <em>auch</em> und <del>weg</del> und <code>code *nicht*</code>');
  });
  it('Links: Markdown-Link, nackte URL, mailto; andere Schemata nicht', () => {
    expect(inline('[Seite](https://a.de/x?y=1&z=2)')).toBe('<a href="https://a.de/x?y=1&amp;z=2" target="_blank" rel="noopener">Seite</a>');
    expect(inline('siehe https://b.de/pfad_mit_strich.')).toBe('siehe <a href="https://b.de/pfad_mit_strich" target="_blank" rel="noopener">https://b.de/pfad_mit_strich</a>.');
    expect(inline('[Mail](mailto:x@y.de)')).toContain('href="mailto:x@y.de"');
    expect(inline('[böse](javascript:alert(1))')).not.toContain('<a');
  });
  it('Links: alles mit „://“ ist klickbar, auch eigene Schemata; gefährliche nicht', () => {
    expect(inline('öffne obsidian://open?vault=X&file=Y jetzt')).toContain('<a href="obsidian://open?vault=X&amp;file=Y"');
    expect(inline('[Aufgabe](things:///show?id=1)')).toContain('href="things:///show?id=1"');
    expect(inline('ftp://srv.de/datei.zip')).toContain('href="ftp://srv.de/datei.zip"');
    expect(inline('javascript://%0Aalert(1)')).not.toContain('<a');
    expect(inline('[x](JavaScript://%0Aalert(1))')).not.toContain('<a');
    expect(inline('data://text/html,x')).not.toContain('<a');
    expect(inline('kein link: a:b oder www.x.de')).not.toContain('<a');
  });
  it('maskiert HTML', () => {
    expect(markdownHtml('<script>alert(1)</script>')).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  });
  it('Absätze, Listen, Checklisten, Überschriften', () => {
    expect(markdownHtml('Zeile 1\nZeile 2\n\n# Titel\n- a\n* b\n1. eins\n2) zwei\n- [ ] offen\n- [x] erledigt'))
      .toBe('<p>Zeile 1<br>Zeile 2</p><h4>Titel</h4><ul><li>a</li><li>b</li></ul><ol><li>eins</li><li>zwei</li></ol>'
        + '<ul class="checks"><li class=""><input type="checkbox" data-zeile="8"><span>offen</span></li><li class="an"><input type="checkbox" data-zeile="9" checked><span>erledigt</span></li></ul>');
  });
  it('Checkbox umschalten ändert genau die Zeile', () => {
    const q = 'Einkauf\n- [ ] Milch\n- [X] Brot';
    expect(checkboxUmschalten(q, 1)).toBe('Einkauf\n- [x] Milch\n- [X] Brot');
    expect(checkboxUmschalten(q, 2)).toBe('Einkauf\n- [ ] Milch\n- [ ] Brot');
    expect(checkboxUmschalten(q, 0)).toBe(q);
    expect(checkboxUmschalten(q, 9)).toBe(q);
  });
  it('Kurzform „! “ und unsaubere Schreibweisen werden zu „- [ ] “ bzw. „- [x] “', () => {
    const ein = '! einkaufen\n  ! rasen mähen\n- [\u00a0] a\n- [] b\n-[x] c\n– [ ] d\n[ ] e\n- [X] f';
    const aus = '- [ ] einkaufen\n  - [ ] rasen mähen\n- [ ] a\n- [ ] b\n- [x] c\n- [ ] d\n- [ ] e\n- [x] f';
    expect(checklistenNormalisieren(ein)).toBe(aus);
    expect(checklistenNormalisieren(aus)).toBe(aus);
    expect(checklistenpunkte(ein)).toEqual(checklistenpunkte(aus));
    expect(markdownHtml(ein)).toBe(markdownHtml(aus));
    expect(checkboxUmschalten(ein, 2).split('\n')[2]).toBe('- [x] a');
  });
  it('keine Checkliste: Ausruf ohne Leerzeichen oder mitten im Text, Links, Listen', () => {
    const q = '!wichtig\nAchtung ! hier\n!\n- [Link](https://a.de)\n- [x](https://a.de)\n- Punkt\n**fett**';
    expect(checklistenNormalisieren(q)).toBe(q);
  });
  it('Titel ohne Zeichen davor; Punkt entfernen; Hilfe zeigt Eingabe und Ergebnis', () => {
    expect(['# Titel', '- [ ] Milch', '! Brot', 'Text'].map(titelzeile)).toEqual(['Titel', 'Milch', 'Brot', 'Text']);
    expect(ohneChecklistenpunkt('A\n- [x] Milch\n- [ ] Brot', 'Milch')).toBe('A\n- [ ] Brot');
    expect(markdownHilfeHtml()).toContain('<code>! einkaufen</code></td><td class="md"><ul class="checks">');
    expect(markdownHilfeHtml()).not.toContain('href');
  });
});
