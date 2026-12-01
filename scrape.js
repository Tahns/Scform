#!/usr/bin/env node
// Se connecte au portail Galia (SC-Form), lit la page d'accueil stagiaire et écrit data.json.
// Identifiants : variables d'environnement GALIA_USER / GALIA_PASS uniquement.
// Chiffrement optionnel : si GALIA_DATA_KEY est défini, data.json est chiffré (AES-GCM).
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright');
const { buildData, bulletinNote, periode, cahierItems } = require('./parse');
const { fetchAgenda } = require('./ics');

const BASE_URL = process.env.GALIA_URL || 'https://alesia-formation.sc-form.net/GaliaEDC/';
const OUT = path.join(__dirname, 'data.json');
const MARKER = 'Dernières notes';
const { GALIA_USER, GALIA_PASS, GALIA_DATA_KEY, GALIA_ICS_URL } = process.env;

// Masque le jeton de session ASP.NET /(S(xxxx))/ et les paramètres de requête dans les logs.
const safeUrl = (u) => String(u).replace(/\(S\([^)]*\)\)/g, '(S(***))').replace(/\?.*$/, '?…');
const log = (...a) => console.log('[galia]', ...a);

class LoginError extends Error {}

async function findLoginFrame(page) {
  for (const f of page.frames()) {
    if (await f.locator('input[type="password"]').first().isVisible().catch(() => false)) return f;
  }
  return null;
}

async function describeInputs(frame) {
  // Jamais de valeur : seulement la structure, pour ajuster les sélecteurs si besoin.
  return frame.evaluate(() => [...document.querySelectorAll('input,button')]
    .filter((e) => e.type !== 'hidden')
    .map((e) => `${e.tagName.toLowerCase()}[type=${e.type}]${e.id ? '#' + e.id : ''}${e.name ? '[name=' + e.name + ']' : ''}`
      + (e.tagName === 'BUTTON' ? ` "${(e.innerText || '').trim().slice(0, 30)}"` : ''))).catch(() => []);
}

async function visibleErrors(page) {
  const out = [];
  for (const f of page.frames()) {
    const t = await f.evaluate(() => [...document.querySelectorAll(
      '.alert, .error, .text-danger, .invalid-feedback, [class*="error" i], [id*="error" i], [role="alert"], .validation-summary-errors')]
      .filter((e) => e.offsetParent && e.innerText.trim())
      .map((e) => e.innerText.trim().replace(/\s+/g, ' ').slice(0, 200))).catch(() => []);
    out.push(...t);
  }
  return [...new Set(out)];
}

async function login(page) {
  log('Ouverture de', safeUrl(BASE_URL));
  await page.goto(BASE_URL, { waitUntil: 'load', timeout: 60000 });

  // Le portail redirige (HTTP puis JS) vers le SSO SC-Connect : on attend un champ mot de passe.
  let frame = null;
  for (let i = 0; i < 30 && !frame; i++) {
    if ((await page.evaluate(() => document.body?.innerText || '').catch(() => '')).includes(MARKER)) {
      log('Déjà connecté.');
      return page;
    }
    frame = await findLoginFrame(page);
    if (!frame) await page.waitForTimeout(1000);
  }
  if (!frame) {
    throw new LoginError(`Aucun formulaire de connexion trouvé (page : ${safeUrl(page.url())}, titre : "${await page.title()}").`);
  }
  log('Formulaire de connexion trouvé sur', safeUrl(frame.url()));

  const pass = frame.locator('input[type="password"]:visible').first();
  const user = frame.locator([
    'input[type="email"]:visible', 'input#email:visible', 'input[type="text"]:visible',
    'input:not([type]):visible',
  ].join(', ')).first();
  if (!(await user.count())) {
    throw new LoginError(`Champ identifiant introuvable. Champs présents : ${(await describeInputs(frame)).join(', ')}`);
  }
  await user.fill(GALIA_USER);
  await pass.fill(GALIA_PASS);

  // Bouton de validation : "Connexion" / "Se connecter" / "Valider", sinon premier submit visible.
  // (On évite les boutons SSO Microsoft/Google/Apple et le bouton « œil » du mot de passe.)
  const named = frame.getByRole('button', { name: /^\s*(connexion|se connecter|connecter|valider|ok|login)\s*$/i });
  const submit = (await named.count()) ? named.first()
    : frame.locator('button[type="submit"]:visible, input[type="submit"]:visible').first();
  if (await submit.count()) {
    await submit.click();
  } else {
    await pass.press('Enter');
  }
  log('Identifiants envoyés, attente de la page d\'accueil…');

  // Après connexion, SC-Connect ouvre Galia dans un NOUVEL onglet : on surveille tous les onglets.
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    for (const pg of page.context().pages()) {
      const t = await pg.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '');
      if (t.includes(MARKER)) {
        log('Connecté :', safeUrl(pg.url()));
        return pg;
      }
    }
    await page.waitForTimeout(1000);
  }
  const errs = await visibleErrors(page);
  throw new LoginError('Connexion échouée : le texte "' + MARKER + '" n\'est apparu dans aucun onglet après 60 s.\n'
    + `  Onglets ouverts : ${page.context().pages().map((p) => safeUrl(p.url())).join(' ; ')}\n`
    + `  Messages affichés : ${errs.length ? errs.join(' | ') : '(aucun)'}\n`
    + '  Vérifie les secrets GALIA_USER / GALIA_PASS (identifiant = adresse e-mail du portail).');
}

async function extract(page) {
  await page.waitForTimeout(1500); // laisse finir les éventuels UpdatePanel
  return page.evaluate(() => {
    const txt = (el) => (el ? (el.innerText || el.textContent || '')
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\ufeff]/g, '').trim() : '');
    const RE_JOUR = /^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+\d{1,2}(er)?\s+\S+\s+\d{4}$/i;

    // --- Séances
    const seances = [];
    const tables = document.querySelectorAll('table[id^="ctl00_MainContent_RLVPARCSTA_ctrl"][id$="_TPRES"]');
    const labelCache = {};
    for (const t of tables) {
      const m = t.id.match(/_ctrl(\d+)_ctrl(\d+)_TPRES$/);
      if (!m) continue;
      const jour = +m[1];
      if (!(jour in labelCache)) {
        // Libellé du jour : un élément du même bloc (hors séances) qui ressemble à "Mercredi 2 décembre 2026"
        const direct = txt(document.getElementById(`ctl00_MainContent_RLVPARCSTA_ctrl${jour}_Label1`));
        const cand = RE_JOUR.test(direct) ? direct : [...document.querySelectorAll(`[id^="ctl00_MainContent_RLVPARCSTA_ctrl${jour}_"]`)]
          .filter((e) => !e.closest('table[id$="_TPRES"]'))
          .map((e) => txt(e).split('\n')[0].trim())
          .find((s) => RE_JOUR.test(s));
        labelCache[jour] = cand || '';
      }
      const q = (suf) => txt(t.querySelector(`[id$="${suf}"]`));
      seances.push({
        jour, seance: +m[2], jourLabel: labelCache[jour],
        horaire: q('_Label2'), matiere: q('_Label1'), prof: q('_Label3'), salle: q('_false'),
      });
    }

    // --- Notes
    const notes = [];
    const vals = document.querySelectorAll('[id^="ctl00_MainContent_RLVLastNotes_ctrl"][id$="_VALEURLabel"]');
    for (const v of vals) {
      const p = v.id.replace(/_VALEURLabel$/, '');
      const g = (suf) => document.getElementById(p + suf);
      const typeEl = g('_LXTYPEDEVLabel');
      // Commentaire : texte qui suit le type dans le plus petit bloc commun de la note
      let apres = '';
      if (typeEl) {
        let c = v.parentElement;
        while (c && !c.contains(typeEl)) c = c.parentElement;
        if (c) {
          const r = document.createRange();
          r.setStartAfter(typeEl);
          r.setEndAfter(c.lastChild);
          apres = r.toString().replace(/\s+/g, ' ').trim();
        }
      }
      notes.push({
        valeur: txt(v), coef: txt(g('_LCOEFLabel')), matiere: txt(g('_LXMATIERELabel')),
        devoir: txt(g('_LXDEVOIRLabel')), type: txt(typeEl), apres,
      });
    }
    return { text: document.body.innerText, dom: { seances, notes } };
  });
}

// ---------- Bulletin : page "Notes" (Eleve/MesNotes.aspx), toutes les périodes ----------
const CLEAN_JS = (el) => (el ? (el.innerText || el.textContent || '')
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f​-‏﻿]/g, '').trim() : '');

async function readNotesPage(page) {
  return page.evaluate((cleanSrc) => {
    const txt = new Function('return ' + cleanSrc)();
    const sel = document.getElementById('MainContent_DropDownLstPeriode');
    const notes = [...document.querySelectorAll('[id="DivNOTE"]')].map((div) => {
      const [td0, td1] = div.querySelectorAll('td');
      const head = td0 ? [...td0.querySelectorAll('div span')].map(txt) : [];
      const coef = td0 ? [...td0.querySelectorAll('span')].map(txt).find((t) => /coef/i.test(t)) : '';
      const spans = td1 ? [...td1.children].filter((e) => e.tagName === 'SPAN').map(txt) : [];
      return {
        valeur: head[0] || '', sur: (head[1] || '').replace('/', ''), coef,
        etat: txt(td0 && td0.querySelector('[id*="LXETATNOT"]')),
        matiere: spans[0] || '', devoir: spans[1] || '', type: spans[2] || '', remarque: spans.slice(3).join(' '),
      };
    });
    return {
      periodes: sel ? [...sel.options].map((o) => ({ id: o.value, label: o.text, selected: o.selected })) : [],
      notes,
    };
  }, CLEAN_JS.toString());
}

async function extractBulletin(home) {
  const page = home;
  const before = page.url();
  await page.locator('div.menuButtonSub[name="Notes"]').first().evaluate((e) => e.click());
  await page.waitForURL((u) => u.href !== before && /MesNotes/i.test(u.href), { timeout: 30000 });
  await page.waitForSelector('#MainContent_DropDownLstPeriode', { state: 'attached', timeout: 30000 });

  const first = await readNotesPage(page);
  const bulletin = [];
  for (const p of first.periodes) {
    let res = first;
    if (!p.selected) {
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'load', timeout: 30000 }),
        page.evaluate((id) => {
          const s = document.getElementById('MainContent_DropDownLstPeriode');
          s.value = id;
          s.dispatchEvent(new Event('change'));
        }, p.id),
      ]);
      res = await readNotesPage(page);
    }
    bulletin.push({ ...periode(p.label), actuelle: !!p.selected, notes: res.notes.map(bulletinNote) });
  }
  if (!first.periodes.length) bulletin.push({ periode: 'Notes', debut: null, fin: null, actuelle: true, notes: first.notes.map(bulletinNote) });
  return bulletin;
}

// ---------- Cahier de texte : "Travail à faire" (PlanningWeb, nouvel onglet) ----------
async function readCahierWeek(page) {
  await page.evaluate(() => { try { window.DetaillerOuPasAllTaf && window.DetaillerOuPasAllTaf('+'); } catch {} });
  await page.waitForTimeout(800);
  return page.evaluate((cleanSrc) => {
    const txt = new Function('return ' + cleanSrc)();
    const cells = [];
    for (const table of document.querySelectorAll('table')) {
      const heads = [...table.querySelectorAll('th')].map(txt);
      const dates = heads.map((h) => (h.match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0]);
      if (dates.filter(Boolean).length < 2) continue;
      for (const tr of table.querySelectorAll('tr')) {
        const tds = [...tr.children].filter((e) => e.tagName === 'TD');
        if (tds.length < 2) continue;
        const moment = txt(tds[0]);
        tds.slice(1).forEach((td, i) => {
          const blocks = [...td.children].filter((e) => !e.classList.contains('AucunTaf'));
          for (const b of blocks) cells.push({ date: dates[i + 1] || '', moment, texte: txt(b) });
        });
      }
    }
    const nav = [...document.querySelectorAll('[onclick*="ChangementPeriodePartiel"]')]
      .map((e) => (e.getAttribute('onclick').match(/'(\d{1,2}\/\d{1,2}\/\d{4})'/) || [])[1]).filter(Boolean);
    return { cells, nav, firstDate: (cells[0] && cells[0].date) || ([...document.querySelectorAll('th')].map(txt).join(' ').match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0] };
  }, CLEAN_JS.toString());
}

async function extractCahier(home) {
  const ctx = home.context();
  const newTab = ctx.waitForEvent('page', { timeout: 30000 });
  await home.locator('div.menuButtonSub[name="Travail à faire"]').first().evaluate((e) => e.click());
  const page = await newTab;
  await page.waitForLoadState('load');
  await page.waitForTimeout(1500);
  const cur = await readCahierWeek(page);
  let cells = cur.cells;
  // Semaine suivante : la plus petite date de navigation postérieure à la semaine affichée
  const toD = (s) => { const [d, m, y] = s.split('/').map(Number); return new Date(y, m - 1, d); };
  const ref = cur.firstDate ? toD(cur.firstDate) : new Date();
  const next = cur.nav.map((s) => ({ s, d: toD(s) })).filter((x) => x.d > ref).sort((a, b) => a.d - b.d)[0];
  if (next) {
    try {
      await page.evaluate((s) => window.ChangementPeriodePartiel(s), next.s);
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(1500);
      cells = cells.concat((await readCahierWeek(page)).cells);
    } catch (e) {
      log('Cahier de texte : semaine suivante non lue (' + String(e.message).slice(0, 80) + ')');
    }
  }
  await page.close();
  return cahierItems(cells);
}

// ---------- Écriture (avec chiffrement optionnel) ----------
const canon = (d) => JSON.stringify({ ...d, maj: undefined });

function encrypt(data, pass) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(pass, salt, 200000, 32, 'sha256');
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final(), c.getAuthTag()]);
  return {
    v: 1, enc: 'AES-GCM/PBKDF2-SHA256-200000', maj: data.maj,
    h: crypto.createHmac('sha256', pass).update(canon(data)).digest('hex'),
    salt: salt.toString('base64'), iv: iv.toString('base64'), ct: ct.toString('base64'),
  };
}

function write(data) {
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { /* premier lancement */ }

  if (GALIA_DATA_KEY) {
    const h = crypto.createHmac('sha256', GALIA_DATA_KEY).update(canon(data)).digest('hex');
    if (prev && prev.h === h) return log('Aucun changement, data.json inchangé.');
    fs.writeFileSync(OUT, JSON.stringify(encrypt(data, GALIA_DATA_KEY)) + '\n');
    return log('data.json mis à jour (chiffré).');
  }
  if (prev && !prev.enc && canon(prev) === canon(data)) return log('Aucun changement, data.json inchangé.');
  fs.writeFileSync(OUT, JSON.stringify(data, null, 2) + '\n');
  log('data.json mis à jour.');
}

async function run() {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined;
  const browser = await chromium.launch({ proxy });
  try {
    const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris' });
    const page = await login(await context.newPage());
    const raw = await extract(page);
    if (process.env.GALIA_DEBUG_DIR) {
      // Debug local uniquement (ne jamais activer dans GitHub Actions : contient tes données).
      fs.mkdirSync(process.env.GALIA_DEBUG_DIR, { recursive: true });
      fs.writeFileSync(path.join(process.env.GALIA_DEBUG_DIR, 'raw.json'), JSON.stringify(raw, null, 2));
      fs.writeFileSync(path.join(process.env.GALIA_DEBUG_DIR, 'page.html'), await page.content());
    }
    const data = buildData(raw);

    // Sections secondaires : un échec ne bloque pas la mise à jour du reste.
    try {
      data.cahier = await extractCahier(page);
      log(`Cahier de texte : ${data.cahier.length} élément(s).`);
    } catch (e) {
      log('Avertissement : cahier de texte non lu (' + safeUrl(String(e.message).split('\n')[0]).slice(0, 150) + ')');
    }
    try {
      data.bulletin = await extractBulletin(page);
      log(`Bulletin : ${data.bulletin.map((b) => `${b.periode} (${b.notes.length})`).join(', ')}.`);
    } catch (e) {
      log('Avertissement : bulletin non lu (' + safeUrl(String(e.message).split('\n')[0]).slice(0, 150) + ')');
    }

    log(`Extrait : ${data.planning.length} jour(s), `
      + `${data.planning.reduce((n, j) => n + j.seances.length, 0)} séance(s), ${data.notes.length} note(s).`);
    if (GALIA_ICS_URL) {
      try {
        data.agenda = await fetchAgenda(GALIA_ICS_URL);
        log(`Calendrier .ics : ${data.agenda.length} séance(s) à venir.`);
      } catch (e) {
        // L'URL .ics est secrète : on ne l'affiche jamais.
        log('Avertissement : calendrier .ics non récupéré (' + String(e.message).slice(0, 120) + ')');
      }
    }
    write(data);
  } finally {
    await browser.close();
  }
}

(async () => {
  if (!GALIA_USER || !GALIA_PASS) {
    console.error('[galia] ERREUR : variables GALIA_USER et GALIA_PASS manquantes (GitHub Secrets).');
    process.exit(2);
  }
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await run();
      return;
    } catch (e) {
      const msg = String(e && e.message || e).split(GALIA_PASS).join('***');
      console.error(`[galia] ERREUR (tentative ${attempt}/2) : ${safeUrl(msg)}`);
      // Pas de nouvelle tentative pour un refus d'identifiants : inutile et risque de blocage du compte.
      if (e instanceof LoginError && /Connexion échouée/.test(msg) || attempt === 2) process.exit(1);
      log('Nouvelle tentative dans 15 s…');
      await new Promise((r) => setTimeout(r, 15000));
    }
  }
})();
