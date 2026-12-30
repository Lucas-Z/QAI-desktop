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
    --prune: #400a53; --trait: #e6dfea; --encre: #400a53; --doux: #6f5a7a;
    --bleu: #4393fa; --framboise: #f21155; --ok: #1d66cc; --ok-fond: #e8f2ff; --ko: #d40c48; --ko-fond: #fdebf1; /* ok et ko : bleu et framboise foncés pour rester lisibles en petit */
    --arbitrage: #400a53; --papier: #faf7fb;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--papier); color: var(--encre); font: 15px/1.55 "Space Grotesk", Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .bandeau { background: var(--prune); color: #fff; padding: 28px 0 88px; }
  .cadre { max-width: 1120px; margin: 0 auto; padding: 0 28px; }
  .marque { display: flex; align-items: center; gap: 16px; }
  .logo { display: block; height: 40px; width: auto; }
  .marque small { font-size: 15px; color: #e3d5ea; }
  .bandeau h1 { margin: 26px 0 6px; font-size: 30px; line-height: 1.2; }
  .meta { color: #d9c8e2; display: flex; flex-wrap: wrap; gap: 6px 22px; font-size: 14px; }
  .meta b { color: #fff; font-weight: 500; }
  main.cadre { margin-top: -64px; }
  .synthese { display: grid; grid-template-columns: 1.6fr 1fr; gap: 18px; }
  .carte { background: #fff; border: 1px solid var(--trait); border-radius: 14px; padding: 22px 24px; box-shadow: 0 6px 24px rgba(64,10,83,.08); }
  .verdict { display: flex; gap: 22px; align-items: center; border-left: 6px solid var(--bleu); }
  .verdict.nogo { border-left-color: var(--framboise); } .verdict.arbitrer { border-left-color: var(--arbitrage); }
  .verdict .etiquette { font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: var(--doux); }
  .verdict h2 { margin: 2px 0 6px; font-size: 26px; color: var(--ok); }
  .verdict.nogo h2 { color: var(--ko); } .verdict.arbitrer h2 { color: var(--arbitrage); }
  .verdict p { margin: 0; color: var(--doux); }
  .anneau { width: 120px; flex: none; }
  .anneau circle { fill: none; stroke-width: 12; transform: rotate(-90deg); transform-origin: 60px 60px; }
  .anneau .fond { stroke: var(--trait); } .anneau .ko-arc { stroke: ${ko ? 'var(--framboise)' : 'var(--trait)'}; } .anneau .ok-arc { stroke: var(--bleu); stroke-linecap: ${ko ? 'butt' : 'round'}; }
  .pct { font-size: 30px; font-weight: 700; text-anchor: middle; fill: var(--encre); } .pct-signe { font-size: 16px; }
  .pct-legende { font-size: 11px; text-anchor: middle; fill: var(--doux); }
  .chiffres { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; text-align: center; }
  .chiffres div { padding: 6px 0; } .chiffres strong { display: block; font-size: 30px; line-height: 1.1; }
  .chiffres span { font-size: 13px; color: var(--doux); }
  .chiffres .v-ok strong { color: var(--ok); } .chiffres .v-ko strong { color: var(--ko); }
  .prios { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--trait); display: grid; gap: 8px; }
  .prio-ligne { display: grid; grid-template-columns: 36px 1fr auto; gap: 10px; align-items: center; font-size: 13px; }
  .barre { height: 8px; border-radius: 6px; background: var(--bleu); overflow: hidden; display: flex; justify-content: flex-end; }
  .barre i { background: var(--framboise); display: block; height: 100%; }
  section { margin-top: 34px; }
  section > h2 { font-size: 19px; margin: 0 0 12px; display: flex; align-items: baseline; gap: 10px; }
  section > h2 small { font-weight: 400; color: var(--doux); font-size: 14px; }
  table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid var(--trait); border-radius: 14px; overflow: hidden; }
  th { text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--doux); background: #faf7fb; padding: 10px 14px; border-bottom: 1px solid var(--trait); }
  td { padding: 10px 14px; border-bottom: 1px solid var(--trait); vertical-align: middle; }
  tr:last-child td { border-bottom: 0; } tr.ko td { background: #fff7fa; }
  td a { color: var(--encre); font-weight: 600; text-decoration: none; font-family: "JetBrains Mono", ui-monospace, Menlo, monospace; font-size: 13px; }
  .num { text-align: right; color: var(--doux); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .statut { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; font-size: 12.5px; font-weight: 600; white-space: nowrap; }
  .statut::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  .statut.ok { color: var(--ok); background: var(--ok-fond); } .statut.ko { color: var(--ko); background: var(--ko-fond); } .statut.ignore { color: var(--doux); background: #f1ebf4; }
  .prio { display: inline-block; font-size: 12px; font-weight: 700; padding: 2px 8px; border-radius: 6px; background: #f1ebf4; color: var(--doux); }
  .prio-P1 { background: var(--prune); color: #fff; } .prio-P2 { background: #dcebff; color: var(--prune); }
  .projet { font-size: 11.5px; color: var(--doux); border: 1px solid var(--trait); border-radius: 5px; padding: 1px 6px; margin-left: 4px; }
  .fiche { background: #fff; border: 1px solid var(--trait); border-radius: 14px; margin-bottom: 16px; overflow: hidden; }
  .fiche.ko { border-color: #f7bfd0; }
  .fiche > header { display: flex; align-items: center; gap: 12px; padding: 14px 20px; border-bottom: 1px solid var(--trait); }
  .fiche.ko > header { background: var(--ko-fond); border-bottom-color: #f7bfd0; }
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
  details.technique pre { white-space: pre-wrap; background: var(--prune); color: #fff; padding: 12px; border-radius: 8px; font-size: 12px; overflow: auto; max-height: 260px; }
  .jira { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 14px; }
  .bouton-jira, .bouton-copier { display: inline-flex; align-items: center; gap: 8px; font: inherit; font-size: 13.5px; font-weight: 600; border-radius: 8px; padding: 8px 14px; cursor: pointer; text-decoration: none; }
  .bouton-jira { background: var(--bleu); color: var(--prune); border: 1px solid var(--bleu); } .bouton-jira:hover { background: #6aaafb; }
  .bouton-jira svg { width: 15px; height: 15px; }
  .bouton-copier { background: #fff; color: var(--encre); border: 1px solid var(--trait); } .bouton-copier:hover { border-color: var(--doux); }
  .bouton-copier.copie { color: var(--ok); border-color: var(--ok); }
  .captures { display: grid; gap: 12px; align-content: start; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
  .captures figure { margin: 0; border: 1px solid var(--trait); border-radius: 10px; overflow: hidden; background: #faf7fb; }
  .captures img { display: block; width: 100%; max-height: 260px; object-fit: cover; object-position: top; }
  .captures figcaption { font-size: 12.5px; padding: 6px 10px; color: var(--doux); border-top: 1px solid var(--trait); }
  details.conformes > summary { cursor: pointer; list-style: none; font-size: 19px; font-weight: 700; margin-bottom: 12px; }
  details.conformes > summary small { font-weight: 400; color: var(--doux); font-size: 14px; }
  details.conformes > summary::before { content: "▸ "; color: var(--doux); } details.conformes[open] > summary::before { content: "▾ "; }
  .rien { background: var(--ok-fond); color: var(--ok); border-radius: 12px; padding: 16px 20px; font-weight: 600; }
  footer.pied { margin: 40px 0 30px; color: var(--doux); font-size: 13px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; border-top: 1px solid var(--trait); padding-top: 16px; }
  footer.pied a { color: var(--ok); }
  @media (max-width: 820px) { .synthese, .fiche-corps { grid-template-columns: 1fr; } .verdict { flex-direction: column; align-items: flex-start; } }
  @media print {
    body { background: #fff; } .bandeau { padding-bottom: 28px; -webkit-print-color-adjust: exact; print-color-adjust: exact; } main.cadre { margin-top: 18px; }
    .carte, .fiche, table { box-shadow: none; break-inside: avoid; } details.technique, .jira { display: none; } details.conformes > * { display: block; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head>
<body>
<div class="bandeau"><div class="cadre">
  <div class="marque"><svg class="logo" role="img" aria-label="Q-AI" viewBox="-1.0 -1.0 245.5 102.0"  xmlns:c2pa="http://c2pa.org/manifest"><path fill="#f21155" fill-rule="evenodd" d="M99.89 46.73L99.76 45.10L99.57 43.47L99.33 41.86L99.04 40.25L98.69 38.65L98.30 37.06L97.85 35.49L97.35 33.93L96.80 32.39L96.19 30.87L95.54 29.36L94.84 27.89L94.10 26.43L93.30 25.00L92.46 23.60L91.57 22.22L90.64 20.88L89.67 19.56L88.65 18.28L87.59 17.03L86.49 15.82L85.36 14.64L84.18 13.51L82.97 12.41L81.72 11.35L80.44 10.33L79.12 9.36L77.78 8.43L76.40 7.54L75.00 6.70L73.57 5.90L72.11 5.16L70.64 4.46L69.13 3.81L67.61 3.20L66.07 2.65L64.51 2.15L62.94 1.70L61.35 1.31L59.75 0.96L58.14 0.67L56.53 0.43L54.90 0.24L53.27 0.11L51.64 0.03L50.00 0.00L48.36 0.03L46.73 0.11L45.10 0.24L43.47 0.43L41.86 0.67L40.25 0.96L38.65 1.31L37.06 1.70L35.49 2.15L33.93 2.65L32.39 3.20L30.87 3.81L29.36 4.46L27.89 5.16L26.43 5.90L25.00 6.70L23.60 7.54L22.22 8.43L20.88 9.36L19.56 10.33L18.28 11.35L17.03 12.41L15.82 13.51L14.64 14.64L13.51 15.82L12.41 17.03L11.35 18.28L10.33 19.56L9.36 20.88L8.43 22.22L7.54 23.60L6.70 25.00L5.90 26.43L5.16 27.89L4.46 29.36L3.81 30.87L3.20 32.39L2.65 33.93L2.15 35.49L1.70 37.06L1.31 38.65L0.96 40.25L0.67 41.86L0.43 43.47L0.24 45.10L0.11 46.73L0.03 48.36L0.00 50.00L0.03 51.64L0.11 53.27L0.24 54.90L0.43 56.53L0.67 58.14L0.96 59.75L1.31 61.35L1.70 62.94L2.15 64.51L2.65 66.07L3.20 67.61L3.81 69.13L4.46 70.64L5.16 72.11L5.90 73.57L6.70 75.00L7.54 76.40L8.43 77.78L9.36 79.12L10.33 80.44L11.35 81.72L12.41 82.97L13.51 84.18L14.64 85.36L15.82 86.49L17.03 87.59L18.28 88.65L19.56 89.67L20.88 90.64L22.22 91.57L23.60 92.46L25.00 93.30L26.43 94.10L27.89 94.84L29.36 95.54L30.87 96.19L32.39 96.80L33.93 97.35L35.49 97.85L37.06 98.30L38.65 98.69L40.25 99.04L41.86 99.33L43.47 99.57L45.10 99.76L46.73 99.89L48.36 99.97L50.00 100.00L51.64 99.97L53.27 99.89L54.90 99.76L56.53 99.57L58.14 99.33L59.75 99.04L61.35 98.69L62.94 98.30L64.51 97.85L66.07 97.35L67.61 96.80L69.13 96.19L70.64 95.54L72.11 94.84L73.57 94.10L75.00 93.30L76.40 92.46L77.78 91.57L79.12 90.64L80.44 89.67L81.72 88.65L83.34 87.25L67.41 76.84L66.00 77.71L65.08 78.22L64.15 78.70L62.25 79.56L60.29 80.30L58.28 80.91L57.27 81.16L55.21 81.57L53.14 81.85L52.09 81.93L51.05 81.98L48.95 81.98L46.86 81.85L44.79 81.57L42.73 81.16L41.72 80.91L39.71 80.30L38.73 79.95L37.75 79.56L35.85 78.70L34.92 78.22L33.10 77.17L31.36 76.01L29.70 74.74L28.90 74.06L27.37 72.63L26.64 71.87L25.26 70.30L24.61 69.48L23.39 67.78L22.83 66.90L21.78 65.08L20.85 63.21L20.05 61.27L19.70 60.29L19.09 58.28L18.84 57.27L18.61 56.24L18.27 54.18L18.15 53.14L18.02 51.05L18.02 48.95L18.07 47.91L18.27 45.82L18.61 43.76L18.84 42.73L19.09 41.72L19.70 39.71L20.44 37.75L20.85 36.79L21.30 35.85L22.29 34.00L23.39 32.22L23.99 31.36L24.61 30.52L25.94 28.90L27.37 27.37L28.90 25.94L30.52 24.61L32.22 23.39L33.10 22.83L34.92 21.78L36.79 20.85L38.73 20.05L40.71 19.38L42.73 18.84L44.79 18.43L46.86 18.15L48.95 18.02L51.05 18.02L53.14 18.15L55.21 18.43L57.27 18.84L59.29 19.38L61.27 20.05L63.21 20.85L65.08 21.78L66.90 22.83L68.64 23.99L70.30 25.26L71.87 26.64L72.63 27.37L73.36 28.13L74.74 29.70L75.39 30.52L76.61 32.22L77.71 34.00L78.22 34.92L78.70 35.85L79.56 37.75L80.30 39.71L80.62 40.71L80.91 41.72L81.39 43.76L81.57 44.79L81.85 46.86L81.98 48.95L81.99 50.53L98.67 61.43L99.04 59.75L99.33 58.14L99.57 56.53L99.76 54.90L99.89 53.27L99.97 51.64L100.00 50.00L99.97 48.36Z"/><path fill="#ffffff" fill-rule="evenodd" d="M190.48 100.00L209.96 100.00L168.54 0.00L137.46 0.00L106.84 73.93L70.92 50.47L61.08 65.53L113.83 100.00L115.52 100.00L153.00 9.52ZM138.79 59.00L138.79 74.00L167.21 74.00L167.21 59.00Z"/><path fill="#4393fa" fill-rule="evenodd" d="M243.46 11.50L243.41 10.37L243.24 9.26L242.97 8.16L242.59 7.10L242.10 6.08L241.52 5.11L240.85 4.20L240.09 3.37L239.26 2.61L238.35 1.94L237.38 1.36L236.36 0.88L235.30 0.50L234.20 0.22L233.09 0.06L231.96 0.00L230.83 0.06L229.72 0.22L228.62 0.50L227.56 0.88L226.54 1.36L225.57 1.94L224.66 2.61L223.83 3.37L223.07 4.20L222.40 5.11L221.82 6.08L221.34 7.10L220.96 8.16L220.68 9.26L220.52 10.37L220.46 11.50L220.52 12.63L220.68 13.74L220.96 14.84L221.34 15.90L221.82 16.92L222.40 17.89L223.07 18.80L223.83 19.63L224.66 20.39L225.57 21.06L226.54 21.64L227.56 22.12L228.62 22.50L229.72 22.78L230.83 22.94L231.96 23.00L233.09 22.94L234.20 22.78L235.30 22.50L236.36 22.12L237.38 21.64L238.35 21.06L239.26 20.39L240.09 19.63L240.85 18.80L241.52 17.89L242.10 16.92L242.59 15.90L242.97 14.84L243.24 13.74L243.41 12.63ZM240.96 31.00L240.96 100.00L222.96 100.00L222.96 31.00Z"/><metadata><c2pa:manifest>AAAWgmp1bWIAAAAeanVtZGMycGEAEQAQgAAAqgA4m3EDYzJwYQAAABZcanVtYgAAAEdqdW1kYzJtYQARABCAAACqADibcQN1cm46YzJwYTo0NmFmMjUzMS1kNjIxLTQ5NzYtYTE1Zi05OWQ0MTVmZjA2OGQAAAADl2p1bWIAAAApanVtZGMyYXMAEQAQgAAAqgA4m3EDYzJwYS5hc3NlcnRpb25zAAAAALxqdW1iAAAARGp1bWRjYm9yABEAEIAAAKoAOJtxE2MycGEuaW5ncmVkaWVudC52MwAAAAAYYzJzaMkDBf3M+T6gfjg883Z+IloAAABwY2JvcqNpZGM6Zm9ybWF0bWltYWdlL3N2Zyt4bWxqaW5zdGFuY2VJRHgseG1wOmlpZDo4OWEwZWY5ZC1hZTUyLTQyMzAtOGRkYy1lNWYzNGFlMzZlOWRscmVsYXRpb25zaGlwaHBhcmVudE9mAAAB4mp1bWIAAABBanVtZGNib3IAEQAQgAAAqgA4m3ETYzJwYS5hY3Rpb25zLnYyAAAAABhjMnNoct8M9OFjIK4s+b+7N+xu8AAAAZljYm9yomdhY3Rpb25zgqJmYWN0aW9ua2MycGEub3BlbmVkanBhcmFtZXRlcnOha2luZ3JlZGllbnRzgaJjdXJseC1zZWxmI2p1bWJmPWMycGEuYXNzZXJ0aW9ucy9jMnBhLmluZ3JlZGllbnQudjNkaGFzaFggxhkhmVnyh71JtsjtHHDTEmbTJoedeg0RbY+cFikpHu2kZmFjdGlvbngdY29tLmFudGhyb3BpYy5jbGF1ZGUucHJvdmlkZWRqcGFyYW1ldGVyc6F4H2NvbS5hbnRocm9waWMub3JpZ2luLWNvbmZpZGVuY2VndW5rbm93bmtkZXNjcmlwdGlvbnhmQ2xhdWRlIHByb3ZpZGVkIHRoaXMgZmlsZSBhdCB0aGUgcmVxdWVzdCBvZiBhIHVzZXIgYW5kIG1heSBoYXZlIGNyZWF0ZWQgb3IgbW9kaWZpZWQgdGhlIGZpbGUgY29udGVudHMubXNvZnR3YXJlQWdlbnShZG5hbWVmQ2xhdWRlcmFsbEFjdGlvbnNJbmNsdWRlZPUAAADIanVtYgAAAEBqdW1kY2JvcgARABCAAACqADibcRNjMnBhLmhhc2guZGF0YQAAAAAYYzJzaHN83aiRVNux1B1H4T6IKNsAAACAY2JvcqVjYWxnZnNoYTI1NmNwYWRMAAAAAAAAAAAAAAAAZGhhc2hYIJ1JKZaUm7gmqppYhXQIAU8xuCxhO1u3e1WmLYhxTh7YZG5hbWVuanVtYmYgbWFuaWZlc3RqZXhjbHVzaW9uc4GiZXN0YXJ0GRGoZmxlbmd0aBkeBAAAAj5qdW1iAAAAJ2p1bWRjMmNsABEAEIAAAKoAOJtxA2MycGEuY2xhaW0udjIAAAACD2Nib3KlY2FsZ2ZzaGEyNTZpc2lnbmF0dXJleE1zZWxmI2p1bWJmPS9jMnBhL3VybjpjMnBhOjQ2YWYyNTMxLWQ2MjEtNDk3Ni1hMTVmLTk5ZDQxNWZmMDY4ZC9jMnBhLnNpZ25hdHVyZWppbnN0YW5jZUlEeCx4bXA6aWlkOmE1NWVkMjljLTQzN2QtNGFlYi05YjE0LTdjNGJmZWEyNmRkNnJjcmVhdGVkX2Fzc2VydGlvbnODomN1cmx4LXNlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2MycGEuaW5ncmVkaWVudC52M2RoYXNoWCDGGSGZWfKHvUm2yO0ccNMSZtMmh516DRFtj5wWKSke7aJjdXJseCpzZWxmI2p1bWJmPWMycGEuYXNzZXJ0aW9ucy9jMnBhLmFjdGlvbnMudjJkaGFzaFggbod/JQJEu64Ztb+VQHPnf/GfHlvcSw01Pws4lQ5YmE2iY3VybHgpc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5oYXNoLmRhdGFkaGFzaFgg8Wd1kE5BFPUb+aTwY5FixAl64lS8K6DhmvUawJcQMCZ0Y2xhaW1fZ2VuZXJhdG9yX2luZm+jZG5hbWVvQW50aHJvcGljIEZpbGVzZ3ZlcnNpb25lMS4wLjBrc3BlY1ZlcnNpb25lMi40LjAAABA4anVtYgAAAChqdW1kYzJjcwARABCAAACqADibcQNjMnBhLnNpZ25hdHVyZQAAABAIY2JvctKEWQISogEmGCFZAgowggIGMIIBjaADAgECAhRA5aAK7sI50L64g/oGQgU9Z1UTADAKBggqhkjOPQQDAzBJMRcwFQYDVQQKEw5BbnRocm9waWMsIFBCQzEuMCwGA1UEAxMlQW50aHJvcGljIENvbnRlbnQgQ3JlZGVudGlhbHMgUm9vdCBDQTAeFw0yNjA4MDcxODQzNTZaFw0yODA4MDYxOTQzNTZaMEQxFzAVBgNVBAoTDkFudGhyb3BpYywgUEJDMSkwJwYDVQQDEyBBbnRocm9waWMgQ2xhdWRlIENvbnRlbnQgU2lnbmluZzBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABJh6CmvLUBgFFNU0vUKlOVtE6djd17L5SuwX0LemFisBM3dkd/3cyjxFA3Qo5S46fX0/ihY0VZ7mfb9KF703t5OjWDBWMA4GA1UdDwEB/wQEAwIHgDAVBgNVHSUEDjAMBgorBgEEAYPoXgIBMAwGA1UdEwEB/wQCMAAwHwYDVR0jBBgwFoAUzlHiBIFOZFsj+OPEz5o+nMHXXMIwCgYIKoZIzj0EAwMDZwAwZAIwMXMdFJ4BetLLVY7ORuE9noqbbAZOZn/aArXyTwFAZfKrPzxF2vPoJNf1+UCdg1XGAjBwX1zd9WGqYkqmL5SFqw1QySjr1zJfpJM9+1rdDwSPLMOPOjKuiXjoU/pUUeG9RwmhY3BhZFkNngAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPZYQJ7IHNCF7CDUY2R8Cs+jdNI802XJgqe6cz81VTy0OVzARTIJRZQsEH1fQwiYqiKwnEDsUAQmUphCOAF75MQ/v/g=</c2pa:manifest></metadata></svg><small>Quality with AI</small></div>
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
