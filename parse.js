// Parsing pur (sans navigateur) : testable avec des fixtures.
'use strict';

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
  'septembre', 'octobre', 'novembre', 'décembre'];

const RE_JOUR = new RegExp(
  `^(${JOURS.join('|')})\\s+(\\d{1,2})(?:er)?\\s+(${MOIS.join('|')})\\s+(\\d{4})$`, 'i');
const RE_SEANCE = /^(\d{1,2}[:h]\d{2})\s*à\s*(\d{1,2}[:h]\d{2})\s*(?:\((\d{1,2}h\d{2})\))?\s*(.*)$/i;
const RE_NOTE = /^([\d]+(?:[.,]\d+)?|[A-Za-zÀ-ÿ.]+)\s*\/\s*(\d+(?:[.,]\d+)?)$/;
const RE_COEF = /^coef\.?\s*([\d]+(?:[.,]\d+)?)\s*(.*)$/i;
const RE_DATE = /(\d{2})\/(\d{2})\/(\d{4})/;

const clean = (s) => String(s || '')
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\ufeff]/g, '')
  .replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();

/** "16,5" -> 16.5 ; renvoie null si non numérique */
function num(s) {
  if (s == null) return null;
  const m = String(s).replace(/\s/g, '').replace(',', '.').match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}

/** "08h00" -> "08:00" */
const hhmm = (s) => {
  const m = clean(s).match(/(\d{1,2})[:h](\d{2})/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : clean(s);
};

/** "Mercredi 2 décembre 2026" -> "2026-12-02" */
function jourIso(label) {
  const m = clean(label).match(RE_JOUR);
  if (!m) return null;
  const mois = MOIS.indexOf(m[3].toLowerCase()) + 1;
  return `${m[4]}-${String(mois).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

/** "26/11/2026" -> "2026-11-26" */
function dateIso(s) {
  const m = clean(s).match(RE_DATE);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

function lines(text) {
  return (text || '').split(/\r?\n/).map(clean).filter(Boolean);
}

function section(all, start, endRegex) {
  const i = all.findIndex((l) => l.toLowerCase().startsWith(start.toLowerCase()));
  if (i < 0) return [];
  const rest = all.slice(i + 1);
  const j = rest.findIndex((l) => endRegex.test(l));
  return j < 0 ? rest : rest.slice(0, j);
}

/** Planning depuis innerText. */
function planningFromText(text) {
  const all = lines(text);
  const end = all.findIndex((l) => /^Dernières notes/i.test(l));
  const zone = end < 0 ? all : all.slice(0, end);
  const planning = [];
  let jour = null;
  for (let i = 0; i < zone.length; i++) {
    const l = zone[i];
    if (RE_JOUR.test(l)) {
      jour = { jour: l, date: jourIso(l), seances: [] };
      planning.push(jour);
      continue;
    }
    const s = l.match(RE_SEANCE);
    if (s && jour) {
      // Lignes suivantes : prof puis salle (si ce ne sont pas d'autres repères)
      const next = [];
      for (let k = i + 1; k < zone.length && next.length < 2; k++) {
        if (RE_JOUR.test(zone[k]) || RE_SEANCE.test(zone[k]) || /de présence/i.test(zone[k])) break;
        next.push(zone[k]);
      }
      i += next.length;
      jour.seances.push({
        debut: hhmm(s[1]), fin: hhmm(s[2]), duree: s[3] || null,
        matiere: clean(s[4]), prof: next[0] || '', salle: next[1] || '',
      });
    }
  }
  return planning;
}

/** Sépare "Devoir surveilléTrès bonne analyse" en type + commentaire. */
function splitTypeComment(rest, knownType) {
  rest = clean(rest);
  if (knownType && rest.startsWith(knownType)) {
    return { type: knownType, commentaire: clean(rest.slice(knownType.length)) };
  }
  // Frontière minuscule collée à une majuscule : "surveilléTrès"
  const m = rest.match(/^(.*?[a-zà-ÿ)])([A-ZÀ-Þ].*)$/);
  if (m) return { type: clean(m[1]), commentaire: clean(m[2]) };
  return { type: rest, commentaire: '' };
}

/** Notes depuis innerText. */
function notesFromText(text) {
  const zone = section(lines(text), 'Dernières notes', /^Prochain travail à faire/i);
  const notes = [];
  for (let i = 0; i < zone.length; i++) {
    const n = zone[i].match(RE_NOTE);
    if (!n) continue;
    const c = (zone[i + 1] || '').match(RE_COEF);
    if (!c) continue;
    i++;
    // "E4-GRCF Oral - 26/11/2026 Devoir surveilléCommentaire"
    const body = c[2];
    const d = body.match(/^(\S+)\s+(.*?)\s*-\s*(\d{2}\/\d{2}\/\d{4})\s*(.*)$/);
    const note = {
      note: num(n[1]), sur: num(n[2]), coef: num(c[1]),
      matiere: '', devoir: '', date: null, type: '', commentaire: '',
    };
    if (note.note == null) note.noteTexte = n[1];
    if (d) {
      Object.assign(note, { matiere: d[1], devoir: clean(d[2]), date: dateIso(d[3]) },
        splitTypeComment(d[4]));
    } else {
      note.devoir = clean(body);
    }
    notes.push(note);
  }
  return notes;
}

function presenceFromText(text) {
  const l = lines(text).find((x) => /de présence/i.test(x));
  return l || null;
}

/**
 * Construit data.json à partir de ce qui a été extrait du navigateur.
 * dom.seances : [{jour, seance, horaire, matiere, prof, salle, jourLabel}]
 * dom.notes   : [{valeur, coef, matiere, devoir, type, apres}]
 */
function buildData({ text, dom = {} }) {
  const textPlanning = planningFromText(text);
  const textNotes = notesFromText(text);

  // --- Planning : DOM prioritaire (gère prof/salle manquants), libellé du jour via le texte
  let planning = textPlanning;
  if (dom.seances && dom.seances.length) {
    const byJour = new Map();
    for (const s of dom.seances) {
      const m = clean(s.horaire).match(RE_SEANCE);
      const seance = {
        debut: m ? hhmm(m[1]) : clean(s.horaire), fin: m ? hhmm(m[2]) : '',
        duree: m ? m[3] || null : null,
        matiere: clean(s.matiere) || (m ? clean(m[4]) : ''),
        prof: clean(s.prof), salle: clean(s.salle),
      };
      let label = clean(s.jourLabel);
      if (!RE_JOUR.test(label)) {
        const found = textPlanning.find((j) => j.seances.some(
          (t) => t.debut === seance.debut && t.matiere === seance.matiere));
        label = found ? found.jour : `Jour ${s.jour + 1}`;
      }
      if (!byJour.has(s.jour)) byJour.set(s.jour, { jour: label, date: jourIso(label), seances: [] });
      byJour.get(s.jour).seances.push(seance);
    }
    planning = [...byJour.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  }

  // --- Notes : DOM prioritaire, commentaire depuis le DOM ou le texte
  let notes = textNotes;
  if (dom.notes && dom.notes.length) {
    notes = dom.notes.map((n, i) => {
      const t = textNotes[i] || {};
      const vm = clean(n.valeur).match(/^(.*?)\s*\/\s*(\d+(?:[.,]\d+)?)$/);
      const valeur = vm ? vm[1] : clean(n.valeur);
      const dev = clean(n.devoir);
      const dm = dev.match(/^(.*?)\s*-\s*(\d{2}\/\d{2}\/\d{4})$/);
      const type = clean(n.type);
      let commentaire = clean(n.apres);
      if (type && commentaire.startsWith(type)) commentaire = clean(commentaire.slice(type.length));
      if (!commentaire && t.commentaire) commentaire = t.commentaire;
      const out = {
        note: num(valeur), sur: vm ? num(vm[2]) : (t.sur ?? 20), coef: num(n.coef),
        matiere: clean(n.matiere), devoir: dm ? clean(dm[1]) : dev,
        date: dm ? dateIso(dm[2]) : (dateIso(dev) || t.date || null),
        type, commentaire,
      };
      if (out.note == null) out.noteTexte = valeur;
      return out;
    });
  }

  return { maj: new Date().toISOString(), presence: presenceFromText(text), planning, notes };
}

/** Note brute de la page "Consultation des notes" -> objet propre. */
function bulletinNote(r) {
  const valeur = clean(r.valeur);
  const dm = clean(r.devoir).match(/^(.*?)\s+du\s+(\d{2}\/\d{2}\/\d{4})$/);
  let commentaire = clean(r.remarque);
  let commentaireType = '';
  const cm = commentaire.match(/^(Remarque|Observation|Appréciation|Commentaire)\s*:\s*/i);
  if (cm) { commentaireType = cm[1]; commentaire = commentaire.slice(cm[0].length); }
  const out = {
    note: num(valeur), sur: num(r.sur) || 20, coef: num(r.coef), matiere: clean(r.matiere),
    devoir: dm ? clean(dm[1]) : clean(r.devoir), date: dm ? dateIso(dm[2]) : dateIso(r.devoir),
    type: clean(r.type), commentaire, commentaireType, etat: clean(r.etat),
  };
  // "Absence justifiée", "Non saisie", "Dispensé"… : la valeur affichée est fictive, hors moyenne.
  if (out.etat && /abs|non saisi|dispens|excus|non not|non rendu/i.test(out.etat)) {
    out.note = null;
    out.noteTexte = out.etat;
  }
  if (out.note == null && !out.noteTexte) out.noteTexte = valeur || '–';
  return out;
}

/** "SEMESTRE 3 (du 04/07/2026 au 24/12/2026)" -> {periode, debut, fin} */
function periode(label) {
  const l = clean(label);
  const m = l.match(/^(.*?)\s*\(du\s+(\d{2}\/\d{2}\/\d{4})\s+au\s+(\d{2}\/\d{2}\/\d{4})\)/);
  return m ? { periode: m[1], debut: dateIso(m[2]), fin: dateIso(m[3]) } : { periode: l, debut: null, fin: null };
}

/** Cases brutes du cahier de texte -> [{date, moment, texte}] (sans les "Aucun travail à faire"). */
function cahierItems(cells) {
  const out = [];
  const seen = new Set();
  for (const c of cells || []) {
    const texte = String(c.texte || '').split(/\r?\n/).map(clean).filter(Boolean).join('\n');
    if (!texte || /^Aucun travail à faire$/i.test(texte)) continue;
    const date = dateIso(c.date);
    const k = `${date}|${c.moment}|${texte}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ date, moment: clean(c.moment), texte });
  }
  return out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

module.exports = { bulletinNote, periode, cahierItems, buildData, planningFromText, notesFromText, presenceFromText, num, jourIso, dateIso };
