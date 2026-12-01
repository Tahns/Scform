// Lecture du calendrier .ics exporté par Galia (optionnel, secret GALIA_ICS_URL).
'use strict';

function unescape(v) {
  return v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();
}

/** "20260902T060000Z" -> ISO string */
function icsDate(v) {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);
  if (!m) return null;
  const [, y, mo, d, h = '00', mi = '00', s = '00', z] = m;
  // Sans "Z", l'heure est locale (Europe/Paris) : on la garde telle quelle, sans fuseau.
  return `${y}-${mo}-${d}T${h}:${mi}:${s}${z ? 'Z' : ''}`;
}

function parseIcs(text) {
  // Dépliage des lignes : RFC (espace/tab en début) + continuations "sauvages" sans préfixe de propriété
  const raw = text.replace(/\r/g, '').split('\n');
  const lines = [];
  for (const l of raw) {
    if (/^[ \t]/.test(l) && lines.length) lines[lines.length - 1] += l.slice(1);
    else if (l && !/^[A-Z][A-Z0-9-]*[:;]/.test(l) && lines.length) lines[lines.length - 1] += '\n' + l;
    else lines.push(l);
  }
  const events = [];
  let ev = null;
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') { ev = {}; continue; }
    if (l === 'END:VEVENT') { if (ev) events.push(ev); ev = null; continue; }
    if (!ev) continue;
    const i = l.indexOf(':');
    if (i < 0) continue;
    const key = l.slice(0, i).split(';')[0].toUpperCase();
    ev[key] = l.slice(i + 1);
  }
  return events.map((e) => {
    const summary = unescape(e.SUMMARY || '');
    const cats = unescape(e.CATEGORIES || '').split(',').map((s) => s.trim()).filter(Boolean);
    return {
      debut: icsDate(e.DTSTART || ''),
      fin: icsDate(e.DTEND || ''),
      // "BTS Gestion de la PME - Atelier Professionnel" -> la matière est la dernière catégorie si dispo
      matiere: cats.length > 1 ? cats[cats.length - 1] : summary.replace(/^.*? - /, ''),
      titre: summary,
      salle: unescape(e.LOCATION || ''),
      description: unescape(e.DESCRIPTION || ''),
    };
  }).filter((e) => e.debut).sort((a, b) => a.debut.localeCompare(b.debut));
}

/** Télécharge et renvoie les séances à partir d'aujourd'hui (jusqu'à `jours` jours). */
async function fetchAgenda(url, jours = 120) {
  const res = await fetch(new URL(url), { redirect: 'follow' });
  if (!res.ok) throw new Error(`calendrier .ics : HTTP ${res.status}`);
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('calendrier .ics : réponse inattendue (pas un fichier iCalendar)');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const max = new Date(today.getTime() + jours * 86400000);
  return parseIcs(text).filter((e) => {
    const d = new Date(e.fin || e.debut);
    return d >= today && d <= max;
  });
}

module.exports = { parseIcs, fetchAgenda };
