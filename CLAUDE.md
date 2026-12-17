# Repères sur ce dépôt (appli desktop de gestion des commandes + tests SIT)

Contexte : démo commerciale de Lucas (Q-AI, tests de non-régression automatisés). Répondre en français,
privilégier la simplicité, expliquer les choix brièvement comme à un PO technique.

- Appli Electron : `src/main.js` (fenêtre, API boutique, bugs), `src/preload.js`, `src/ui/`. Lancement : `npm start` (la boutique QAI-demo doit tourner sur le port 3000).
- La boutique est le dépôt QAI-demo, cloné à côté (`../QAI-demo`, ou variable `DOSSIER_BOUTIQUE`). Les tests la démarrent sur le port 3200.
- Tests : `tests/desktop/*.spec.js` (DT-xx) et `tests/sit/*.spec.js` (SIT-xx), un test par scénario de `SCENARIOS.md`. Lancement : `npm test`.
- Bugs de démo : `config.json` → `bugs`, ou variable `BUGS` ; bugs de la boutique pendant les tests : `BUGS_BOUTIQUE`.
- Tout nouveau scénario : l'ajouter d'abord dans `SCENARIOS.md`, puis son test avec le même numéro.
- Ne jamais mettre de vraie clé API ni de donnée personnelle réelle dans le code (la clé back-office est fictive).
- Sous Linux en root (conteneur), l'appli doit être lancée avec `--no-sandbox` et un écran virtuel (`xvfb-run`) ; la fixture des tests ajoute `--no-sandbox` toute seule.
