SONARA PACK - PORTAIL 3D / ASSET SOURCE
=======================================
Contient : fichier Blender 60 FPS, 360 images (6 s), disque d'accretion, horizon, anneaux animes, camera synchronisee, gabarit de 425 fragments (masque par defaut, aucune texture de maquette), masque de sortie anime.
Aucune image d'interface fictive ni musique. Les ecrans reels sont fournis par le site.

INTEGRATION WEB (a developper et tester sur LOCAL puis TEST)
Un .blend n'est pas une ressource web executable. Reproduire les geometries/shaders en WebGL ou canvas de maniere optimisee ; conserver les timings et l'apparence. L'effet s'affiche au-dessus de la page reelle, les fragments utilisent des elements visuels locaux non sensibles (ne jamais capturer ni exporter mots de passe, codes ou champs prives). Charger uniquement au besoin, avec secours sans animation et respect de prefers-reduced-motion.
0-1 s : portail apparait
1-5,1 s : desagregation et orbite ; approche camera
5,1-6 s : cercle de sortie lumineux, decouverte progressive de la page cible
Flux 1 : inscription -> notice Demo existante -> Valider -> portail -> Demo.
Flux 2 : quitter Demo -> portail -> inscription.
Flux 3 : inscription reussie OU connexion reussie -> portail -> vrai Sonara.
Inscription reussie : pas de double ecran de chargement visuel ; portail remplace l'ancien chargement, mais ne contourne jamais la verification serveur, session, ni la preparation des donnees.
Connexion : conserver le chargement/verification obligatoire. Ne franchir le portail qu'apres reussite ; si erreur, revenir a l'interface et afficher l'erreur.
Pas de portail ailleurs. Ne rien pousser en MAIN avant tests et validation.
