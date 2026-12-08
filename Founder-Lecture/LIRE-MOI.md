# Founder Lecture

Ce dossier unique remplace l’ancien kit Founder-Lecture-r01. N’ajoute pas un deuxième dossier du kit au dépôt. L’appli garde la même adresse et la même clé dédiée sur Render.

## Mettre à jour Sonara Pack MAIN (l’appli est déjà en ligne)

1. Dans Sonara Pack sur la branche `main`, remplace uniquement les trois fichiers suivants, à leurs emplacements existants sous `backend/features/growth/` :
   - `founder-reader.js`
   - `founder-reader.html`
   - `founder-reader-ui.js`
2. N’applique pas `integration.patch` à nouveau. Il ne sert qu’à une première installation. Pas de changement dans `server.js`, dans Render ou dans le Sheet.
3. Vérifie `git status --short`, puis commit et push uniquement ces trois fichiers. Attends que Render affiche **Live**.
4. Signale à Dot que c’est en ligne. L’autorisation se fait dans le navigateur cloud fourni par Dot, pas dans ton onglet habituel : coche l’option d’autorisation de ce navigateur et saisis la clé dédiée dans le formulaire, jamais dans le chat. La veille ne bascule qu’après vérification sur une nouvelle ouverture, sans ressaisie.

## Accès à Founder

Accès lecture seule aux statistiques agrégées MAIN et aux résultats SEO conservés par Founder. Aucune modification, aucune donnée financière, aucun accès d’administration. L’option navigateur expire au plus tard au bout de 365 jours. Si le navigateur perd la session plus tôt il faut réautoriser. Remplacer ou retirer `FOUNDER_READER_TOKEN` puis redéployer révoque les sessions, sans affecter l’export Sheet.

## Première installation seulement

Sur la pré-V1 publique de Sonara Pack (`main`), vérifie puis applique `integration.patch` depuis la racine du dépôt. Copie les trois fichiers listés ci-dessus dans `backend/features/growth/`. Une clé dédiée de 64 caractères hexadécimaux doit être configurée sur le service MAIN de Render dans `FOUNDER_READER_TOKEN`, jamais dans Git. URL : https://sonara-pack-beta.onrender.com/founder-reader

## Vérification locale

Depuis le dossier du kit : `node verifier.cjs`. Vérifie l’agrégation, l’accès par clé, l’autorisation temporaire d’un navigateur et la révocation avec des données fictives.
