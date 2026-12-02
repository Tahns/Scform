# galia-app 📱

Ton planning, ta prochaine salle, tes notes avec moyennes et ton cahier de texte Galia (SC-Form), dans une petite app pour iPhone.

- **Aujourd'hui** : la prochaine salle en très gros, le cours, l'heure, le temps restant, puis la suite de la journée.
- **Planning** : la semaine du portail (avec les profs), plus les semaines suivantes si tu ajoutes le calendrier `.ics`.
- **Notes** : bulletin complet par semestre, **moyenne générale** et **moyenne par matière**, remarques des profs.
- **Devoirs** : le cahier de texte (« Travail à faire ») de cette semaine et de la suivante.

Tout se met à jour **tout seul toutes les 2 h** (de ~6 h à ~21 h) grâce à GitHub Actions, et l'app est hébergée gratuitement sur GitHub Pages. Dans l'app, tu n'as pas besoin de te connecter.

```
scrape.js     → se connecte au portail (Playwright), lit les pages, écrit data.json
parse.js      → transforme le texte et le HTML du portail en données propres
ics.js        → lit le calendrier .ics (facultatif)
index.html    → l'app (PWA), qui affiche data.json
.github/workflows/update.yml → lance scrape.js toutes les 2 h et enregistre data.json
```

---

## ⚠️ À lire avant de commencer : confidentialité

Le dépôt est **public**. Le fichier `data.json` (tes notes, ton planning, le nom de tes profs) est donc **lisible par n'importe qui** qui connaît l'adresse du site ou du dépôt.

- Tes **identifiants** ne sont **jamais** dans le code : ils restent dans les *Secrets* GitHub, qui sont chiffrés et invisibles, même dans un dépôt public.
- Pour que tes **notes** ne soient pas publiques, ajoute le secret facultatif **`GALIA_DATA_KEY`** (étape 2). `data.json` est alors chiffré (AES-256). L'app te demande ce code **une seule fois** sur l'iPhone, puis elle s'en souvient. Je te le conseille vivement.

---

## 1. Le dépôt

Le code est déjà dans ce dépôt (`tahns/scform`, public). Après la fusion de la pull request dans `main`, il n'y a rien d'autre à faire ici.

*(Pour repartir de zéro dans un autre dépôt : sur github.com, **+** → **New repository**, nomme-le par exemple `galia-app`, coche **Public**, puis **Create repository**. Ensuite, **Add file → Upload files** et glisse-dépose tous les fichiers de ce projet, dossier `.github` compris.)*

## 2. Ajouter les Secrets (tes identifiants)

Dans le dépôt : **Settings** → **Secrets and variables** → **Actions** → **New repository secret**. Crée chaque secret :

| Nom | Valeur | Obligatoire ? |
|---|---|---|
| `GALIA_USER` | ton e-mail de connexion au portail | ✅ oui |
| `GALIA_PASS` | ton mot de passe du portail | ✅ oui |
| `GALIA_DATA_KEY` | un code que tu inventes (ex. 8 caractères ou plus), qui chiffre tes données | ⭐ conseillé |
| `GALIA_ICS_URL` | le lien de ton calendrier `.ics` (voir plus bas) | facultatif |

**Lien `.ics`** : sur le portail, menu **Abonnement planning**. Copie le lien qui se termine par `.ics`. Il donne accès à ton planning **sans mot de passe**, donc mets-le uniquement en secret, jamais dans un fichier.

> 🔐 Tu as envoyé ton mot de passe en clair dans une conversation. Par sécurité, **change-le sur le portail** (« Modifier le mot de passe »), puis mets le nouveau dans `GALIA_PASS`.

## 3. Activer GitHub Pages

**Settings** → **Pages**, puis :
- **Source** : *Deploy from a branch*
- **Branch** : `main`, dossier `/ (root)`, puis **Save**

Après une minute environ, l'adresse de ton app s'affiche en haut de la page. Pour ce dépôt, c'est **https://tahns.github.io/Scform/**. Attention au **S majuscule** : l'adresse respecte les majuscules du nom du dépôt.

## 4. Lancer le workflow une première fois

Onglet **Actions**. Si GitHub le demande, clique sur *I understand… enable them*. Ensuite :
**Mise à jour Galia** (à gauche) → **Run workflow** → **Run workflow**.

Après 1 à 2 minutes, le point devient ✅ vert, et un commit « Mise à jour des données Galia » ajoute `data.json`. Pages se met à jour tout seul juste après.

Si le point est ❌ rouge, clique dessus puis ouvre l'étape **Lire le portail Galia**. Le message explique le problème, sans jamais afficher ton mot de passe. Le cas le plus courant : « Connexion échouée », ce qui veut dire que l'e-mail ou le mot de passe dans les Secrets est incorrect.

Ensuite, le workflow tourne tout seul toutes les 2 h. Le bouton **Run workflow** reste disponible pour forcer une mise à jour.

## 5. Installer l'app sur l'iPhone

1. Ouvre **Safari** (pas Chrome) et va sur l'adresse de l'étape 3.
2. Touche le bouton **Partager** (carré avec une flèche vers le haut).
3. Fais défiler, puis touche **Sur l'écran d'accueil** → **Ajouter**.
4. Lance **Galia** depuis l'écran d'accueil. Si tu as mis `GALIA_DATA_KEY`, entre ce code une fois.

L'app s'ouvre en plein écran, se rafraîchit à chaque ouverture (ou avec le bouton ↻) et affiche les dernières données même sans réseau.

## Bouton ↻ : actualisation instantanée (facultatif)

Sans réglage, ↻ recharge seulement les données déjà récupérées par le robot (toutes les 2 h). Pour que ↻ **relise le portail tout de suite** :

1. Sur github.com : photo de profil → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. Nom : *Galia app*. Choisis l'expiration la plus longue possible.
3. **Repository access** : *Only select repositories* → ce dépôt.
4. **Permissions** → **Actions** : *Read and write*. Ne coche rien d'autre.
5. Touche **Generate token** et copie la clé.
6. Dans l'app installée sur l'iPhone, touche **⚙︎** en haut, colle la clé, puis touche **Enregistrer**.

La clé reste uniquement sur ce téléphone et n'est jamais publiée. Elle permet seulement de lancer le robot de ce dépôt. Ensuite, ↻ (ou tirer l'écran vers le bas) lance le robot et affiche les nouvelles données au bout d'environ 1 minute. Quand la clé expire, l'app le dit : il suffit d'en créer une nouvelle.

## 6. Widget (écran d'accueil et écran verrouillé)

Une PWA ne peut pas avoir de widget sur iPhone. On passe donc par l'app gratuite **Scriptable** :

1. Installe **Scriptable** depuis l'App Store.
2. Sur l'iPhone, ouvre [`widget/galia-widget.js`](widget/galia-widget.js) sur GitHub, touche **Raw**, sélectionne tout et **Copie**.
3. Dans Scriptable, touche **+**, colle le texte et touche le titre pour le renommer **Galia**. *(Si tu utilises `GALIA_DATA_KEY`, mets ton code entre les guillemets de la ligne `const CODE = ''`.)* Touche **Done**.
4. Touche ▶︎ en bas pour vérifier : le widget doit s'afficher.
5. Sur l'écran d'accueil, appuie longuement dans le vide, puis touche **+** (en haut à gauche) → **Scriptable** → choisis la taille **petite** ou **moyenne** → **Ajouter le widget**.
6. Appuie longuement sur le widget, puis **Modifier le widget** → **Script** : choisis **Galia**.

Le widget affiche la prochaine salle, le cours et l'heure. La taille moyenne ajoute ta moyenne et la suite de la journée. Toucher le widget ouvre l'app. Il marche aussi sur l'**écran verrouillé** : appui long sur l'écran verrouillé → **Personnaliser** → **Ajouter des widgets** → Scriptable.

---

## Bon à savoir

- **Moyennes** : Galia n'en affiche pas, c'est l'app qui les calcule. Dans chaque matière, c'est la moyenne pondérée par les coefficients. La moyenne générale est la moyenne des matières. Les « Absence justifiée » et « Non saisie » sont exclues. Le résultat est **indicatif** : les coefficients officiels des épreuves du BTS ne sont pas pris en compte.
- **« Mis à jour il y a… »** : `data.json` n'est enregistré que quand quelque chose change (pour éviter un commit toutes les 2 h). Si rien ne bouge, l'heure affichée peut donc être ancienne, même quand tout fonctionne.
- **Pause de 60 jours** : GitHub désactive les tâches planifiées d'un dépôt public après 60 jours sans activité, par exemple pendant les vacances. Si ça arrive, va dans **Actions** → **Mise à jour Galia** → **Enable workflow**.
- **Tester sur ton ordinateur** (facultatif) :
  ```bash
  npm install
  ```
  ```bash
  npx playwright install chromium
  ```
  ```bash
  GALIA_USER="ton@email" GALIA_PASS="motdepasse" node scrape.js
  ```
  ```bash
  npm test
  ```
- **Comment se passe la connexion** : le portail (`alesia-formation.sc-form.net/GaliaEDC/`) redirige vers la page SC-Connect (`app.sc-form.net`). Le script y remplit l'e-mail et le mot de passe. Galia s'ouvre alors dans un nouvel onglet avec un identifiant de session dans l'adresse (`/(S(…))/`). Le script suit ces redirections et n'écrit jamais d'adresse de session dans le code.
