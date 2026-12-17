const {
  test, expect, CLIENT_FICTIF, AUTRE_CLIENT, creerCommande, expedierParApi, seConnecter, ouvrirCommande, capture,
} = require('../outils');

test.describe('Commandes', () => {
  test('DT-02 · Une nouvelle commande apparaît dans la liste « À préparer »', async ({ appli, request }, testInfo) => {
    let numero;
    await test.step('Se connecter à l’appli', async () => {
      await seConnecter(appli);
    });
    await test.step('Une commande arrive de la boutique', async () => {
      numero = await creerCommande(request, AUTRE_CLIENT, { plaid: 1 });
    });
    await test.step('Actualiser : la commande est listée avec son client, sa ville et son statut', async () => {
      await appli.getByTestId('bouton-actualiser').click();
      const ligne = appli.locator(`[data-testid="ligne-commande"][data-numero="${numero}"]`);
      await expect(ligne).toBeVisible();
      await expect(ligne.getByTestId('ligne-client')).toHaveText('Paul Durand');
      await expect(ligne.getByTestId('ligne-ville')).toHaveText('Bordeaux');
      await expect(ligne.getByTestId('ligne-statut')).toHaveText('À préparer');
      await capture(appli, testInfo, 'Commande reçue dans la liste');
    });
  });

  test('DT-03 · Le détail affiche le client, l’adresse, les articles et les montants', async ({ appli, request }, testInfo) => {
    let numero;
    await test.step('Une commande de 2 mugs et 1 carnet arrive de la boutique', async () => {
      numero = await creerCommande(request, CLIENT_FICTIF, { mug: 2, carnet: 1 });
    });
    await test.step('Ouvrir la commande dans l’appli', async () => {
      await seConnecter(appli);
      await ouvrirCommande(appli, numero);
    });
    await test.step('Vérifier le client et l’adresse de livraison', async () => {
      await expect(appli.getByTestId('detail-client-nom')).toHaveText('Jeanne Martin');
      await expect(appli.getByTestId('detail-client-email')).toHaveText('jeanne.martin@exemple.test');
      await expect(appli.getByTestId('detail-adresse')).toHaveText('12 rue des Lilas, 69003 Lyon');
      await expect(appli.getByTestId('detail-statut')).toHaveText('À préparer');
    });
    await test.step('Vérifier les articles et les montants', async () => {
      await expect(appli.getByTestId('detail-ligne-nom')).toHaveText(['Mug en céramique', 'Carnet A5 ligné']);
      await expect(appli.getByTestId('detail-ligne-quantite')).toHaveText(['2', '1']);
      await capture(appli, testInfo, 'Détail de la commande');
      await expect(appli.getByTestId('detail-sous-total')).toHaveText('34,30 €');
      await expect(appli.getByTestId('detail-livraison')).toHaveText('4,90 €');
      await expect(appli.getByTestId('detail-total')).toHaveText('39,20 €');
    });
  });

  test('DT-04 · Filtrer les commandes par statut et rechercher un numéro', async ({ appli, request }, testInfo) => {
    let aPreparer, expediee;
    await test.step('Deux commandes : une à préparer, une déjà expédiée', async () => {
      aPreparer = await creerCommande(request, CLIENT_FICTIF, { stylos: 1 });
      expediee = await creerCommande(request, AUTRE_CLIENT, { bougie: 1 });
      await expedierParApi(request, expediee, AUTRE_CLIENT);
      await seConnecter(appli);
    });
    const ligne = (numero) => appli.locator(`[data-testid="ligne-commande"][data-numero="${numero}"]`);
    await test.step('Filtre « Expédiée » : seule la commande expédiée reste', async () => {
      await appli.getByTestId('filtre-statut').selectOption('Expédiée');
      await expect(ligne(expediee)).toBeVisible();
      await expect(ligne(aPreparer)).toHaveCount(0);
    });
    await test.step('Filtre « À préparer » : seule la commande à préparer reste', async () => {
      await appli.getByTestId('filtre-statut').selectOption('À préparer');
      await expect(ligne(aPreparer)).toBeVisible();
      await expect(ligne(expediee)).toHaveCount(0);
    });
    await test.step('Recherche par numéro : une seule ligne', async () => {
      await appli.getByTestId('filtre-statut').selectOption('');
      await appli.getByTestId('recherche').fill(aPreparer);
      await expect(appli.getByTestId('ligne-commande')).toHaveCount(1);
      await expect(appli.getByTestId('ligne-numero')).toHaveText(aPreparer);
      await capture(appli, testInfo, 'Recherche par numéro');
    });
  });

  test('DT-05 · Expédier une commande depuis l’appli', async ({ appli, request }, testInfo) => {
    let numero;
    await test.step('Ouvrir une commande à préparer', async () => {
      numero = await creerCommande(request, CLIENT_FICTIF, { toteBag: 1 });
      await seConnecter(appli);
      await ouvrirCommande(appli, numero);
    });
    await test.step('L’adresse de livraison est pré-remplie avec celle du client', async () => {
      await expect(appli.getByTestId('exp-nom')).toHaveValue('Jeanne Martin');
      await expect(appli.getByTestId('exp-adresse')).toHaveValue('12 rue des Lilas');
      await expect(appli.getByTestId('exp-codePostal')).toHaveValue('69003');
      await expect(appli.getByTestId('exp-ville')).toHaveValue('Lyon');
    });
    await test.step('Sans transporteur, l’expédition est refusée', async () => {
      await appli.getByTestId('bouton-expedier').click();
      await expect(appli.getByTestId('erreur-expedition')).toHaveText('Choisissez un transporteur.');
      await expect(appli.getByTestId('detail-statut')).toHaveText('À préparer');
    });
    await test.step('Avec Colissimo, la commande passe à « Expédiée » avec un numéro de suivi', async () => {
      await appli.getByTestId('champ-transporteur').selectOption('Colissimo');
      await appli.getByTestId('bouton-expedier').click();
      await expect(appli.getByTestId('detail-statut')).toHaveText('Expédiée');
      await expect(appli.getByTestId('message-expedition')).toContainText('Commande expédiée avec Colissimo.');
      await expect(appli.getByTestId('expedition-numero-suivi')).toHaveText(/^QA[0-9A-F]{8}FR$/);
      await expect(appli.getByTestId('formulaire-expedition')).toBeHidden();
      await capture(appli, testInfo, 'Commande expédiée');
    });
    await test.step('Dans la liste, la commande est « Expédiée »', async () => {
      await appli.getByTestId('retour-liste').click();
      await appli.getByTestId('recherche').fill(numero);
      await expect(appli.getByTestId('ligne-statut')).toHaveText('Expédiée');
    });
  });
});
