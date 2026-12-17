// Interface de l'appli desktop : connexion opérateur, liste des commandes, détail et expédition.
// Les données viennent de la boutique via window.api (processus principal), jamais directement du réseau.

const $ = (id) => document.querySelector(`[data-testid="${id}"]`);
const formatPrix = (n) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n);
const formatDate = (iso) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const formatAdresse = (a) => `${a.nom}, ${a.adresse}, ${a.codePostal} ${a.ville}`;
const echapper = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let bugs = {};
let commandes = [];
let commandeOuverte = null;
let minuterie = null;

// BUG volontaire (si activé) : le total affiché oublie les frais de livraison.
function totalAffiche(c) {
  return bugs.totalCommande ? c.sousTotal : c.total;
}

function afficherErreurBoutique(message) {
  $('erreur-boutique').hidden = !message;
  $('erreur-boutique').textContent = message || '';
}

// --- Connexion -------------------------------------------------------------------------------
$('formulaire-connexion').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await window.api.connexion($('champ-identifiant').value, $('champ-mot-de-passe').value);
  if (!r.ok) { $('erreur-connexion').textContent = r.erreur; return; }
  $('erreur-connexion').textContent = '';
  $('champ-mot-de-passe').value = '';
  $('nom-operateur').textContent = r.operateur.nom;
  $('ecran-connexion').hidden = true;
  $('appli').hidden = false;
  afficherListe();
  minuterie = setInterval(() => { if (!$('vue-liste').hidden) chargerCommandes(); }, 5000);
});

$('bouton-deconnexion').addEventListener('click', async () => {
  await window.api.deconnexion();
  clearInterval(minuterie);
  $('appli').hidden = true;
  $('ecran-connexion').hidden = false;
});

// --- Liste ---------------------------------------------------------------------------------------
async function chargerCommandes() {
  const r = await window.api.commandes();
  if (!r.ok) { afficherErreurBoutique(r.erreur); return; }
  afficherErreurBoutique('');
  commandes = r.donnees;
  dessinerListe();
}

function dessinerListe() {
  const texte = $('recherche').value.trim().toLowerCase();
  const statut = $('filtre-statut').value;
  const visibles = commandes.filter((c) =>
    (!statut || c.statut === statut) &&
    (!texte || c.numero.toLowerCase().includes(texte) || c.client.nom.toLowerCase().includes(texte)));
  $('compteur-a-preparer').textContent = commandes.filter((c) => c.statut === 'À préparer').length;
  $('aucune-commande').hidden = visibles.length > 0;
  $('lignes-commandes').innerHTML = visibles.map((c) => `
    <tr data-testid="ligne-commande" data-numero="${echapper(c.numero)}" tabindex="0">
      <td data-testid="ligne-numero"><strong>${echapper(c.numero)}</strong></td>
      <td>${formatDate(c.date)}</td>
      <td data-testid="ligne-client">${echapper(c.client.nom)}</td>
      <td data-testid="ligne-ville">${echapper(c.client.ville)}</td>
      <td class="nombre" data-testid="ligne-total">${formatPrix(totalAffiche(c))}</td>
      <td><span class="statut ${c.statut === 'Expédiée' ? 'expediee' : ''}" data-testid="ligne-statut">${echapper(c.statut)}</span></td>
    </tr>`).join('');
}

function afficherListe() {
  $('vue-detail').hidden = true;
  $('vue-liste').hidden = false;
  chargerCommandes();
}

$('bouton-actualiser').addEventListener('click', chargerCommandes);
$('recherche').addEventListener('input', dessinerListe);
$('filtre-statut').addEventListener('change', dessinerListe);
$('retour-liste').addEventListener('click', afficherListe);
$('nav-commandes').addEventListener('click', afficherListe);
$('lignes-commandes').addEventListener('click', (e) => {
  const ligne = e.target.closest('tr[data-numero]');
  if (ligne) ouvrirCommande(ligne.dataset.numero);
});

// --- Détail --------------------------------------------------------------------------------------
async function ouvrirCommande(numero) {
  const r = await window.api.commande(numero);
  if (!r.ok) { afficherErreurBoutique(r.erreur); return; }
  commandeOuverte = r.donnees;
  dessinerDetail();
  $('vue-liste').hidden = true;
  $('vue-detail').hidden = false;
}

function dessinerDetail() {
  const c = commandeOuverte;
  $('detail-numero').textContent = c.numero;
  $('detail-date').textContent = formatDate(c.date);
  $('detail-statut').textContent = c.statut;
  $('detail-statut').classList.toggle('expediee', c.statut === 'Expédiée');
  $('detail-client-nom').textContent = c.client.nom;
  $('detail-client-email').textContent = c.client.email;
  $('detail-adresse').textContent = `${c.client.adresse}, ${c.client.codePostal} ${c.client.ville}`;
  $('detail-lignes').innerHTML = c.lignes.map((l) => `
    <tr data-testid="detail-ligne">
      <td data-testid="detail-ligne-nom">${echapper(l.nom)}</td>
      <td class="nombre" data-testid="detail-ligne-quantite">${l.quantite}</td>
      <td class="nombre">${formatPrix(l.prix)}</td>
      <td class="nombre">${formatPrix(l.prix * l.quantite)}</td>
    </tr>`).join('');
  $('detail-sous-total').textContent = formatPrix(c.sousTotal);
  $('detail-livraison').textContent = c.livraison === 0 ? 'Offerte' : formatPrix(c.livraison);
  $('detail-total').textContent = formatPrix(totalAffiche(c));

  const aPreparer = c.statut === 'À préparer';
  $('formulaire-expedition').hidden = !aPreparer;
  $('bloc-expedition').hidden = aPreparer;
  $('erreur-expedition').textContent = '';
  if (aPreparer) {
    $('champ-transporteur').value = '';
    $('exp-nom').value = c.client.nom;
    $('exp-adresse').value = c.client.adresse;
    $('exp-codePostal').value = c.client.codePostal;
    $('exp-ville').value = c.client.ville;
    $('case-notifier').checked = true;
    $('message-expedition').textContent = '';
  } else if (c.expedition) {
    $('expedition-transporteur').textContent = c.expedition.transporteur;
    $('expedition-numero-suivi').textContent = c.expedition.numeroSuivi;
    $('expedition-adresse').textContent = formatAdresse(c.expedition.adresse);
  }
}

$('formulaire-expedition').addEventListener('submit', async (e) => {
  e.preventDefault();
  const transporteur = $('champ-transporteur').value;
  if (!transporteur) { $('erreur-expedition').textContent = 'Choisissez un transporteur.'; return; }
  const adresseLivraison = {
    nom: $('exp-nom').value.trim(), adresse: $('exp-adresse').value.trim(),
    codePostal: $('exp-codePostal').value.trim(), ville: $('exp-ville').value.trim(),
  };
  if (!adresseLivraison.nom || !adresseLivraison.adresse || !/^\d{5}$/.test(adresseLivraison.codePostal) || !adresseLivraison.ville) {
    $('erreur-expedition').textContent = "L'adresse de livraison est incomplète.";
    return;
  }
  const notifierClient = $('case-notifier').checked;
  $('bouton-expedier').disabled = true;
  const r = await window.api.expedier({ numero: commandeOuverte.numero, transporteur, adresseLivraison, notifierClient });
  $('bouton-expedier').disabled = false;
  if (!r.ok) { $('erreur-expedition').textContent = r.erreur; return; }
  commandeOuverte = r.donnees;
  dessinerDetail();
  // L'écran reprend l'adresse saisie : il ne peut pas savoir ce qui est réellement parti.
  $('expedition-adresse').textContent = formatAdresse(adresseLivraison);
  $('message-expedition').textContent = `Commande expédiée avec ${transporteur}.` +
    (notifierClient ? ` Client informé par e-mail (${commandeOuverte.client.email}).` : '');
});

// --- Démarrage -----------------------------------------------------------------------------------
window.api.infos().then((infos) => {
  bugs = infos.bugs;
  $('url-boutique').textContent = 'Boutique : ' + infos.urlBoutique;
});
