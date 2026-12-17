// Tests SIT (intégration) : le client commande sur le site web, l'opérateur traite la commande dans l'appli desktop.
// Chaque test utilise deux « écrans » : page = navigateur du client, appli = fenêtre de l'appli desktop.
const { test, expect, CLIENT_FICTIF, seConnecter, ouvrirCommande, capture } = require('../outils');

// Parcours client réel sur le site : catalogue > fiche produit > panier > commande > confirmation.
async function commanderSurLeSite(page, articles, client) {
  for (const [nomProduit, quantite] of articles) {
    await page.goto('/');
    await page.getByRole('link', { name: nomProduit }).click();
    await page.getByTestId('quantite').fill(String(quantite));
    await page.getByTestId('ajouter-panier').click();
    await expect(page.getByTestId('confirmation-ajout')).toBeVisible();
  }
  await page.goto('/commande');
  for (const [champ, valeur] of Object.entries(client)) await page.getByTestId(`champ-${champ}`).fill(valeur);
  await page.getByTestId('valider-commande').click();
  await expect(page.getByTestId('numero-commande')).toHaveText(/^CMD-\d{6}$/);
  return page.getByTestId('numero-commande').textContent();
}

async function expedierDansAppli(appli, numero, transporteur) {
  await seConnecter(appli);
  await ouvrirCommande(appli, numero);
  await appli.getByTestId('champ-transporteur').selectOption(transporteur);
  await appli.getByTestId('bouton-expedier').click();
  await expect(appli.getByTestId('detail-statut')).toHaveText('Expédiée');
  return appli.getByTestId('expedition-numero-suivi').textContent();
}

test.describe('SIT · Site web → appli desktop', () => {
  test('SIT-01 · La commande passée sur le site arrive dans l’appli avec les bonnes informations', async ({ page, appli }, testInfo) => {
    let numero;
    await test.step('Site : commander 2 « Tote bag en coton bio » et 1 « Bougie parfumée »', async () => {
      numero = await commanderSurLeSite(page, [['Tote bag en coton bio', 2], ['Bougie parfumée', 1]], CLIENT_FICTIF);
      await capture(page, testInfo, 'Site : commande confirmée');
    });
    await test.step('Appli : retrouver la commande au statut « À préparer »', async () => {
      await seConnecter(appli);
      await ouvrirCommande(appli, numero);
      await expect(appli.getByTestId('detail-statut')).toHaveText('À préparer');
    });
    await test.step('Appli : client et adresse identiques à la saisie sur le site', async () => {
      await expect(appli.getByTestId('detail-client-nom')).toHaveText(CLIENT_FICTIF.nom);
      await expect(appli.getByTestId('detail-client-email')).toHaveText(CLIENT_FICTIF.email);
      await expect(appli.getByTestId('detail-adresse')).toHaveText('12 rue des Lilas, 69003 Lyon');
    });
    await test.step('Appli : articles et montant identiques (30,00 € + 19,90 € + 4,90 € de livraison)', async () => {
      await expect(appli.getByTestId('detail-ligne-nom')).toHaveText(['Tote bag en coton bio', 'Bougie parfumée']);
      await expect(appli.getByTestId('detail-ligne-quantite')).toHaveText(['2', '1']);
      await capture(appli, testInfo, 'Appli : commande reçue');
      await expect(appli.getByTestId('detail-total')).toHaveText('54,80 €');
    });
  });

  test('SIT-02 · La commande expédiée part à l’adresse saisie sur le site', async ({ page, appli }, testInfo) => {
    let numero, numeroSuivi;
    await test.step('Site : commander 1 « Plaid en laine »', async () => {
      numero = await commanderSurLeSite(page, [['Plaid en laine', 1]], CLIENT_FICTIF);
    });
    await test.step('Appli : expédier la commande avec Chronopost', async () => {
      numeroSuivi = await expedierDansAppli(appli, numero, 'Chronopost');
      await capture(appli, testInfo, 'Appli : commande expédiée');
    });
    await test.step('Site : la page de suivi affiche « Expédiée », le transporteur et le même numéro de suivi', async () => {
      await page.goto('/suivi?numero=' + numero);
      await expect(page.getByTestId('suivi-statut')).toHaveText('Expédiée');
      await expect(page.getByTestId('suivi-transporteur')).toHaveText('Chronopost');
      await expect(page.getByTestId('suivi-numero-colis')).toHaveText(numeroSuivi);
    });
    await test.step('Site : l’adresse de livraison est bien celle du client', async () => {
      await capture(page, testInfo, 'Site : suivi de la commande');
      await expect(page.getByTestId('suivi-adresse')).toHaveText('Jeanne Martin, 12 rue des Lilas, 69003 Lyon');
    });
  });

  test('SIT-03 · Le client est informé par e-mail que sa commande est partie', async ({ page, appli }, testInfo) => {
    let numero, numeroSuivi;
    await test.step('Site : commander 3 « Lot de 3 stylos »', async () => {
      numero = await commanderSurLeSite(page, [['Lot de 3 stylos', 3]], CLIENT_FICTIF);
    });
    await test.step('Appli : expédier avec Mondial Relay, case « Informer le client » cochée', async () => {
      await seConnecter(appli);
      await ouvrirCommande(appli, numero);
      await expect(appli.getByTestId('case-notifier')).toBeChecked();
      await appli.getByTestId('champ-transporteur').selectOption('Mondial Relay');
      await appli.getByTestId('bouton-expedier').click();
      await expect(appli.getByTestId('message-expedition')).toContainText('Client informé par e-mail');
      numeroSuivi = await appli.getByTestId('expedition-numero-suivi').textContent();
    });
    await test.step('Boîte e-mail de test : le client a reçu « Votre commande … est partie » avec le numéro de suivi', async () => {
      await page.goto('/emails-test?destinataire=' + encodeURIComponent(CLIENT_FICTIF.email));
      const email = page.getByTestId('email').filter({ hasText: `Votre commande ${numero} est partie` });
      await capture(page, testInfo, 'Boîte e-mail de test du client');
      await expect(email).toHaveCount(1);
      await expect(email.getByTestId('email-corps')).toContainText(numeroSuivi);
      await expect(email.getByTestId('email-corps')).toContainText('Mondial Relay');
    });
  });
});
