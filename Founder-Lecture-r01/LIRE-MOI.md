# Founder Lecture · r01

Mini-appli privée pour consulter les chiffres de Founder MAIN à distance, même PC éteint **après installation sur le service Sonara Pack MAIN de Render**. Ne pas installer sur le serveur Windows de Founder : l'appli utilise côté Render les mêmes sources internes que lui, pas Google Sheets et pas sa clé admin.

## Installation à faire depuis ton checkout MAIN

1. Vérifie que tu es sur la pré-V1 publique de **Sonara Pack** : `git branch --show-current` doit afficher `main`. Ne copie rien dans Founder, LOCAL ou TEST.
2. Depuis la racine de Sonara Pack, vérifie puis applique le patch (remplace le chemin du ZIP décompressé). Si le premier ordre échoue, arrête : ne remplace pas tes fichiers au hasard.

   ```powershell
   git apply --check "C:\chemin\Founder-Lecture-r01\integration.patch"
   git apply "C:\chemin\Founder-Lecture-r01\integration.patch"
   ```

3. Copie les **trois nouveaux fichiers** du dossier `backend/features/growth` de ce kit dans le dossier du même nom de Sonara Pack : `founder-reader.js`, `founder-reader.html` et `founder-reader-ui.js`. Le patch ne modifie que `server.js` et `backend/features/growth/seo-radar.js`. Vérifie les changements avec `git status --short` et `git diff`.
4. Génère une **nouvelle clé dédiée**, différente de celles de Founder et du Sheet : `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Sur Render, ajoute-la au service MAIN sous `FOUNDER_READER_TOKEN`. Pas dans Git, le ZIP, une URL, une capture ou le chat. Ajoute cette variable quand tu es prêt à déployer ta version validée : selon l'option choisie, Render peut redéployer en enregistrant.
5. Après ton déploiement, ouvre `https://sonara-pack-beta.onrender.com/founder-reader` et saisis la clé dédiée. Dis-moi quand la page fonctionne pour vérifier ensemble l'accès depuis un autre navigateur. Le ZIP n'installe aucun accès tout seul et la clé n'est pas mémorisée par la page : elle est ressaisie pour chaque consultation. Pour révoquer l'accès, retire ou remplace la variable et redéploie ; le Sheet a une clé différente et n'est pas concerné.

## Ce que l'appli expose

- Comme dans les stats Founder : nouveaux comptes/artistes, retours quotidiens, comptes suivis, packs et morceaux obtenus. Le jour en cours est partiel ; les retours ne sont pas un total de personnes uniques sur 14 jours.
- SEO : compteurs de pages et dernier relevé Search Console déjà conservés par Founder. Les dates de relevé sont distinctes ; ouvrir la page ne lance ni inspection ni demande d'indexation. Si le cache n'a pas encore de données, l'appli l'indique.
- Aucun nom, mail, ID de compte, paiement, finance ou commande de modération. Aucun changement dans le Google Sheet ni dans la veille existante ; elle reste sur le Sheet tant que le nouvel accès distant n'a pas été vérifié.

L'API privée est `GET /api/founder-reader/v1/overview` avec `Authorization: Bearer <clé dédiée>`. Seuls les résultats autorisés sont renvoyés ; clé absente ou incorrecte : 401. N'utilise pas cette clé depuis un outil qui la journalise. Tant qu'aucune clé valide n'est configurée, l'appli n'enregistre pas ses routes.

## Reprise du travail

Base examinée : branche MAIN du dépôt Sonara-Pack-beta le 7 décembre 2026 ; l'export Sheet déjà présent n'est pas modifié. Patch contrôlé sur les fichiers exacts lus sur MAIN. Depuis le dossier décompressé : `node verifier.cjs` (Node 18+, aucune dépendance). Vérifie en local l'ouverture du tableau, l'authentification, les agrégats, les en-têtes et l'absence de droits d'écriture sur l'API du kit, sur données fictives. Aucun test de production ni déploiement n'a été exécuté.
