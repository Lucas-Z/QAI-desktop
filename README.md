# QAI-desktop · Appli desktop de gestion des commandes + tests SIT

*Une démo **Q-AI** · Quality with AI.*

Le back-office de « La Petite Boutique » : une appli de bureau (macOS, Windows, Linux) où un préparateur
voit arriver les commandes passées sur le site, les vérifie, les expédie à la bonne adresse et informe le client.
Elle est reliée à la boutique du dépôt [QAI-demo](https://github.com/Lucas-Z/QAI-demo).

Le dépôt contient :
- l'appli desktop (connexion opérateur, liste filtrable des commandes, détail, expédition avec notification) ;
- 5 tests de l'appli seule (DT-01 à DT-05) et 3 tests d'intégration SIT qui enchaînent site web et appli (SIT-01 à SIT-03), décrits dans `SCENARIOS.md` ;
- 3 bugs activables par un interrupteur, dont 2 que seuls les tests SIT détectent ;
- un rapport de campagne aux couleurs Q-AI (verdict, anomalies par priorité, attendu / obtenu, captures de l'appli et du site), plus le rapport technique Playwright.

![Liste des commandes](captures/2-liste.png)

## Démarrage rapide
Prérequis : Node.js 18 ou plus récent, et les deux dépôts clonés **côte à côte** :

```
Code/
├── QAI-demo/       ← la boutique (site web)
└── QAI-desktop/    ← ce dépôt
```

```bash
cd QAI-demo && npm run installer && cd ..   # une seule fois
cd QAI-desktop && npm run installer         # une seule fois : dépendances, Electron et Chromium

# Pour manipuler à la main : deux terminaux
cd QAI-demo && npm start                    # le site sur http://localhost:3000
cd QAI-desktop && npm start                 # l'appli desktop, reliée au site

# Pour les tests (le site est démarré tout seul sur le port 3200)
npm test                                    # les 8 tests : desktop + SIT
npm run rapport                             # ouvre le rapport Q-AI dans le navigateur
npm run rapport:technique                   # rapport technique Playwright (traces)
```

Compte opérateur (fictif) : `preparateur@boutique.test` / `Prepa1234!`.

**Après un `git pull` dans QAI-demo, redémarrer la boutique** (Ctrl+C puis `npm start`) : sinon elle tourne avec l'ancien code et l'appli affiche une erreur 404. `npm test` n'est pas concerné, il lance sa propre boutique sur le port 3200.
Pour que le site soit ailleurs que dans `../QAI-demo`, indiquer son dossier dans `DOSSIER_BOUTIQUE`.

### Autres commandes
| Commande | Effet |
|---|---|
| `npm run test:desktop` | Seulement les tests de l'appli (DT-xx) |
| `npm run test:sit` | Seulement les tests d'intégration (SIT-xx) |
| `npm run test:bugs` | Tous les tests avec les 3 bugs de l'appli activés |
| `npm run start:bugs` | L'appli avec les 3 bugs activés |

## Bugs de démonstration
Les bugs s'activent dans `config.json` → `bugs`, ou avec la variable `BUGS` (`BUGS=tous`, `BUGS=adresseLivraison,notificationClient`).
Les bugs de la boutique restent pilotables pendant les tests avec `BUGS_BOUTIQUE` (par exemple `BUGS_BOUTIQUE=validationEmail`).

| Interrupteur | Ce qui est cassé | Tests qui échouent |
|---|---|---|
| `totalCommande` | Le total affiché oublie les frais de livraison | DT-03, SIT-01 |
| `adresseLivraison` | Le code postal de l'entrepôt part au transporteur ; l'écran affiche pourtant la bonne adresse | SIT-02 |
| `notificationClient` | L'appli annonce « client informé » mais aucun e-mail ne part | SIT-03 |

## Déroulé de démonstration (5 minutes)
1. Lancer le site et l'appli. Passer une commande sur le site, cliquer sur « Actualiser » dans l'appli : elle est là.
2. L'expédier, puis montrer côté site la page « Suivre ma commande » et la « Boîte e-mail de test » (`/emails-test`).
3. `npm test` puis `npm run rapport` : 8 tests verts, avec captures de l'appli et du site.
4. Passer `"adresseLivraison": true` dans `config.json` et relancer `npm test` : **les 5 tests de l'appli restent verts**, seul SIT-02 échoue. La capture montre un colis envoyé à « 75011 Lyon » au lieu de « 69003 Lyon ».
5. Message clé : tester chaque application séparément ne suffit pas, il faut aussi tester le parcours de bout en bout.

## Choix techniques (décisions)
- **Electron + Playwright.** L'appli est une vraie appli de bureau (fenêtre, installable sur Mac et Windows),
  et Playwright sait piloter Electron. Résultat : un seul outil et un seul rapport pour le site, l'appli et les SIT,
  et des tests qui tournent aussi bien sur le Mac de développement que sur un poste client Windows ou en CI.
- **Pourquoi pas pywinauto, FlaUI ou Appium ici ?** Ces outils servent à piloter des applis natives Windows (WinForms, WPF)
  ou macOS. Ils ne fonctionnent que sur leur système, et une appli de démo écrite pour eux ne tournerait pas sur les deux.
  Pour un client dont le logiciel métier est une appli native Windows, la même démarche s'applique avec pywinauto ou FlaUI :
  mêmes scénarios, même découpage desktop / SIT, seul le « pilote » change.
- **Robot Framework écarté pour l'instant.** Le rapport HTML Playwright, avec étapes nommées en français et captures,
  est déjà lisible par un PO ; ajouter un deuxième outil compliquerait la démo.
- **La boutique reste la source de vérité.** L'appli lit et met à jour les commandes via une petite API back-office de la boutique,
  protégée par une clé fictive. Pas de base de données : tout est en mémoire, un redémarrage remet à zéro.
- **Aucun e-mail réel.** Les notifications sont rangées dans une « boîte e-mail de test » de la boutique, consultable à `/emails-test`.
- **Tests desktop isolés, SIT réalistes.** Les tests DT créent leurs commandes directement par l'API (rapide, ciblé) ;
  les tests SIT passent par le vrai site comme un client.
- **Sélecteurs `data-testid`**, comme dans la boutique : un changement de style ne casse pas les tests.

## Structure
```
src/main.js        processus principal : fenêtre, appels à l'API de la boutique, bugs
src/preload.js     pont sécurisé entre l'interface et le processus principal
src/ui/            interface (HTML, CSS, JS sans framework)
tests/desktop/     tests de l'appli seule (DT-xx)
tests/sit/         tests d'intégration site → appli (SIT-xx)
tests/outils.js    lancement de l'appli, données fictives, actions communes
captures/          captures d'écran de l'appli et du site
```

## Rapport Q-AI et tickets Jira
Dans le rapport Q-AI (`npm run rapport`), chaque anomalie propose :
- **Créer le ticket Jira** : ouvre le formulaire de création de Jira déjà rempli avec le titre, la priorité, les étapes, le résultat attendu et le résultat obtenu. Le développeur vérifie puis clique sur Créer, avec son propre compte : aucune clé API. Les captures sont à glisser à la main depuis le rapport.
- **Copier pour Jira** : copie le même texte, à coller dans un ticket (solution de secours).

Pour brancher le Jira d'un client, renseigner dans `playwright.config.js` (option `jira` du rapport) ou en variables d'environnement :

| Réglage | Variable | Où le trouver |
|---|---|---|
| `site` | `JIRA_SITE` | adresse du Jira, par exemple `https://mon-equipe.atlassian.net` |
| `idProjet` | `JIRA_ID_PROJET` | identifiant numérique du projet : `<site>/rest/api/2/project/<CLÉ>` → champ `id` |
| `idTypeTicket` | `JIRA_ID_TYPE_TICKET` | identifiant du type « Bug » : `<site>/rest/api/2/issuetype` → champ `id` |

Les valeurs livrées sont fictives : sans Jira branché, le bouton ouvre une adresse qui n'existe pas.
