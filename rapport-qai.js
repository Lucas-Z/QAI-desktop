// Rapport de campagne Q-AI : un reporter Playwright maison, sans dépendance.
// Il produit une page HTML (rapport-qai/index.html + captures/) aux couleurs Q-AI, lisible par un client :
// verdict de mise en production, indicateurs, anomalies par priorité, résultat attendu / constaté, captures.
// Le rapport technique Playwright reste disponible à côté pour les traces (npm run rapport).
//
// Chaque anomalie a un bouton « Créer le ticket Jira » qui ouvre le formulaire de création de Jira déjà
// rempli (titre, priorité, étapes, attendu / obtenu), et un bouton « Copier pour Jira » en secours.
// Aucune clé API : le développeur crée le ticket avec son propre compte Jira.
//
// Utilisation dans playwright.config.js :
//   reporter: [['./rapport-qai.js', {
//     application: 'La Petite Boutique',
//     jira: { site: 'https://mon-equipe.atlassian.net', idProjet: '10000', idTypeTicket: '10004' },
//   }]]
// Les réglages Jira peuvent aussi venir des variables JIRA_SITE, JIRA_ID_PROJET, JIRA_ID_TYPE_TICKET.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class RapportQai {
  constructor(options = {}) {
    this.options = {
      titre: 'Campagne de tests de non-régression',
      application: 'Application testée',
      dossier: 'rapport-qai',
      scenarios: 'SCENARIOS.md',
      rapportTechnique: '../rapport-playwright/index.html',
      ...options,
    };
    // Jira : valeurs d'exemple fictives, à remplacer par celles du client (voir README).
    this.options.jira = {
      site: 'https://votre-equipe.atlassian.net',
      idProjet: '10000',
      idTypeTicket: '10004',
      ...(options.jira || {}),
      ...(process.env.JIRA_SITE ? { site: process.env.JIRA_SITE } : {}),
      ...(process.env.JIRA_ID_PROJET ? { idProjet: process.env.JIRA_ID_PROJET } : {}),
      ...(process.env.JIRA_ID_TYPE_TICKET ? { idTypeTicket: process.env.JIRA_ID_TYPE_TICKET } : {}),
    };
    this.resultats = [];
  }

  onBegin(config) {
    this.racine = config.rootDir ? path.resolve(config.rootDir, '..') : process.cwd();
    if (config.configFile) this.racine = path.dirname(config.configFile);
    this.debut = new Date();
  }

  onTestEnd(test, result) {
    this.resultats.push({ test, result });
  }

  onEnd(bilan) {
    const fin = new Date();
    const cahier = lireScenarios(path.resolve(this.racine, this.options.scenarios));
    const dossier = path.resolve(this.racine, this.options.dossier);
    fs.rmSync(dossier, { recursive: true, force: true });
    fs.mkdirSync(path.join(dossier, 'captures'), { recursive: true });
    const cas = this.resultats.map(({ test, result }) => decrireTest(test, result, cahier, dossier));
    cas.sort((a, b) => a.id.localeCompare(b.id, 'fr', { numeric: true }));

    const html = page({ ...this.options, debut: this.debut, fin, cas, statutGlobal: bilan.status });
    const fichier = path.join(dossier, 'index.html');
    fs.writeFileSync(fichier, html);
    console.log(`\n  Rapport Q-AI : ${path.relative(process.cwd(), fichier)}\n`);
  }

  printsToStdio() {
    return false;
  }
}

// ---------- Lecture du cahier de tests (SCENARIOS.md) ----------
// Pour chaque scénario « ## NR-01 · Titre » : priorité et résultat attendu, affichés à côté du résultat constaté.
function lireScenarios(fichier) {
  const cahier = {};
  if (!fs.existsSync(fichier)) return cahier;
  let courant = null;
  let dansAttendu = false;
  for (const ligne of fs.readFileSync(fichier, 'utf8').split('\n')) {
    const titre = ligne.match(/^#{2,4}\s+([A-Z]+-\d+)\s*·\s*(.+)$/);
    if (titre) {
      courant = cahier[titre[1]] = { titre: titre[2].trim(), priorite: null, attendu: [] };
      dansAttendu = false;
      continue;
    }
    if (!courant) continue;
    const prio = ligne.match(/\*\*Priorité\*\*\s*:\s*(P\d)/);
    if (prio) courant.priorite = prio[1];
    if (/\*\*Résultat attendu\*\*/.test(ligne)) { dansAttendu = true; continue; }
    if (dansAttendu) {
      const puce = ligne.match(/^\s{2,}-\s+(.+)$/);
      if (puce) courant.attendu.push(puce[1].replace(/`/g, ''));
      else if (ligne.trim()) dansAttendu = false;
    }
  }
  return cahier;
}

// ---------- Mise en forme d'un test ----------
function decrireTest(test, result, cahier, dossier) {
  const nom = test.title;
  const id = (nom.match(/^([A-Z]+-\d+)/) || [, nom])[1];
  const titre = nom.replace(/^[A-Z]+-\d+\s*·\s*/, '');
  const fiche = cahier[id] || {};
  const statut = result.status === 'passed' ? 'ok' : result.status === 'skipped' ? 'ignore' : 'ko';

  const etapes = (result.steps || [])
    .filter((s) => s.category === 'test.step')
    .map((s) => ({ nom: s.title, ok: !s.error, duree: s.duration }));

  const captures = [];
  for (const a of result.attachments) {
    if (!a.contentType || !a.contentType.startsWith('image/')) continue;
    let corps = a.body;
    if (!corps && a.path && fs.existsSync(a.path)) corps = fs.readFileSync(a.path);
    if (!corps) continue;
    const libelle = a.name === 'screenshot' ? (statut === 'ko' ? 'Écran au moment de l’échec' : 'Écran final') : a.name;
    // Captures enregistrées à côté de la page (nommées par empreinte, donc sans doublon) : page légère.
    const nomFichier = `${crypto.createHash('sha1').update(corps).digest('hex').slice(0, 16)}.${a.contentType.split('/')[1]}`;
    fs.writeFileSync(path.join(dossier, 'captures', nomFichier), corps);
    captures.push({ libelle, src: `captures/${nomFichier}` });
  }

  const erreurBrute = result.errors.map((e) => sansCouleurs(e.message || e.value || '')).join('\n\n');
  return {
    id, titre, statut,
    priorite: fiche.priorite || '–',
    attendu: fiche.attendu || [],
    duree: result.duration,
    projet: test.parent?.project()?.name || '',
    etapes, captures,
    constat: statut === 'ko' ? resumerErreur(erreurBrute) : null,
    erreurBrute,
  };
}

function sansCouleurs(texte) {
  return texte.replace(/\u001b\[[0-9;]*m/g, '');
}

// Traduit le message Playwright en une phrase « attendu / obtenu » compréhensible par un non-technicien.
function resumerErreur(texte) {
  const attendu = texte.match(/^Expected[^:]*:\s*(.+)$/m);
  const obtenu = texte.match(/^Received[^:]*:\s*(.+)$/m);
  const nettoie = (v) => v.trim().replace(/^"(.*)"$/, '$1');
  if (attendu && obtenu) return { attendu: nettoie(attendu[1]), obtenu: nettoie(obtenu[1]) || '(rien ne s’affiche)' };
  if (/Timeout|timed out/i.test(texte)) return { texte: 'Un élément attendu n’est jamais apparu à l’écran.' };
  return { texte: texte.split('\n')[0] };
}

// ---------- Ticket Jira ----------
// Titre et description du ticket, construits à partir des informations du rapport (syntaxe wiki Jira simple).
function ticketJira(c, { application, debut }) {
  const titre = `[${c.id}] ${c.titre} (anomalie ${c.priorite})`;
  const lignes = [
    `*Scénario* : ${c.id} · ${c.titre}`,
    `*Priorité* : ${c.priorite}`,
    `*Application* : ${application}`,
    `*Détectée le* : ${dateFr(debut)}, campagne de non-régression automatisée Q-AI`,
    '',
  ];
  if (c.etapes.length) {
    lignes.push('*Étapes*');
    c.etapes.forEach((e) => lignes.push(`# ${e.nom}${e.ok ? '' : '  ← échec'}`));
    lignes.push('');
  }
  if (c.attendu.length) {
    lignes.push('*Résultat attendu (cahier de tests)*');
    c.attendu.forEach((a) => lignes.push(`- ${a}`));
    lignes.push('');
  }
  if (c.constat) {
    lignes.push('*Résultat obtenu*');
    lignes.push(c.constat.texte ? c.constat.texte : `Attendu : ${c.constat.attendu} / Obtenu : ${c.constat.obtenu}`);
    lignes.push('');
  }
  lignes.push('*Preuves* : captures d’écran et trace dans le rapport Q-AI de la campagne.');
  return { titre, description: lignes.join('\n') };
}

function lienJira(jira, ticket) {
  const params = new URLSearchParams({
    pid: jira.idProjet,
    issuetype: jira.idTypeTicket,
    summary: ticket.titre,
    description: ticket.description,
  });
  return `${jira.site.replace(/\/$/, '')}/secure/CreateIssueDetails!init.jspa?${params}`;
}

// ---------- Page HTML ----------
const ICONE_TICKET = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M12 5v14M5 12h14"/></svg>';
const echap = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const duree = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1).replace('.', ',')} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);
const dateFr = (d) => d.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });

function verdict(cas) {
  const ko = cas.filter((c) => c.statut === 'ko');
  const koP1 = ko.filter((c) => c.priorite === 'P1');
  if (!ko.length) return { classe: 'go', mot: 'Feu vert', phrase: 'Aucune régression détectée : la version peut être mise en production.' };
  if (koP1.length) return { classe: 'nogo', mot: 'Mise en production déconseillée', phrase: `${koP1.length} anomalie${koP1.length > 1 ? 's' : ''} bloquante${koP1.length > 1 ? 's' : ''} (P1) sur des parcours essentiels.` };
  return { classe: 'arbitrer', mot: 'À arbitrer', phrase: `${ko.length} anomalie${ko.length > 1 ? 's' : ''} non bloquante${ko.length > 1 ? 's' : ''} : décision à prendre avec le métier.` };
}

function anneau(ok, total) {
  const taux = total ? ok / total : 0;
  const r = 52, c = 2 * Math.PI * r;
  return `<svg viewBox="0 0 120 120" class="anneau" role="img" aria-label="${Math.round(taux * 100)} % de réussite">
    <circle cx="60" cy="60" r="${r}" class="fond"/>
    <circle cx="60" cy="60" r="${r}" class="ko-arc"/>
    <circle cx="60" cy="60" r="${r}" class="ok-arc" stroke-dasharray="${(c * taux).toFixed(1)} ${c.toFixed(1)}"/>
    <text x="60" y="58" class="pct">${Math.round(taux * 100)}<tspan class="pct-signe"> %</tspan></text>
    <text x="60" y="78" class="pct-legende">de réussite</text>
  </svg>`;
}

function page({ titre, application, debut, fin, cas, rapportTechnique, jira }) {
  const ok = cas.filter((c) => c.statut === 'ok').length;
  const ko = cas.filter((c) => c.statut === 'ko').length;
  const ignores = cas.filter((c) => c.statut === 'ignore').length;
  const v = verdict(cas);
  const prios = ['P1', 'P2', 'P3'].map((p) => {
    const liste = cas.filter((c) => c.priorite === p);
    return { p, total: liste.length, ko: liste.filter((c) => c.statut === 'ko').length };
  }).filter((x) => x.total);
  const anomalies = cas.filter((c) => c.statut === 'ko').sort((a, b) => a.priorite.localeCompare(b.priorite));
  const projets = [...new Set(cas.map((c) => c.projet).filter(Boolean))];

  const ligne = (c) => `<tr class="${c.statut}">
      <td><a href="#${echap(c.id)}">${echap(c.id)}</a></td>
      <td>${echap(c.titre)}${projets.length > 1 ? ` <span class="projet">${echap(c.projet)}</span>` : ''}</td>
      <td><span class="prio prio-${echap(c.priorite)}">${echap(c.priorite)}</span></td>
      <td class="num">${duree(c.duree)}</td>
      <td><span class="statut ${c.statut}">${{ ok: 'Conforme', ko: 'Anomalie', ignore: 'Non exécuté' }[c.statut]}</span></td>
    </tr>`;

  const constat = (c) => {
    if (!c.constat) return '';
    const corps = c.constat.texte
      ? `<p>${echap(c.constat.texte)}</p>`
      : `<div class="ecart"><div><span>Attendu</span><strong>${echap(c.constat.attendu)}</strong></div><div><span>Obtenu</span><strong class="obtenu">${echap(c.constat.obtenu)}</strong></div></div>`;
    return `<div class="bloc constat"><h4>Résultat constaté</h4>${corps}</div>`;
  };

  const actionsJira = (c) => {
    const t = ticketJira(c, { application, debut });
    return `<div class="jira">
      <a class="bouton-jira" href="${echap(lienJira(jira, t))}" target="_blank" rel="noopener">${ICONE_TICKET} Créer le ticket Jira</a>
      <button type="button" class="bouton-copier" data-texte="${echap(t.titre + '\n\n' + t.description)}">Copier pour Jira</button>
    </div>`;
  };

  const fiche = (c) => `<article class="fiche ${c.statut}" id="${echap(c.id)}">
    <header>
      <span class="statut ${c.statut}">${{ ok: 'Conforme', ko: 'Anomalie', ignore: 'Non exécuté' }[c.statut]}</span>
      <h3><span class="id">${echap(c.id)}</span> ${echap(c.titre)}</h3>
      <span class="prio prio-${echap(c.priorite)}">${echap(c.priorite)}</span>
    </header>
    <div class="fiche-corps">
      <div class="colonne">
        ${c.etapes.length ? `<div class="bloc"><h4>Étapes</h4><ol class="etapes">${c.etapes.map((e) => `<li class="${e.ok ? 'ok' : 'ko'}"><span>${echap(e.nom)}</span><em>${duree(e.duree)}</em></li>`).join('')}</ol></div>` : ''}
        ${c.attendu.length ? `<div class="bloc"><h4>Résultat attendu (cahier de tests)</h4><ul class="attendu">${c.attendu.map((a) => `<li>${echap(a)}</li>`).join('')}</ul></div>` : ''}
        ${constat(c)}
        ${c.statut === 'ko' ? actionsJira(c) : ''}
        ${c.erreurBrute ? `<details class="technique"><summary>Détail technique</summary><pre>${echap(c.erreurBrute)}</pre></details>` : ''}
      </div>
      <div class="captures">${c.captures.map((i) => `<figure><a href="${i.src}" target="_blank"><img src="${i.src}" alt="${echap(i.libelle)}" loading="lazy"></a><figcaption>${echap(i.libelle)}</figcaption></figure>`).join('')}</div>
    </div>
  </article>`;

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rapport Q-AI · ${echap(application)} · ${echap(debut.toLocaleDateString('fr-FR'))}</title>
<style>
  :root {
    --nuit: #0d0f13; --nuit-2: #161a22; --trait: #e3e7ee; --encre: #1a1f29; --doux: #5d6778;
    --bleu: #3b7ddd; --bleu-clair: #7fb2ff; --ok: #1f9d6b; --ok-fond: #e7f6ef; --ko: #e0532f; --ko-fond: #fdeee9;
    --orange: #c98500; --orange-fond: #fff5df; --papier: #f5f7fa;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--papier); color: var(--encre); font: 15px/1.55 "Space Grotesk", Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .bandeau { background: radial-gradient(1200px 300px at 85% -40%, #1d3a66 0%, transparent 60%), var(--nuit); color: #e9edf4; padding: 28px 0 88px; }
  .cadre { max-width: 1120px; margin: 0 auto; padding: 0 28px; }
  .marque { display: flex; align-items: center; gap: 10px; font-weight: 700; letter-spacing: .02em; }
  .logo { width: 34px; height: 34px; border-radius: 9px; display: grid; place-items: center; background: linear-gradient(135deg, var(--bleu-clair), #3b7ddd); color: var(--nuit); font-size: 15px; }
  .marque small { font-weight: 400; color: #9aa4b5; }
  .bandeau h1 { margin: 26px 0 6px; font-size: 30px; line-height: 1.2; }
  .meta { color: #9aa4b5; display: flex; flex-wrap: wrap; gap: 6px 22px; font-size: 14px; }
  .meta b { color: #e9edf4; font-weight: 500; }
  main { margin-top: -64px; }
  .synthese { display: grid; grid-template-columns: 1.6fr 1fr; gap: 18px; }
  .carte { background: #fff; border: 1px solid var(--trait); border-radius: 14px; padding: 22px 24px; box-shadow: 0 6px 24px rgba(13,15,19,.06); }
  .verdict { display: flex; gap: 22px; align-items: center; border-left: 6px solid var(--ok); }
  .verdict.nogo { border-left-color: var(--ko); } .verdict.arbitrer { border-left-color: var(--orange); }
  .verdict .etiquette { font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: var(--doux); }
  .verdict h2 { margin: 2px 0 6px; font-size: 26px; color: var(--ok); }
  .verdict.nogo h2 { color: var(--ko); } .verdict.arbitrer h2 { color: var(--orange); }
  .verdict p { margin: 0; color: var(--doux); }
  .anneau { width: 120px; flex: none; }
  .anneau circle { fill: none; stroke-width: 12; transform: rotate(-90deg); transform-origin: 60px 60px; }
  .anneau .fond { stroke: var(--trait); } .anneau .ko-arc { stroke: ${ko ? 'var(--ko)' : 'var(--trait)'}; } .anneau .ok-arc { stroke: var(--ok); stroke-linecap: ${ko ? 'butt' : 'round'}; }
  .pct { font-size: 30px; font-weight: 700; text-anchor: middle; fill: var(--encre); } .pct-signe { font-size: 16px; }
  .pct-legende { font-size: 11px; text-anchor: middle; fill: var(--doux); }
  .chiffres { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; text-align: center; }
  .chiffres div { padding: 6px 0; } .chiffres strong { display: block; font-size: 30px; line-height: 1.1; }
  .chiffres span { font-size: 13px; color: var(--doux); }
  .chiffres .v-ok strong { color: var(--ok); } .chiffres .v-ko strong { color: var(--ko); }
  .prios { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--trait); display: grid; gap: 8px; }
  .prio-ligne { display: grid; grid-template-columns: 36px 1fr auto; gap: 10px; align-items: center; font-size: 13px; }
  .barre { height: 8px; border-radius: 6px; background: var(--ok); overflow: hidden; display: flex; justify-content: flex-end; }
  .barre i { background: var(--ko); display: block; height: 100%; }
  section { margin-top: 34px; }
  section > h2 { font-size: 19px; margin: 0 0 12px; display: flex; align-items: baseline; gap: 10px; }
  section > h2 small { font-weight: 400; color: var(--doux); font-size: 14px; }
  table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid var(--trait); border-radius: 14px; overflow: hidden; }
  th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--doux); background: #fafbfc; padding: 10px 14px; border-bottom: 1px solid var(--trait); }
  td { padding: 10px 14px; border-bottom: 1px solid var(--trait); vertical-align: middle; }
  tr:last-child td { border-bottom: 0; } tr.ko td { background: #fffaf8; }
  td a { color: var(--encre); font-weight: 600; text-decoration: none; font-family: "JetBrains Mono", ui-monospace, Menlo, monospace; font-size: 13px; }
  .num { text-align: right; color: var(--doux); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .statut { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; font-size: 12.5px; font-weight: 600; white-space: nowrap; }
  .statut::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  .statut.ok { color: var(--ok); background: var(--ok-fond); } .statut.ko { color: var(--ko); background: var(--ko-fond); } .statut.ignore { color: var(--doux); background: #eef0f3; }
  .prio { display: inline-block; font-size: 12px; font-weight: 700; padding: 2px 8px; border-radius: 6px; background: #eef0f3; color: var(--doux); }
  .prio-P1 { background: #1a1f29; color: #fff; } .prio-P2 { background: #dbe7fb; color: #1d4f9c; }
  .projet { font-size: 11.5px; color: var(--doux); border: 1px solid var(--trait); border-radius: 5px; padding: 1px 6px; margin-left: 4px; }
  .fiche { background: #fff; border: 1px solid var(--trait); border-radius: 14px; margin-bottom: 16px; overflow: hidden; }
  .fiche.ko { border-color: #f3c3b5; }
  .fiche > header { display: flex; align-items: center; gap: 12px; padding: 14px 20px; border-bottom: 1px solid var(--trait); }
  .fiche.ko > header { background: var(--ko-fond); border-bottom-color: #f3c3b5; }
  .fiche h3 { margin: 0; font-size: 16px; flex: 1; } .fiche .id { font-family: "JetBrains Mono", ui-monospace, Menlo, monospace; font-size: 13.5px; color: var(--doux); margin-right: 4px; }
  .fiche-corps { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; padding: 18px 20px; }
  .bloc { margin-bottom: 14px; } .bloc h4 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--doux); }
  .etapes { margin: 0; padding: 0; list-style: none; counter-reset: e; }
  .etapes li { counter-increment: e; display: flex; gap: 10px; padding: 5px 0; border-bottom: 1px dashed var(--trait); font-size: 14px; }
  .etapes li::before { content: counter(e); flex: none; width: 21px; height: 21px; border-radius: 50%; font-size: 11.5px; font-weight: 700; display: grid; place-items: center; background: var(--ok-fond); color: var(--ok); }
  .etapes li.ko::before { background: var(--ko); color: #fff; content: "✕"; }
  .etapes li span { flex: 1; } .etapes em { color: var(--doux); font-style: normal; font-size: 12.5px; font-variant-numeric: tabular-nums; }
  .attendu { margin: 0; padding-left: 18px; font-size: 14px; } .attendu li { margin: 2px 0; }
  .constat { background: var(--ko-fond); border-radius: 10px; padding: 12px 14px; } .constat h4 { color: var(--ko); } .constat p { margin: 0; }
  .ecart { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .ecart span { display: block; font-size: 12px; color: var(--doux); } .ecart strong { font-size: 18px; } .ecart .obtenu { color: var(--ko); }
  details.technique { font-size: 13px; color: var(--doux); } details.technique summary { cursor: pointer; }
  details.technique pre { white-space: pre-wrap; background: var(--nuit-2); color: #e9edf4; padding: 12px; border-radius: 8px; font-size: 12px; overflow: auto; max-height: 260px; }
  .jira { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 14px; }
  .bouton-jira, .bouton-copier { display: inline-flex; align-items: center; gap: 8px; font: inherit; font-size: 13.5px; font-weight: 600; border-radius: 8px; padding: 8px 14px; cursor: pointer; text-decoration: none; }
  .bouton-jira { background: #0c66e4; color: #fff; border: 1px solid #0c66e4; } .bouton-jira:hover { background: #0055cc; }
  .bouton-jira svg { width: 15px; height: 15px; }
  .bouton-copier { background: #fff; color: var(--encre); border: 1px solid var(--trait); } .bouton-copier:hover { border-color: var(--doux); }
  .bouton-copier.copie { color: var(--ok); border-color: var(--ok); }
  .captures { display: grid; gap: 12px; align-content: start; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
  .captures figure { margin: 0; border: 1px solid var(--trait); border-radius: 10px; overflow: hidden; background: #fafbfc; }
  .captures img { display: block; width: 100%; max-height: 260px; object-fit: cover; object-position: top; }
  .captures figcaption { font-size: 12.5px; padding: 6px 10px; color: var(--doux); border-top: 1px solid var(--trait); }
  details.conformes > summary { cursor: pointer; list-style: none; font-size: 19px; font-weight: 700; margin-bottom: 12px; }
  details.conformes > summary small { font-weight: 400; color: var(--doux); font-size: 14px; }
  details.conformes > summary::before { content: "▸ "; color: var(--doux); } details.conformes[open] > summary::before { content: "▾ "; }
  .rien { background: var(--ok-fond); color: var(--ok); border-radius: 12px; padding: 16px 20px; font-weight: 600; }
  footer.pied { margin: 40px 0 30px; color: var(--doux); font-size: 13px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; border-top: 1px solid var(--trait); padding-top: 16px; }
  footer.pied a { color: var(--bleu); }
  @media (max-width: 820px) { .synthese, .fiche-corps { grid-template-columns: 1fr; } .verdict { flex-direction: column; align-items: flex-start; } }
  @media print {
    body { background: #fff; } .bandeau { padding-bottom: 28px; -webkit-print-color-adjust: exact; print-color-adjust: exact; } main { margin-top: 18px; }
    .carte, .fiche, table { box-shadow: none; break-inside: avoid; } details.technique, .jira { display: none; } details.conformes > * { display: block; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head>
<body>
<div class="bandeau"><div class="cadre">
  <div class="marque"><span class="logo">Q</span> Q-AI <small>· Quality with AI</small></div>
  <h1>${echap(titre)}</h1>
  <div class="meta">
    <span>Application : <b>${echap(application)}</b></span>
    <span>Exécutée le <b>${echap(dateFr(debut))}</b></span>
    <span>Durée : <b>${duree(fin - debut)}</b></span>
    <span>Scénarios : <b>${cas.length}</b></span>
  </div>
</div></div>

<main class="cadre">
  <div class="synthese">
    <div class="carte verdict ${v.classe}">
      ${anneau(ok, ok + ko)}
      <div>
        <div class="etiquette">Verdict de la campagne</div>
        <h2>${echap(v.mot)}</h2>
        <p>${echap(v.phrase)}</p>
      </div>
    </div>
    <div class="carte">
      <div class="chiffres">
        <div><strong>${cas.length}</strong><span>scénarios</span></div>
        <div class="v-ok"><strong>${ok}</strong><span>conformes</span></div>
        <div class="v-ko"><strong>${ko}</strong><span>anomalies</span></div>
      </div>
      ${prios.length ? `<div class="prios">${prios.map((x) => `<div class="prio-ligne"><span class="prio prio-${x.p}">${x.p}</span><div class="barre"><i style="width:${(100 * x.ko / x.total).toFixed(0)}%"></i></div><span>${x.total - x.ko}/${x.total}</span></div>`).join('')}</div>` : ''}
      ${ignores ? `<p style="margin:10px 0 0;font-size:13px;color:var(--doux)">${ignores} scénario(s) non exécuté(s).</p>` : ''}
    </div>
  </div>

  <section>
    <h2>Anomalies détectées <small>${ko ? 'classées par priorité' : ''}</small></h2>
    ${anomalies.length ? anomalies.map(fiche).join('') : '<div class="rien">Aucune anomalie : tous les scénarios sont conformes au cahier de tests.</div>'}
  </section>

  <section>
    <h2>Tous les scénarios</h2>
    <table>
      <thead><tr><th>Réf.</th><th>Scénario</th><th>Priorité</th><th style="text-align:right">Durée</th><th>Statut</th></tr></thead>
      <tbody>${cas.map(ligne).join('')}</tbody>
    </table>
  </section>

  <section>
    <details class="conformes">
      <summary>Preuves des scénarios conformes <small>(${ok} scénarios, étapes et captures)</small></summary>
      ${cas.filter((c) => c.statut !== 'ko').map(fiche).join('')}
    </details>
  </section>

  <footer class="pied">
    <span>Rapport généré automatiquement par Q-AI · tests Playwright · ${echap(dateFr(fin))}</span>
    <span>Traces détaillées pour l’équipe technique : <a href="${echap(rapportTechnique)}">rapport technique</a></span>
  </footer>
</main>
<script>
  // « Copier pour Jira » : copie le titre et la description du ticket, à coller dans Jira.
  document.querySelectorAll('.bouton-copier').forEach((bouton) => {
    bouton.addEventListener('click', async () => {
      const texte = bouton.dataset.texte;
      try { await navigator.clipboard.writeText(texte); }
      catch {
        const zone = document.createElement('textarea');
        zone.value = texte; document.body.appendChild(zone); zone.select();
        document.execCommand('copy'); zone.remove();
      }
      bouton.textContent = 'Copié ✓'; bouton.classList.add('copie');
      setTimeout(() => { bouton.textContent = 'Copier pour Jira'; bouton.classList.remove('copie'); }, 2000);
    });
  });
</script>
</body>
</html>`;
}

module.exports = RapportQai;
