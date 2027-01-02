// Notizfeld mit Markdown: leer → Bearbeiten, sonst Ansicht (Links, Listen, abhakbare Checklisten).
// In der Ansicht: ✎ oder Doppelklick → Bearbeiten. Verlassen des Feldes (oder ⌘↵ / Esc) speichert und zeigt die Ansicht.
import { checkboxUmschalten, checklistenNormalisieren, markdownHilfeHtml, markdownHtml } from '../../basis/markdown';
import { esc } from './dom';
import { I } from './icons';

export function notizFeld(root: HTMLElement, o: { text: string; gesperrt: boolean; fokus: boolean; speichern(text: string): Promise<void> }): void {
  let text = o.text;
  root.classList.add('notiz');
  const ansicht = () => {
    root.innerHTML = `<div class="md">${markdownHtml(text)}</div>${o.gesperrt ? '' : `<button class="md-bearbeiten" title="Bearbeiten (Doppelklick)">${I.bearbeiten}</button>`}`;
  };
  const bearbeiten = (fokus: boolean) => {
    root.innerHTML = `<textarea placeholder="Notizen … - Liste, ! Punkt zum Abhaken, **fett**" ${o.gesperrt ? 'disabled' : ''}>${esc(text)}</textarea>`;
    const ta = root.querySelector('textarea')!;
    const fertig = async () => {
      const neu = checklistenNormalisieren(ta.value);
      if (neu !== text) { text = neu; await o.speichern(neu); }
      if (text.trim() && root.isConnected) ansicht();
    };
    ta.addEventListener('blur', () => void fertig());
    ta.addEventListener('keydown', e => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.stopPropagation(); ta.blur(); }
    });
    if (fokus) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  };
  root.addEventListener('click', async e => {
    const t = e.target as HTMLElement;
    if (t.closest('.md-bearbeiten')) { bearbeiten(true); return; }
    const cb = t.closest<HTMLInputElement>('input[type=checkbox][data-zeile]');
    if (cb && !o.gesperrt) { text = checkboxUmschalten(text, Number(cb.dataset.zeile)); ansicht(); await o.speichern(text); }
    else if (cb) e.preventDefault();
  });
  root.addEventListener('dblclick', e => { if (!o.gesperrt && (e.target as HTMLElement).closest('.md') && !(e.target as HTMLElement).closest('a, input')) bearbeiten(true); });
  if (text.trim()) ansicht(); else bearbeiten(o.fokus && !o.gesperrt);
}

// ---------- Formatierungshilfe: „i“ neben der Feldbezeichnung → Popup ----------
export const mdHilfeKnopf = () => `<button type="button" class="md-info" data-md-hilfe title="Formatierung">${I.info}</button>`;
let hilfe: HTMLDivElement | null = null;
const hilfeZu = () => { hilfe?.remove(); hilfe = null; };
// mousedown statt click: das Feld bleibt beim Nachsehen im Bearbeiten-Modus
document.addEventListener('mousedown', e => {
  const t = e.target as HTMLElement, knopf = t.closest<HTMLElement>('[data-md-hilfe]');
  if (!knopf) { if (hilfe && !hilfe.contains(t)) hilfeZu(); return; }
  e.preventDefault();
  if (hilfe) { hilfeZu(); return; }
  hilfe = document.createElement('div');
  hilfe.className = 'pop md-hilfe-pop';
  hilfe.innerHTML = markdownHilfeHtml();
  document.body.appendChild(hilfe);
  const r = knopf.getBoundingClientRect(), b = hilfe.getBoundingClientRect();
  hilfe.style.left = `${Math.max(8, Math.min(r.left, innerWidth - b.width - 8))}px`;
  hilfe.style.top = `${Math.max(8, r.bottom + b.height + 8 < innerHeight ? r.bottom + 4 : r.top - b.height - 4)}px`;
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && hilfe) { hilfeZu(); e.preventDefault(); e.stopPropagation(); } }, true);
