// Configuration Playwright de QAI-desktop.
// - La boutique (dépôt QAI-demo, cloné à côté de ce dossier) est démarrée automatiquement sur le port 3200.
// - Projet « desktop » : tests de l'appli seule (les commandes sont créées directement par l'API de la boutique).
// - Projet « sit » : tests d'intégration qui enchaînent le site web et l'appli desktop.
const { defineConfig, devices } = require('@playwright/test');
const path = require('path');

const PORT_BOUTIQUE = 3200;
const DOSSIER_BOUTIQUE = process.env.DOSSIER_BOUTIQUE || path.join(__dirname, '..', 'QAI-demo');

module.exports = defineConfig({
  testDir: './tests',
  timeout: 45_000,
  expect: { timeout: 6_000 },
  workers: 1, // une seule fenêtre de l'appli à la fois : plus lisible quand on regarde les tests tourner.
  retries: 0,
  reporter: [
    ['list'],
    // Rapport client aux couleurs Q-AI (une page HTML, captures à côté) : npm run rapport.
    ['./rapport-qai.js', { titre: 'Campagne de tests desktop et SIT', application: 'Gestion des commandes (appli desktop) + site e-commerce', dossier: 'rapport-qai' ,
      // Bouton « Créer le ticket Jira » : Jira du client (valeurs fictives ici, voir README).
      jira: { site: 'https://votre-equipe.atlassian.net', idProjet: '10000', idTypeTicket: '10004' } }],
    // Rapport technique Playwright (traces pas à pas, pour l'équipe de dev) : npm run rapport:technique.
    ['html', { outputFolder: 'rapport-playwright', open: 'never' }],
  ],
  use: {
    baseURL: `http://localhost:${PORT_BOUTIQUE}`,
    locale: 'fr-FR',
    screenshot: 'on',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  projects: [
    { name: 'desktop', testMatch: 'desktop/**/*.spec.js' },
    { name: 'sit', testMatch: 'sit/**/*.spec.js' },
  ],
  webServer: {
    command: 'node server.js',
    cwd: DOSSIER_BOUTIQUE,
    url: `http://localhost:${PORT_BOUTIQUE}`,
    // Base de la boutique en mémoire : chaque campagne démarre vide et n'écrit rien dans le dossier QAI-demo.
    env: { PORT: String(PORT_BOUTIQUE), BUGS: process.env.BUGS_BOUTIQUE || '', DB_FICHIER: ':memory:' },
    reuseExistingServer: false,
    stdout: 'pipe',
  },
});
