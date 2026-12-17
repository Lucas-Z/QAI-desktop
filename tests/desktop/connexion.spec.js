const { test, expect, OPERATEUR, capture } = require('../outils');

test('DT-01 · Connexion opérateur refusée puis acceptée', async ({ appli }, testInfo) => {
  await test.step('Un mauvais mot de passe est refusé', async () => {
    await appli.getByTestId('champ-identifiant').fill(OPERATEUR.email);
    await appli.getByTestId('champ-mot-de-passe').fill('mauvais-mot-de-passe');
    await appli.getByTestId('bouton-connexion').click();
    await expect(appli.getByTestId('erreur-connexion')).toHaveText('Identifiant ou mot de passe opérateur incorrect.');
    await expect(appli.getByTestId('appli')).toBeHidden();
  });
  await test.step('Le bon mot de passe ouvre la liste des commandes', async () => {
    await appli.getByTestId('champ-mot-de-passe').fill(OPERATEUR.motDePasse);
    await appli.getByTestId('bouton-connexion').click();
    await expect(appli.getByTestId('vue-liste')).toBeVisible();
    await expect(appli.getByTestId('nom-operateur')).toHaveText('Alex (préparation)');
    await capture(appli, testInfo, 'Liste des commandes après connexion');
  });
  await test.step('La déconnexion ramène à l’écran de connexion', async () => {
    await appli.getByTestId('bouton-deconnexion').click();
    await expect(appli.getByTestId('ecran-connexion')).toBeVisible();
  });
});
