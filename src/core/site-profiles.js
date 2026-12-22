/**
 * Jevski — Site Profiles
 * Verified UI recipes for common sites, matched by hostname suffix.
 * Hints are LABEL-level (what the DOM snapshot sees: aria-label / visible text),
 * not raw CSS selectors — they must stay true to what elements look like in the snapshot.
 * Extend by adding a hostname key; subdomains match automatically (gist.github.com → github.com).
 */

const SITE_PROFILES = {
  'gemini.google.com': {
    name: 'Google Gemini',
    hints: [
      "The prompt input is a contenteditable textbox at the bottom ('Enter a prompt here' / 'Ask Gemini' / 'Введите запрос'). Fill it with the prompt text, then ALWAYS submit by pressing Enter (key Enter) or clicking the Send/Submit arrow button ('Send message' / 'Отправить').",
      "After submitting, do not claim done immediately — verify that a generated reply appears in the conversation before finishing."
    ]
  },
  'chatgpt.com': {
    name: 'ChatGPT',
    hints: [
      "Fill the bottom prompt composer ('Message ChatGPT' / 'Ask anything'), then ALWAYS submit with key Enter or click the Send arrow button. Verify a reply appears before claiming done."
    ]
  },
  'claude.ai': {
    name: 'Claude',
    hints: [
      "Fill the message composer, then ALWAYS submit with key Enter or click the Send button. Verify a reply appears before claiming done."
    ]
  },
  'github.com': {
    name: 'GitHub',
    hints: [
      "Sorting lists (repositories, PRs, issues) is TWO steps: first click the button whose label starts with 'Sort' (e.g. 'Sort by Relevance descending'), then click an option in the opened menu ('Last updated', 'Recently updated', 'Stargazers'). The 'Search' box is for searching content — NEVER use it to sort.",
      "Filtering by text (e.g. find a repo by name on the profile page) uses the search/filter input at the top of the list, not the sort menu.",
      "Creating an issue: open the 'Issues' tab of the repo (or click 'Issues' in the repo header), then the green 'New issue' button top-right of the list (on an empty tracker the button reads 'Get started'). If a template chooser opens, pick one or click 'Open a blank issue'. Fill the Title field first, then the description textarea, then press 'Create'."
    ]
  },
  'google.com': {
    name: 'Google Search',
    hints: [
      "ROUTE: homepage → type query in the field (label 'Search', name=q) → Enter submits automatically → results page → open an organic h3 result in the SAME tab → read the site. Do not finish on the results page if the goal is to read a site.",
      "A cookie consent ('Before you continue' / 'Прежде чем продолжить') may appear BEFORE or AFTER typing — click 'Accept all' / 'Alle akzeptieren' / 'Принять все', then make sure the query is still in the field.",
      "Do NOT click the 'Google Search' button after Enter — it re-submits and resets. Do not pick city/typed suggestions from the dropdown — keep typing.",
      "Verify the query echoed: your text must be visible in the search box or the results header. A mismatch means the results page is for a different query — search again.",
      "Organic results are links inside h3 headings in the #search block; pick the title matching the query subject.",
      "Skip non-results: Sponsored/Anzeige labels, the AI Overviews block on top, 'People also ask' / 'Leute fragen auch', video and shopping carousels, the Maps side panel, sign-in prompts, the apps grid, settings, and footer links (About, Advertising).",
      "Stay on the 'Alle/All' tab unless the task asks for images or videos. If an opened result 404s or hits a paywall, go BACK and open the next matching h3; if nothing fits, retype a new query — do not open random blocks or paginate (Next/Weiter #pnnext only)."
    ]
  },
  'how2austria.com': {
    name: 'How2Austria (Австрия: ВНЖ, работа, жизнь)',
    hints: [
      "The homepage shows ONE lead article only — the full listing (366+ articles) lives at /vse-stati/.",
      "Article rows show title + date + tags + category; the site search box is in the header."
    ],
    // Playbooks: deterministic goto before extraction/decisions when the goal
    // matches `when` — zero LLM calls. goto resolves against the current URL.
    playbook: [
      { when: /последн|все статьи|список статей|свеж\w*\s+стат|latest articles|recent articles|вся лента/i, goto: '/vse-stati/' }
    ],
    scrape: {
      root: 'a.archive-row',
      fields: {
        title: { sel: '.archive-row__title' },
        url: { sel: '', attr: 'href' },
        date: { sel: 'time.archive-row__date', attr: 'datetime' },
        tags: { sel: '.archive-row__tags' },
        category: { sel: '.archive-row__category' }
      }
    }
  },
  'www.oebb.at': {
    name: 'ÖBB (Austrian railways)',
    hints: [
      "Journey planner at the top: From/To fields + date. 'Spar-Tickets'/'Sparschiene' are the cheapest fares.",
      "Ticket purchase requires an account — comparing prices stops at the fare list."
    ]
  },
  'www.trainline.com': {
    name: 'Trainline (European rail tickets)',
    hints: [
      "Price comparison across rail operators; the results list shows operator + price — sort by cheapest when asked."
    ]
  },
  'www.omio.com': {
    name: 'Omio (trains/buses/flights comparison)',
    hints: [
      "Route search (From/To/date), then results sorted by price/duration — the cheapest option is the lowest price in the list."
    ]
  },
  'www.raileurope.com': {
    name: 'Rail Europe (rail passes & tickets)',
    hints: [
      "Journey search across European operators; the fare list can be sorted by price — cheapest first."
    ]
  },
  'docs.google.com': {
    name: 'Google Docs / Sheets / Slides',
    hints: [
      "Path tells the app: /spreadsheets → Sheets, /document → Docs, /slides → Slides.",
      "Sheets: click a cell then TYPE_TEXT — auto-mode Enter commits the value and moves down one row, so filling a column = repeat type/Enter. Name box (top-left, shows A1) takes a range like B2:B10 + Enter. Only visible cells exist in the DOM (virtualized) — read what's on screen. Menus: Format/Data → sort & filter.",
      "Docs: the body is contenteditable — TYPE_TEXT inserts text AT THE CURSOR (it does NOT replace the document). Toolbar B/I/U + the style dropdown are plain buttons; Enter after typing starts a new paragraph — repeat type/Enter for multi-item lists.",
      "Slides: the canvas is not editable — edit text via the outline pane on the left (its text boxes are contenteditable)."
    ]
  },
  'drive.google.com': {
    name: 'Google Drive',
    hints: [
      "Search box at the top finds files by name; opening a file lands on docs.google.com.",
      "The 'New' menu (top-left) creates Docs/Sheets/Slides; file rows open on double-click."
    ]
  },
  'youtube.com': {
    name: 'YouTube',
    hints: [
      "Search: fill the box labelled 'Search' in the header — Enter is pressed automatically; results load on the same page.",
      "Open a video by clicking its title link (the heading above the channel name in results). Avoid clicking thumbnails if a title link exists."
    ],
    scrape: {
      root: 'ytd-comment-thread-renderer',
      fields: {
        author: { sel: '#author-text' },
        text: { sel: '#content-text' },
        likes: { sel: '#vote-count-middle' },
        published: { sel: '#published-time-text' }
      },
      scrollToEnd: true
    }
  },
  'herdr.dev': {
    name: 'Herdr (agent runtime — plugin marketplace)',
    hints: [
      "The plugins page renders its list client-side from a JSON API — DOM scraping sees no rows. Use the JSON endpoint recipe (profile .json)."
    ],
    // JSON-endpoint fallback recipe: used when the DOM path fails (no plan or
    // empty list). url = verified public endpoint; path = dot-path to the array
    // ('' = root is the array); map = output field → dot-path within an item;
    // sort = dot-path, numeric DESC (popularity). Same output shape as extractionFn.
    json: {
      url: 'https://assets.herdr.dev/plugins/index.json',
      path: 'plugins',
      map: {
        repo: 'fullName',
        stars: 'stars',
        starsWeek: 'starsDelta7d',
        forks: 'forks',
        language: 'language',
        description: 'description',
        url: 'url'
      },
      sort: 'stars'
    }
  }
};

// Returns the matching profile object or null. Exact host first — suffix
// matching (host endsWith '.key') must not shadow a more specific key:
// 'docs.google.com' would otherwise lose to the generic 'google.com'.
function matchSiteProfile(url) {
  try {
    const host = new URL(url).hostname;
    if (SITE_PROFILES[host]) return SITE_PROFILES[host];
    for (const [key, profile] of Object.entries(SITE_PROFILES)) {
      if (host.endsWith('.' + key)) return profile;
    }
  } catch { /* malformed URL — no profile */ }
  return null;
}

// Host aliases: apex + www variants share the canonical profile
for (const [canonical, aliases] of Object.entries({
  'google.com': ['www.google.com', 'google.at', 'www.google.at', 'google.de', 'www.google.de'],
  'www.oebb.at': ['oebb.at'],
  'www.trainline.com': ['trainline.com'],
  'www.omio.com': ['omio.com'],
  'www.raileurope.com': ['raileurope.com'],
  'docs.google.com': ['sheets.google.com', 'slides.google.com']
})) {
  for (const a of aliases) if (!SITE_PROFILES[a]) SITE_PROFILES[a] = SITE_PROFILES[canonical];
}

// Google Search: service-worker checks over the rendered snapshot only.
const GOOGLE_SEARCH_HOST = /^(?:www\.)?google\.(?:com|at|de)$/i;
function isGoogleSearchUrl(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) && GOOGLE_SEARCH_HOST.test(u.hostname) &&
      /^\/(?:webhp|search\/?)?$/.test(u.pathname);
  } catch { return false; }
}

function searchActions(dom) {
  return dom?.actions?.length ? dom.actions : dom?.searchActions || [];
}

function sameFormSearchSubmit(dom, inputNode) {
  const actions = searchActions(dom);
  const field = actions.find(a => a.node === inputNode && a.kind === 'fill' && a.isSearchInput);
  if (!field?.formNode) return null;
  const buttons = actions.filter(a => a.formNode === field.formNode && a.isSubmit &&
    a.kind === 'click' && a.role === 'button' && !a.href && !a.disabled && !a.busy &&
    /^(?:google search|search|go|submit|поиск(?: в google)?|найти|google.suche|suche|suchen)$/iu.test(a.label.trim()));
  return buttons.length === 1 ? buttons[0] : null;
}

function googleSearchMode(goal) {
  const g = String(goal || '');
  // Google can also be the topic, or the name of a Workspace app.
  const domains = g.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi) || [];
  if (domains.some(host => !GOOGLE_SEARCH_HOST.test(host)) ||
      /(?:на|в|через|on|in|open|открой)\s+(?:youtube|ютуб|github|amazon|reddit|yandex|яндекс|pinterest|wikipedia|википеди)|google\s+(?:docs|sheets|maps|drive|slides)/iu.test(g)) return null;
  if (/прочита[йт]|прочти|сравни|\b(?:read|compare|lesen|vergleichen)\b/iu.test(g)) return 'articles';
  if (/выдач|результат\p{L}*\s+(?:поиска|google)|\b(?:search results|suchergebnisse)\b/iu.test(g)) return 'results';
  if (/новост|\b(?:news|headlines?|nachrichten)\b/iu.test(g)) return 'news';
  if (/(?:google|гугл)/iu.test(g) && /найди|поищи|поиск|\b(?:find|search|suche)\b/iu.test(g)) return 'results';
  return null;
}

function googleGoalQuery(goal, analysis) {
  const text = String(goal || '').trim();
  if (!googleSearchMode(text)) return '';
  const quoted = text.match(/[«“"]([^»”"]+)[»”"]/u);
  if (quoted) return quoted[1].trim();
  // Strip instruction words, not meaningful numbers within the search term.
  const query = text.replace(/(?:^|\s)(?:в |на |in |on )?(?:www\.)?(?:google(?:\.(?:com|at|de))?|гугл[ае]?)(?=\s|[,.:;]|$)/giu, ' ')
    .trim()
    .replace(/^(?:(?:открой|открыть|покажи|найди|поищи|собери|собрать|прочитай|прочти|сравни|выдач[ауи]|результаты поиска|по запросу|поиск|open|show|me|find|search|results|read|compare|for|and|и|suche|suchergebnisse)[\s,;:—-]+)+/iu, '')
    .replace(/^(?:\d+|одну|две|три|четыре|пять|two|three)\s+(?=(?:свеж|последн|новост|стат|news|articles))/iu, '')
    .replace(/^(?:стат(?:ьи|ей)|articles?)\s+(?:про|об?|about)\s+/iu, '')
    .replace(/\s+(?:и|and)\s+(?:сравни|прочитай|расскажи|compare|read|summarize).*$/iu, '')
    .replace(/[?.!]+$/, '').trim();
  return query || String(analysis?.subject || '').trim();
}

function normalizeSearchQuery(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

// Match complete words, with a limited inflection rule (Австрия ≠ Австралия).
function searchWords(text) {
  return (normalizeSearchQuery(text).match(/[\p{L}\p{N}]+/gu) || []).map(w =>
    w.length > 4 ? w.replace(/(?:ия|ии|ию|ых|ая|ые|ой|ам|ами|ов|ей|а|у|е|ы|и)$/u, '') : w);
}

function organicSearchLink(a) {
  if (!a?.isSearchResult || a.kind !== 'click' || a.role !== 'link' || !a.href || !a.label) return false;
  try {
    const u = new URL(a.href);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password &&
      !/(?:^|\.)(?:google\.(?:com|at|de)|googleadservices\.com|doubleclick\.net)$/i.test(u.hostname);
  } catch { return false; }
}

function googleSearchEvidence(dom, expectedQuery) {
  const result = (status, links = []) => ({ status, links });
  if (!isGoogleSearchUrl(dom?.url)) {
    if (/^https?:\/\/(?:(?:www\.)?google\.(?:com|at|de)\/sorry|consent\.google\.(?:com|at|de)\/)/i.test(dom?.url)) return result('blocked');
    return result('other');
  }
  const text = `${dom.title || ''}\n${dom.text || ''}`;
  if (/unusual traffic|automated queries|before you continue to google|ungewöhnlich\p{L}* datenverkehr|kein roboter|необычн\p{L}* трафик|подтвердите,? что вы не робот|я не робот|^captcha$/imu.test(text)) return result('blocked');
  const u = new URL(dom.url);
  const expected = normalizeSearchQuery(expectedQuery);
  const actions = searchActions(dom);
  const field = actions.find(a => a.kind === 'fill' && a.isSearchInput);
  if (!expected || !/^\/search\/?$/.test(u.pathname) || normalizeSearchQuery(u.searchParams.get('q')) !== expected ||
      (field?.value && normalizeSearchQuery(field.value) !== expected)) return result('pending');
  if (/did not match any documents|no results (?:found|for)|ничего не найдено|не дал[о]? результатов|keine (?:ergebnisse|treffer)|entspricht keinem dokument/iu.test(text)) return result('empty');
  const words = searchWords(expected);
  const topic = words.filter(w => !/^(?:в|и|с|по|про|о|об|для|новост.*|свеж.*|последн.*|сегодня|стат.*|news|latest|fresh|today|articles?|about|in|of|the|for|nachrichten)$/iu.test(w));
  const links = actions.filter(organicSearchLink).filter(a => {
    const title = new Set(searchWords(a.label));
    return (topic.length ? topic : words).some(w => title.has(w));
  });
  return links.length ? result('ready', links) : result('pending');
}

if (typeof module !== 'undefined') module.exports = {
  SITE_PROFILES, matchSiteProfile, isGoogleSearchUrl, googleSearchEvidence,
  sameFormSearchSubmit, googleSearchMode, googleGoalQuery
};
