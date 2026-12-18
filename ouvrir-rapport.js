// Ouvre le rapport Q-AI du dernier passage dans le navigateur par défaut (macOS, Windows, Linux).
const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');

const fichier = path.join(__dirname, 'rapport-qai', 'index.html');
if (!fs.existsSync(fichier)) {
  console.error('Aucun rapport pour l’instant : lancer d’abord « npm test ».');
  process.exit(1);
}
const commande = { darwin: 'open', win32: 'start ""' }[process.platform] || 'xdg-open';
exec(`${commande} "${fichier}"`);
console.log(`Rapport ouvert : ${fichier}`);
