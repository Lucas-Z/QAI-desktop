// Outils partagés : lancement de l'appli desktop, données fictives, actions communes.
const { test: base, expect, _electron: electron } = require('@playwright/test');
const path = require('path');

// Clients FICTIFS : aucune donnée personnelle réelle.
const CLIENT_FICTIF = {
  nom: 'Jeanne Martin', email: 'jeanne.martin@exemple.test',
  adresse: '12 rue des Lilas', codePostal: '69003', ville: 'Lyon',
};
const AUTRE_CLIENT = {
  nom: 'Paul Durand', email: 'paul.durand@exemple.test',
  adresse: '4 place des Tilleuls', codePostal: '33000', ville: 'Bordeaux',
};
const OPERATEUR = { email: 'preparateur@boutique.test', motDePasse: 'Prepa1234!' };
const CLE_BACKOFFICE = 'demo-backoffice-cle-fictive'; // clé fictive de démonstration
const PRODUITS = { mug: 1, carnet: 2, toteBag: 3, bougie: 4, plaid: 5, stylos: 6 };

// Fixture « appli » : ouvre l'appli desktop reliée à la boutique de test, et la referme après le test.
const test = base.extend({
  appli: async ({ baseURL }, use, testInfo) => {
    const args = [path.join(__dirname, '..')];
    if (process.platform === 'linux' && process.getuid && process.getuid() === 0) args.unshift('--no-sandbox');
    const application = await electron.launch({
      args,
      env: { ...process.env, URL_BOUTIQUE: baseURL, BUGS: process.env.BUGS || '' },
    });
    const fenetre = await application.firstWindow();
    await fenetre.setViewportSize({ width: 1240, height: 820 }).catch(() => {});
    await use(fenetre);
    await testInfo.attach('Appli desktop en fin de test', { body: await fenetre.screenshot(), contentType: 'image/png' });
    await application.close();
  },
});

// Crée une commande directement par l'API de la boutique (préparation de données pour les tests desktop).
async function creerCommande(request, client, articles) {
  const lignes = Object.entries(articles).map(([cle, quantite]) => ({ id: PRODUITS[cle], quantite }));
  const r = await request.post('/api/commandes', { data: { client, lignes } });
  expect(r.status(), 'création de la commande de test').toBe(201);
  return (await r.json()).numero;
}

async function expedierParApi(request, numero, client) {
  const r = await request.post(`/api/backoffice/commandes/${numero}/expedition`, {
    headers: { 'X-Cle-BackOffice': CLE_BACKOFFICE },
    data: { transporteur: 'Colissimo', adresseLivraison: client, notifierClient: false },
  });
  expect(r.ok(), 'expédition de la commande de test').toBeTruthy();
}

async function seConnecter(fenetre) {
  await fenetre.getByTestId('champ-identifiant').fill(OPERATEUR.email);
  await fenetre.getByTestId('champ-mot-de-passe').fill(OPERATEUR.motDePasse);
  await fenetre.getByTestId('bouton-connexion').click();
  await expect(fenetre.getByTestId('vue-liste')).toBeVisible();
}

// Retrouve une commande par son numéro dans la liste et ouvre son détail.
async function ouvrirCommande(fenetre, numero) {
  await fenetre.getByTestId('bouton-actualiser').click();
  await fenetre.getByTestId('recherche').fill(numero);
  await fenetre.locator(`[data-testid="ligne-commande"][data-numero="${numero}"]`).click();
  await expect(fenetre.getByTestId('detail-numero')).toHaveText(numero);
}

async function capture(cible, testInfo, libelle) {
  await testInfo.attach(libelle, { body: await cible.screenshot(), contentType: 'image/png' });
}

module.exports = {
  test, expect, CLIENT_FICTIF, AUTRE_CLIENT, OPERATEUR, CLE_BACKOFFICE,
  creerCommande, expedierParApi, seConnecter, ouvrirCommande, capture,
};
