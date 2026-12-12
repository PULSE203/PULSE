PULSE — première version du projet

CONTENU
- index.html : structure de l'application
- styles.css : interface sombre noir et bleu, responsive
- app.js : fonctionnalités et sauvegarde locale
- manifest.webmanifest : identité PWA
- sw.js : cache hors connexion
- icons/pulse.svg : icône de l'application

POUR TESTER SUR WINDOWS
1. Décompresse le dossier.
2. Ouvre index.html dans un navigateur pour tester l'interface.
3. Pour tester l'installation PWA et le mode hors connexion, il faut servir le dossier via HTTPS ou localhost.
   Tu peux utiliser Visual Studio Code avec l'extension Live Server, ou un hébergement HTTPS gratuit.

POUR INSTALLER SUR IPHONE
1. Héberge le dossier sur un site HTTPS.
2. Ouvre l'adresse dans Safari sur l'iPhone.
3. Appuie sur Partager > Sur l'écran d'accueil > Ajouter.

POUR INSTALLER SUR WINDOWS
1. Ouvre le site HTTPS dans Edge ou Chrome.
2. Utilise l'icône Installer dans la barre d'adresse ou le menu du navigateur.

IMPORTANT
- Les données sont enregistrées localement dans le navigateur (localStorage).
- Cette première version ne synchronise pas encore les données entre iPhone et PC.
- Avant d'effacer les données ou de changer de navigateur/appareil, utilise Paramètres > Exporter mes données.
- Pour une vraie synchronisation multi-appareils, il faudra ajouter ensuite un compte et une base de données hébergée.
- Sur iPhone, l'installation PWA se fait depuis Safari. Certaines fonctions iOS peuvent différer d'Android.
