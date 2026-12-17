# Scénarios de test · Gestion des commandes (appli desktop) et SIT

Cahier de tests de l'appli desktop de La Petite Boutique, et des tests d'intégration (SIT) qui enchaînent
le site web (dépôt QAI-demo) et l'appli. Chaque scénario est automatisé dans `tests/`, avec son numéro dans le nom du test.

**Données de test communes**

| Donnée | Valeur |
|---|---|
| Compte opérateur (fictif) | `preparateur@boutique.test` / `Prepa1234!` |
| Client fictif 1 | Jeanne Martin, 12 rue des Lilas, 69003 Lyon, jeanne.martin@exemple.test |
| Client fictif 2 | Paul Durand, 4 place des Tilleuls, 33000 Bordeaux, paul.durand@exemple.test |
| Transporteurs | Colissimo, Chronopost, Mondial Relay |
| Frais de livraison | 4,90 € en dessous de 50 € d'achat, offerte à partir de 50 € |

Les tests **desktop** créent leurs commandes directement par l'API de la boutique (préparation de données rapide).
Les tests **SIT** passent la commande comme un vrai client, sur le site.

**Priorités** : P1 = bloquant (on ne peut plus livrer), P2 = important, P3 = confort.

---

## Tests de l'appli desktop

### DT-01 · Connexion opérateur refusée puis acceptée
- **Priorité** : P1 · **Fichier** : `tests/desktop/connexion.spec.js`
- **Étapes** : 1. Saisir l'identifiant opérateur et un mauvais mot de passe. 2. Saisir le bon mot de passe. 3. Se déconnecter.
- **Résultat attendu**
  - Étape 1 : « Identifiant ou mot de passe opérateur incorrect. », l'appli reste sur l'écran de connexion.
  - Étape 2 : la liste des commandes s'affiche, l'opérateur « Alex (préparation) » est indiqué.
  - Étape 3 : retour à l'écran de connexion.

### DT-02 · Une nouvelle commande apparaît dans la liste « À préparer »
- **Priorité** : P1 · **Fichier** : `tests/desktop/commandes.spec.js`
- **Préconditions** : opérateur connecté.
- **Étapes** : 1. Une commande de 1 « Plaid en laine » arrive pour Paul Durand. 2. Cliquer sur « Actualiser ».
- **Résultat attendu** : la commande est listée avec le client « Paul Durand », la ville « Bordeaux » et le statut « À préparer ».

### DT-03 · Le détail affiche le client, l'adresse, les articles et les montants
- **Priorité** : P1 · **Fichier** : `tests/desktop/commandes.spec.js`
- **Préconditions** : une commande de 2 « Mug en céramique » et 1 « Carnet A5 ligné » pour Jeanne Martin.
- **Étapes** : 1. Rechercher la commande et l'ouvrir.
- **Résultat attendu**
  - Client « Jeanne Martin », e-mail, adresse « 12 rue des Lilas, 69003 Lyon », statut « À préparer ».
  - Articles : Mug en céramique × 2, Carnet A5 ligné × 1.
  - Sous-total 34,30 €, livraison 4,90 €, total 39,20 €.

### DT-04 · Filtrer les commandes par statut et rechercher un numéro
- **Priorité** : P3 · **Fichier** : `tests/desktop/commandes.spec.js`
- **Préconditions** : une commande à préparer et une commande déjà expédiée.
- **Étapes** : 1. Filtrer sur « Expédiée ». 2. Filtrer sur « À préparer ». 3. Revenir à « Tous les statuts » et rechercher le numéro de la commande à préparer.
- **Résultat attendu** : chaque filtre n'affiche que les commandes du statut choisi ; la recherche n'affiche qu'une ligne, la bonne.

### DT-05 · Expédier une commande depuis l'appli
- **Priorité** : P1 · **Fichier** : `tests/desktop/commandes.spec.js`
- **Préconditions** : une commande à préparer pour Jeanne Martin, ouverte dans l'appli.
- **Étapes** : 1. Vérifier l'adresse pré-remplie. 2. Cliquer sur « Expédier la commande » sans transporteur. 3. Choisir Colissimo et expédier. 4. Revenir à la liste.
- **Résultat attendu**
  - Étape 1 : destinataire, adresse, code postal et ville sont ceux du client.
  - Étape 2 : « Choisissez un transporteur. », la commande reste « À préparer ».
  - Étape 3 : statut « Expédiée », message « Commande expédiée avec Colissimo. », numéro de suivi au format `QAxxxxxxxxFR`.
  - Étape 4 : la commande est « Expédiée » dans la liste.

---

## Tests SIT (site web → appli desktop)

### SIT-01 · La commande passée sur le site arrive dans l'appli avec les bonnes informations
- **Priorité** : P1 · **Fichier** : `tests/sit/parcours-commande.spec.js`
- **Étapes**
  1. Site : commander 2 « Tote bag en coton bio » et 1 « Bougie parfumée » avec le client fictif 1.
  2. Appli : se connecter, retrouver la commande par son numéro et l'ouvrir.
- **Résultat attendu**
  - La commande est « À préparer ».
  - Nom, e-mail et adresse sont identiques à la saisie du site.
  - Articles identiques, total 54,80 € (30,00 € + 19,90 € + 4,90 € de livraison).

### SIT-02 · La commande expédiée part à l'adresse saisie sur le site
- **Priorité** : P1 · **Fichier** : `tests/sit/parcours-commande.spec.js`
- **Étapes**
  1. Site : commander 1 « Plaid en laine » avec le client fictif 1.
  2. Appli : expédier la commande avec Chronopost.
  3. Site : ouvrir la page de suivi de la commande.
- **Résultat attendu**
  - Statut « Expédiée », transporteur Chronopost, même numéro de suivi que dans l'appli.
  - Adresse de livraison : « Jeanne Martin, 12 rue des Lilas, 69003 Lyon ».

### SIT-03 · Le client est informé par e-mail que sa commande est partie
- **Priorité** : P2 · **Fichier** : `tests/sit/parcours-commande.spec.js`
- **Étapes**
  1. Site : commander 3 « Lot de 3 stylos » avec le client fictif 1.
  2. Appli : expédier avec Mondial Relay, case « Informer le client par e-mail » cochée.
  3. Site : ouvrir la boîte e-mail de test du client.
- **Résultat attendu**
  - L'appli annonce « Client informé par e-mail ».
  - La boîte de test contient un e-mail « Votre commande CMD-xxxxxx est partie », qui cite Mondial Relay et le numéro de suivi.

---

## Correspondance avec les bugs de démonstration

| Bug activable (`config.json`) | Ce qu'il casse | Tests qui échouent |
|---|---|---|
| `totalCommande` | L'appli affiche un total sans les frais de livraison | DT-03, SIT-01 |
| `adresseLivraison` | Le code postal de l'entrepôt part au transporteur à la place de celui du client ; l'écran affiche pourtant la bonne adresse | SIT-02 uniquement |
| `notificationClient` | L'appli annonce « client informé » mais aucun e-mail ne part | SIT-03 uniquement |

Les deux derniers bugs sont **invisibles pour les tests de l'appli seule** : c'est tout l'intérêt des tests SIT.
