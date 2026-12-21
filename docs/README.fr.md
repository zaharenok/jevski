<div align="center">

<img src="banner.svg" alt="jevski : l'agent de navigateur open source pour Chrome" width="880">

# jevski

**L'alternative à Skydive, open source et déchaînée, pour contrôler votre navigateur.**

Tourne dans Chrome, sur macOS, Windows et Linux (marche dans l'UE, au Royaume-Uni et partout ailleurs). Lecture du DOM en priorité, ancrage visuel 2x2, voix, Ollama ou vos propres clés, et 27 outils MCP.

[Installation](#-installation) · [Fonctionnalités](#-fonctionnalités) · [Démo](#-voyez-le-en-action) · [MCP](#-le-pont-mcp) · [Sécurité](#-sécurité-et-vie-privée)

[English](../README.md) · [Русский](README.ru.md) · [Deutsch](README.de.md) · [中文](README.zh.md) · [Español](README.es.md) · **Français** · [日本語](README.ja.md) · [Português](README.pt-BR.md) · [한국어](README.ko.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-00330d?labelColor=0a0a0a&style=flat-square)](../LICENSE)
[![MCP](https://img.shields.io/badge/MCP-27_tools-00330d?labelColor=0a0a0a&style=flat-square)](#-le-pont-mcp)
[![Chrome](https://img.shields.io/badge/Chrome-extension-00330d?labelColor=0a0a0a&style=flat-square)](#-installation)
[![Node](https://img.shields.io/badge/node-18%2B-00330d?labelColor=0a0a0a&style=flat-square)](MCP_CONFIG.md)

</div>

---

## 🧠 Ce que Jevski fait différemment

| Sans Jevski | Avec Jevski |
|---|---|
| Vous recliquez sur les mêmes filtres, formulaires et tunnels d'achat sur chaque site | Donnez une tâche dans le panneau latéral de Chrome et laissez Jevski cliquer, taper et faire défiler |
| Des agents qui devinent les pixels depuis un flux vidéo du bureau | Lit d'abord les vrais éléments, libellés et liens du DOM, et ne revient à l'ancrage visuel 2x2 que sur les canvas et les icônes |
| Vous ne savez pas ce que l'agent vient de cliquer | Un curseur vert visible marque chaque clic, chaque frappe et chaque défilement ; appuyez deux fois sur Échap pour tout arrêter |
| Le cloud d'un seul fournisseur, un seul modèle, macOS uniquement ou bloqué par région | Apportez vos propres clés (z.ai, OpenCode Go, Command Code, TypeSafe), tournez en local avec Ollama ou utilisez une clé Jevski |
| Un binaire fermé avec des droits admin sur tout le système | Une extension Chrome MV3 sous licence MIT, zéro dépendance et aucun accès hors de votre navigateur |

## ⚡ Fonctionnalités

- **Mode auto :** donnez un objectif et Jevski enchaîne lire, décider, agir, vérifier jusqu'à ce que la tâche soit finie, en contrôlant que la page a changé avant d'annoncer « terminé ».
- **Mode Guide (Dry-Run) :** entoure l'élément suivant en vert sans cliquer, pour que vous gardiez la main sur les onglets sensibles.
- **Arrêt d'urgence Échap x2 :** appuyez deux fois sur Échap, sur la page ou dans le panneau, et tout s'arrête immédiatement.
- **Workflows enregistrés en 1 clic :** enregistrez toute exécution terminée en chip de raccourci, puis relancez-la par son nom ou à la voix.
- **Pause devant les logins et les captchas :** il attend que vous vous connectiez ou passiez la vérification, puis reprend. N'essaie jamais de contourner un captcha.
- **Extraction de données :** récupère noms, prix et liens dans les listes (pages à chargement différé comprises) et exporte un JSON propre.
- **18 compétences intégrées :** la connaissance des sites pour Excalidraw, Google Search, Docs, Sheets, Maps, YouTube, Amazon, Booking, WordPress et ÖBB, plus dessin, formulaires, recherche et comparaison de prix.
- **27 outils MCP :** pilotez votre Chrome connecté depuis Claude Desktop, Claude Code, Cursor, Windsurf, VS Code ou Codex (`npx -y jevski-mcp`).
- **JavaScript brut :** pas d'étape de build, pas de bundler, pas de télémétrie.

## 📦 Installation

**Depuis le Chrome Web Store (recommandé) :**
[Installer Jevski depuis le Chrome Web Store](https://chromewebstore.google.com/detail/jevski/hddikpbagbnnfkkhhiebejbkfoocgpej)

**Depuis un ZIP (installation manuelle / développeur) :**

1. Téléchargez `jevski-<version>.zip` depuis [Releases](https://github.com/zaharenok/jevski/releases/latest) et décompressez-le.
2. Ouvrez `chrome://extensions` et activez le **mode développeur**.
3. Cliquez sur **Load unpacked** et sélectionnez le dossier qui contient `manifest.json`.
4. Ouvrez le panneau latéral Jevski. Le guide de premier démarrage vous accompagne pour connecter votre propre clé, Ollama, une clé Jevski ou un client MCP.

**Depuis les sources :**

```sh
git clone https://github.com/zaharenok/jevski.git
cd jevski
```

Ensuite **Load unpacked** → sélectionnez le dossier `jevski/`.

Le pont MCP optionnel demande Node.js 18 ou plus : `npx -y jevski-mcp`.

## ⏱ Voyez-le en action

<img src="demo.gif" alt="Jevski récupère tous les titres d'articles d'une archive d'actualités : le panneau latéral affiche la tâche pendant que le curseur vert parcourt la page" width="720">

<img src="how-it-works.svg" alt="La boucle de Jevski : lire la page, décider de l'action suivante, agir avec le curseur vert, vérifier ce qui a changé" width="880">

| Étape | Ce qui se passe |
|---|---|
| **01 Lire** | Jevski repère les liens, champs et boutons de la page. |
| **02 Décider** | Il choisit l'action suivante en fonction de votre objectif. |
| **03 Agir** | Le curseur vert montre où Jevski clique ou tape. |
| **04 Vérifier** | Il contrôle ce qui a changé et s'arrête quand la tâche est complète. |

Les décisions viennent d'un petit modèle rapide qui répond à des questions structurées (cliquer, taper, sélectionner, faire défiler, terminé ou bloqué) sur les vrais éléments de la page. Les réponses en texte libre viennent d'un modèle de chat. Pas de captures d'écran, pas de devinette de pixels.

## 🔌 Le pont MCP

Offrez à votre client IA un navigateur vraiment utilisable. Le pont tourne en local avec **zéro dépendance à l'exécution**.

```sh
npx -y jevski-mcp
```

```json
{
  "mcpServers": {
    "jevski": { "command": "npx", "args": ["-y", "jevski-mcp", "--stdio"] }
  }
}
```

Compatible avec Claude Desktop, Cursor, Windsurf, VS Code et tout client MCP : la configuration est dans [MCP_CONFIG.md](MCP_CONFIG.md).
Deux modes, un seul fichier : `npx -y jevski-mcp` lance le serveur HTTP sur le port 8766 ; `--stdio` parle MCP sur stdin/stdout et réserve le port pour vous.

### Outils MCP (26)

| Outil | Description |
|------|-------------|
| `jev_list_tabs` | Liste tous les onglets Chrome ouverts |
| `jev_open_tab` | Ouvre une URL dans un nouvel onglet |
| `jev_switch_tab` | Passe le focus à un onglet par ID |
| `jev_close_tab` | Ferme un onglet par ID |
| `jev_unlock_tab` | Libère un verrou d'onglet resté bloqué |
| `jev_get_snapshot` | Récupère un instantané du DOM : éléments interactifs avec index, rôles, libellés, `href`/`src` |
| `jev_execute` | Effectue une action sur un onglet : `click`, `fill`, `select` (exigent un nœud de l'instantané) ou `scroll` sans nœud ; aussi `gesture`, `drag`, `slider`, `keys` |
| `jev_chat` | Envoie un objectif à l'agent IA de Jevski (`auto: true` pour la boucle autonome, `async: true` pour obtenir `{ jobId }` immédiatement) |
| `jev_job` | Interroge le statut ou le résultat d'une exécution `jev_chat` asynchrone (`running`, `awaiting_auth`, `done`) |
| `jev_wait` | Attend que la page soit prête (`load`, `selector` ou `text`) |
| `jev_find` | Trouve les éléments ou le texte correspondant à une sous-chaîne (renvoie les `href` sans cliquer) |
| `jev_status` | Autodiagnostic de l'extension (version, clés/fournisseur actifs, verrou d'onglet, session en cours) |
| `jev_scrape` | Extrait des données structurées par tâche ou sélecteurs CSS (ex. : récupérer tous les commentaires d'une vidéo YouTube) ; charge le contenu différé en défilant |
| `jev_automate` | Lance une séquence d'automatisation en plusieurs étapes (`open`, `snapshot`, `click`, `fill`, `select`, `scroll`, `chat`, `close`) |
| `jev_get_page_text` | Renvoie le texte visible de la page courante (jusqu'à 6000 caractères) |
| `jev_get_elements` | Renvoie la liste structurée des éléments interactifs avec libellés, rôles et contexte |
| `jev_find_element` | Trouve l'élément qui correspond le mieux à une intention en langage naturel |
| `jev_type_text` | Tape du texte dans un élément précis par ID de nœud |
| `jev_click` | Clique sur un élément par ID de nœud |
| `jev_evaluate` | Exécute du JavaScript sur la page et renvoie le résultat |
| `jev_wait_for` | Attend l'apparition d'un élément correspondant à un sélecteur CSS (ancien ; préférez `jev_wait`) |
| `jev_multi_step` | Enchaîne des actions sur un même onglet (`click`, `type`, `wait`, `scroll`, `open`, `evaluate`) |
| `jev_list_sessions` | Liste les sessions d'automatisation enregistrées |
| `jev_replay_session` | Rejoue une session enregistrée sur l'onglet courant |
| `jev_delete_session` | Supprime une session enregistrée |
| `jev_segment_resolve` | Détermine quel élément correspond à un objectif par probabilité de segments de texte |

### Architecture

```
MCP Client (Claude / Cursor / etc.)
        │ stdio (JSON-RPC 2.0)
        ▼
   jev-mcp.js          ← Node.js, zero dependencies
        │ HTTP localhost:8766
        ▼
Chrome Extension        ← background.js, side panel, content scripts
        │ chrome.tabs / chrome.scripting
        ▼
  Active Tab DOM
```

**Deux modes, un seul fichier :**

| Mode | Commande | Qui lui parle |
|------|----------|---------------|
| Serveur HTTP | `npx -y jevski-mcp` (ou `node jev-mcp.js`) | L'extension Chrome + les clients HTTP/SSE sur `:8766` |
| MCP stdio | `npx -y jevski-mcp --stdio` (ou `node jev-mcp.js --stdio`) | Claude Desktop, Cursor, etc. (stdin/stdout) |

En mode `--stdio`, `jev-mcp.js` réserve `:8766` tout seul : le processus lancé par le client suffit à lui tout seul. Si un autre `jev-mcp.js` (le daemon en arrière-plan, par exemple) occupe déjà `:8766`, stdio transmet les appels d'outils via `POST /api/command`.

### API HTTP

Tous les points d'accès sauf `/health` exigent `Authorization: Bearer <clé>` ou `?key=<clé>` (clé par défaut : `test-key-change-me`).

```
GET  /health               → bridge health check (no auth)
GET  /api/status           → bridge info + live extension self-diagnostics
POST /api/command          → run any jev_* tool: {"tool":"jev_list_tabs","args":{}}
POST /api/agent            → run autonomous loop: {"goal":"...","maxSteps":20}
GET  /api/sse              → SSE stream for live step updates and tool results
GET  /api/session/:id      → poll async job status/result (jev_job)
GET  /api/sessions         → list saved sessions (jev_list_sessions)
POST /api/sessions/replay  → replay a saved session: {"sessionId":"..."}
```

Exemple :

```bash
curl -s http://localhost:8766/api/command \
  -H "Authorization: Bearer test-key-change-me" \
  -H "Content-Type: application/json" \
  -d '{"tool":"jev_list_tabs","args":{}}'
```

### Flux SSE

Les agents externes peuvent s'abonner à la progression en direct :

```bash
curl -N -H "Authorization: Bearer $API_KEY" http://localhost:8766/api/sse
# Events: {"type":"connected"}, {"id":N, "result":{"type":"step", ...}}, ...
```

### Variables d'environnement

| Variable | Valeur par défaut | Description |
|----------|-------------------|-------------|
| `JEV_PORT` | `8766` | Port du serveur HTTP |
| `JEV_HOST` | `127.0.0.1` | Adresse d'écoute du serveur HTTP. Mettez `0.0.0.0` pour joindre le pont depuis d'autres machines du réseau, mais définissez d'abord une `JEVSKI_API_KEY` solide. |
| `JEVSKI_API_KEY` | `test-key-change-me` | Clé(s) d'API des points d'accès HTTP. Plusieurs clés séparées par des virgules pour la rotation. À passer dans l'en-tête `Authorization: Bearer <clé>` ou le paramètre `?key=<clé>`. `/health` est exempté. |

### Dépannage

**« ✗ Failed to fetch » / `CONNECT ✗` à côté de `http://localhost:8766` dans le panneau :** rien n'écoute sur le port 8766. Lancez le pont avec `npx -y jevski-mcp` (ou `./mcp.sh` depuis une copie des sources ; sur macOS, `npx -y jevski-mcp@latest --install-daemon` l'installe durablement), puis recliquez sur CONNECT dans le panneau. Vérifiez avec `curl http://localhost:8766/health`.

**Le pont tourne mais « Failed to fetch » persiste :** le port doit correspondre. L'extension appelle `http://localhost:8766` (`MCP_URL` codé en dur dans `background.js`) et le pont prend son port dans `JEV_PORT`. La clé doit correspondre aussi : `MCP_KEY` dans `background.js` égale `JEVSKI_API_KEY` (les deux valent `test-key-change-me` par défaut).

## 🔑 Utilisez le modèle que vous voulez

Jevski est open source jusqu'au bout. Apportez vos propres clés, ou laissez Jevski Cloud les porter.

| | Vos propres clés | Jevski Cloud |
|---|---|---|
| Ce qu'il faut | Une clé z.ai + une clé TypeSafe, **ou** une seule clé Command Code | Une clé Jevski |
| Où vont les requêtes | Directement de votre navigateur vers le fournisseur | Via `relay.jevski.com` : les clés des fournisseurs n'entrent jamais dans l'extension |
| Ce que vous payez | Le fournisseur, à ses tarifs | Un abonnement Jevski |
| L'extension | Ce dépôt, MIT | La même extension, le même dépôt |

Le cœur est complet avec vos propres clés : rien n'est mis de côté. Jevski Cloud est le chemin facile pour celles et ceux qui ne veulent pas gérer des clés de fournisseurs, et c'est ainsi que le projet se finance. Jevski Cloud est en accès anticipé :
[rejoignez la liste d'attente](https://jevski.com/early-access/).

## 🧩 Compétences

Les compétences sont de petits fichiers JSON déclaratifs qui disent à Jevski ce qu'exige un site ou une tâche. Pas de scripts, pas de téléchargements : le catalogue voyage avec l'extension, et seules les compétences embarquées atteignent le modèle.

| Type | Compétences |
|---|---|
| **De base** | `mouse-control` · `keyboard` · `drag-drop` |
| **Tâches** | `drawing` · `form-filling` · `data-extraction` · `research` · `price-comparison` |
| **Sites** | `amazon` · `booking` · `excalidraw` · `google-docs` · `google-maps` · `google-search` · `google-sheets` · `oebb` · `wordpress` · `youtube` |

Chaque compétence de site vit dans [`skills/sites/<id>/`](../skills/sites) à côté d'un `SKILL.md` lisible. Ouvrez le panneau SKILLS dans le panneau latéral pour voir quelles compétences sont actives sur la page courante, les épingler ou les désactiver.

## 🛡 Sécurité et vie privée

**Vous gardez la main**

- **Arrêt à tout moment :** le bouton ■ STOP met fin à l'exécution, et la boucle s'arrête aussi d'elle-même : tâche finie ou bloquée, trois étapes sans changement de page, oscillation d'état, action identique répétée, limite d'étapes atteinte.
- **Pages restreintes :** `chrome://`, le Chrome Web Store et les autres URL internes ne sont jamais touchés.
- **Logins et captchas restent les vôtres :** Jevski se met en pause devant un mur de connexion ou un captcha et reprend quand vous avez passé l'obstacle.
- **Chaque étape est visible :** le curseur vert montre où il agit ; le panneau affiche chaque action.

**Ce qui quitte votre navigateur**

| Quoi | Où | Quand |
|---|---|---|
| URL de la page, titre, texte visible, balise/rôle/libellé des éléments interactifs (les liens incluent leur URL) et votre tâche | Le fournisseur choisi : z.ai, Command Code, TypeSafe, ou `relay.jevski.com` | À chaque étape de décision |

C'est toute la liste. Pas de captures d'écran, pas de cookies, pas d'historique de navigation : l'extension ne demande pas ces permissions (`sidePanel`, `activeTab`, `storage`, `scripting`, `tabs`, `tabGroups`, `alarms`). La liste des onglets ouverts sert au gestionnaire d'onglets du panneau et au pont MCP local. Aucune télémétrie ni analytique ; clés et journaux de session restent dans `chrome.storage.local`, sur votre machine. Les modules de compétences ne font aucune requête réseau, et seules les compétences intégrées sont envoyées au modèle.

**Le MCP reste local :** le pont écoute sur `127.0.0.1:8766` (modifiable avec `JEV_HOST`), n'envoie aucun en-tête CORS, donc les pages web ne peuvent pas l'appeler, et tout point d'accès sauf `/health` exige une clé bearer. La clé par défaut est `test-key-change-me` ; définissez la vôtre avec `JEVSKI_API_KEY`.

Une faille à signaler ? Passez par le signalement privé de vulnérabilités de GitHub (**Security → Report a vulnerability**) plutôt qu'une issue publique.

## 📊 Jevski en comparaison

| | Jevski | OpenAI Skydive |
|---|---|---|
| Open source | **Oui : MIT, ce dépôt** | Non |
| Modèles | z.ai, Command Code, TypeSafe ou Jevski Cloud | OpenAI uniquement |
| Où ça tourne | Une extension Chrome, sur tout OS de bureau qui fait tourner Chrome | Application macOS |
| Prix | Gratuit avec vos propres clés ; abonnement Jevski Cloud optionnel | ChatGPT Pro, à partir de 100 $ par mois |

Jevski est un projet indépendant, sans lien ni approbation d'OpenAI. Détails des autres produits à décembre 2026.

## ❓ FAQ

**En quoi Jevski diffère-t-il d'OpenAI Skydive ?**
Jevski se concentre sur les onglets Chrome. Vous tapez une tâche dans le panneau, et Jevski lit les liens, boutons et champs de la page. Vous pouvez aussi brancher un client MCP. Jevski est open source sous licence MIT.

**Extension Chrome ou serveur MCP ?**
Les deux, et ils partagent le même cerveau. L'extension MV3 fait le travail dans le navigateur depuis son panneau. `jev-mcp.js` est un pont Node sans dépendance qui expose 26 outils MCP à Claude Desktop, Cursor, Windsurf ou tout client MCP. Le pont stdio démarre le serveur HTTP sur le port 8766 pour vous.

**Faut-il mes propres clés d'API ?**
Non. Apportez des clés z.ai, Command Code ou TypeSafe, ou utilisez une seule clé Jevski Cloud : les requêtes passent par relay.jevski.com et les vraies clés des fournisseurs n'entrent jamais dans l'extension.

**Comment gère-t-il logins et captchas ?**
Il se met en pause. Quand la boucle auto tombe sur un mur de connexion ou un captcha, elle attend que vous ayez fini. Une fois passé, elle prend un nouvel instantané et reprend. Elle ne résout pas les captchas toute seule.

**Une exécution auto peut-elle tourner sans fin ?**
Non. Elle s'arrête sur terminé ou bloqué, et la boucle a des garde-fous : trois étapes consécutives sans changement de page, oscillation entre deux états ou URL nues, actions identiques répétées, nombre maximal d'étapes, pages restreintes et bouton d'arrêt. Chaque étape est écrite dans le journal.

**Quels sites peut-il piloter ?**
Toute page utilisable dans Chrome, avec des garde-fous pour les URL `chrome://` restreintes et le Web Store. Jevski lit les éléments par identifiants et libellés stables plutôt que par sélecteurs codés en dur, et des playbooks intégrés rendent les parcours courants déterministes, sans appel de modèle.

**Est-ce gratuit ?**
L'extension et le pont sont open source sous licence MIT. Le mode direct fonctionne avec vos propres clés d'API. La clé hébergée Jevski Cloud est l'option payante.

## 🤝 Contribuer

- ⭐ **Mettez une étoile au dépôt** si Jevski vous a épargné une centaine de clics : ça aide les autres à le trouver
- 💬 **Rejoignez la discussion** sur [GitHub Discussions](https://github.com/zaharenok/jevski/discussions) pour les idées, les questions et les démonstrations
- 🐛 [Ouvrez une issue](https://github.com/zaharenok/jevski/issues) avec les étapes de reproduction et votre version de Chrome
- 🔀 **Les PR sont bienvenues :** JavaScript brut, pas d'étape de build. Lancez d'abord les tests :

```sh
node --test testing/*.test.js
```

Les conventions du dépôt, pour les humains comme pour les agents de code, sont dans [AGENTS.md](../AGENTS.md) ; la compétence portable « laisser le modèle Jev décider de chaque étape du navigateur » est dans [docs/agents/jev-decide.md](agents/jev-decide.md).

## 📄 Licence

[MIT](../LICENSE) © 2026 zaharenok

Jevski Cloud est un service hébergé et ne fait pas partie de ce dépôt.
