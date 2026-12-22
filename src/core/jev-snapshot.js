(() => {
  'use strict';
  if (window.__jevSnapshotReady) return;
  window.__jevSnapshotReady = true;

  // ── Settling: wait for network + DOM quiet before snapshotting ──
  // Inspired by jev-browser: reduces unnecessary snapshots and API calls
  window.__jevSettleState = { inflight: new Map(), lastMutation: Date.now() };
  let __jevBoundsCache = null;

  // Track network requests
  const origFetch = window.fetch;
  window.fetch = function(...args) {
    const id = Symbol('req');
    window.__jevSettleState.inflight.set(id, Date.now());
    return origFetch.apply(this, args).finally(() => window.__jevSettleState.inflight.delete(id));
  };

  // Track DOM mutations
  const mo = new MutationObserver(recs => {
    if (recs.some(r => r.attributeName !== 'data-jev-i' && !r.target.closest?.('#__jev-overlay, #__jev-hint-host'))) {
      window.__jevSettleState.lastMutation = Date.now();
      __jevBoundsCache = null;
    }
  });
  if (document.body) mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

  // Wait for network + DOM to be quiet (fast Skydive-grade defaults: 100ms quiet, 800ms cap)
  async function settle({ quiet = 100, max = 800 } = {}) {
    await Promise.resolve(); // Let pending mutation records update the quiet interval.
    const t0 = Date.now();
    while (Date.now() - t0 < max) {
      const now = Date.now();
      const net = [...window.__jevSettleState.inflight.values()].filter(t => now - t < 5000).length;
      const idle = now - window.__jevSettleState.lastMutation;
      if (net === 0 && idle >= quiet) return Date.now() - t0;
      await new Promise(r => setTimeout(r, 50));
    }
    return Date.now() - t0;
  }

  // ── Page diff: track changes between snapshots ──
  window.__jevLastSnapshot = null;

  function pageDiff(oldSnap, newSnap) {
    if (!oldSnap) return null;
    const diff = { added: [], removed: [], changed: [], url: null, metrics: {} };

    // URL change
    if (oldSnap.url !== newSnap.url) diff.url = `${oldSnap.url} -> ${newSnap.url}`;

    // Element changes
    const oldActions = new Map((oldSnap.actions || []).map(a => [a.id, a]));
    const newActions = new Map((newSnap.actions || []).map(a => [a.id, a]));

    for (const [id, newA] of newActions) {
      const oldA = oldActions.get(id);
      if (!oldA) { diff.added.push({ id, label: newA.label, kind: newA.kind }); continue; }
      if (oldA.value !== newA.value || oldA.checked !== newA.checked) {
        diff.changed.push({ id, label: newA.label, from: { value: oldA.value, checked: oldA.checked }, to: { value: newA.value, checked: newA.checked } });
      }
    }

    for (const [id, oldA] of oldActions) {
      if (!newActions.has(id)) diff.removed.push({ id, label: oldA.label, kind: oldA.kind });
    }

    // Metrics
    diff.metrics = { textLength: { from: (oldSnap.text || '').length, to: (newSnap.text || '').length } };

    return diff;
  }

  // ── Core snapshot function (returns DOM state) ──
  async function runSnapshot(options = {}) {
    if (options.visual !== false) {
      __jevOverlay(); // keep neon frame & corner brackets glowing calmly; cursor moves only on real actions
    }
    // Settle before snapshotting if requested
    if (options.settle !== false) await settle({ quiet: options.quiet || 100, max: options.maxSettle || 800 });
    if (!document.body) return null;
    const cache = window.__jevFast ||= {ids:new WeakMap(), nodes:new Map(), next:1};
    const identity = e => {
      if (!cache.ids.has(e)) cache.ids.set(e,cache.next++);
      const id=cache.ids.get(e); cache.nodes.set(id,e); return id;
    };
    for (const [id,e] of cache.nodes) if (!e.isConnected) cache.nodes.delete(id);
    cache.formIds ||= new WeakMap();
    const formNode = e => {
      if (!cache.formIds.has(e)) cache.formIds.set(e, cache.next++);
      return cache.formIds.get(e);
    };
    const safe = e => !['password','file','hidden'].includes(e.type);
    const visible = e => !e.closest('[aria-hidden="true"],[inert],[data-jev-internal]') &&
      e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
    const clean = (s, n = 80) => (s || "").replace(/\s+/g, " ").trim().slice(0, n);
    const googleHost = /^(?:www\.)?google\.(?:com|at|de)$/i.test(location.hostname);
    const googleSerp = googleHost && /^\/search\/?$/.test(location.pathname);
    const AD_SEL = '[data-text-ad],[data-ad],[data-ad-slot],#tads,#tadsb,#bottomads,#tvcap,.ads-ad';
    const isSearchField = (e, rname, label) => {
      if (!['INPUT','TEXTAREA'].includes(e.tagName) || !['textbox','searchbox','combobox'].includes(rname)) return false;
      if (e.readOnly || e.getAttribute('aria-readonly') === 'true') return false;
      if (e.type === 'search' || rname === 'searchbox') return true;
      if (e.getAttribute('name') === 'q') {
        const f = e.form;
        if (googleHost || (f && (f.getAttribute('role') === 'search' ||
          /search/i.test(f.getAttribute('action') || '') ||
          !!f.querySelector('input[type="search"],[role="searchbox"]')))) return true;
      }
      return /(?:^|[\s_.:/-])(?:search|поиск|искать|найти|suchen|suche)(?:$|[\s_.:/-])/i.test(label || '');
    };
    const isOrganicResultLink = e => {
      const raw = e.getAttribute('href') || '';
      if (!raw || raw === '#' || e.closest(AD_SEL) ||
          e.closest('nav,[role="navigation"],header,footer')) return false;
      let u;
      try { u = new URL(e.href, location.href); } catch { return false; }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
      if (/(?:^|\.)googleadservices\.com$/i.test(u.hostname)) return false;
      if (/^(?:www\.)?google\.(?:com|at|de)$/i.test(u.hostname) && u.pathname !== '/url') return false;
      const heading = e.querySelector('h3,[role="heading"]') || e.closest('h3,[role="heading"]');
      if (!heading || !visible(heading)) return false;
      const hr = heading.getBoundingClientRect();
      return hr.width > 0 && hr.height > 0;
    };
    // FIX-06 (v0.2.128): nearest <label> within the same form group/row.
    // Bootstrap/React-Select grids (DemoQA "Date of Birth"/"Subjects"/"State")
    // keep the <label> in a sibling column without for="", so it never shows
    // up in e.labels and the field degraded to a bare role name. Climb to the
    // row/group container and take the geometrically closest visible label
    // there; never climb above the form (a form-wide first label is noise).
    const nearestGroupLabel = (e, seen) => {
      const er = e.getBoundingClientRect ? e.getBoundingClientRect() : null;
      let p = e.parentElement;
      for (let hops = 0; p && p !== document.body && hops < 4; hops++, p = p.parentElement) {
        if (p.tagName === 'FORM') break;
        if (!p.querySelectorAll) continue;
        let best = null, bestD = Infinity;
        for (const l of p.querySelectorAll('label')) {
          if (seen.has(l)) continue;
          const lr = l.getBoundingClientRect ? l.getBoundingClientRect() : null;
          if (!lr || lr.width <= 0 || lr.height <= 0) continue;
          const ec = er ? er.top + er.height / 2 : 0, lc = lr.top + lr.height / 2;
          const d = Math.abs(lc - ec) + Math.abs(lr.left - (er ? er.left : 0)) / 4;
          if (d < bestD) { best = l; bestD = d; }
        }
        if (best && bestD < 400) {
          const t = name(best, seen);
          if (t) return t;
        }
      }
      return '';
    };
    const name = (e,seen=new Set()) => {
      if (!e || seen.has(e)) return '';
      seen.add(e);
      // 1. aria-labelledby
      const referenced=(e.getAttribute('aria-labelledby')||'').split(/\s+/)
        .map(id=>name(document.getElementById(id),seen)).filter(Boolean).join(' ');
      if (referenced) return clean(referenced);
      // 2. aria-label
      const ariaLabel = e.getAttribute('aria-label');
      if (ariaLabel) return clean(ariaLabel);
      // 3. <label for=""> references
      const labels = [...(e.labels||[])];
      if (labels.length) return clean(labels.map(l=>name(l,seen)).filter(Boolean).join(' '));
      // 3b. FIX-06: sibling-column label in Bootstrap/React-Select form grids
      if (['INPUT','TEXTAREA','SELECT'].includes(e.tagName)) {
        const near = nearestGroupLabel(e, seen);
        if (near) return clean(near);
      }
      // 4. Button values
      if (['button','submit','reset'].includes(e.type) && e.value) return clean(e.value);
      // 5. Image alt, title attributes
      if (e.getAttribute('alt')) return clean(e.getAttribute('alt'));
      // 6. Inner text for non-input elements
      if (e.tagName !== 'INPUT') {
        const text = [...e.childNodes].map(n=>n.nodeType===3 ? n.textContent :
          n.nodeType===1 && n.getAttribute('aria-hidden')!=='true' ? name(n,seen) : '').join(' ').trim();
        if (text) return clean(text);
      }
      // 7. Title, placeholder, name; FIX-06: composite widgets (React-Select
      // role="searchbox" wrappers) carry the placeholder on an inner input
      let ph = e.getAttribute('placeholder');
      if (!ph && e.querySelector) {
        try {
          const inner = e.querySelector('input[placeholder],textarea[placeholder]');
          ph = inner ? inner.getAttribute('placeholder') : null;
        } catch { /* stub elements — ignore */ }
      }
      return clean(e.getAttribute('title') || ph || e.getAttribute('name') || '');
    };
    const roles=['button','link','checkbox','radio','switch','tab','menuitem','menuitemradio',
      'option','gridcell','combobox','textbox','searchbox','spinbutton',
      'slider','combobox','listbox','treeitem','tree','treegrid',
      'menuitemcheckbox','menuitemradio','scrollbar','progress','meter'];
    // Enhanced selector - more element types including cursor:pointer divs and table headers
    const selector='a[href],button,input:not([type=hidden]),textarea,select,summary,[contenteditable="true"],'+
      '[role="button"],[role="link"],[role="menuitem"],[role="menuitemcheckbox"],[role="tab"],'+
      '[role="checkbox"],[role="radio"],[role="switch"],[role="option"],[role="combobox"],'+
      '[role="textbox"],[role="searchbox"],[role="slider"],[role="scrollbar"],'+
      '[onclick],[oncontextmenu],[ondblclick],[draggable="true"],[tabindex]:not([tabindex="-1"])';
    const role = e => {
      const explicit=e.getAttribute('role');
      if (roles.includes(explicit)) return explicit;
      if (e.tagName==='BUTTON' || e.tagName==='SUMMARY') return 'button';
      if (e.tagName==='A') return 'link';
      if (e.tagName==='SELECT') return 'combobox';
      if (e.tagName==='TEXTAREA' || e.isContentEditable) return 'textbox';
      if (e.tagName==='INPUT') {
        if (['checkbox','radio'].includes(e.type)) return e.type;
        if (['button','submit','reset','image'].includes(e.type)) return 'button';
        if (e.type==='search') return 'searchbox';
        if (e.type==='number') return 'spinbutton';
        // FIX-04 (v0.2.127): range/date/color inputs were invisible to the
        // snapshot (role() returned null → dropped) — DemoQA Slider № 32 and
        // Selenium "Example range"/"Color picker" never appeared in actions[].
        if (e.type==='range') return 'slider';
        if (['date','datetime-local','time','month','week'].includes(e.type)) return 'textbox';
        if (e.type==='color') return 'button';
        if (['text','email','url','tel'].includes(e.type)) return 'textbox';
      }
      return null;
    };
    cache.pageKey=()=>[performance.timeOrigin,location.href,scrollX,scrollY,innerWidth,innerHeight,
      [...document.querySelectorAll('input,textarea,select')].filter(safe)
        .map(e=>[identity(e),e.value,e.checked,e.selectedIndex,e.disabled,e.readOnly])];
    cache.guard=e=>{
      if (!e?.isConnected || !visible(e)) return null;
      const scope=e.closest('form,dialog,[role="dialog"],article,li,tr,[role="row"]') || e.parentElement;
      return [identity(e),role(e),name(e),e.value??null,e.checked??null,e.selectedIndex??null,
        e.readOnly??null,e.matches(':disabled'),e.getAttribute('aria-disabled'),
        e.getAttribute('aria-expanded'),e.getAttribute('aria-checked'),e.getAttribute('aria-selected'),
        e.getAttribute('href'),scope?.innerText?.slice(0,6000)||''];
    };
    const actions=[];
    // Collect all elements including cursor:pointer divs and table headers
    const allElements = [];
    const frameDocs = []; // FIX-07: same-origin iframe docs, for dom.text
    const walk = root => { for (const el of root.querySelectorAll("*")) {
      if (el.closest && el.closest('[data-jev-internal]')) continue;
      allElements.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
      // FIX-07 (v0.2.128): same-origin iframes — TinyMCE-class editors live in
      // an <iframe> document the walk used to skip entirely (the /iframe
      // benchmark: body#tinymce invisible to actions[] AND dom.text).
      // Cross-origin access throws a SecurityError — caught and skipped.
      if (el.tagName === 'IFRAME') {
        let doc = null;
        try { doc = el.contentDocument; } catch { doc = null; }
        if (doc && doc.body && !frameDocs.includes(doc)) { frameDocs.push(doc); walk(doc); }
      }
    } };
    walk(document);

    // FIX-07: elements inside a same-origin iframe report iframe-relative
    // rects — translate to top-window viewport coordinates so the visibility,
    // viewport-bounds and occlusion checks (and the reported action rect)
    // match where the element actually is on screen.
    const frameOffsetOf = el => {
      const out = { dx: 0, dy: 0 };
      try {
        let doc = el && el.ownerDocument;
        while (doc && doc !== document) {
          const frame = doc.defaultView && doc.defaultView.frameElement;
          if (!frame) break;
          const fr = frame.getBoundingClientRect();
          out.dx += fr.left; out.dy += fr.top;
          doc = frame.ownerDocument;
        }
      } catch { /* cross-origin or stub — no offset */ }
      return out;
    };

    const isOccluded = (hit, x, y) => {
      if (typeof document.elementFromPoint !== 'function') return false;
      let top;
      try { top = document.elementFromPoint(x, y); } catch { return false; }
      if (!top) return false;
      // Walk open shadow roots to the deepest hit target at (x, y)
      let depth = 0;
      while (top && top.shadowRoot && typeof top.shadowRoot.elementFromPoint === 'function' && depth++ < 8) {
        let inner;
        try { inner = top.shadowRoot.elementFromPoint(x, y); } catch { break; }
        if (!inner || inner === top) break;
        top = inner;
      }
      // FIX-07: descend into same-origin iframes the same way — the top
      // document only sees the <iframe> element at that point
      depth = 0;
      while (top && top.tagName === 'IFRAME' && depth++ < 8) {
        let doc = null;
        try { doc = top.contentDocument; } catch { break; }
        if (!doc || typeof doc.elementFromPoint !== 'function') break;
        const fr = top.getBoundingClientRect();
        let inner;
        try { inner = doc.elementFromPoint(x - fr.left, y - fr.top); } catch { break; }
        if (!inner || inner === top) break;
        top = inner;
      }
      if (top === hit) return false;
      if (hit.contains && hit.contains(top)) return false;
      if (top.contains && top.contains(hit)) return false;
      if (top.closest && top.closest('[data-jev-internal]')) return false;
      if (hit.labels && [...hit.labels].some(l => l === top || (l.contains && l.contains(top)))) return false;
      return true;
    };

    for (const e of allElements) {
      // Check if element matches our selector or is a cursor:pointer div/table header
      let matchesSelector = false;
      let pointerClickable = false;
      let tableHeader = false;
      let dragSource = false;  // FIX-05 (v0.2.127)
      let dropTarget = false;  // FIX-05 (v0.2.127)
      try { matchesSelector = e.matches(selector); } catch {}

      // FIX-05: drag sources & drop targets — perception for drag-and-drop
      // goals (DemoQA Droppable № 31: "Drag me"/"Drop here" never appeared
      // in actions[], so the agent could not even see the pieces to drag).
      // Sources: draggable=true, jQuery-UI draggable class or move/grab cursor.
      // Targets: #droppable, [aria-dropeffect], jQuery-UI droppable class.
      {
        const cls = typeof e.className === 'string' ? ' ' + e.className + ' '
          : ' ' + (e.getAttribute('class') || '') + ' ';
        if (e.getAttribute('draggable') === 'true' || cls.includes('ui-draggable')) dragSource = true;
        else if (e.id === 'droppable' || e.hasAttribute('aria-dropeffect') || cls.includes('ui-droppable')) dropTarget = true;
      }

      // Also detect cursor:pointer divs/spans/p (JS-bound clickables like modal Close)
      if (!matchesSelector) {
        const tag = e.tagName?.toLowerCase();
        const tagOk = tag && !['html','body','label','svg','path'].includes(tag);
        const cur = tagOk ? getComputedStyle(e).cursor : null;
        if (tagOk && e.parentElement) {
          const parentCur = getComputedStyle(e.parentElement).cursor;
          if (cur === 'pointer' && parentCur !== 'pointer' && !e.parentElement.closest('a, button, [role=button]')) {
            matchesSelector = true;
            pointerClickable = true;
          }
        }
        // Table headers (often sortable)
        if (tag === 'th' && e.closest('thead')) {
          matchesSelector = true;
          tableHeader = true;
        }
        // FIX-05: CSS-cursor drag sources without attribute/class signals
        if (cur === 'move' || cur === 'grab' || cur === 'grabbing') dragSource = true;
        // Drag/drop elements without any other role signal still need capture
        if ((dragSource || dropTarget) && !matchesSelector) matchesSelector = true;
      }

      if (!matchesSelector) continue;
      if (!safe(e) || e.matches(':disabled') || e.closest('[aria-disabled="true"]')) continue;

      // Handle styled checkboxes/radios BEFORE visibility check: hidden real input
      // backed by a visible <label> (e.g. DemoQA forms, Bootstrap/filter controls).
      let hit = e;
      const type = e.getAttribute('type');
      if (e.tagName === 'INPUT' && (type === 'checkbox' || type === 'radio') && !visible(e)) {
        const lab = [...(e.labels || [])].find(l => visible(l)) || (e.closest('label') && visible(e.closest('label')) ? e.closest('label') : null);
        if (lab) hit = lab;
        else continue;
      } else if (!visible(e)) {
        continue;
      }

      // FIX-07: iframe content reports iframe-relative rects — shift into
      // top-window coordinates for the bounds check and the reported rect
      const r0 = hit.getBoundingClientRect();
      const foff = frameOffsetOf(hit);
      const r = { x: r0.x + foff.dx, y: r0.y + foff.dy, width: r0.width, height: r0.height };
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      if (r.width <= 0 || r.height <= 0 || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;

      let rname = role(e);
      if (!rname && (pointerClickable || tableHeader || dragSource || dropTarget || e.hasAttribute('onclick') || e.hasAttribute('ondblclick'))) {
        // Avoid turning huge clickable backdrops or empty wrappers into fake buttons
        const huge = r.width > innerWidth * 0.9 && r.height > innerHeight * 0.7;
        if (huge || !name(hit)) continue;
        rname = 'button';
      }
      if (!rname) continue;
      if (rname === 'gridcell' && e.querySelector('button,[role="button"]')) continue;
      if (isOccluded(hit, x, y)) continue;

      const base={node:identity(hit),role:rname,label:name(hit)||rname,
        rect:{x:r.x,y:r.y,w:r.width,h:r.height}};
      // FIX-05 (v0.2.127): surface drag capability — agents pick these nodes
      // as fromNode/toNode for executeAction({kind:'drag'}).
      if (dragSource) base.draggable = true;
      if (dropTarget) base.droppable = true;
      // Surface link/media URLs — agents can read hrefs directly instead of clicking
      if (hit.tagName==='A' && hit.href) base.href = hit.href;
      else if (['IMG','SOURCE','VIDEO','IFRAME'].includes(hit.tagName) && (hit.currentSrc||hit.src)) base.src = hit.currentSrc||hit.src;
      // Form + search metadata only (no HTML, no extra field values)
      if (e.form) base.formNode = formNode(e.form);
      // Only explicit type="submit" buttons (not default-typed <button> toggles
      // inside a <form>, which caused false duplicate_submit blocks on SPAs).
      if ((e.tagName==='BUTTON' && String(e.getAttribute('type')||'').toLowerCase()==='submit') ||
          (e.tagName==='INPUT' && (e.type==='submit' || e.type==='image'))) base.isSubmit = true;
      if (isSearchField(e, rname, base.label)) base.isSearchInput = true;
      if (googleSerp && rname==='link' && e.tagName==='A' && isOrganicResultLink(e)) base.isSearchResult = true;
      for (const key of ['checked','selected','expanded','disabled','busy','sorted']) {
        const value=e.getAttribute('aria-'+key);
        if (value!==null) base[key]=value;
      }
      if (['checkbox','radio'].includes(e.type)) base.checked=String(e.checked);
      if (e.disabled) base.disabled = true;
      if (e.getAttribute('aria-busy') === 'true') base.busy = true;
      // Sort state from aria-sort or class
      const srt = e.getAttribute('aria-sort') || String(e.className || '').match(/sort\w*?(asc|desc|up|down)/i)?.[1];
      if (srt && srt !== 'none') base.sorted = /asc|up/i.test(srt) ? 'ascending' : /desc|down/i.test(srt) ? 'descending' : srt;

      if (e.tagName==='SELECT') {
        for (const o of e.options) if (!o.selected && !o.disabled && !o.closest('optgroup[disabled]'))
          actions.push({...base,kind:'select',value:o.value,
            current_value:[...e.selectedOptions].map(o=>o.label).join(', '),label:base.label+' → '+o.label});
      } else {
        const editable=!e.readOnly && e.getAttribute('aria-readonly')!=='true' &&
          (['textbox','searchbox','spinbutton'].includes(rname) ||
            (rname==='combobox' && ['INPUT','TEXTAREA'].includes(e.tagName)));
        const value='value' in e ? String(e.value) :
          e.isContentEditable || rname==='combobox' ? e.innerText.trim() : '';
        actions.push({...base,kind:editable?'fill':'click',value});
        if (editable) actions.push({...base,kind:'click',value,label:'Open '+base.label});
      }
    }
    // FIX-07: gather visible text from the top document AND every reachable
    // same-origin iframe document (TinyMCE editor body was invisible to the
    // snapshot text before this).
    const words=[]; let length=0;
    const collectWords = rootEl => {
      const walker=document.createTreeWalker(rootEl,NodeFilter.SHOW_TEXT);
      const range=document.createRange(); let node;
      while ((node=walker.nextNode()) && length<6000) {
        const value=node.textContent.trim(), parent=node.parentElement;
        if (!value || !parent || parent.closest('script,style,noscript,template,[data-jev-internal]') || !visible(parent)) continue;
        range.selectNodeContents(node); const r0=range.getBoundingClientRect();
        const off = frameOffsetOf(parent);
        if (r0.width>0 && r0.height>0 && r0.bottom+off.dy>0 && r0.top+off.dy<innerHeight && r0.right+off.dx>0 && r0.left+off.dx<innerWidth) {
          words.push(value); length+=value.length;
        }
      }
    };
    collectWords(document.body);
    for (const doc of frameDocs) if (doc.body) collectWords(doc.body);
    const text=words.join('\n').slice(0,6000), height=document.documentElement.scrollHeight;
    const page_key=cache.pageKey(), guards={};
    for (const a of actions) if (!(a.node in guards)) guards[a.node]=cache.guard(cache.nodes.get(a.node));
    const semantics=actions.map(({rect,...action})=>action);
    const marker=[performance.timeOrigin,location.href,scrollX,scrollY,innerWidth,innerHeight,
      document.title,text,semantics,page_key[6]];
    // Two-stage element selection for large pages
    const MAX_SINGLE = 100; // Max elements for single-stage selection
    const GROUP_SIZE = 20;  // Elements per group for two-stage

    if (actions.length > MAX_SINGLE) {
      // Keep original IDs: search evidence must refer to the same nodes as the groups.
      actions.forEach((a, i) => a.id = 'e' + (i + 1));
      const searchActions = [];
      if (googleSerp || (googleHost && location.pathname === '/')) {
        const forms = new Set(actions.filter(a => a.isSearchInput && a.formNode).map(a => a.formNode));
        for (const a of actions) {
          if (a.isSearchInput || a.isSearchResult || (a.isSubmit && forms.has(a.formNode))) searchActions.push(a);
        }
      }
      // Create groups of consecutive elements
      const groups = [];
      for (let k = 0; k < actions.length; k += GROUP_SIZE) {
        const groupEls = actions.slice(k, k + GROUP_SIZE);
        const summary = groupEls.map(a => (a.label || a.role || '').slice(0, 24)).join(' | ').slice(0, 200);
        groups.push({ g: groups.length, summary, indices: groupEls.map(a => a.id) });
      }
      // Return lightweight state for group selection
      const lite = { url: location.href, title: document.title, text: text.slice(0, 1000), groups, metrics: { elements: actions.length } };
      return { url: location.href, title: document.title, w: innerWidth, h: innerHeight, text,
        scroll: { y: scrollY, height }, actions: [], searchActions, marker, page_key, guards,
        omitted_actions: actions.length, two_stage: true, groups, lite };
    }

    const omitted_actions=Math.max(0,actions.length-250);
    actions.splice(250);
    actions.forEach((a,i)=>a.id='e'+(i+1));
    const snap = {url:location.href,title:document.title,w:innerWidth,h:innerHeight,text,
      scroll:{y:scrollY,height},actions,marker,page_key,guards,omitted_actions,two_stage: false};

    // Track diff from previous snapshot
    const diff = pageDiff(window.__jevLastSnapshot, snap);
    window.__jevLastSnapshot = snap;

    return { ...snap, diff };
  }

  // ── Visible second-cursor overlay (computer-use style) ──
  let __jevCursorEl = null;
  const __jevReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  let __jevFrameTimer = null;

  function __jevOverlay() {
    let ov = document.getElementById('__jev-overlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = '__jev-overlay';
      ov.setAttribute('data-jev-internal', '1');
      ov.style.cssText =
        'position:fixed;inset:0;z-index:2147483647;pointer-events:none;' +
        'box-shadow:inset 0 0 0 2px rgba(0,255,65,.6),inset 0 0 26px rgba(0,255,65,.16);' +
        'transition:box-shadow .4s ease, opacity .4s ease;';
      // Subtle neon corner brackets (pure DOM — TrustedHTML safe)
      const corners = [
        'top:6px;left:6px;border-top:2px solid #00ff41;border-left:2px solid #00ff41;',
        'top:6px;right:6px;border-top:2px solid #00ff41;border-right:2px solid #00ff41;',
        'bottom:6px;left:6px;border-bottom:2px solid #00ff41;border-left:2px solid #00ff41;',
        'bottom:6px;right:6px;border-bottom:2px solid #00ff41;border-right:2px solid #00ff41;'
      ];
      for (const pos of corners) {
        const c = document.createElement('div');
        c.className = '__jev-corner';
        c.style.cssText = `position:absolute;width:16px;height:16px;pointer-events:none;filter:drop-shadow(0 0 6px rgba(0,255,65,.75));transition:opacity .4s ease;${pos}`;
        ov.appendChild(c);
      }
      (document.documentElement || document.body).appendChild(ov);
    }
    __jevPulseFrame(ov);
    return ov;
  }

  function __jevPulseFrame(ov) {
    try {
      ov.style.boxShadow = 'inset 0 0 0 2px rgba(0,255,65,.7),inset 0 0 30px rgba(0,255,65,.18)';
      const corners = ov.querySelectorAll('.__jev-corner');
      for (const c of corners) c.style.opacity = '1';
      if (__jevFrameTimer) clearTimeout(__jevFrameTimer);
      __jevFrameTimer = setTimeout(() => {
        try {
          ov.style.boxShadow = 'none';
          for (const c of ov.querySelectorAll('.__jev-corner')) c.style.opacity = '0';
        } catch {}
        __jevFrameTimer = null;
      }, 15000);
    } catch { /* cosmetic */ }
  }

  // Find a purposeful reading point inside main content (skipping nav/header)
  // so the green cursor visibly points at what Jevski is actually reading.
  function __jevReadingFocus() {
    try {
      const vw = innerWidth || 800, vh = innerHeight || 600;
      const root = document.querySelector('main, article, [role="main"]') || document.body;
      if (root) {
        const candidates = root.querySelectorAll('h1, h2, h3, [role="heading"], [role="row"], [role="listitem"], p');
        for (let i = 0; i < Math.min(candidates.length, 40); i++) {
          const el = candidates[i];
          if (el.closest('header,nav,[role="navigation"],[role="banner"],footer,[data-jev-internal]')) continue;
          const r = el.getBoundingClientRect();
          if (r.width >= 60 && r.height >= 14 && r.top >= 40 && r.bottom <= vh - 30 && r.left >= 0 && r.right <= vw) {
            const txt = (el.textContent || '').trim();
            if (txt.length >= 12) {
              return { x: Math.min(r.left + Math.min(r.width * 0.35, 160), vw - 20), y: r.top + Math.min(r.height / 2, 24), rect: r };
            }
          }
        }
      }
      return { x: vw / 2, y: vh * 0.4, rect: null };
    } catch {
      return { x: (innerWidth || 800) / 2, y: (innerHeight || 600) * 0.4, rect: null };
    }
  }

  function __jevRing(ov, r) {
    const ring = document.createElement('div');
    ring.style.cssText =
      `position:absolute;left:${r.x - 3}px;top:${r.y - 3}px;width:${r.width + 6}px;height:${r.height + 6}px;` +
      `border:2px solid #00ff41;border-radius:4px;box-shadow:0 0 0 3px rgba(0,255,65,.25),0 0 12px rgba(0,255,65,.5);` +
      'transition:opacity .45s;opacity:1;';
    ov.appendChild(ring);
    requestAnimationFrame(() => requestAnimationFrame(() => { ring.style.opacity = '0'; }));
    setTimeout(() => ring.remove(), 1000);
  }

  const __jevCursorSize = 28;

  function __jevRipple(ov, x, y) {
    const rp = document.createElement('div');
    rp.style.cssText =
      `position:absolute;left:${x - 7}px;top:${y - 7}px;width:14px;height:14px;` +
      'border:2px solid #00ff41;border-radius:50%;box-shadow:0 0 8px rgba(0,255,65,.6);' +
      'transition:transform .4s ease-out, opacity .4s ease-out;opacity:.9;';
    ov.appendChild(rp);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      rp.style.transform = 'scale(3.2)';
      rp.style.opacity = '0';
    }));
    setTimeout(() => rp.remove(), 600);
  }

  const __jevEaseInOut = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  // Quadratic Bézier flight (arc), slight tilt along the tangent
  function __jevAnimateArc(el, from, ctrl, to, done) {
    __jevCancelScan(); // a real operation takes over from the reading scan
    if (el._anim) cancelAnimationFrame(el._anim);
    __jevStopDrift(el);
    const t0 = performance.now(), D = 220;
    const step = now => {
      const t = Math.min(1, (now - t0) / D), e = __jevEaseInOut(t), u = 1 - e;
      const x = u * u * from.x + 2 * u * e * ctrl.x + e * e * to.x;
      const y = u * u * from.y + 2 * u * e * ctrl.y + e * e * to.y;
      const dx = 2 * u * (ctrl.x - from.x) + 2 * e * (to.x - ctrl.x);
      const dy = 2 * u * (ctrl.y - from.y) + 2 * e * (to.y - ctrl.y);
      const tilt = Math.max(-14, Math.min(14, Math.atan2(dy, dx) * 180 / Math.PI * 0.15));
      el.style.left = x - __jevCursorSize / 2 + 'px';
      el.style.top = y - __jevCursorSize / 2 + 'px';
      el.style.transform = `rotate(${tilt}deg)`;
      if (t < 1) el._anim = requestAnimationFrame(step);
      else { el._anim = null; done(); }
    };
    el._anim = requestAnimationFrame(step);
  }

  // ── Cursor helpers (v0.2.61): single shared cursor element; nodeless ops
  // (scroll, snapshots) park it at a viewport point — it lingers and drifts
  // gently until the next operation repositions it. ──
  function __jevEnsureCursor(ov) {
    if (!__jevCursorEl || !__jevCursorEl.isConnected) {
      __jevCursorEl = document.createElement('div');
      __jevCursorEl.style.cssText =
        `position:absolute;width:${__jevCursorSize}px;height:${__jevCursorSize}px;z-index:2147483647;` +
        'filter:drop-shadow(0 0 6px rgba(0,255,65,.75)) drop-shadow(0 1px 2px rgba(0,0,0,.5));' +
        'transition:transform .12s ease-out, opacity .5s ease;will-change:left,top;';
      // Pure SVG DOM (no innerHTML) so Trusted Types CSP (Gmail, Google Docs,
      // YouTube) never blocks cursor rendering.
      const SVG_NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', String(__jevCursorSize));
      svg.setAttribute('height', String(__jevCursorSize));
      svg.setAttribute('viewBox', '0 0 20 20');
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', 'M3 1l13 8.5-5.8 1 3.3 6-2.6 1.4-3.3-6L3 17z');
      path.setAttribute('fill', '#00ff41');
      path.setAttribute('stroke', '#000');
      path.setAttribute('stroke-width', '1');
      svg.appendChild(path);
      __jevCursorEl.appendChild(svg);
      ov.appendChild(__jevCursorEl);
    }
    // a past idle fade may have hidden it — any new operation brings it back
    __jevCursorEl.style.display = '';
    __jevCursorEl.style.opacity = '1';
    return __jevCursorEl;
  }

  // Gentle idle drift — fallback when there is nothing to read on screen.
  // v0.2.102: cancelled centrally by every flight (it used to keep running
  // alongside arcs — margin vs left/top fighting = jittery wobble), slowed
  // down, and given a lifetime: after ~4s idle the cursor fades out entirely.
  // The next operation re-shows it via __jevEnsureCursor.
  function __jevStopDrift(el) {
    try {
      if (!el) return;
      if (el._drift) { cancelAnimationFrame(el._drift); el._drift = null; }
      if (el._driftFade) { clearTimeout(el._driftFade); el._driftFade = null; }
      el.style.marginLeft = '0px';
      el.style.marginTop = '0px';
    } catch { /* cosmetic */ }
  }

  function __jevStartDrift(el) {
    try {
      if (!el || __jevReducedMotion()) return;
      __jevStopDrift(el);
      const t0 = performance.now();
      const DRIFT_MS = 4000;
      const step = now => {
        const t = (now - t0) / 1000;
        el.style.marginLeft = (Math.sin(t * 1.1) * 2).toFixed(2) + 'px';
        el.style.marginTop = (Math.cos(t * 0.85) * 2).toFixed(2) + 'px';
        if (now - t0 > DRIFT_MS) {
          el.style.opacity = '0'; // fade, then hide — no eternal idle drifting
          el._drift = null;
          el._driftFade = setTimeout(() => {
            try { el.style.display = 'none'; } catch {}
            el._driftFade = null;
          }, 650);
          return;
        }
        el._drift = requestAnimationFrame(step);
      };
      el._drift = requestAnimationFrame(step);
    } catch { /* drift is cosmetic */ }
  }

  // ── Reading scan (v0.2.63) — between operations the cursor VISUALLY READS
  // the page instead of hovering in place: it sweeps along visible text lines
  // left→right in reading order (speed ∝ line width, saccade pauses between
  // lines) and periodically dives onto interactive elements to "examine" them
  // (hover ring + brief pause). Any real operation cancels the scan.
  // v0.2.65: ONE calm pass per landing (≤8 text lines, ≤2 examined elements),
  // then it settles into the gentle drift — the old while-loop re-sampled
  // forever, so the cursor swept the page nonstop and looked chaotic.
  const __jevScan = { token: 0 };

  function __jevCancelScan() {
    __jevScan.token++;
    const el = __jevCursorEl;
    if (el && el._scanSeg) { cancelAnimationFrame(el._scanSeg); el._scanSeg = null; }
  }

  // Linear eased segment move; resolves on arrival OR cancellation (never hangs)
  function __jevScanTo(el, x, y, ms) {
    return new Promise(res => {
      const tx = Math.max(10, Math.min(x, innerWidth - 10));
      const ty = Math.max(10, Math.min(y, innerHeight - 10));
      const from = el._pos || { x: innerWidth / 2, y: innerHeight / 2 };
      const token = __jevScan.token;
      const t0 = performance.now();
      const step = now => {
        if (token !== __jevScan.token || !el.isConnected) { el._scanSeg = null; res(); return; }
        const t = Math.min(1, (now - t0) / ms), e = __jevEaseInOut(t);
        const cx = from.x + (tx - from.x) * e, cy = from.y + (ty - from.y) * e;
        el.style.left = cx - __jevCursorSize / 2 + 'px';
        el.style.top = cy - __jevCursorSize / 2 + 'px';
        el._pos = { x: cx, y: cy };
        if (t < 1) el._scanSeg = requestAnimationFrame(step);
        else { el._scanSeg = null; res(); }
      };
      el._scanSeg = requestAnimationFrame(step);
    });
  }

  const __jevPause = ms => new Promise(r => setTimeout(r, ms));

  // Visible text lines (reading order) + interactive elements to examine.
  // getClientRects returns viewport-relative coords — the overlay is fixed.
  // FIX-13 (v0.2.128): the scan reads the MAIN CONTENT, not the top menu —
  // the old TreeWalker took the first text nodes of document.body, which is
  // always header/nav, so the cursor never reached actual page content.
  function __jevSampleScanPath() {
    const pts = [];
    try {
      const vw = innerWidth, vh = innerHeight;
      const inView = r => r.width > 8 && r.height > 4 && r.bottom > 8 && r.top < vh - 8 && r.right > 0 && r.left < vw;
      // page chrome that a reader skips (even when scanning the whole body)
      const CHROME_SEL = 'header,nav,[role="navigation"],[role="banner"],footer,aside,[data-jev-internal]';
      const contentRoot = () => {
        try { return document.querySelector('main, article, [role="main"]') || document.body || document.documentElement; }
        catch { return document.body || document.documentElement; }
      };
      const collectReads = root => {
        const out = [];
        const seen = new Set();
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
          acceptNode(n) {
            const p = n.parentElement;
            if (!p) return NodeFilter.FILTER_REJECT;
            const tag = p.tagName;
            if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEXTAREA') return NodeFilter.FILTER_REJECT;
            if (p.closest && p.closest(CHROME_SEL)) return NodeFilter.FILTER_REJECT;
            if (!n.textContent || !n.textContent.trim()) return NodeFilter.FILTER_REJECT;
            // meaningful lines only — short fragments are menu/button labels
            if (n.textContent.trim().length < 12) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
          }
        });
        const range = document.createRange();
        let node, visited = 0, reads = 0;
        while ((node = walker.nextNode()) && visited < 400 && reads < 8) {
          visited++;
          try {
            range.selectNodeContents(node);
            for (const r of range.getClientRects()) {
              if (!inView(r)) continue;
              if (r.width < 60) continue; // too narrow to be a content line
              const key = Math.round(r.left) + ':' + Math.round(r.top) + ':' + Math.round(r.width);
              if (seen.has(key)) continue;
              seen.add(key);
              out.push({ kind: 'read', x1: r.left + 6, x2: Math.max(r.left + 6, r.right - 6), y: r.top + r.height / 2, w: r.width });
              if (++reads >= 48) break;
            }
          } catch { /* range quirks — skip node */ }
        }
        return out;
      };
      // examine targets: interactive elements of the main content
      const sel = 'a[href],button,input,select,textarea,[role=button],[role=link],[onclick],[contenteditable="true"]';
      const collectExamines = root => {
        const out = [];
        try {
          for (const e of Array.from(root.querySelectorAll(sel)).slice(0, 300)) {
            if (e.closest && e.closest(CHROME_SEL)) continue;
            const r = e.getBoundingClientRect();
            if (!inView(r)) continue;
            out.push({ kind: 'examine', x: r.left + r.width / 2, y: r.top + r.height / 2, rect: { x: r.left, y: r.top, width: r.width, height: r.height } });
            if (out.length >= 2) break;
          }
        } catch { /* cosmetic */ }
        return out;
      };
      let root = contentRoot();
      let pts2 = collectReads(root);
      // fallback: an empty/bare content root still reads SOMETHING visible
      if (!pts2.length && root !== document.body && root !== document.documentElement) {
        pts2 = collectReads(document.body || document.documentElement);
      }
      pts.push(...pts2);
      let examines = collectExamines(root);
      if (!examines.length && root !== document.body && root !== document.documentElement) {
        examines = collectExamines(document.body || document.documentElement);
      }
      // interleave: an examine dive every ~5 read segments (reading cadence)
      const path = [];
      let eIdx = 0;
      for (let i = 0; i < pts.length; i++) {
        path.push(pts[i]);
        if ((i + 1) % 5 === 0 && eIdx < examines.length) path.push(examines[eIdx++]);
      }
      while (eIdx < examines.length) path.push(examines[eIdx++]);
      return path;
    } catch { return pts; }
  }

  // Idle behavior: walk the scan path like someone reading the page.
  // Point (v0.2.113): glide the cursor onto a specific spot and PARK it — no
  // reading scan, no drift. Used when an answer references an element: the
  // cursor becomes the answer's visual pointer.
  function __jevPointAt(x, y) {
    try {
      const ov = __jevOverlay();
      const el = __jevEnsureCursor(ov);
      const tx = Math.max(10, Math.min(x, innerWidth - 10));
      const ty = Math.max(10, Math.min(y, innerHeight - 10));
      const start = el._pos || { x: innerWidth / 2, y: innerHeight / 2 };
      const land = () => { el._pos = { x: tx, y: ty }; el.style.opacity = '1'; };
      if (__jevReducedMotion()) {
        if (el._anim) cancelAnimationFrame(el._anim);
        el.style.transform = 'none';
        el.style.left = tx - __jevCursorSize / 2 + 'px';
        el.style.top = ty - __jevCursorSize / 2 + 'px';
        land();
        return;
      }
      const dx = tx - start.x, dy = ty - start.y, dist = Math.hypot(dx, dy);
      const k = dist < 24 ? 0 : Math.min(0.3, 90 / dist);
      const ctrl = { x: (start.x + tx) / 2 - dy * k, y: (start.y + ty) / 2 + dx * k };
      __jevAnimateArc(el, start, ctrl, { x: tx, y: ty }, land);
    } catch { /* cursor is cosmetic — never block the operation */ }
  }
  // ── Magic goal spotlight (v0.3.2) ──
  // While the LLM is thinking, glide the flying green cursor across up to 4
  // visible elements relevant to the user's goal, highlighting each with a
  // soft green ring and a tiny pill label. Non-blocking and cancelled
  // immediately when a real action starts.
  function __jevShowSpotLabel(ov, x, y, text) {
    try {
      const old = ov.querySelector?.('.__jev-spot-lbl');
      if (old) old.remove();
      if (!text) return;
      const lbl = document.createElement('div');
      lbl.className = '__jev-spot-lbl';
      lbl.textContent = String(text).slice(0, 32);
      const lx = Math.max(8, Math.min(x + 14, innerWidth - 180));
      const ly = Math.max(8, Math.min(y + 14, innerHeight - 30));
      lbl.style.cssText = `position:fixed;left:${lx}px;top:${ly}px;z-index:2147483647;` +
        'background:rgba(10,10,10,.88);color:#00ff41;border:1px solid rgba(0,255,65,.65);' +
        'font:600 11px/1.2 ui-monospace,JetBrains Mono,monospace;padding:3px 7px;border-radius:999px;' +
        'pointer-events:none;white-space:nowrap;box-shadow:0 2px 10px rgba(0,255,65,.22);opacity:1;transition:opacity .25s ease;';
      ov.appendChild(lbl);
      setTimeout(() => { try { lbl.style.opacity = '0'; setTimeout(() => lbl.remove(), 260); } catch {} }, 650);
    } catch { /* cosmetic */ }
  }

  function __jevSpotlightGoal(goalText) {
    try {
      if (__jevReducedMotion()) return;
      const goalLower = String(goalText || '').toLowerCase();
      const rawTokens = goalLower.split(/[^\p{L}\p{N}]+/u).filter(t => t.length >= 3);
      const listGoal = /списк|письм|почт|последн|сообщен|таблиц|карточк|товар|результат|элемен|групп|строк|объявлени|имена|назови|перечисл|какие|первые|list|email|mail|inbox|latest|recent|message|read|show|find|summary|name the|which|items|cards|rows|entries|прочита|покажи|найди/.test(goalLower);
      const mainRoot = document.querySelector('main, [role="main"], article, [role="article"]');
      const CHROME = 'header, nav, [role="banner"], [role="navigation"], [role="search"], [role="toolbar"]';
      const sel = listGoal
        ? 'tr[role="row"], tr.zA, [role="row"], [role="listitem"], [role="article"], article, h2, h3, a[href], button'
        : 'button,a[href],input:not([type="hidden"]),textarea,select,[role="button"],[role="link"],[role="textbox"],[contenteditable="true"],tr[role="row"],[role="listitem"],h1,h2,h3';
      const pool = (mainRoot ? Array.from(mainRoot.querySelectorAll(sel)) : []).slice(0, 220);
      const fallback = pool.length ? [] : Array.from(document.querySelectorAll(sel)).slice(0, 220);
      const scored = [];
      const seen = new Set();
      for (const el of pool.concat(fallback)) {
        if (!__jevIsVisibleEl(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 24 || r.height < 14 || r.bottom < 8 || r.top > innerHeight - 8 || r.right < 8 || r.left > innerWidth - 8) continue;
        const inChrome = !!(el.closest && el.closest(CHROME));
        if (listGoal && inChrome && !(mainRoot && mainRoot.contains(el))) continue;
        const isRow = el.tagName === 'TR' || ['row', 'listitem', 'article'].includes(el.getAttribute?.('role') || '');
        const label = __jevClean(el.getAttribute?.('aria-label') || el.placeholder || el.innerText || el.title || '', 48);
        if (!label && !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) continue;
        const hay = (label + ' ' + (el.getAttribute?.('role') || '') + ' ' + el.tagName).toLowerCase();
        let score = 0;
        for (const t of rawTokens) if (hay.includes(t)) score += 3;
        if (inChrome) score -= 4;
        // The top strip is page chrome on most sites (Skool's bar is bare divs
        // with no header/nav tags) — content beats it unless the goal names it.
        if (r.top < 88) score -= 5;
        if (isRow && r.width > 160) score += listGoal ? 6 : 1;
        if (mainRoot && mainRoot.contains(el)) score += 2;
        if (!listGoal && (['INPUT','TEXTAREA','SELECT'].includes(el.tagName) || el.isContentEditable)) score += 2;
        if (!listGoal && (el.tagName === 'BUTTON' || el.getAttribute?.('role') === 'button')) score += 1;
        const key = `${Math.round(r.x / 24)}:${Math.round(r.y / 28)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        scored.push({ el, r, label, score, top: r.top });
      }
      scored.sort((a, b) => b.score - a.score || a.top - b.top);
      const picks = scored.slice(0, listGoal ? 5 : 4);
      if (!picks.length) return;
      // Reading order always (v0.3.4): the tour follows the page top-to-bottom
      // like eyes reading — score only decides WHAT to visit, never the order.
      picks.sort((a, b) => a.top - b.top);
      // One tour per page state (v0.3.4): thinking steps that re-decide on an
      // unchanged page used to replay the same wander over and over.
      const sig = picks.map(p => `${Math.round(p.r.x / 20)},${Math.round(p.r.top / 20)}`).join(';');
      if (window.__jevSpotSig === sig) return;
      window.__jevSpotSig = sig;
      __jevCancelScan(); // a fresh tour replaces any in-flight scan
      const token = __jevScan.token;
      const ov = __jevOverlay();
      const cur = __jevEnsureCursor(ov);
      (async () => {
        for (const p of picks) {
          if (token !== __jevScan.token || !cur.isConnected) return;
          const r = p.el.getBoundingClientRect();
          if (r.width < 4 || r.height < 4) continue;
          // Aim slightly left of center on wide rows (where sender/subject sit)
          const tx = r.width > 240 ? r.left + Math.min(180, r.width * 0.28) : r.left + r.width / 2;
          const ty = r.top + r.height / 2;
          await __jevScanTo(cur, tx, ty, 280);
          if (token !== __jevScan.token) return;
          __jevRing(ov, r);
          if (p.label) __jevShowSpotLabel(ov, tx, ty, p.label);
          await __jevPause(220);
        }
      })();
    } catch { /* cosmetic */ }
  }
  window.__jevSpotlightGoal = __jevSpotlightGoal;

  window.__jevPointAt = __jevPointAt;
  window.__jevCancelScan = __jevCancelScan;

  function __jevStartScan(el) {
    try {
      if (!el || __jevReducedMotion()) return;
      __jevCancelScan(); // restart cleanly
      const token = __jevScan.token;
      el.style.transform = 'none';
      (async () => {
        await __jevPause(250);
        if (token !== __jevScan.token || !el.isConnected) return;
        const path = __jevSampleScanPath();
        if (!path.length) { __jevStartDrift(el); return; }
        // single calm pass — no re-sampling loop (v0.2.65)
        for (const seg of path) {
          if (token !== __jevScan.token || !el.isConnected) return;
          if (seg.kind === 'read') {
            await __jevScanTo(el, seg.x1, seg.y, 170); // saccade to line start
            await __jevScanTo(el, seg.x2, seg.y, Math.max(280, Math.min(1000, seg.w / 0.9))); // reading sweep
            await __jevPause(70 + Math.random() * 110);
          } else if (seg.kind === 'examine') {
            await __jevScanTo(el, seg.x, seg.y, 350);
            const ov = __jevOverlay();
            if (token === __jevScan.token) __jevRing(ov, seg.rect);
            el.style.transform = 'scale(.9)';
            await __jevPause(220);
            el.style.transform = 'scale(1)';
            await __jevPause(160);
          }
        }
        __jevStartDrift(el); // done reading — settle into gentle drift
      })();
    } catch { /* scan is cosmetic */ }
  }

  // Park the cursor at a viewport point (or reading focus rect). Non-blocking:
  // the flight runs in the background so snapshots never wait on it.
  function __jevShowCursorAt(x, y, focusRect) {
    try {
      const ov = __jevOverlay();
      const el = __jevEnsureCursor(ov);
      const tx = Math.max(10, Math.min(x, innerWidth - 10));
      const ty = Math.max(10, Math.min(y, innerHeight - 10));
      const start = el._pos || { x: innerWidth / 2, y: innerHeight / 2 };
      const land = () => {
        el._pos = { x: tx, y: ty };
        el.style.opacity = '1';
        if (focusRect && focusRect.width > 0 && focusRect.height > 0) __jevRing(ov, focusRect);
      };
      if (__jevReducedMotion()) {
        if (el._anim) cancelAnimationFrame(el._anim);
        el.style.transform = 'none';
        el.style.left = tx - __jevCursorSize / 2 + 'px';
        el.style.top = ty - __jevCursorSize / 2 + 'px';
        land();
        return;
      }
      const dx = tx - start.x, dy = ty - start.y, dist = Math.hypot(dx, dy);
      const k = dist < 24 ? 0 : Math.min(0.3, 90 / dist);
      const ctrl = { x: (start.x + tx) / 2 - dy * k, y: (start.y + ty) / 2 + dx * k };
      __jevAnimateArc(el, start, ctrl, { x: tx, y: ty }, land);
    } catch { /* cursor is cosmetic — never block the operation */ }
  }

  async function flashTarget(node, kind) {
    try {
      __jevCancelScan(); // reading scan yields to a real target
      // Background / occluded tabs pause requestAnimationFrame in Chrome;
      // skipping cosmetic cursor animation keeps background execution instant.
      if (document.hidden || document.visibilityState === 'hidden') return;
      const r = node.getBoundingClientRect();
      const onScreen = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      if (!onScreen) return; // element scrolled out — click still fires, no animation
      const ov = __jevOverlay();
      __jevEnsureCursor(ov);
      // element may predate this version (page survived an extension reload) — its inline
      // transition for left/top would fight the rAF-driven flight
      __jevCursorEl.style.transition = 'transform .12s ease-out';
      const tx = r.x + r.width / 2, ty = r.y + r.height / 2;
      const start = __jevCursorEl._pos || { x: innerWidth / 2, y: innerHeight / 2 };
      if (__jevReducedMotion()) {
        if (__jevCursorEl._anim) cancelAnimationFrame(__jevCursorEl._anim);
        __jevCursorEl.style.transform = 'none';
        __jevCursorEl.style.left = tx - __jevCursorSize / 2 + 'px';
        __jevCursorEl.style.top = ty - __jevCursorSize / 2 + 'px';
      } else {
        // arc bows perpendicular to the travel line; apex grows with distance, capped
        const dx = tx - start.x, dy = ty - start.y;
        const dist = Math.hypot(dx, dy);
        const k = dist < 24 ? 0 : Math.min(0.3, 90 / dist);
        const ctrl = { x: (start.x + tx) / 2 - dy * k, y: (start.y + ty) / 2 + dx * k };
        // Hard safety cap: throttled/occluded windows on macOS can stall rAF
        await Promise.race([
          new Promise(res => __jevAnimateArc(__jevCursorEl, start, ctrl, { x: tx, y: ty }, res)),
          new Promise(res => setTimeout(res, 800))
        ]);
      }
      __jevCursorEl._pos = { x: tx, y: ty };
      if (!__jevReducedMotion() && kind !== 'click') __jevCursorEl.style.transform = 'rotate(0deg)';
      if (kind === 'click' && !__jevReducedMotion()) {
        __jevCursorEl.style.transform = 'scale(.72)';
        setTimeout(() => { if (__jevCursorEl) __jevCursorEl.style.transform = 'scale(1)'; }, 130);
        __jevRipple(ov, tx, ty);
      }
      __jevRing(ov, r);
      await new Promise(res => setTimeout(res, 60));
    } catch { /* overlay is cosmetic — never block the action */ }
  }

  async function flashPoint(x, y, kind) {
    try {
      __jevCancelScan();
      const tx = Math.max(4, Math.min(x, innerWidth - 4));
      const ty = Math.max(4, Math.min(y, innerHeight - 4));
      const ov = __jevOverlay();
      __jevEnsureCursor(ov);
      __jevCursorEl.style.transition = 'transform .12s ease-out';
      const start = __jevCursorEl._pos || { x: innerWidth / 2, y: innerHeight / 2 };
      if (__jevReducedMotion()) {
        if (__jevCursorEl._anim) cancelAnimationFrame(__jevCursorEl._anim);
        __jevCursorEl.style.transform = 'none';
        __jevCursorEl.style.left = tx - __jevCursorSize / 2 + 'px';
        __jevCursorEl.style.top = ty - __jevCursorSize / 2 + 'px';
      } else {
        const dx = tx - start.x, dy = ty - start.y;
        const dist = Math.hypot(dx, dy);
        const k = dist < 24 ? 0 : Math.min(0.3, 90 / dist);
        const ctrl = { x: (start.x + tx) / 2 - dy * k, y: (start.y + ty) / 2 + dx * k };
        await new Promise(res => __jevAnimateArc(__jevCursorEl, start, ctrl, { x: tx, y: ty }, res));
      }
      __jevCursorEl._pos = { x: tx, y: ty };
      if (kind === 'click' || kind === 'click_at') {
        if (!__jevReducedMotion()) {
          __jevCursorEl.style.transform = 'scale(.72)';
          setTimeout(() => { if (__jevCursorEl) __jevCursorEl.style.transform = 'scale(1)'; }, 130);
          __jevRipple(ov, tx, ty);
        }
      }
      __jevStartScan(__jevCursorEl);
      await new Promise(res => setTimeout(res, 120));
    } catch { /* cosmetic */ }
  }

  // ── v0.3.0: Indented Accessibility Tree + Ref Cache + Iframes ──
  window.__jevLastAx = null;

  function __jevEnsureCache() {
    const cache = window.__jevFast ||= { ids: new WeakMap(), nodes: new Map(), next: 1 };
    for (const [id, el] of cache.nodes) {
      if (!el || !el.isConnected) cache.nodes.delete(id);
    }
    return cache;
  }

  function __jevAssignRef(el, cache) {
    if (!cache.ids.has(el)) cache.ids.set(el, cache.next++);
    const id = cache.ids.get(el);
    cache.nodes.set(id, el);
    return id;
  }

  function __jevClean(s, n = 120) {
    return String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  }

  function __jevIsVisibleEl(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest?.('#__jev-overlay, #__jev-hint-host, #__jev-annotate-layer, [aria-hidden="true"], [inert], [data-jev-internal]')) return false;
    try {
      if (typeof el.checkVisibility === 'function') {
        return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      }
    } catch {}
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  }

  const __JEV_LANDMARK_TAGS = new Set(['HEADER','NAV','MAIN','ASIDE','FOOTER','SECTION','ARTICLE','FORM','DIALOG','TABLE','UL','OL','FIELDSET']);
  const __JEV_HEADING_TAGS = new Set(['H1','H2','H3','H4','H5','H6']);
  const __JEV_INTERACTIVE_TAGS = new Set(['A','BUTTON','INPUT','TEXTAREA','SELECT','SUMMARY','OPTION']);
  const __JEV_INTERACTIVE_ROLES = new Set([
    'button','link','textbox','searchbox','combobox','checkbox','radio','switch',
    'tab','menuitem','menuitemcheckbox','menuitemradio','option','slider','spinbutton','listbox'
  ]);
  const __JEV_STRUCTURAL_ROLES = new Set([
    'banner','navigation','main','complementary','contentinfo','region','article',
    'form','dialog','alertdialog','search','tablist','tabpanel','menu','menubar',
    'list','listitem','table','rowgroup','row','grid','tree','toolbar','alert','status','heading'
  ]);

  function __jevInferRole(el) {
    const explicit = (el.getAttribute?.('role') || '').trim().toLowerCase().split(/\s+/)[0];
    if (explicit) return explicit;
    const tag = el.tagName;
    if (tag === 'A' && el.hasAttribute('href')) return 'link';
    if (tag === 'BUTTON') return 'button';
    if (tag === 'SUMMARY') return 'button';
    if (tag === 'TEXTAREA') return 'textbox';
    if (tag === 'SELECT') return 'combobox';
    if (tag === 'INPUT') {
      const t = (el.type || 'text').toLowerCase();
      if (t === 'hidden') return null;
      if (t === 'checkbox') return 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'range') return 'slider';
      if (t === 'number') return 'spinbutton';
      if (t === 'search') return 'searchbox';
      if (t === 'submit' || t === 'button' || t === 'reset' || t === 'image') return 'button';
      if (t === 'file') return 'file';
      return 'textbox';
    }
    if (el.isContentEditable && el.getAttribute?.('contenteditable') !== 'false') return 'textbox';
    if (__JEV_HEADING_TAGS.has(tag)) return 'heading';
    if (tag === 'HEADER') return 'banner';
    if (tag === 'NAV') return 'navigation';
    if (tag === 'MAIN') return 'main';
    if (tag === 'ASIDE') return 'complementary';
    if (tag === 'FOOTER') return 'contentinfo';
    if (tag === 'FORM') return 'form';
    if (tag === 'DIALOG') return 'dialog';
    if (tag === 'SECTION') return (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) ? 'region' : null;
    if (tag === 'ARTICLE') return 'article';
    if (tag === 'UL' || tag === 'OL') return 'list';
    if (tag === 'LI') return 'listitem';
    if (tag === 'TABLE') return 'table';
    if (tag === 'TR') return 'row';
    if (tag === 'TH') return 'columnheader';
    if (tag === 'TD') return 'cell';
    if (tag === 'IMG' && (el.getAttribute('alt') || '').trim()) return 'img';
    return null;
  }

  function __jevIsInteractive(el, role) {
    if (__JEV_INTERACTIVE_TAGS.has(el.tagName)) {
      if (el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'hidden') return false;
      if (el.tagName === 'A' && !el.hasAttribute('href') && !el.onclick && !el.getAttribute('role')) return false;
      return true;
    }
    if (role && __JEV_INTERACTIVE_ROLES.has(role)) return true;
    if (el.isContentEditable && el.getAttribute?.('contenteditable') !== 'false') return true;
    const ti = el.getAttribute?.('tabindex');
    if (ti !== null && ti !== undefined && ti !== '' && parseInt(ti, 10) >= 0) return true;
    if (el.hasAttribute?.('onclick')) return true;
    return false;
  }

  function __jevAccName(el, doc = document) {
    const aria = el.getAttribute?.('aria-label');
    if (aria) return __jevClean(aria, 100);
    const labelledBy = el.getAttribute?.('aria-labelledby');
    if (labelledBy) {
      const txt = labelledBy.split(/\s+/).map(id => doc.getElementById?.(id)?.textContent || '').join(' ');
      if (__jevClean(txt)) return __jevClean(txt, 100);
    }
    if (el.id && doc.querySelector) {
      try {
        const lbl = doc.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lbl) {
          const lt = __jevClean(lbl.textContent, 100);
          if (lt) return lt;
        }
      } catch {}
    }
    const parentLabel = el.closest?.('label');
    if (parentLabel && parentLabel !== el) {
      const lt = __jevClean(parentLabel.textContent, 100);
      if (lt) return lt;
    }
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      const t = (el.type || '').toLowerCase();
      if (['button','submit','reset'].includes(t) && el.value) return __jevClean(el.value, 80);
      if (el.placeholder) return __jevClean(el.placeholder, 80);
      if (el.title) return __jevClean(el.title, 80);
      if (el.name) return __jevClean(el.name, 60);
      return '';
    }
    if (el.tagName === 'IMG') return __jevClean(el.alt || el.title || '', 80);
    const title = el.getAttribute?.('title');
    const inner = __jevClean(el.innerText || el.textContent || '', 120);
    return inner || __jevClean(title, 80);
  }

  function __jevNodeAttrs(el, role) {
    const parts = [];
    if (el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'password') {
      if (el.value) parts.push('value="***"');
    } else if (['INPUT','TEXTAREA','SELECT'].includes(el.tagName) && !['checkbox','radio','button','submit','reset','file'].includes((el.type || '').toLowerCase())) {
      const v = __jevClean(el.value, 60);
      if (v) parts.push(`value="${v.replace(/"/g, "'")}"`);
      if (el.placeholder && !v) parts.push(`placeholder="${__jevClean(el.placeholder, 40).replace(/"/g, "'")}"`);
    }
    if (el.checked === true || el.getAttribute?.('aria-checked') === 'true') parts.push('checked');
    if (el.selected === true || el.getAttribute?.('aria-selected') === 'true') parts.push('selected');
    if (el.disabled || el.getAttribute?.('aria-disabled') === 'true') parts.push('disabled');
    if (el.required || el.getAttribute?.('aria-required') === 'true') parts.push('required');
    if (el.readOnly || el.getAttribute?.('aria-readonly') === 'true') parts.push('readonly');
    const exp = el.getAttribute?.('aria-expanded');
    if (exp === 'true') parts.push('expanded');
    if (exp === 'false') parts.push('collapsed');
    if (role === 'heading') {
      const m = el.tagName.match(/^H([1-6])$/);
      const lvl = m ? m[1] : el.getAttribute?.('aria-level');
      if (lvl) parts.push(`level=${lvl}`);
    }
    if (el.tagName === 'A' && el.hasAttribute('href')) {
      const raw = el.getAttribute('href') || '';
      if (raw && raw !== '#' && !/^javascript:/i.test(raw)) {
        const hrefShort = raw.length > 90 ? raw.slice(0, 87) + '...' : raw;
        parts.push(`href="${hrefShort}"`);
      }
    }
    return parts.length ? ' ' + parts.join(' ') : '';
  }

  function __jevBuildAxTree(options = {}) {
    if (options.visual !== false) __jevShowCursorAt((innerWidth || 800) / 2, (innerHeight || 600) / 2);
    const cache = __jevEnsureCache();
    const maxNodes = options.maxNodes || 1200;
    const maxLines = options.maxLines || 600;
    const lines = [];
    const refs = [];
    let iframeCount = 0;
    let visited = 0;

    function walk(node, depth, doc, framePrefix) {
      if (!node || lines.length >= maxLines || visited >= maxNodes) return;
      if (node.nodeType === 3) {
        const txt = __jevClean(node.textContent, 140);
        if (txt && txt.length >= 2) {
          const pad = '  '.repeat(Math.min(depth, 10));
          // Avoid emitting raw text right inside an already-named interactive node at depth+1
          lines.push(`${pad}text "${txt.replace(/"/g, "'")}"`);
        }
        return;
      }
      if (node.nodeType !== 1) return;
      if (['SCRIPT','STYLE','NOSCRIPT','META','LINK','SVG','PATH','DEFS','TITLE','TEMPLATE'].includes(node.tagName)) return;
      if (node.id === '__jev-overlay' || node.id === '__jev-hint-host' || node.id === '__jev-annotate-layer') return;
      if (!__jevIsVisibleEl(node)) return;
      visited++;

      // Inline same-origin iframe stitching
      if (node.tagName === 'IFRAME') {
        const pad = '  '.repeat(Math.min(depth, 10));
        const title = __jevClean(node.title || node.name || node.src || 'iframe', 80);
        try {
          const fdoc = node.contentDocument;
          if (fdoc && fdoc.body) {
            iframeCount++;
            lines.push(`${pad}- iframe "${title}" [same-origin]`);
            walk(fdoc.body, depth + 1, fdoc, `f${iframeCount}`);
            return;
          }
        } catch {}
        const refId = __jevAssignRef(node, cache);
        lines.push(`${pad}- iframe "${title}" [cross-origin] [ref=e${refId}]`);
        refs.push({ ref: `e${refId}`, id: refId, role: 'iframe', name: title });
        return;
      }

      const role = __jevInferRole(node);
      const interactive = __jevIsInteractive(node, role);
      const isStructural = role && __JEV_STRUCTURAL_ROLES.has(role);
      const pad = '  '.repeat(Math.min(depth, 10));

      if (interactive) {
        const refId = __jevAssignRef(node, cache);
        const name = __jevAccName(node, doc);
        const r = node.getBoundingClientRect();
        const roleLabel = role || node.tagName.toLowerCase();
        const attrs = __jevNodeAttrs(node, roleLabel);
        const namePart = name ? ` "${name.replace(/"/g, "'")}"` : '';
        lines.push(`${pad}- ${roleLabel}${namePart}${attrs} [ref=e${refId}]`);
        refs.push({
          ref: `e${refId}`,
          id: refId,
          role: roleLabel,
          name,
          tag: node.tagName.toLowerCase(),
          href: node.tagName === 'A' ? (node.href || null) : null,
          value: ['INPUT','TEXTAREA','SELECT'].includes(node.tagName) ? String(node.value ?? '').slice(0, 80) : undefined,
          rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
          ...(framePrefix ? { frame: framePrefix } : {})
        });
        // Still descend into container-like interactive widgets (e.g. menu, list)
        if (['menu','menubar','listbox','tablist','toolbar'].includes(roleLabel)) {
          for (const ch of node.children || []) walk(ch, depth + 1, doc, framePrefix);
        }
        return;
      }

      if (isStructural) {
        const name = (role === 'heading' || role === 'img' || role === 'alert' || role === 'status')
          ? __jevAccName(node, doc)
          : __jevClean(node.getAttribute?.('aria-label') || '', 80);
        const attrs = __jevNodeAttrs(node, role);
        const namePart = name ? ` "${name.replace(/"/g, "'")}"` : '';
        lines.push(`${pad}- ${role}${namePart}${attrs}`);
        if (role === 'heading' || role === 'img') return; // already captured text
        for (const ch of node.childNodes || []) {
          if (ch.nodeType === 3 && role === 'listitem' && node.children.length > 0) continue;
          walk(ch, depth + 1, doc, framePrefix);
        }
        return;
      }

      // Transparent wrapper — pass children through at the same depth
      for (const ch of node.childNodes || []) {
        walk(ch, depth, doc, framePrefix);
      }
    }

    if (document.body) {
      walk(document.body, 0, document, null);
    }

    const header = `Page: ${location.href}\nTitle: ${document.title}\nViewport: ${innerWidth}x${innerHeight} | Scroll: ${Math.round(window.scrollY)}/${document.documentElement.scrollHeight}`;
    const tree = header + '\n' + lines.join('\n');
    const snap = {
      url: location.href,
      title: document.title,
      tree,
      lines,
      refs,
      refsCount: refs.length,
      iframeCount,
      scroll: { y: Math.round(window.scrollY), max: document.documentElement.scrollHeight, h: innerHeight },
      ts: Date.now()
    };
    return snap;
  }

  function __jevDiffAx(prev, curr, detail = 'full') {
    if (detail === 'none') return null;
    if (!prev) {
      if (detail === 'summary') return { initial: true, lines: (curr.lines || []).length, refs: curr.refsCount };
      return curr.tree;
    }
    const urlChanged = prev.url !== curr.url;
    const titleChanged = prev.title !== curr.title;
    const oldSet = new Map();
    const newSet = new Map();
    for (const l of (prev.lines || [])) oldSet.set(l, (oldSet.get(l) || 0) + 1);
    for (const l of (curr.lines || [])) newSet.set(l, (newSet.get(l) || 0) + 1);
    const added = [];
    const removed = [];
    for (const [l, c] of newSet) {
      const oc = oldSet.get(l) || 0;
      for (let i = 0; i < c - oc; i++) added.push(l);
    }
    for (const [l, c] of oldSet) {
      const nc = newSet.get(l) || 0;
      for (let i = 0; i < c - nc; i++) removed.push(l);
    }
    if (detail === 'summary') {
      return {
        urlChanged,
        titleChanged,
        added: added.length,
        removed: removed.length,
        url: curr.url,
        refsCount: curr.refsCount
      };
    }
    const parts = [];
    if (urlChanged) parts.push(`URL: ${prev.url} -> ${curr.url}`);
    if (titleChanged) parts.push(`Title: ${prev.title} -> ${curr.title}`);
    if (!urlChanged && !titleChanged && added.length === 0 && removed.length === 0) {
      return '(no changes)';
    }
    for (const r of removed) parts.push(`- ${r}`);
    for (const a of added) parts.push(`+ ${a}`);
    let out = parts.join('\n');
    if (typeof detail === 'number' && detail > 0 && out.length > detail) {
      out = out.slice(0, detail) + `\n... (truncated, ${out.length} total chars)`;
    }
    return out;
  }

  function __jevReadPage(options = {}) {
    const format = options.format || 'markdown';
    const root = options.selector ? document.querySelector(options.selector) : document.body;
    if (!root) return { ok: false, error: options.selector ? `Selector not found: ${options.selector}` : 'No body' };
    const viewportOnly = !!options.viewportOnly;
    const includeLinks = options.includeLinks !== false;
    const includeImages = !!options.includeImages;
    const inViewport = (el) => {
      if (!viewportOnly) return true;
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    };

    if (format === 'links') {
      const links = [];
      const seen = new Set();
      for (const a of root.querySelectorAll('a[href]')) {
        if (!__jevIsVisibleEl(a) || !inViewport(a)) continue;
        const href = a.href;
        if (!href || seen.has(href)) continue;
        seen.add(href);
        links.push({ text: __jevClean(a.innerText || a.getAttribute('aria-label') || '', 120), href });
      }
      return { ok: true, format, url: location.href, title: document.title, count: links.length, links };
    }

    if (format === 'text') {
      const text = viewportOnly
        ? Array.from(root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,td,th,a,button,span'))
            .filter(el => __jevIsVisibleEl(el) && inViewport(el) && el.children.length === 0)
            .map(el => __jevClean(el.textContent, 500)).filter(Boolean).join('\n')
        : (root.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
      return { ok: true, format, url: location.href, title: document.title, content: text };
    }

    // markdown
    const chunks = [];
    const walkMd = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        const t = node.textContent.replace(/\s+/g, ' ');
        if (t.trim()) chunks.push(t);
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.tagName;
      if (['SCRIPT','STYLE','NOSCRIPT','SVG','TEMPLATE','IFRAME'].includes(tag)) return;
      if (!__jevIsVisibleEl(node)) return;
      if (viewportOnly && ['P','H1','H2','H3','H4','H5','H6','LI','SECTION','ARTICLE','DIV'].includes(tag) && !inViewport(node)) {
        const r = node.getBoundingClientRect();
        if (r.bottom <= 0 || r.top >= innerHeight) return;
      }
      if (/^H[1-6]$/.test(tag)) {
        const lvl = parseInt(tag[1], 10);
        chunks.push('\n' + '#'.repeat(lvl) + ' ' + __jevClean(node.innerText, 300) + '\n');
        return;
      }
      if (tag === 'A' && node.hasAttribute('href') && includeLinks) {
        const txt = __jevClean(node.innerText || node.getAttribute('aria-label') || '', 200);
        const href = node.href;
        if (txt && href && !/^javascript:/i.test(href)) { chunks.push(`[${txt}](${href})`); return; }
      }
      if (tag === 'IMG' && includeImages) {
        const alt = __jevClean(node.alt || '', 120);
        const src = node.currentSrc || node.src || '';
        if (src) chunks.push(`![${alt}](${src})`);
        return;
      }
      if (tag === 'LI') { chunks.push('\n- '); for (const c of node.childNodes) walkMd(c); return; }
      if (tag === 'BR') { chunks.push('\n'); return; }
      if (['P','DIV','SECTION','ARTICLE','BLOCKQUOTE','PRE','TR'].includes(tag)) {
        chunks.push('\n');
        for (const c of node.childNodes) walkMd(c);
        chunks.push('\n');
        return;
      }
      for (const c of node.childNodes) walkMd(c);
    };
    walkMd(root);
    const md = chunks.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return { ok: true, format: 'markdown', url: location.href, title: document.title, content: md };
  }

  function __jevGrepPage(options = {}) {
    const pattern = String(options.pattern || '');
    const over = options.over === 'content' ? 'content' : 'ax';
    const limit = Math.min(Math.max(Number(options.limit) || 50, 1), 500);
    let re;
    try { re = new RegExp(pattern, 'i'); }
    catch (e) { return { ok: false, error: 'Invalid regex: ' + e.message }; }

    let sourceLines;
    if (over === 'ax') {
      const snap = __jevBuildAxTree({ visual: false });
      window.__jevLastAx = snap;
      sourceLines = snap.lines || [];
    } else {
      sourceLines = (document.body?.innerText || '').split('\n').map(l => l.trim()).filter(Boolean);
    }
    const matches = [];
    for (let i = 0; i < sourceLines.length; i++) {
      if (re.test(sourceLines[i])) {
        matches.push(sourceLines[i]);
        if (matches.length >= limit) break;
      }
    }
    return { ok: true, over, pattern, count: matches.length, matches, url: location.href };
  }

  function __jevSetAnnotateOverlay(enabled) {
    const existing = document.getElementById('__jev-annotate-layer');
    if (existing) existing.remove();
    if (!enabled) return 0;
    const snap = __jevBuildAxTree({ visual: false });
    window.__jevLastAx = snap;
    const layer = document.createElement('div');
    layer.id = '__jev-annotate-layer';
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483645;font-family:monospace;';
    let count = 0;
    for (const ref of snap.refs) {
      const r = ref.rect;
      if (!r || r.w <= 0 || r.h <= 0) continue;
      if (r.y + r.h < 0 || r.y > innerHeight || r.x + r.w < 0 || r.x > innerWidth) continue;
      const badge = document.createElement('div');
      badge.textContent = ref.ref;
      badge.style.cssText = `position:fixed;left:${Math.max(0, Math.min(r.x, innerWidth - 40))}px;top:${Math.max(0, Math.min(r.y, innerHeight - 18))}px;` +
        'background:#00ff41;color:#0a0a0a;font-size:10px;font-weight:700;padding:1px 4px;border-radius:3px;' +
        'border:1px solid #0a0a0a;line-height:1.2;box-shadow:0 1px 3px rgba(0,0,0,.6);';
      layer.appendChild(badge);
      const box = document.createElement('div');
      box.style.cssText = `position:fixed;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;` +
        'border:1px solid rgba(0,255,65,.55);border-radius:2px;';
      layer.appendChild(box);
      count++;
      if (count >= 120) break;
    }
    document.documentElement.appendChild(layer);
    return count;
  }

  function __jevParseRef(refOrNode) {
    if (typeof refOrNode === 'number') return refOrNode;
    if (typeof refOrNode === 'string') {
      const m = refOrNode.trim().match(/^e?(\d+)$/i);
      if (m) return parseInt(m[1], 10);
    }
    return null;
  }

  function __jevDispatchKeyCombo(target, combo) {
    const parts = String(combo || '').split('+').map(s => s.trim()).filter(Boolean);
    if (!parts.length) return;
    const key = parts.pop();
    const mods = {
      ctrlKey: parts.some(p => /^(ctrl|control)$/i.test(p)),
      shiftKey: parts.some(p => /^shift$/i.test(p)),
      altKey: parts.some(p => /^(alt|option)$/i.test(p)),
      metaKey: parts.some(p => /^(meta|cmd|command)$/i.test(p))
    };
    const keyCodeMap = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, ' ': 32, Space: 32 };
    const code = key === ' ' ? 'Space' : (key.length === 1 ? 'Key' + key.toUpperCase() : key);
    const kc = keyCodeMap[key] || (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
    const evInit = { key: key === 'Space' ? ' ' : key, code, keyCode: kc, which: kc, bubbles: true, cancelable: true, ...mods };
    target.dispatchEvent(new KeyboardEvent('keydown', evInit));
    if (key.length === 1 || key === 'Enter' || key === ' ') target.dispatchEvent(new KeyboardEvent('keypress', evInit));
    target.dispatchEvent(new KeyboardEvent('keyup', evInit));
    if (key === 'Enter' && target.form && !mods.ctrlKey && !mods.shiftKey && !mods.metaKey) {
      try { if (typeof target.form.requestSubmit === 'function') target.form.requestSubmit(); } catch {}
    }
  }

  // ── Canvas bounds (P0.1) ──
  // Visible canvas rect + panels overlapping it + the largest unobscured
  // working rect inside the canvas (all CSS px, viewport-relative).
  // Recomputed lazily after window resize/scroll/DOM mutation; panels are
  // detected from fixed/absolute/sticky/semantic overlay elements that paint
  // over the canvas.

  function __jevIntersectRects(a, b) {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    const right = Math.min(a.x + a.width, b.x + b.width);
    const bottom = Math.min(a.y + a.height, b.y + b.height);
    if (right <= x || bottom <= y) return null;
    return { x, y, width: right - x, height: bottom - y };
  }

  function __jevVisibleRect(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    let r;
    try { r = el.getBoundingClientRect(); } catch { return null; }
    if (!r || !(r.width > 0) || !(r.height > 0)) return null;
    let cs;
    try { cs = getComputedStyle(el); } catch { return null; }
    if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' ||
        parseFloat(cs.opacity == null ? '1' : cs.opacity) === 0) return null;
    if (el.inert) return null;
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return null;
    const x = Math.max(r.left, 0), y = Math.max(r.top, 0);
    const right = Math.min(r.right, innerWidth || 0), bottom = Math.min(r.bottom, innerHeight || 0);
    if (right <= x || bottom <= y) return null;
    return { x, y, width: right - x, height: bottom - y };
  }

  function __jevPanelPaint(el, cs) {
    const bg = cs.backgroundColor || '';
    if (bg.startsWith('rgb')) {
      const m = bg.match(/rgba?\(([^)]+)\)/);
      if (m) {
        const parts = m[1].split(',').map(s => parseFloat(s));
        const alpha = parts.length >= 4 ? parts[3] : 1;
        if (alpha > 0) return true;
      }
    } else if (bg && bg !== 'transparent') return true;
    if (cs.backgroundImage && cs.backgroundImage !== 'none') return true;
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const width = parseFloat(cs['border' + side + 'Width'] || '0');
      const style = cs['border' + side + 'Style'] || 'none';
      if (width > 0 && style !== 'none') return true;
    }
    if (cs.boxShadow && cs.boxShadow !== 'none') return true;
    if (el.shadowRoot) return true;
    if ((el.textContent || '').trim()) return true;
    return false;
  }

  const __jevPANEL_ROLES = new Set(['dialog', 'alertdialog', 'complementary', 'menu', 'menubar', 'toolbar', 'navigation', 'tablist']);

  function __jevCollectPanels(canvasRect, canvasEl) {
    const out = [];
    const all = document.querySelectorAll ? document.querySelectorAll('body *') : [];
    let scanned = 0;
    for (const el of all) {
      if (scanned++ >= 4000) break;
      if (!el || el === canvasEl) continue;
      if (el.id === '__jev-overlay') continue;
      if (canvasEl && el.contains && el.contains(canvasEl)) continue;
      if (canvasEl && canvasEl.contains && canvasEl.contains(el)) continue;
      const tag = (el.tagName || '').toUpperCase();
      if (['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'HEAD', 'TITLE'].includes(tag)) continue;
      const rect = __jevVisibleRect(el);
      if (!rect) continue;
      const inter = __jevIntersectRects(rect, canvasRect);
      if (!inter || inter.width * inter.height < 256) continue;
      let cs;
      try { cs = getComputedStyle(el); } catch { continue; }
      if (!cs || cs.pointerEvents === 'none') continue;
      const role = (el.getAttribute && el.getAttribute('role')) || '';
      const cls = (el.getAttribute && el.getAttribute('class')) || '';
      const semantic = __jevPANEL_ROLES.has(role) || tag === 'ASIDE' || tag === 'NAV' ||
        /sidebar|(?:^|[-_\s])panel|toolbar|(?:^|[-_\s])menu|drawer|popover|modal|dialog/i.test(cls);
      const pos = cs.position || 'static';
      if (!['fixed', 'absolute', 'sticky'].includes(pos) && !semantic) continue;
      if (!semantic && !__jevPanelPaint(el, cs)) continue;
      out.push({ el, rect, area: inter.width * inter.height });
    }
    out.sort((a, b) => b.area - a.area);
    const kept = [];
    for (const c of out) {
      const contained = kept.some(k =>
        (k.el.contains && k.el.contains(c.el)) ||
        (k.rect.x <= c.rect.x && k.rect.y <= c.rect.y &&
         k.rect.x + k.rect.width >= c.rect.x + c.rect.width &&
         k.rect.y + k.rect.height >= c.rect.y + c.rect.height));
      if (contained) continue;
      kept.push(c);
      if (kept.length >= 24) break;
    }
    return kept.map(k => ({ x: k.rect.x, y: k.rect.y, width: k.rect.width, height: k.rect.height }));
  }

  // Largest axis-aligned rectangle inside canvasRect that avoids every panel.
  // Coordinate-compressed grid; deterministic and exact for axis-aligned rects.
  function __jevLargestFreeRect(canvasRect, panels) {
    if (!panels.length) return { ...canvasRect };
    const clips = [];
    for (const p of panels) {
      const c = __jevIntersectRects(p, canvasRect);
      if (c) clips.push(c);
    }
    if (!clips.length) return { ...canvasRect };
    const xsSet = new Set([canvasRect.x, canvasRect.x + canvasRect.width]);
    const ysSet = new Set([canvasRect.y, canvasRect.y + canvasRect.height]);
    for (const p of clips) {
      xsSet.add(p.x); xsSet.add(p.x + p.width);
      ysSet.add(p.y); ysSet.add(p.y + p.height);
    }
    const xs = [...xsSet].sort((a, b) => a - b);
    const ys = [...ysSet].sort((a, b) => a - b);
    const nx = xs.length - 1, ny = ys.length - 1;
    if (nx <= 0 || ny <= 0) return null;
    const blocked = Array.from({ length: ny }, () => new Array(nx).fill(false));
    for (let iy = 0; iy < ny; iy++) {
      const cy = (ys[iy] + ys[iy + 1]) / 2;
      for (let ix = 0; ix < nx; ix++) {
        const cx = (xs[ix] + xs[ix + 1]) / 2;
        blocked[iy][ix] = clips.some(p => cx > p.x && cx < p.x + p.width && cy > p.y && cy < p.y + p.height);
      }
    }
    let best = null, bestArea = 0;
    for (let y1 = 0; y1 < ny; y1++) {
      const colBlocked = new Array(nx).fill(false);
      for (let y2 = y1; y2 < ny; y2++) {
        const row = blocked[y2];
        for (let ix = 0; ix < nx; ix++) if (row[ix]) colBlocked[ix] = true;
        let runStart = -1;
        for (let ix = 0; ix <= nx; ix++) {
          const free = ix < nx && !colBlocked[ix];
          if (free) {
            if (runStart < 0) runStart = ix;
          } else if (runStart >= 0) {
            const width = xs[ix] - xs[runStart];
            const height = ys[y2 + 1] - ys[y1];
            const area = width * height;
            if (area > bestArea) { bestArea = area; best = { x: xs[runStart], y: ys[y1], width, height }; }
            runStart = -1;
          }
        }
      }
    }
    return best;
  }

  function __jevCloneBounds(b) {
    return {
      viewport: { ...b.viewport },
      canvas: b.canvas ? { ...b.canvas } : null,
      panels: b.panels.map(p => ({ ...p })),
      working: b.working ? { ...b.working } : null,
      fallback: !!b.fallback,
    };
  }

  function __jevCanvasBounds(options = {}) {
    const vw = innerWidth || 0, vh = innerHeight || 0;
    const now = (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? performance.now() : Date.now();
    if (!options.refresh && __jevBoundsCache &&
        __jevBoundsCache.vw === vw && __jevBoundsCache.vh === vh &&
        now - __jevBoundsCache.at < 500 &&
        (!__jevBoundsCache.canvasEl || __jevBoundsCache.canvasEl.isConnected !== false)) {
      return __jevCloneBounds(__jevBoundsCache.value);
    }
    let canvasEl = null, canvasRect = null, bestArea = 0;
    const nodes = document.querySelectorAll ? document.querySelectorAll('canvas, [data-jev-canvas]') : [];
    for (const el of nodes) {
      const rect = __jevVisibleRect(el);
      if (!rect) continue;
      // Excalidraw stacks a pointer-transparent bitmap below its input canvas.
      // Measuring the bitmap would classify the input canvas as a full-screen panel.
      if (getComputedStyle(el).pointerEvents === 'none') continue;
      const area = rect.width * rect.height;
      if (area > bestArea) { bestArea = area; canvasEl = el; canvasRect = rect; }
    }
    const viewport = { x: 0, y: 0, width: vw, height: vh };
    let bounds;
    if (!canvasRect) {
      bounds = {
        viewport: { width: vw, height: vh },
        canvas: null,
        panels: [],
        working: { ...viewport },
        fallback: true,
      };
    } else {
      const panels = __jevCollectPanels(canvasRect, canvasEl);
      const working = __jevLargestFreeRect(canvasRect, panels);
      bounds = {
        viewport: { width: vw, height: vh },
        canvas: { ...canvasRect },
        panels,
        working,
        fallback: false,
      };
    }
    __jevBoundsCache = { vw, vh, at: now, canvasEl, value: bounds };
    return __jevCloneBounds(bounds);
  }

  // Fractions of the unobscured working area → CSS px in viewport coordinates.
  function __jevFractionToPoint(fx, fy, options) {
    if (typeof fx !== 'number' || typeof fy !== 'number' ||
        !Number.isFinite(fx) || !Number.isFinite(fy) || fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
    const bounds = __jevCanvasBounds(options);
    if (!bounds.working || !(bounds.working.width > 0) || !(bounds.working.height > 0)) return null;
    return {
      x: bounds.working.x + fx * bounds.working.width,
      y: bounds.working.y + fy * bounds.working.height,
    };
  }

  function __jevCanvasPoint(fx, fy) { return __jevFractionToPoint(fx, fy); }

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('resize', () => { __jevBoundsCache = null; });
    window.addEventListener('scroll', () => { __jevBoundsCache = null; }, true);
  }

  // ── Gesture executor (P0.1) ──
  // executeAction({kind:'gesture', points:[{x,y}], durationMs})
  // Points are CSS px in viewport coordinates; entries may alternatively be
  // {fx, fy} fractions of the unobscured working area. Always releases on
  // cancellation/error (finally). window.__jevCancelGesture() aborts an active gesture.
  const __jevGestureState = { active: null, pointerId: 2147483646 };
  const __jevGESTURE_DEFAULT_MS = 400;
  const __jevGESTURE_MAX_POINTS = 5000;

  function __jevNow() {
    return (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? performance.now() : Date.now();
  }

  function __jevScheduleFrame(cb) {
    if (typeof requestAnimationFrame === 'function') {
      const id = requestAnimationFrame(cb);
      return () => { try { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); } catch {} };
    }
    const id = setTimeout(() => cb(__jevNow()), 16);
    return () => clearTimeout(id);
  }

  function __jevGestureWaitFrame(active) {
    return new Promise(resolve => {
      let settled = false;
      let cancelScheduled = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (active.wake === finish) active.wake = null;
        active.abortWait = null;
        resolve();
      };
      active.wake = finish;
      active.abortWait = () => {
        if (cancelScheduled) cancelScheduled();
        cancelScheduled = null;
        finish();
      };
      cancelScheduled = __jevScheduleFrame(finish);
    });
  }

  window.__jevCancelGesture = function () {
    const inputCancelled = window.__jevCancelInput?.();
    const active = __jevGestureState.active;
    if (!active) return !!inputCancelled;
    active.cancelled = true;
    try { if (active.abortWait) active.abortWait(); } catch {}
    return true;
  };

  function __jevResolveGesturePoints(points) {
    if (!Array.isArray(points) || points.length < 2) {
      return { error: 'Gesture requires points array with at least 2 points' };
    }
    if (points.length > __jevGESTURE_MAX_POINTS) {
      return { error: 'Gesture has too many points (max ' + __jevGESTURE_MAX_POINTS + ')' };
    }
    const vw = innerWidth || 0, vh = innerHeight || 0;
    const out = [];
    let fractionWorking = null, fractionBoundsLoaded = false;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!p || typeof p !== 'object') return { error: 'Gesture point #' + i + ' is invalid' };
      let x, y;
      const usesFraction = p.fx !== undefined || p.fy !== undefined;
      if (usesFraction) {
        if (typeof p.fx !== 'number' || typeof p.fy !== 'number' ||
            !Number.isFinite(p.fx) || !Number.isFinite(p.fy) ||
            p.fx < 0 || p.fx > 1 || p.fy < 0 || p.fy > 1) {
          return { error: 'Gesture point #' + i + ' fraction must be within 0..1' };
        }
        if (!fractionBoundsLoaded) {
          const b = __jevCanvasBounds();
          fractionWorking = (b.working && b.working.width > 0 && b.working.height > 0) ? b.working : null;
          fractionBoundsLoaded = true;
        }
        if (!fractionWorking) return { error: 'No unobscured canvas area for fractional gesture point #' + i };
        x = fractionWorking.x + p.fx * Math.max(0, fractionWorking.width - 1);
        y = fractionWorking.y + p.fy * Math.max(0, fractionWorking.height - 1);
      } else {
        if (typeof p.x !== 'number' || typeof p.y !== 'number' ||
            !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
          return { error: 'Gesture point #' + i + ' needs finite x,y in CSS px' };
        }
        x = p.x; y = p.y;
      }
      if (x < 0 || x >= vw || y < 0 || y >= vh) {
        return { error: 'Gesture point #' + i + ' outside viewport (' + x + ',' + y + ')' };
      }
      out.push({ x, y });
    }
    return { points: out };
  }

  function __jevPointTarget(x, y) {
    try {
      if (typeof document.elementFromPoint === 'function') {
        const el = document.elementFromPoint(x, y);
        if (el) return el;
      }
    } catch {}
    return document.body || document.documentElement || null;
  }

  // ── Dense stroke resampling ──────────────────────────────────────────────
  // rAF-driven progress jumps on frame drops, which used to feed Excalidraw
  // only 2-3 sparse points and produced 3x3 px stubs instead of petals/arcs.
  // The polyline is resampled to ≤stepPx arcs up front and runGesture
  // dispatches EVERY sampled point in order — a lagging frame may burst
  // points, but never skips them.
  const __jevGESTURE_SAMPLE_STEP_PX = 8;
  const __jevGESTURE_SAMPLE_MAX_POINTS = 240;

  function samplePolyline(pts, stepPx = __jevGESTURE_SAMPLE_STEP_PX, maxPoints = __jevGESTURE_SAMPLE_MAX_POINTS) {
    if (!Array.isArray(pts) || pts.length === 0) return [];
    const out = [{ x: pts[0].x, y: pts[0].y }];
    if (pts.length === 1) return out;
    let last = out[0];
    let since = 0; // arc distance emitted since the last sample
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1], cur = pts[i];
      const segLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      if (segLen > 0) {
        let walked = 0;
        while (segLen - walked >= stepPx - since) {
          walked += stepPx - since;
          since = 0;
          const q = {
            x: prev.x + (cur.x - prev.x) * (walked / segLen),
            y: prev.y + (cur.y - prev.y) * (walked / segLen),
          };
          out.push(q);
          last = q; // `last` tracks the newest emitted point (interp or vertex)
        }
        since += segLen - walked;
      }
      // Original vertices are never dropped — corners define the shape.
      if (Math.abs(cur.x - last.x) > 1e-9 || Math.abs(cur.y - last.y) > 1e-9) {
        out.push({ x: cur.x, y: cur.y });
        last = cur;
        since = 0;
      }
    }
    if (out.length > maxPoints) {
      const stride = Math.ceil(out.length / maxPoints);
      const thinned = [];
      for (let i = 0; i < out.length; i += stride) thinned.push(out[i]);
      const tail = out[out.length - 1];
      if (thinned[thinned.length - 1] !== tail) thinned.push(tail);
      return thinned;
    }
    return out;
  }
  window.__jevSamplePolyline = samplePolyline; // exposed for tests

  const __jevHAS_POINTER_EVENT = typeof PointerEvent === 'function';

  // Synthetic pointers cannot use native capture. Scope emulation to this target.
  function __jevInstallCaptureShim(target, pointerId) {
    let captured = false;
    const cleanup = [];
    for (const name of ['setPointerCapture', 'releasePointerCapture', 'hasPointerCapture']) {
      const original = target[name];
      if (typeof original !== 'function' || Object.hasOwn(target, name)) continue;
      const wrapper = function (id) {
        if (id !== pointerId) return original.apply(this, arguments);
        if (name === 'hasPointerCapture') return captured;
        captured = name === 'setPointerCapture';
      };
      if (Reflect.defineProperty(target, name, { value: wrapper, configurable: true, writable: true })) {
        cleanup.push(() => { if (target[name] === wrapper) delete target[name]; });
      }
    }
    return () => cleanup.forEach(fn => fn());
  }

  const __jevMOUSE_EVENT_TYPES = { down: 'mousedown', move: 'mousemove', up: 'mouseup' };
  const __jevPOINTER_EVENT_TYPES = { down: 'pointerdown', move: 'pointermove', up: 'pointerup' };

  function __jevEmitGestureEvent(target, phase, x, y, buttons) {
    if (!target || typeof target.dispatchEvent !== 'function') return;
    const view = typeof window !== 'undefined' ? window : undefined;
    if (__jevHAS_POINTER_EVENT) {
      const pe = new PointerEvent(__jevPOINTER_EVENT_TYPES[phase], {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: x,
        clientY: y,
        screenX: x,
        screenY: y,
        view,
        button: phase === 'move' ? -1 : 0,
        buttons,
        pointerId: __jevGestureState.pointerId,
        pointerType: 'mouse',
        isPrimary: true,
        width: 1,
        height: 1,
        pressure: phase === 'up' ? 0 : 0.5,
      });
      target.dispatchEvent(pe);
    }
    if (typeof MouseEvent === 'function') {
      const me = new MouseEvent(__jevMOUSE_EVENT_TYPES[phase], {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: x,
        clientY: y,
        screenX: x,
        screenY: y,
        view,
        button: 0,
        buttons,
      });
      target.dispatchEvent(me);
    }
  }

  function __jevGestureCursorStart(p) {
    try {
      __jevCancelScan();
      const ov = __jevOverlay();
      const el = __jevEnsureCursor(ov);
      if (el._drift) { cancelAnimationFrame(el._drift); el._drift = null; el.style.marginLeft = el.style.marginTop = '0px'; }
      if (el._anim) { cancelAnimationFrame(el._anim); el._anim = null; }
      el.style.transition = 'none';
      el.style.transform = 'none';
      el.style.left = p.x - __jevCursorSize / 2 + 'px';
      el.style.top = p.y - __jevCursorSize / 2 + 'px';
      el._pos = { x: p.x, y: p.y };
    } catch {}
  }

  function __jevGestureCursorMove(p) {
    try {
      const el = __jevCursorEl;
      if (!el || !el.isConnected) return;
      el.style.left = p.x - __jevCursorSize / 2 + 'px';
      el.style.top = p.y - __jevCursorSize / 2 + 'px';
      el._pos = { x: p.x, y: p.y };
    } catch {}
  }

  function __jevGestureCursorEnd(p) {
    try {
      const el = __jevCursorEl;
      if (!el || !el.isConnected) return;
      el.style.left = p.x - __jevCursorSize / 2 + 'px';
      el.style.top = p.y - __jevCursorSize / 2 + 'px';
      el._pos = { x: p.x, y: p.y };
      el.style.transition = 'transform .12s ease-out';
      // No idle scan after drawing — the cursor parks where the stroke ended
      // and must not start wandering on its own.
    } catch {}
  }

  async function runGesture(action) {
    if (__jevGestureState.active) return { success: false, error: 'Gesture already in progress' };
    const resolved = __jevResolveGesturePoints(action.points);
    if (resolved.error) return { success: false, error: resolved.error };
    const pts = resolved.points;
    let duration = action.durationMs === undefined || action.durationMs === null
      ? __jevGESTURE_DEFAULT_MS : action.durationMs;
    if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0) {
      return { success: false, error: 'durationMs must be a non-negative finite number' };
    }

    const active = {
      cancelled: false,
      pressed: false,
      released: false,
      last: { x: pts[0].x, y: pts[0].y },
      wake: null,
      abortWait: null,
      target: null,
    };
    __jevGestureState.active = active;
    let success = false;
    let error = null;
    let restoreShim = null;

    try {
      active.target = __jevPointTarget(pts[0].x, pts[0].y);
      restoreShim = __jevInstallCaptureShim(active.target, __jevGestureState.pointerId);
      __jevGestureCursorStart(pts[0]);

      if (active.cancelled) {
        error = 'Gesture cancelled';
      } else {
        active.pressed = true;
        __jevEmitGestureEvent(active.target, 'down', pts[0].x, pts[0].y, 1);

        // Dense pre-sampled point list: every point is dispatched, in order,
        // no matter how badly frames lag.
        const sampled = samplePolyline(pts);
        const startTime = __jevNow();
        const emitPoint = pos => {
          __jevEmitGestureEvent(active.target, 'move', pos.x, pos.y, 1);
          active.last = { x: pos.x, y: pos.y };
          __jevGestureCursorMove(active.last);
        };

        if (duration === 0) {
          for (let i = 0; i < sampled.length; i++) {
            if (active.cancelled) break;
            emitPoint(sampled[i]);
          }
        } else {
          // Uniform rhythm over `duration`, but NEVER skipping points: when a
          // frame lags and progress jumps, every point it jumped over is
          // burst-dispatched in order on that frame.
          let emitted = 0;
          const emitUpTo = end => {
            for (; emitted <= end && emitted < sampled.length; emitted++) emitPoint(sampled[emitted]);
          };
          while (!active.cancelled) {
            const elapsed = __jevNow() - startTime;
            const progress = Math.min(1, Math.max(0, elapsed / duration));
            emitUpTo(progress >= 1 ? sampled.length - 1 : Math.floor(progress * (sampled.length - 1)));
            if (progress >= 1) break;
            await __jevGestureWaitFrame(active);
          }
          if (!active.cancelled) emitUpTo(sampled.length - 1); // final point guaranteed
        }

        if (active.cancelled) {
          error = 'Gesture cancelled';
        } else {
          __jevEmitGestureEvent(active.target, 'up', active.last.x, active.last.y, 0);
          active.released = true;
          active.pressed = false;
          success = true;
        }
      }
    } catch (err) {
      error = (err && err.message) ? err.message : String(err);
    } finally {
      if (active.pressed && !active.released) {
        try { __jevEmitGestureEvent(active.target, 'up', active.last.x, active.last.y, 0); } catch {}
        active.released = true;
        active.pressed = false;
      }
      try { if (active.abortWait) active.abortWait(); } catch {}
      try { if (restoreShim) restoreShim(); } catch {}
      __jevGestureCursorEnd(active.last);
      if (__jevGestureState.active === active) __jevGestureState.active = null;
    }

    if (success) return { success: true };
    return { success: false, error: error || 'Gesture failed' };
  }

  // ── Batch gesture: the whole scene in ONE execute call ──────────────────
  // Every stroke runs through runGesture with a short pause between strokes.
  // The verification layer (background) screenshots once before + once after
  // the whole scene instead of one screenshot pair per stroke, and the batch
  // stops immediately when window.__jevCancelGesture() fires.
  const __jevGESTURE_MAX_BATCH_STROKES = 40;
  const __jevGESTURE_DEFAULT_PAUSE_MS = 40;

  function __jevGestureWaitMs(active, ms) {
    return new Promise(resolve => {
      let settled = false;
      let timer = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer != null) clearTimeout(timer);
        if (active.wake === finish) active.wake = null;
        active.abortWait = null;
        resolve();
      };
      active.wake = finish;
      active.abortWait = () => { if (timer != null) { clearTimeout(timer); timer = null; } finish(); };
      timer = setTimeout(finish, ms);
    });
  }

  function __jevStrokePauseMs(stroke) {
    const p = stroke && stroke.pauseMs;
    return (typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 10000)
      ? p : __jevGESTURE_DEFAULT_PAUSE_MS;
  }

  async function runGestureBatch(action) {
    if (__jevGestureState.active) return { success: false, error: 'Gesture already in progress' };
    const strokes = action && Array.isArray(action.strokes) ? action.strokes : null;
    if (!strokes || strokes.length === 0) {
      return { success: false, error: 'gestures requires a strokes array with at least one stroke' };
    }
    if (strokes.length > __jevGESTURE_MAX_BATCH_STROKES) {
      return { success: false, error: 'gestures has too many strokes (max ' + __jevGESTURE_MAX_BATCH_STROKES + ')' };
    }
    // Between strokes nothing is dispatched, so a cancel arriving in a gap
    // must land on a placeholder active entry to reach __jevCancelGesture.
    const batch = { cancelled: false };
    __jevGestureState.active = batch;
    const results = [];
    let stopped = false;
    try {
      for (let i = 0; i < strokes.length; i++) {
        if (batch.cancelled) { stopped = true; break; }
        __jevGestureState.active = null; // runGesture installs its own entry
        const r = await runGesture(strokes[i]);
        results.push(r);
        if (!r.success) {
          if (r.cancelled || r.error === 'Gesture cancelled') { stopped = true; break; }
          return { success: false, error: r.error || ('Stroke #' + i + ' failed'), strokes: results, completed: results.filter(x => x.success).length };
        }
        if (i < strokes.length - 1) {
          __jevGestureState.active = batch;
          await __jevGestureWaitMs(batch, __jevStrokePauseMs(strokes[i]));
          if (batch.cancelled) { stopped = true; break; }
        }
      }
    } finally {
      if (__jevGestureState.active === batch) __jevGestureState.active = null;
    }
    if (stopped) {
      return { success: false, cancelled: true, error: 'Gesture cancelled', strokes: results, completed: results.filter(x => x.success).length };
    }
    return { success: true, strokes: results, completed: strokes.length };
  }

  // ── Execute action in page world (has access to __jevFast.nodes) ──
  async function executeAction(action) {
    // Area selection (kind:'select' with rect/from+to, nodeless) — distinct
    // from the dropdown select below, which is node+value based.
    if (action.kind === 'select' && (action.rect || (!action.node && action.value == null && (action.from || action.to || action.fromNode || action.toNode)))) {
      const ext = window.__jevActionExt;
      if (!ext || !ext.executeSelectArea) return { success: false, error: 'Input module not loaded' };
      return ext.executeSelectArea(action);
    }
    if (['keys', 'key', 'hint', 'drag', 'slider'].includes(action.kind) ||
        (action.kind === 'gesture' && action.expectValue != null)) {
      const ext = window.__jevActionExt;
      if (!ext) return { success: false, error: 'Input module not loaded' };
      if (action.kind === 'hint') return action.clear ? window.__jevHint.clear() : ext.showHint(action);
      if (action.kind === 'key' || action.kind === 'keys') return ext.executeKeys(action);
      if (action.kind === 'drag') {
        // Nodeless coordinates are the primary contract; fromNode/toNode are
        // sugar resolved here against the snapshot cache (centers).
        const a = { ...action };
        const resolveCenter = id => {
          if (typeof id !== 'number') return { error: 'fromNode/toNode must be snapshot node IDs' };
          const cache = window.__jevFast;
          if (!cache) return { error: 'Snapshot cache not initialized' };
          const n = cache.nodes.get(id);
          if (!n || !n.isConnected) return { error: 'Element not found or disconnected' };
          const r = n.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        };
        if (a.fromNode != null) {
          const c = resolveCenter(a.fromNode);
          if (c.error) return { success: false, error: c.error };
          a.from = c;
        }
        if (a.toNode != null) {
          const c = resolveCenter(a.toNode);
          if (c.error) return { success: false, error: c.error };
          a.to = c;
        }
        return ext.executeDrag(a);
      }
      return ext.executeGesture(action);
    }
    // Gesture is nodeless — works before/without a snapshot cache
    if (action.kind === 'gesture') return runGesture(action);
    // Batch gesture: whole scene (multi-stroke) in one call, also nodeless
    if (action.kind === 'gestures') return runGestureBatch(action);
    // Normalize ref -> node ID ("e12" or 12)
    if (action.node == null && action.ref != null) {
      const parsed = __jevParseRef(action.ref);
      if (parsed != null) action = { ...action, node: parsed };
    }
    if (action.toNode == null && action.targetRef != null) {
      const parsed = __jevParseRef(action.targetRef);
      if (parsed != null) action = { ...action, toNode: parsed };
    }
    // Batch fill: action.kind === 'fill' && Array.isArray(action.fields)
    if (action.kind === 'fill' && Array.isArray(action.fields)) {
      const filled = [];
      for (const f of action.fields) {
        const fr = await executeAction({ kind: 'fill', ref: f.ref, node: f.node, value: f.value, clear: f.clear !== false, submit: !!f.submit });
        if (!fr.success) return { success: false, error: `Field ${f.ref || f.node}: ${fr.error}`, filled };
        filled.push(f.ref || `e${f.node}`);
      }
      return { success: true, result: 'filled_batch', filled };
    }
    // Coordinate fallback actions (*_at) — all animate the flying green cursor!
    if (action.kind === 'click_at' || action.kind === 'hover_at' || action.kind === 'type_at') {
      const x = Number(action.x), y = Number(action.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return { success: false, error: 'x and y coordinates required' };
      const target = document.elementFromPoint(x, y) || document.body;
      await flashPoint(x, y, action.kind);
      if (action.kind === 'hover_at') {
        target.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, clientX: x, clientY: y }));
        target.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y }));
        target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: x, clientY: y }));
        target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
        return { success: true, result: 'hovered_at', x, y };
      }
      const count = Number(action.clickCount) || 1;
      const button = action.button === 'right' ? 2 : action.button === 'middle' ? 1 : 0;
      for (let i = 0; i < count; i++) {
        target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, button }));
        target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: x, clientY: y, button }));
        target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: y, button }));
        target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: x, clientY: y, button }));
        target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y, button, detail: i + 1 }));
      }
      if (action.kind === 'type_at') {
        try { target.focus?.(); } catch {}
        document.execCommand('insertText', false, String(action.text || action.value || ''));
        return { success: true, result: 'typed_at', x, y };
      }
      return { success: true, result: 'clicked_at', x, y };
    }
    if (action.kind === 'drag_at') {
      const sx = Number(action.startX), sy = Number(action.startY), ex = Number(action.endX), ey = Number(action.endY);
      if (![sx, sy, ex, ey].every(Number.isFinite)) return { success: false, error: 'startX/startY/endX/endY required' };
      const ext = window.__jevActionExt;
      if (ext && ext.executeDrag) return ext.executeDrag({ from: { x: sx, y: sy }, to: { x: ex, y: ey }, mode: action.mode || 'mouse' });
      await flashPoint(sx, sy, 'hover');
      const src = document.elementFromPoint(sx, sy) || document.body;
      src.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: sx, clientY: sy }));
      await flashPoint(ex, ey, 'click');
      const dst = document.elementFromPoint(ex, ey) || document.body;
      dst.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: ex, clientY: ey }));
      dst.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: ex, clientY: ey }));
      return { success: true, result: 'dragged_at' };
    }
    // press (key/combo) — nodeless or on ref
    if (action.kind === 'press') {
      const key = action.key || action.combo;
      if (!key) return { success: false, error: 'key required for kind:press' };
      let target = document.activeElement || document.body;
      if (action.node != null) {
        const c = window.__jevFast;
        const n = c?.nodes.get(action.node);
        if (n && n.isConnected) { target = n; n.focus?.(); }
      }
      __jevDispatchKeyCombo(target, key);
      return { success: true, result: 'pressed', key };
    }
    // type (into focused element, or ref if given)
    if (action.kind === 'type' && action.node == null) {
      const el = document.activeElement || document.body;
      const txt = String(action.text ?? action.value ?? '');
      if (el.isContentEditable) {
        document.execCommand('insertText', false, txt);
      } else if ('value' in el) {
        el.value = (el.value || '') + txt;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        document.execCommand('insertText', false, txt);
      }
      return { success: true, result: 'typed' };
    }
    // Scroll is nodeless — must not require an element lookup
    if (action.kind === 'scroll') {
      // Park the green cursor mid-viewport — it starts reading the new content (v0.2.63)
      __jevShowCursorAt((innerWidth || 800) * 0.62, (innerHeight || 600) * 0.42);
      let dx = 0, dy = 0;
      if (action.direction) {
        const notches = Number(action.amount) || 3;
        const step = Math.round(notches * 180);
        if (action.direction === 'down') dy = step;
        else if (action.direction === 'up') dy = -step;
        else if (action.direction === 'right') dx = step;
        else if (action.direction === 'left') dx = -step;
      } else {
        dy = action.delta || Number(action.value) || 560;
      }
      if (action.node != null && window.__jevFast?.nodes.get(action.node)?.isConnected) {
        window.__jevFast.nodes.get(action.node).scrollBy(dx, dy);
      } else {
        window.scrollBy(dx, dy);
      }
      return { success: true, result: 'scrolled', x: window.scrollX, y: window.scrollY, max: document.documentElement.scrollHeight };
    }
    const cache = window.__jevFast;
    if (!cache) return { success: false, error: 'Snapshot cache not initialized' };
    const node = cache.nodes.get(action.node);
    if (!node || !node.isConnected) return { success: false, error: 'Element not found or disconnected' };
    try {
      // Visible tabs wait briefly (~220ms) for the neon cursor arc + ring so
      // clicks/fills are unmistakably visible before navigation; background
      // tabs return in 0ms (document.hidden short-circuit inside flashTarget).
      await flashTarget(node, action.kind);
      if (action.kind === 'hover') {
        const r = node.getBoundingClientRect();
        const x = r.x + r.width / 2, y = r.y + r.height / 2;
        node.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, clientX: x, clientY: y }));
        node.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, clientX: x, clientY: y }));
        node.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: x, clientY: y }));
        node.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, clientX: x, clientY: y }));
        node.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
        return { success: true, result: 'hovered' };
      }
      if (action.kind === 'focus') {
        node.focus?.();
        return { success: true, result: 'focused' };
      }
      if (action.kind === 'check' || action.kind === 'uncheck') {
        const want = action.kind === 'check';
        const isChecked = node.checked === true || node.getAttribute?.('aria-checked') === 'true';
        if (isChecked !== want) {
          node.click();
          if (node.type === 'checkbox' && node.checked !== want) {
            node.checked = want;
            node.dispatchEvent(new Event('input', { bubbles: true }));
            node.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
        return { success: true, result: want ? 'checked' : 'unchecked' };
      }
      if (action.kind === 'type') {
        node.focus?.();
        const txt = String(action.text ?? action.value ?? '');
        if (node.isContentEditable) {
          document.execCommand('insertText', false, txt);
        } else {
          node.value = (node.value || '') + txt;
          node.dispatchEvent(new Event('input', { bubbles: true }));
          node.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return { success: true, result: 'typed' };
      }
      if (action.kind === 'click') {
        const r = node.getBoundingClientRect();
        const x = r.x + r.width / 2, y = r.y + r.height / 2;
        node.dispatchEvent(new MouseEvent('mousedown', {bubbles:true, clientX:x, clientY:y}));
        node.dispatchEvent(new MouseEvent('mouseup', {bubbles:true, clientX:x, clientY:y}));
        // FIX-01 (v0.2.127): finish with native activation — a synthetic
        // MouseEvent('click') never runs default activation behavior, so
        // <label> never forwarded to its control, checkbox/radio never
        // toggled, <a href> never navigated and submit never fired (DemoQA
        // № 30: "successful" clicks with checked still false). node.click()
        // runs the full activation path; MouseEvent fallback keeps legacy
        // elements (or stubs) working.
        const toggleable = node.type === 'checkbox' || node.type === 'radio';
        const beforeChecked = toggleable ? !!node.checked : null; // FIX-03: effect check
        let native = false;
        if (typeof node.click === 'function') { node.click(); native = true; }
        else node.dispatchEvent(new MouseEvent('click', {bubbles:true, clientX:x, clientY:y}));
        const out = { success: true, result: native ? 'clicked' : 'clicked-synthetic' };
        if (toggleable) { // FIX-03: verify the toggle actually happened
          const afterChecked = !!node.checked;
          out.beforeChecked = beforeChecked;
          out.afterChecked = afterChecked;
          out.verified = afterChecked !== beforeChecked;
        }
        return out;
      }
      if (action.kind === 'fill') {
        node.focus();
        // contenteditable editors (Google Docs/Sheets, Notion, …): .value does
        // not exist on divs — the old path silently no-oped. Use the editing
        // command API so the app registers real text mutations (undo works);
        // semantics = INSERT at cursor (inputs keep replace semantics).
        if (node.isContentEditable) {
          document.execCommand('insertText', false, action.value || '');
          if (action.submit) {
            const isDocEditor = /(?:docs|sheets|slides)\.google\.com|notion\.so/i.test(location.hostname || '');
            if (isDocEditor) {
              document.execCommand('insertParagraph');
              return { success: true, result: 'typed+newline', submitted: false };
            }
            const enterEv = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
            node.dispatchEvent(new KeyboardEvent('keydown', enterEv));
            node.dispatchEvent(new KeyboardEvent('keypress', enterEv));
            node.dispatchEvent(new KeyboardEvent('keyup', enterEv));
            return { success: true, result: 'typed+enter', submitted: true };
          }
          return { success: true, result: 'typed' };
        }
        const val = action.value || '';
        // FIX-02 (v0.2.127): React/controlled inputs roll back direct
        // .value writes — the value tracker sees the prototype setter never
        // ran, so onChange keeps the state value and the field snaps back
        // (DemoQA № 30: "filled" First Name reverted to ""). Go through the
        // prototype setter when the native class is available, then fire
        // input + change like a real keystroke.
        let protoSetter = null;
        try {
          if (node.tagName === 'TEXTAREA' && typeof HTMLTextAreaElement !== 'undefined')
            protoSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
          else if (node.tagName === 'INPUT' && typeof HTMLInputElement !== 'undefined')
            protoSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        } catch {}
        if (protoSetter) protoSetter.call(node, val);
        else node.value = val;
        // FIX-12 (v0.2.128): Angular/SPA autocompletes (ÖBB station picker)
        // open on real typing semantics — a bare Event('input') is not enough
        // for role="combobox" / aria-autocomplete fields. Give them a proper
        // InputEvent (inputType insertText + data) plus a keyup so the
        // typeahead listeners register the keystroke and reveal the dropdown.
        let comboLike = false;
        try {
          comboLike = (node.getAttribute('role') === 'combobox') ||
            node.hasAttribute('aria-autocomplete') ||
            node.hasAttribute('aria-controls') ||
            node.hasAttribute('list');
        } catch { comboLike = false; }
        let inputEvt;
        if (comboLike && typeof InputEvent === 'function') {
          inputEvt = new InputEvent('input', { bubbles: true, inputType: 'insertText', data: val });
        } else {
          inputEvt = new Event('input', { bubbles: true });
        }
        node.dispatchEvent(inputEvt);
        node.dispatchEvent(new Event('change', { bubbles: true }));
        if (comboLike) {
          node.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: val ? String(val).slice(-1) : '', keyCode: val ? String(val).charCodeAt(val.length - 1) : 0 }));
        }
        if (action.submit) {
          // Dispatch full Enter sequence: keydown → keypress → keyup
          // Some sites (Wordstat, Google) require all three + cancelable
          node.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', code:'Enter', keyCode:13, which:13, bubbles:true, cancelable:true}));
          node.dispatchEvent(new KeyboardEvent('keypress', {key:'Enter', code:'Enter', keyCode:13, which:13, bubbles:true, cancelable:true}));
          node.dispatchEvent(new KeyboardEvent('keyup', {key:'Enter', code:'Enter', keyCode:13, which:13, bubbles:true, cancelable:true}));
        }
        // FIX-03 (v0.2.127): report the ACTUAL field value so a step that
        // silently rolled back is not reported as success (verified=false).
        const actualValue = 'value' in node ? String(node.value) : val;
        return { success: true, result: action.submit ? 'filled+submitted' : 'filled',
          actualValue, verified: actualValue === val };
      }
      if (action.kind === 'select') {
        if (node.tagName === 'SELECT') {
          node.value = action.value;
          node.dispatchEvent(new Event('input', {bubbles:true}));
          node.dispatchEvent(new Event('change', {bubbles:true}));
          // FIX-03 (v0.2.127): verify the option actually got selected
          return { success: true, result: 'selected', actualValue: node.value, verified: node.value === action.value };
        }
      }
      return { success: false, error: 'Unknown action kind: ' + action.kind };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  // ── Expose globally ──
  window.__jevSnapshot = runSnapshot;
  window.__jevSnapshotSync = runSnapshot; // Alias for backward compatibility
  window.__jevExecuteAction = executeAction;
  window.__jevSettle = settle;
  window.__jevPageDiff = pageDiff;
  window.__jevCanvasBounds = __jevCanvasBounds;
  window.__jevCanvasPoint = __jevCanvasPoint;
  window.__jevSampleScanPath = __jevSampleScanPath; // exposed for tests (FIX-13)
  // v0.3.0 BrowserOS-class precision helpers
  window.__jevBuildAxTree = __jevBuildAxTree;
  window.__jevDiffAx = __jevDiffAx;
  window.__jevReadPage = __jevReadPage;
  window.__jevGrepPage = __jevGrepPage;
  window.__jevSetAnnotateOverlay = __jevSetAnnotateOverlay;

  // ── Visual session ping (v0.3.7) ──
  // Re-shows the agent cursor WITHOUT moving it and refreshes the neon frame.
  // Calm-cursor contract stands (v0.2.149): the cursor only MOVES on real
  // actions — this just guarantees it is present. background.js fires it on
  // cached-snapshot reads so a snapshot-cache fast path can never leave the
  // page without a live visual surface. Idempotent, cosmetic, never throws.
  function __jevVisualPing() {
    try {
      const ov = __jevOverlay();
      __jevEnsureCursor(ov); // re-shows a drifted-out cursor (opacity/display)
    } catch { /* cosmetic */ }
  }
  window.__jevVisualPing = __jevVisualPing;

  // ── Listen for postMessage requests from isolated content script ──
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (!event.data || event.data.source !== 'jev-content') return;

    const { id, type } = event.data;

    if (type === 'JEV_SNAPSHOT') {
      runSnapshot(event.data.options || {}).then(result => {
        window.postMessage({ source: 'jev-page', id, type: 'JEV_SNAPSHOT_RESULT', data: result }, '*');
      });
    }

    if (type === 'JEV_EXECUTE') {
      executeAction(event.data.action).then(result => {
        window.postMessage({ source: 'jev-page', id, type: 'JEV_EXECUTE_RESULT', data: result }, '*');
      });
    }
  });

  console.log('[Jev Page] Snapshot bridge ready');
})();
