// Tests du parsing (données fictives, aucune connexion). Lancer : npm test
'use strict';
const assert = require('assert');
const { buildData, bulletinNote, periode, cahierItems } = require('./parse');
const { parseIcs } = require('./ics');

const TEXT = `Planning du 01/12/2026
\u009d Mercredi 2 décembre 2026

08:00 à 12:00 (04h00)\tGestion des Risques de la PME\t
M DUPONT Jean
05- Salle SAMOS
13:30 à 15:30 (02h00)\tAnglais
Mme MARTIN Anne
01- Salle SANTORIN
16h de présence\tAucun retard\tAucune absence
Dernières notes
13 /20
coef. 2,00 E4-GRCF Oral - 26/11/2026 Devoir surveillé
16.5 /20
coef. 1,00 E4-GRCF Réclamation - 08/09/2026 Devoir surveilléTrès bonne analyse des données.
Prochain travail à faire`;

const d = buildData({ text: TEXT });
assert.strictEqual(d.presence, '16h de présence Aucun retard Aucune absence');
assert.strictEqual(d.planning.length, 1);
assert.strictEqual(d.planning[0].date, '2026-12-02');
assert.deepStrictEqual(d.planning[0].seances[0], {
  debut: '08:00', fin: '12:00', duree: '04h00', matiere: 'Gestion des Risques de la PME', prof: 'M DUPONT Jean', salle: '05- Salle SAMOS',
});
assert.strictEqual(d.notes.length, 2);
assert.strictEqual(d.notes[1].note, 16.5);
assert.strictEqual(d.notes[1].coef, 1);
assert.strictEqual(d.notes[1].date, '2026-09-08');
assert.strictEqual(d.notes[1].type, 'Devoir surveillé');
assert.strictEqual(d.notes[1].commentaire, 'Très bonne analyse des données.');

const n = bulletinNote({ valeur: '17.9', sur: '20', coef: 'coeff. 0,50', matiere: 'E4-GRCF ', devoir: 'Calcul du 15/10/2026', type: 'Autre devoir', remarque: 'Remarque : Cours autorisé', etat: '' });
assert.deepStrictEqual([n.note, n.coef, n.devoir, n.date, n.commentaire, n.commentaireType], [17.9, 0.5, 'Calcul', '2026-10-15', 'Cours autorisé', 'Remarque']);
const abs = bulletinNote({ valeur: '1', sur: '20', coef: 'coeff. 1,00', matiere: 'X', devoir: 'IE du 17/12/2025', type: '', remarque: '', etat: 'Absence justifiée' });
assert.strictEqual(abs.note, null);
assert.strictEqual(abs.noteTexte, 'Absence justifiée');
assert.deepStrictEqual(periode('SEMESTRE 3 (du 04/07/2026 au 24/12/2026)'), { periode: 'SEMESTRE 3', debut: '2026-07-04', fin: '2026-12-24' });
assert.deepStrictEqual(cahierItems([{ date: 'Lun 30/11/2026', moment: 'Matin', texte: 'Aucun travail à faire' }, { date: 'Mar 01/12/2026', moment: 'Matin', texte: 'Exercice 3\n p.12' }]),
  [{ date: '2026-12-01', moment: 'Matin', texte: 'Exercice 3\np.12' }]);

const ev = parseIcs('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20260902T060000Z\r\nDTEND:20260902T080000Z\r\nSUMMARY:BTS - Atelier\r\nLOCATION: 05- Salle SAMOS\r\nCATEGORIES:BTS, Atelier Pro\r\nDESCRIPTION:Ligne 1\\nLigne\r\n  2\r\nsuite sauvage\r\nEND:VEVENT\r\nEND:VCALENDAR');
assert.deepStrictEqual(ev[0], { debut: '2026-09-02T06:00:00Z', fin: '2026-09-02T08:00:00Z', matiere: 'Atelier Pro', titre: 'BTS - Atelier', salle: '05- Salle SAMOS', description: 'Ligne 1\nLigne 2\nsuite sauvage' });

console.log('OK – tous les tests passent');
