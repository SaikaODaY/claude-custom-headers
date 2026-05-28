/**
 * Claude Custom Headers — SillyTavern Extension
 * Injects custom request headers UI directly into the Claude API settings block.
 */

import { extension_settings, saveSettingsDebounced } from '../../../extensions.js';

const EXTENSION_NAME = 'claude-custom-headers';

const defaultSettings = {
    enabled: true,
    headers: [],
};

function getSettings() {
    if (!extension_settings[EXTENSION_NAME]) {
        extension_settings[EXTENSION_NAME] = structuredClone(defaultSettings);
    }
    return extension_settings[EXTENSION_NAME];
}

function getActiveHeadersObject() {
    const { enabled, headers } = getSettings();
    if (!enabled) return {};
    const result = {};
    for (const { key, value } of headers) {
        const k = (key || '').trim();
        const v = (value || '').trim();
        if (k) result[k] = v;
    }
    return result;
}

// ---------------------------------------------------------------------------
// Fetch Interception
// ---------------------------------------------------------------------------

const CLAUDE_PATH_PATTERNS = [
    '/api/backends/claude',
    '/api/claude',
    '/claude/generate',
];

function isClaudeRequest(url) {
    try {
        const path = typeof url === 'string' ? url : url?.url ?? String(url);
        return CLAUDE_PATH_PATTERNS.some(p => path.includes(p));
    } catch {
        return false;
    }
}

const _originalFetch = window.fetch.bind(window);
window.fetch = async function patchedFetch(resource, init = {}) {
    if (isClaudeRequest(resource)) {
        const customHeaders = getActiveHeadersObject();
        if (Object.keys(customHeaders).length > 0 && init.body && typeof init.body === 'string') {
            try {
                const body = JSON.parse(init.body);
                body._customHeaders = customHeaders;
                init = { ...init, body: JSON.stringify(body) };
            } catch { /* not JSON */ }
        }
    }
    return _originalFetch(resource, init);
};

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

function escAttr(str) {
    return String(str ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildPanelHTML() {
    return `
<div id="cch-panel" style="margin-top:12px;">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
        <span style="font-weight:600;font-size:0.95em;">Custom Request Headers</span>
        <label class="checkbox_label" style="margin:0;" title="Enable or disable header injection">
            <input type="checkbox" id="cch-enabled" />
            <span id="cch-badge" class="cch-badge">ON</span>
        </label>
    </div>
    <div id="cch-body">
        <div id="cch-rows"></div>
        <div id="cch-empty" style="font-size:0.82em;opacity:0.45;padding:4px 0 6px;font-style:italic;">Заголовков нет</div>
        <button id="cch-add" class="menu_button" style="margin-top:4px;padding:4px 14px;font-size:0.88em;">＋ Добавить заголовок</button>
        <div style="font-size:0.78em;opacity:0.5;margin-top:6px;line-height:1.5;">
            Например: <code>User-Agent</code>, <code>anthropic-beta</code>, <code>x-custom-header</code>
        </div>
    </div>
</div>`;
}

function buildRowHTML(i, key, value) {
    return `
<div class="cch-row" data-i="${i}" style="display:flex;gap:6px;margin-bottom:5px;align-items:center;">
    <input class="text_pole cch-key" type="text" placeholder="Header-Name"
           value="${escAttr(key)}" data-i="${i}" style="flex:1;font-family:monospace;font-size:0.88em;" />
    <input class="text_pole cch-val" type="text" placeholder="значение"
           value="${escAttr(value)}" data-i="${i}" style="flex:2;font-family:monospace;font-size:0.88em;" />
    <button class="cch-del menu_button" data-i="${i}" title="Удалить"
            style="padding:2px 8px;min-width:unset;flex-shrink:0;">✕</button>
</div>`;
}

function refreshRows() {
    const rowsEl = document.getElementById('cch-rows');
    const emptyEl = document.getElementById('cch-empty');
    if (!rowsEl) return;
    const { headers } = getSettings();
    rowsEl.innerHTML = headers.map((h, i) => buildRowHTML(i, h.key, h.value)).join('');
    if (emptyEl) emptyEl.style.display = headers.length ? 'none' : '';
    bindRowEvents();
}

function bindRowEvents() {
    document.querySelectorAll('.cch-key, .cch-val').forEach(el => {
        el.oninput = () => {
            const i = +el.dataset.i;
            const field = el.classList.contains('cch-key') ? 'key' : 'value';
            const s = getSettings();
            if (s.headers[i]) { s.headers[i][field] = el.value; saveSettingsDebounced(); }
        };
    });
    document.querySelectorAll('.cch-del').forEach(btn => {
        btn.onclick = () => {
            const s = getSettings();
            s.headers.splice(+btn.dataset.i, 1);
            saveSettingsDebounced();
            refreshRows();
        };
    });
}

function syncEnabled() {
    const s = getSettings();
    const cb = document.getElementById('cch-enabled');
    const badge = document.getElementById('cch-badge');
    const body = document.getElementById('cch-body');
    if (cb) cb.checked = s.enabled;
    if (badge) {
        badge.textContent = s.enabled ? 'ON' : 'OFF';
        badge.style.color = s.enabled ? '#7ecb7e' : '#e08080';
    }
    if (body) body.style.opacity = s.enabled ? '1' : '0.45';
}

function bindPanelEvents() {
    const cb = document.getElementById('cch-enabled');
    if (cb) {
        cb.onchange = () => { getSettings().enabled = cb.checked; saveSettingsDebounced(); syncEnabled(); };
    }
    const addBtn = document.getElementById('cch-add');
    if (addBtn) {
        addBtn.onclick = () => {
            getSettings().headers.push({ key: '', value: '' });
            saveSettingsDebounced();
            refreshRows();
            const keys = document.querySelectorAll('.cch-key');
            keys[keys.length - 1]?.focus();
        };
    }
}

// ---------------------------------------------------------------------------
// Injection: find the Claude settings block and append the panel
// ---------------------------------------------------------------------------

/**
 * Ordered list of selectors to try as the injection parent.
 * SillyTavern versions differ in their HTML structure.
 */
const PARENT_SELECTORS = [
    '#claude_settings',
    '#api_block_claude',
    '#claude-settings',
    '.claude_settings',
    '[data-api="claude"]',
    '[id*="claude"][id*="setting"]',
    '#connection-profile-block',
];

/**
 * Elements after which we insert the panel (as next sibling).
 * Tried in order; first match wins.
 */
const ANCHOR_SELECTORS = [
    '#claude_api_key',
    '#claude_model',
    '#claude_api_url_block',
    '#claude_api_url',
    '[id*="claude"][id*="api_key"]',
    '[id*="claude"][id*="model"]',
    '[id*="claude"][id*="key"]',
];

function findInjectionTarget() {
    // Try known parent blocks first
    for (const sel of PARENT_SELECTORS) {
        const el = document.querySelector(sel);
        if (el) return { parent: el, anchor: null };
    }

    // Try anchor elements — insert after them, inside their parent
    for (const sel of ANCHOR_SELECTORS) {
        const anchor = document.querySelector(sel);
        if (anchor) {
            const parent = anchor.closest('div, section, form') ?? anchor.parentElement;
            return { parent, anchor };
        }
    }

    return null;
}

function injectPanel() {
    if (document.getElementById('cch-panel')) return; // already injected

    const target = findInjectionTarget();
    if (!target) return false;

    const { parent, anchor } = target;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = buildPanelHTML();
    const panel = wrapper.firstElementChild;

    if (anchor) {
        // Insert after the anchor element
        anchor.after(panel);
    } else {
        parent.appendChild(panel);
    }

    syncEnabled();
    refreshRows();
    bindPanelEvents();
    return true;
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

jQuery(async () => {
    getSettings();

    // Try to inject immediately
    if (!injectPanel()) {
        // Claude settings block may not exist yet — watch for DOM changes
        const observer = new MutationObserver(() => {
            if (injectPanel()) observer.disconnect();
        });
        observer.observe(document.body, { childList: true, subtree: true });

        // Also retry when the API type dropdown changes
        $(document).on('change', '#main_api, #api_type, #chat_completion_source', () => {
            setTimeout(injectPanel, 100);
        });
    }

    // Re-inject whenever user opens the API settings panel (it may be re-rendered)
    $(document).on('click', '#api-settings-button, .openai_settings, [data-tab="api"]', () => {
        setTimeout(injectPanel, 300);
    });
});
