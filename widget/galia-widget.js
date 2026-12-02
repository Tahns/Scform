// Widget iPhone "Galia" pour l'app Scriptable (gratuite sur l'App Store).
// Affiche la prochaine salle, le cours et l'heure (+ la suite et ta moyenne en taille moyenne).
// Installation : voir README, section "Widget".
//
// Si tu as activé GALIA_DATA_KEY (données chiffrées), mets ton code ci-dessous.

// ⚠️ Respecte les majuscules : c'est le nom exact du dépôt GitHub (ici « Scform »).
const URL_APP = 'https://tahns.github.io/Scform/';
const URL_DATA = URL_APP + 'data.json';
const CODE = ''; // ← ton GALIA_DATA_KEY si tu l'utilises, sinon laisse vide

// ---------- Couleurs ----------
const C = {
  bg1: new Color('#3b5bdb'), bg2: new Color('#7048e8'),
  text: Color.white(), soft: new Color('#ffffff', 0.78), faint: new Color('#ffffff', 0.6),
};

// ---------- Données ----------
async function loadData() {
  const fm = FileManager.local();
  const cache = fm.joinPath(fm.cacheDirectory(), 'galia-data.json');
  let raw;
  let erreur = null;
  try {
    const req = new Request(URL_DATA + '?t=' + Date.now());
    req.timeoutInterval = 15;
    const body = await req.loadString();
    const code = req.response && req.response.statusCode;
    if (code && code !== 200) throw new Error(code === 404 ? 'Site introuvable (404) : vérifie URL_APP et GitHub Pages' : `Erreur HTTP ${code}`);
    raw = JSON.parse(body);
    fm.writeString(cache, JSON.stringify(raw));
  } catch (e) {
    erreur = e;
  }
  if (!raw) {
    if (fm.fileExists(cache)) raw = JSON.parse(fm.readString(cache)); // hors ligne : dernière version connue
    else throw new Error(erreur && /404|HTTP/.test(erreur.message) ? erreur.message : 'Pas de connexion internet');
  }
  if (raw.enc) raw = await decrypt(raw);
  return raw;
}

// Déchiffrement AES-GCM via une WebView (Scriptable n'a pas WebCrypto en natif).
async function decrypt(env) {
  if (!CODE) throw new Error('Données chiffrées : mets ton code dans CODE');
  const wv = new WebView();
  await wv.loadHTML('<html></html>', 'https://tahns.github.io/');
  const js = `
    (async () => {
      const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
      const env = ${JSON.stringify(env)};
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(${JSON.stringify(CODE)}), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(env.salt), iterations: 200000, hash: 'SHA-256' },
        base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(env.iv) }, key, b64(env.ct));
      completion(new TextDecoder().decode(pt));
    })().catch((e) => completion('ERR:' + e));`;
  const out = await wv.evaluateJavaScript(js, true);
  if (String(out).startsWith('ERR:')) throw new Error('Code incorrect');
  return JSON.parse(out);
}

// ---------- Logique (identique à l'app) ----------
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function sessions(data) {
  const out = [];
  const seen = new Set();
  for (const j of data.planning || []) {
    if (!j.date) continue;
    for (const s of j.seances) {
      const start = new Date(`${j.date}T${s.debut}:00`);
      const end = new Date(`${j.date}T${s.fin || s.debut}:00`);
      out.push({ start, end, matiere: s.matiere, salle: s.salle, prof: s.prof });
      seen.add(+start);
    }
  }
  for (const e of data.agenda || []) {
    const start = new Date(e.debut);
    if (!seen.has(+start)) out.push({ start, end: new Date(e.fin || e.debut), matiere: e.matiere, salle: e.salle, prof: '' });
  }
  return out.sort((a, b) => a.start - b.start);
}

function salle(s) {
  const m = String(s || '').match(/^\s*(\d+)\s*-\s*(?:Salle\s+)?(.+)$/i);
  return m ? { nom: m[2].trim(), num: m[1] } : { nom: String(s || '').replace(/^Salle\s+/i, '').trim(), num: '' };
}

function moyenne(data) {
  const B = data.bulletin && data.bulletin.length ? data.bulletin : [{ notes: data.notes || [], actuelle: true }];
  const p = B.find((b) => b.actuelle) || B[0];
  const byMat = {};
  for (const n of p.notes) {
    if (typeof n.note !== 'number' || !(n.coef > 0)) continue;
    (byMat[n.matiere] = byMat[n.matiere] || []).push(n);
  }
  const moys = Object.values(byMat).map((l) => {
    const c = l.reduce((a, n) => a + n.coef, 0);
    return l.reduce((a, n) => a + (n.note / (n.sur || 20)) * 20 * n.coef, 0) / c;
  });
  return moys.length ? moys.reduce((a, b) => a + b, 0) / moys.length : null;
}

function quand(s, now) {
  const k = dayKey(s.start);
  const demain = dayKey(new Date(now.getTime() + 864e5));
  if (k === dayKey(now)) return `${hm(s.start)} – ${hm(s.end)}`;
  if (k === demain) return `Demain ${hm(s.start)}`;
  const j = s.start.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' });
  return `${j} ${hm(s.start)}`;
}

function dans(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `dans ${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return `dans ${h} h${r ? ' ' + pad(r) : ''}`;
}

// ---------- Widget ----------
function base() {
  const w = new ListWidget();
  const g = new LinearGradient();
  g.colors = [C.bg1, C.bg2];
  g.locations = [0, 1];
  g.startPoint = new Point(0, 0);
  g.endPoint = new Point(1, 1);
  w.backgroundGradient = g;
  w.url = URL_APP;
  w.setPadding(14, 14, 14, 14);
  return w;
}

function txt(stack, s, size, weight, color, lines = 1) {
  const t = stack.addText(s);
  t.font = weight === 'heavy' ? Font.heavySystemFont(size) : weight === 'bold' ? Font.boldSystemFont(size)
    : weight === 'semibold' ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = lines;
  t.minimumScaleFactor = 0.6;
  return t;
}

async function build() {
  const family = config.widgetFamily || 'medium';
  const w = base();
  let data;
  try {
    data = await loadData();
  } catch (e) {
    txt(w, 'Galia', 15, 'bold', C.text);
    w.addSpacer(6);
    txt(w, String(e.message), 13, 'regular', C.soft, 3);
    return w;
  }

  const now = new Date();
  const all = sessions(data);
  const cur = all.find((s) => s.start <= now && s.end > now);
  const next = all.find((s) => s.start > now);
  const s = cur || next;

  if (family === 'accessoryRectangular' || family === 'accessoryInline') {
    // Widget écran verrouillé
    const l = new ListWidget();
    if (!s) { l.addText('Pas de cours prévu'); return l; }
    const r = salle(s.salle);
    if (family === 'accessoryInline') { l.addText(`${r.nom} · ${hm(s.start)}`); return l; }
    const a = l.addText(`${cur ? 'En cours' : quand(s, now)}`); a.font = Font.semiboldSystemFont(12);
    const b = l.addText(r.nom || '?'); b.font = Font.heavySystemFont(18);
    const c = l.addText(s.matiere); c.font = Font.systemFont(12); c.lineLimit = 1;
    l.refreshAfterDate = cur ? s.end : s ? s.start : new Date(now.getTime() + 36e5);
    return l;
  }

  const left = family === 'medium' || family === 'large' ? w.addStack() : w;
  let col = left;
  if (left !== w) { left.layoutHorizontally(); col = left.addStack(); col.layoutVertically(); }

  if (!s) {
    txt(col, 'PROCHAIN COURS', 11, 'semibold', C.faint);
    col.addSpacer(6);
    txt(col, 'Rien de prévu 🎉', 17, 'bold', C.text, 2);
  } else {
    const r = salle(s.salle);
    txt(col, cur ? 'EN COURS' : 'PROCHAIN COURS', 11, 'semibold', C.faint);
    col.addSpacer(2);
    txt(col, r.nom || 'Salle ?', family === 'small' ? 30 : 34, 'heavy', C.text);
    col.addSpacer(4);
    txt(col, s.matiere, 14, 'semibold', C.text, 2);
    col.addSpacer(4);
    txt(col, cur ? `jusqu'à ${hm(s.end)}` : quand(s, now), 13, 'semibold', C.soft);
    if (!cur && s.start - now < 12 * 36e5) txt(col, dans(s.start - now), 12, 'regular', C.faint);
  }

  if (left !== w) {
    left.addSpacer();
    const right = left.addStack();
    right.layoutVertically();
    right.size = new Size(120, 0);
    const m = moyenne(data);
    txt(right, 'MOYENNE', 11, 'semibold', C.faint);
    txt(right, m == null ? '–' : m.toFixed(2).replace('.', ','), 26, 'heavy', C.text);
    right.addSpacer(8);
    const ensuite = s ? all.filter((x) => x.start >= s.end && dayKey(x.start) === dayKey(s.start)).slice(0, family === 'large' ? 6 : 2) : [];
    if (ensuite.length) {
      txt(right, 'ENSUITE', 11, 'semibold', C.faint);
      for (const e of ensuite) {
        txt(right, `${hm(e.start)} ${salle(e.salle).nom}`, 12, 'semibold', C.soft);
        txt(right, e.matiere, 11, 'regular', C.faint, 1);
      }
    }
  }

  w.addSpacer();
  // Rafraîchit le widget au début/à la fin du cours, sinon toutes les 30 min
  w.refreshAfterDate = cur ? s.end : next && next.start - now < 30 * 6e4 ? next.start : new Date(now.getTime() + 30 * 6e4);
  return w;
}

const widget = await build();
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
