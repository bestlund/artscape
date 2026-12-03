// ArtScape control room: builds the tiles, then updates them from /api/stream (once a second).
'use strict';

const ENGINE = 'http://localhost:8888';
const $ = (root, sel) => root.querySelector(sel);
const tiles = new Map();
let config = null;

const fmtCoins = n => n >= 10_000_000 ? `${Math.floor(n / 1_000_000)}M` : n >= 100_000 ? `${Math.floor(n / 1000)}K` : String(n);
const clock = iso => { const d = new Date(iso); return d.toTimeString().slice(0, 5); };
const mmss = min => { const s = Math.max(0, Math.round(min * 60)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const shortModel = m => m ? m.replace(/^[^/]+\//, '').replace(/-\d{4}$/, '').replace(/:free$/, ' (free)') : 'scripted';

function setBar(bar, done, target, text, busy = false) {
    bar.classList.toggle('none', done == null && !busy);
    bar.classList.toggle('busy', busy);
    const pct = target ? Math.max(0, Math.min(100, (100 * done) / target)) : 0;
    $(bar, '.fill').style.width = `${pct}%`;
    $(bar, '.txt').textContent = text ?? '';
}

// ---------- build ----------

function buildAgentTile(agent) {
    const node = document.getElementById('agent-tile').content.firstElementChild.cloneNode(true);
    node.dataset.agent = agent.name;
    $(node, '.name').textContent = agent.label;
    $(node, '.name').classList.add(`c-${agent.name}`);
    $(node, '.who').textContent = `${agent.name} · ${agent.role}`;
    const inv = $(node, '.inv');
    for (let i = 0; i < 28; i++) {
        const s = document.createElement('div');
        s.className = 'slot';
        inv.appendChild(s);
    }
    if (config.preview || config.headless) {
        node.classList.add('no-client');
        $(node, '.placeholder span').textContent = config.headless
            ? `${agent.label} runs in a headless client (no game view)`
            : `${agent.label}: game view (preview)`;
    } else {
        $(node, 'iframe.client').src = agent.clientUrl;
    }
    $(node, '.name').addEventListener('click', () => toggleFocus(node));
    $(node, '.interact').addEventListener('click', e => {
        const on = node.classList.toggle('interactive');
        e.currentTarget.classList.toggle('on', on);
        e.currentTarget.textContent = on ? 'Control' : 'Watch';
    });
    return node;
}

function buildVillageTile() {
    const node = document.getElementById('village-tile').content.firstElementChild.cloneNode(true);
    $(node, '#map').src = config.mapUrl;
    $(node, '#cmd-open').addEventListener('click', () => openCmd(true));
    return node;
}

function toggleFocus(tile) {
    const grid = document.getElementById('grid');
    const focusing = !tile.classList.contains('focused');
    for (const t of grid.children) t.classList.remove('focused');
    grid.classList.toggle('focus', focusing);
    if (focusing) tile.classList.add('focused');
}

// ---------- update ----------

function renderAgent(tile, a) {
    const st = a.status;
    const orb = $(tile, '.orb');
    orb.className = `orb ${st.code}`;
    orb.title = st.text;
    const status = $(tile, '.status');
    status.className = `status ${st.code}`;
    status.textContent = st.text;
    $(tile, '.model').textContent = a.run ? `${shortModel(a.run.model)} · ${a.run.condition ?? ''}` : '';
    $(tile, '.model').title = a.run ? `run ${a.run.id}` : '';
    $(tile, '.day').textContent = a.day ? `Day 1 · ${mmss(a.day.minutesLeft)}` : '';

    // task + progress
    const t = a.task;
    $(tile, '.task').textContent = t ? t.text : (a.run?.active ? '—' : a.online ? 'No agent running' : 'Offline');
    if (t && t.target != null) setBar($(tile, '.task-bar'), t.done, t.target, `${t.done} / ${t.target}${t.unit ? ` ${t.unit}` : ''}`);
    else if (t) setBar($(tile, '.task-bar'), 0, 0, t.routine === 'decide' ? 'thinking…' : 'working…', true);
    else setBar($(tile, '.task-bar'), null, null, '');
    if (t && t.limitMin && t.routine !== 'wait') setBar($(tile, '.time-bar'), t.elapsedMin, t.limitMin, `${mmss(t.elapsedMin)}/${mmss(t.limitMin)}`);
    else setBar($(tile, '.time-bar'), null, null, '');

    // stats
    const L = a.live;
    $(tile, '.stat.hp .v').textContent = L ? `${L.hp}/${L.maxHp}` : '–';
    $(tile, '.stat.mining .v').textContent = L ? L.skills.find(s => s.name === 'mining')?.level ?? '–' : '–';
    $(tile, '.stat.smithing .v').textContent = L ? L.skills.find(s => s.name === 'smithing')?.level ?? '–' : '–';
    $(tile, '.stat.coins .v').textContent = L ? fmtCoins(L.coins) : '–';

    // backpack
    const slots = $(tile, '.inv').children;
    const bySlot = new Map((L?.inv ?? []).map(i => [i.slot, i]));
    for (let i = 0; i < 28; i++) {
        const it = bySlot.get(i);
        const key = it ? `${it.id}-${it.count}` : '';
        if (slots[i].dataset.key === key) continue;
        slots[i].dataset.key = key;
        slots[i].title = it ? `${it.name}${it.count > 1 ? ` x${it.count}` : ''}` : '';
        slots[i].innerHTML = it ? `<img src="${ENGINE}/sprite/item/${it.id}${it.count > 1 ? `-${it.count}` : ''}.png" alt="">` : '';
    }

    // mind
    const m = a.mind;
    $(tile, '.mind-cp').textContent = m ? `stop ${m.checkpoint}` : '';
    $(tile, '.intention').textContent = m ? m.intention : (a.run ? '' : 'No decisions yet.');
    $(tile, '.reason').textContent = m ? m.reason : '';
    $(tile, '.mind').title = m ? [`Intention: ${m.intention}`, `Reason: ${m.reason}`, `Desire: ${m.desire}`, ...m.beliefs.map(b => `Belief (${b.about}, ${b.source}): ${b.belief}`)].join('\n') : '';
    const o = a.lastOutcome;
    const out = $(tile, '.outcome');
    out.textContent = o ? `${o.ok ? 'Done' : 'Failed'}: ${o.summary}` : '';
    out.classList.toggle('bad', Boolean(o && !o.ok));
    $(tile, '.where').textContent = L ? (L.areaLabel ?? `${L.x}, ${L.z}`) : '';
    $(tile, '.cost').textContent = a.cost ? `$${a.cost.usd.toFixed(4)}` : '';
    $(tile, '.cost').title = a.cost ? `${a.cost.calls} model calls, ${a.cost.tokens.toLocaleString()} tokens` : '';
}

function renderVillage(tile, s) {
    const orb = $(tile, '#ov-orb');
    orb.className = `orb ${s.overseer.ready ? 'ready' : 'offline'}`;
    orb.title = s.overseer.ready ? `Commands ready (${s.overseer.name} logged in)` : `Commands offline: ${s.overseer.name} is not logged in`;
    $(tile, '#runs').textContent = s.totals.activeRuns.length ? `${s.totals.activeRuns.length} active run${s.totals.activeRuns.length > 1 ? 's' : ''}` : 'no active run';
    $(tile, '#runs').title = s.totals.activeRuns.join('\n');
    $(tile, '#spend').textContent = `$${s.totals.usd.toFixed(4)}`;
    const feed = $(tile, '#feed');
    const atBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 30;
    const label = n => config.agents.find(x => x.name === n)?.label ?? n;
    feed.innerHTML = s.feed.length
        ? s.feed.map(e => `<div class="e ${e.kind}${e.bad ? ' bad' : ''}"><span class="t">${clock(e.t)}</span><span class="a c-${esc(e.agent)}">${esc(label(e.agent))}</span><span class="x">${esc(e.text)}</span></div>`).join('')
        : '<div class="empty">Nothing yet. Decisions, results, problems and commands show up here.</div>';
    if (atBottom) feed.scrollTop = feed.scrollHeight;
    const last = s.feed[s.feed.length - 1];
    $(tile, '#last-feed').textContent = last ? `${label(last.agent)}: ${last.text}` : '';
}

// The bots run inside these frames. If one stays offline (engine restarted, client crashed), load it again.
const offlineSince = new Map();
function watchdog(a) {
    if (config.preview || config.headless) return;
    if (a.online) { offlineSince.delete(a.name); return; }
    const since = offlineSince.get(a.name) ?? Date.now();
    offlineSince.set(a.name, since);
    if (Date.now() - since > 45_000) {
        const frame = $(tiles.get(a.name), 'iframe.client');
        frame.src = config.agents.find(x => x.name === a.name).clientUrl;
        offlineSince.set(a.name, Date.now());
    }
}

function render(s) {
    for (const a of s.agents) {
        const tile = tiles.get(a.name);
        if (tile) renderAgent(tile, a);
        watchdog(a);
    }
    renderVillage(tiles.get('_village'), s);
    document.getElementById('cmd-as').textContent = s.overseer.name;
}

// ---------- command prompt ----------

const history = [];
let histPos = 0;

function cmdLine(cls, html) {
    const log = document.getElementById('cmd-log');
    const div = document.createElement('div');
    div.className = cls;
    div.innerHTML = html;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
}

function openCmd(open) {
    const box = document.getElementById('cmd');
    box.hidden = !open;
    if (open) document.getElementById('cmd-input').focus();
}

async function sendCmd(text) {
    cmdLine('me', `<b>Jacob:</b> ${esc(text)}`);
    try {
        const r = await fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-ArtScape': 'control-room' }, body: JSON.stringify({ text }) });
        if (!r.ok) {
            cmdLine('err', esc(r.status === 403
                ? 'the server refused the command (403). This page is older than the server: reload it with F5.'
                : `the server answered ${r.status} ${r.statusText}`));
            return;
        }
        const res = await r.json();
        for (const line of res.lines?.length ? res.lines : ['(no answer)']) cmdLine(res.ok ? 'ok' : 'err', esc(line));
    } catch (e) {
        cmdLine('err', esc(`could not reach the control room server: ${e.message}`));
    }
}

function setupCmd() {
    const input = document.getElementById('cmd-input');
    document.getElementById('cmd-form').addEventListener('submit', e => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        history.push(text);
        histPos = history.length;
        input.value = '';
        void sendCmd(text);
    });
    input.addEventListener('keydown', e => {
        if (e.key === 'ArrowUp' && histPos > 0) { input.value = history[--histPos]; e.preventDefault(); }
        if (e.key === 'ArrowDown') { histPos = Math.min(history.length, histPos + 1); input.value = history[histPos] ?? ''; e.preventDefault(); }
    });
    document.getElementById('cmd-close').addEventListener('click', () => openCmd(false));
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') openCmd(false);
        if (e.key === '`' && document.activeElement !== input) { e.preventDefault(); openCmd(document.getElementById('cmd').hidden); }
    });
    cmdLine('info', 'Type <b>help</b> for the shortcuts. Every command is logged as an intervention.');
}

// ---------- tabs: control room / my game ----------
// The game view is your own client (rs2.cgi, log in as jacob). It loads the first time you open the tab
// and then stays loaded; switching only changes which view lies on top, so nobody gets logged out.

function showView(view) {
    if (view !== 'game') view = 'room';
    const frame = document.getElementById('game-frame');
    if (view === 'game' && !frame.src) frame.src = `${ENGINE}/rs2.cgi`;
    document.getElementById('grid').classList.toggle('front', view === 'room');
    document.getElementById('game-view').classList.toggle('front', view === 'game');
    for (const b of document.querySelectorAll('.tab')) b.classList.toggle('on', b.dataset.view === view);
    document.getElementById('tabs-hint').textContent = view === 'game'
        ? 'the agents keep running in the Control room tab'
        : 'Commands: button or ` key';
    if (view === 'game') frame.focus();
    if (location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
}

function setupTabs() {
    for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => showView(b.dataset.view));
    window.addEventListener('hashchange', () => showView(location.hash.slice(1)));
    showView(location.hash.slice(1));
}

/**
 * Up to 3 agents: 2 x 2 (the village is the 4th tile). More (the six-agent village, 3 Dec 2026):
 * headless, two rows with the village two tiles wide (6 agents: miners on top, smiths and village
 * below); with game views, rows of three and the village as a full-width bottom row, so each
 * game view keeps some size.
 */
function layoutGrid(grid, village, n) {
    if (n <= 3) return; // the stylesheet's 2 x 2
    if (config.headless || config.preview) {
        const cols = Math.ceil((n + 2) / 2);
        grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        grid.style.gridTemplateRows = '1fr 1fr';
        village.style.gridColumn = 'span 2';
    } else {
        const rows = Math.ceil(n / 3) + 1;
        grid.style.gridTemplateColumns = 'repeat(3, 1fr)';
        grid.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
        village.style.gridColumn = '1 / -1';
    }
    grid.classList.add(`n${n}`);
}

// ---------- start ----------

async function main() {
    const params = new URLSearchParams(location.search);
    config = await (await fetch(`/api/config${params.has('preview') ? '?preview' : ''}`)).json();
    const grid = document.getElementById('grid');
    for (const a of config.agents) {
        const t = buildAgentTile(a);
        tiles.set(a.name, t);
        grid.appendChild(t);
    }
    const v = buildVillageTile();
    tiles.set('_village', v);
    grid.appendChild(v);
    layoutGrid(grid, v, config.agents.length);
    setupCmd();
    setupTabs();

    const connect = () => {
        const es = new EventSource('/api/stream');
        es.onmessage = ev => render(JSON.parse(ev.data));
        es.onerror = () => { es.close(); setTimeout(connect, 2000); };
    };
    connect();
}

main();
