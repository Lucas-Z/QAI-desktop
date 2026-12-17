// Pont sécurisé entre l'interface et le processus principal : seules ces fonctions sont exposées.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  infos: () => ipcRenderer.invoke('infos'),
  connexion: (email, motDePasse) => ipcRenderer.invoke('connexion', { email, motDePasse }),
  deconnexion: () => ipcRenderer.invoke('deconnexion'),
  commandes: () => ipcRenderer.invoke('commandes'),
  commande: (numero) => ipcRenderer.invoke('commande', numero),
  expedier: (demande) => ipcRenderer.invoke('expedier', demande),
});
