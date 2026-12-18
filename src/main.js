// Processus principal de l'appli desktop « Gestion des commandes » de La Petite Boutique.
// Il ouvre la fenêtre et fait les appels à l'API back-office de la boutique (dépôt QAI-demo).
// L'interface (src/ui) ne parle jamais directement au réseau : elle passe par window.api (voir preload.js).

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config.json'), 'utf8'));
const URL_BOUTIQUE = (process.env.URL_BOUTIQUE || config.urlBoutique).replace(/\/$/, '');

// --- Bugs désactivables (même principe que la boutique) ------------------------------------
// Source 1 : config.json -> "bugs". Source 2 (prioritaire) : variable BUGS, ex. BUGS=tous ou BUGS=totalCommande
const bugs = { ...config.bugs };
if (process.env.BUGS !== undefined && process.env.BUGS !== '') {
  const demandes = process.env.BUGS.split(',').map((s) => s.trim());
  for (const nom of Object.keys(bugs)) bugs[nom] = demandes.includes('tous') || demandes.includes(nom);
}

// Compte opérateur FICTIF de démonstration.
const OPERATEUR = { email: 'preparateur@boutique.test', motDePasse: 'Prepa1234!', nom: 'Alex (préparation)' };
let operateurConnecte = null;

// Adresse de l'entrepôt (fictive) : utilisée par le bug « adresseLivraison ».
const CODE_POSTAL_ENTREPOT = '75011';

async function appelBoutique(chemin, options = {}) {
  let r;
  try {
    r = await fetch(URL_BOUTIQUE + chemin, {
      ...options,
      headers: { 'Content-Type': 'application/json', 'X-Cle-BackOffice': config.cleBackOffice, ...(options.headers || {}) },
    });
  } catch {
    return { ok: false, erreur: `Boutique injoignable (${URL_BOUTIQUE}). Lancez-la avec « npm start » dans QAI-demo.` };
  }
  const donnees = await r.json().catch(() => ({}));
  if (r.ok) return { ok: true, donnees };
  if (r.status === 404 && !donnees.erreur) {
    // La boutique répond mais ne connaît pas l'API back-office : elle tourne avec une ancienne version.
    return { ok: false, erreur: `La boutique (${URL_BOUTIQUE}) n'a pas l'API back-office : mettez QAI-demo à jour (git pull) puis redémarrez-la (Ctrl+C, puis npm start).` };
  }
  return { ok: false, erreur: donnees.erreur || `Erreur ${r.status}` };
}

ipcMain.handle('infos', () => ({ urlBoutique: URL_BOUTIQUE, bugs }));

ipcMain.handle('connexion', (e, { email = '', motDePasse = '' }) => {
  if (email.trim().toLowerCase() !== OPERATEUR.email || motDePasse !== OPERATEUR.motDePasse) {
    return { ok: false, erreur: 'Identifiant ou mot de passe opérateur incorrect.' };
  }
  operateurConnecte = OPERATEUR;
  return { ok: true, operateur: { email: OPERATEUR.email, nom: OPERATEUR.nom } };
});

ipcMain.handle('deconnexion', () => { operateurConnecte = null; return { ok: true }; });

function exigerConnexion() {
  return operateurConnecte ? null : { ok: false, erreur: 'Veuillez vous connecter.' };
}

ipcMain.handle('commandes', async () => exigerConnexion() || appelBoutique('/api/backoffice/commandes'));

ipcMain.handle('commande', async (e, numero) =>
  exigerConnexion() || appelBoutique('/api/backoffice/commandes/' + encodeURIComponent(numero)));

ipcMain.handle('expedier', async (e, { numero, transporteur, adresseLivraison, notifierClient }) => {
  const refus = exigerConnexion();
  if (refus) return refus;
  const adresse = { ...adresseLivraison };
  // BUG volontaire : le code postal de l'entrepôt part à la place de celui du client.
  // L'écran affiche la bonne adresse : seul un test de bout en bout (SIT) le voit.
  if (bugs.adresseLivraison) adresse.codePostal = CODE_POSTAL_ENTREPOT;
  // BUG volontaire : la demande de notification n'est pas transmise, mais l'appli annonce « client notifié ».
  const notifier = bugs.notificationClient ? false : Boolean(notifierClient);
  return appelBoutique(`/api/backoffice/commandes/${encodeURIComponent(numero)}/expedition`, {
    method: 'POST',
    body: JSON.stringify({ transporteur, adresseLivraison: adresse, notifierClient: notifier }),
  });
});

function creerFenetre() {
  const fenetre = new BrowserWindow({
    width: 1240, height: 820, minWidth: 980, minHeight: 640,
    title: 'Gestion des commandes · La Petite Boutique',
    backgroundColor: '#f6f1ea',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  fenetre.removeMenu();
  fenetre.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

app.whenReady().then(() => {
  const actifs = Object.entries(bugs).filter(([, v]) => v).map(([k]) => k);
  console.log(`Gestion des commandes reliée à ${URL_BOUTIQUE}`);
  console.log(actifs.length ? `⚠️  Bugs activés : ${actifs.join(', ')}` : '✅ Aucun bug activé');
  creerFenetre();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) creerFenetre(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
