/**
 * Claude Custom Headers — SillyTavern Extension
 * Adds custom request headers (User-Agent, anthropic-beta, etc.) for Claude connections.
 *
 * Frontend patches window.fetch to inject headers into the request body sent to
 * SillyTavern's Claude backend. The companion server-plugin.js reads those headers
 * and forwards them to Anthropic's API.
 */

import { extension_settings, saveSettingsDebounced } from '../../../extensions.js';

const EXTENSION_NAME = 'claude-custom-headers';
const SETTINGS_KEY = EXTENSION_NAME;

const defaultSettings = {
    enabled: true,
    headers: [],
};

/** Returns current extension settings, initialising defaults if missing. */
function getSettings() {
    if (!extension_settings[SETTINGS_KEY]) {
        extension_settings[SETTINGS_KEY] = structuredClone(defaultSettings);
    }
    return extension_settings[SETTINGS_KEY];
}

/** Returns active headers as a plain object { key: value }. */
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

async function patchedFetch(resource, init = {}) {
    if (isClaudeRequest(resource)) {
        const customHeaders = getActiveHeadersObject();
        if (Object.keys(customHeaders).length > 0) {
            // Inject into JSON request body so server-plugin.js can pick them up.
            if (init.body && typeof init.body === 'string') {
                try {
                    const body = JSON.parse(init.body);
                    body._customHeaders = customHeaders;
                    init = { ...init, body: JSON.stringify(body) };
                } catch { /* not JSON, skip */ }
            }
        }
    }
    return _originalFetch(resource, init);
}

window.fetch = patchedFetch;

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

const SETTINGS_HTML = `
<div id="claude-custom-headers-settings">
    <label class="checkbox_label" title="Enable/disable header injection">
        <input type="checkbox" id="cch-enabled" />
        <span>Enable custom headers</span>
        <span class="status-badge" id="cch-status-badge">ON</span>
    </label>

    <div id="cch-table-wrap" style="margin-top:10px;">
        <table class="headers-table">
            <thead>
                <tr>
                    <th style="width:36%">Header name</th>
                    <th style="width:55%">Value</th>
                    <th style="width:9%"></th>
                </tr>
            </thead>
            <tbody id="cch-headers-body">
            </tbody>
        </table>
        <div class="headers-empty" id="cch-empty-msg">No headers added yet</div>
        <button class="add-header-btn" id="cch-add-btn">＋ Add header</button>
        <div class="headers-hint">
            Headers are injected into every Claude generation request.<br>
            <b>User-Agent</b>, <b>anthropic-beta</b>, <b>x-custom-*</b> — any key is valid.<br>
            Requires the <b>server-plugin.js</b> to be active for headers to reach Anthropic.
        </div>
    </div>
</div>
`;

function renderRow(index, key = '', value = '') {
    const tr = document.createElement('tr');
    tr.dataset.index = index;
    tr.innerHTML = `
        <td><input class="header-key-input text_pole" type="text" placeholder="Header-Name" value="${escAttr(key)}" data-field="key" data-index="${index}" /></td>
        <td><input class="header-value-input text_pole" type="text" placeholder="value" value="${escAttr(value)}" data-field="value" data-index="${index}" /></td>
        <td><button class="header-delete-btn" data-index="${index}" title="Remove">✕</button></td>
    `;
    return tr;
}

function escAttr(str) {
    return String(str ?? '').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function refreshTable() {
    const tbody = document.getElementById('cch-headers-body');
    const emptyMsg = document.getElementById('cch-empty-msg');
    if (!tbody) return;

    const { headers } = getSettings();
    tbody.innerHTML = '';

    if (headers.length === 0) {
        emptyMsg && (emptyMsg.style.display = '');
    } else {
        emptyMsg && (emptyMsg.style.display = 'none');
        headers.forEach(({ key, value }, i) => {
            tbody.appendChild(renderRow(i, key, value));
        });
    }
    attachRowListeners(tbody);
}

function attachRowListeners(tbody) {
    tbody.querySelectorAll('.header-key-input, .header-value-input').forEach(input => {
        input.addEventListener('input', () => {
            const idx = parseInt(input.dataset.index, 10);
            const field = input.dataset.field;
            const settings = getSettings();
            if (settings.headers[idx]) {
                settings.headers[idx][field] = input.value;
                saveSettingsDebounced();
            }
        });
    });

    tbody.querySelectorAll('.header-delete-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const idx = parseInt(btn.dataset.index, 10);
            const settings = getSettings();
            settings.headers.splice(idx, 1);
            saveSettingsDebounced();
            refreshTable();
        });
    });
}

function updateEnabledState() {
    const settings = getSettings();
    const checkbox = document.getElementById('cch-enabled');
    const badge = document.getElementById('cch-status-badge');
    const wrap = document.getElementById('cch-table-wrap');
    if (checkbox) checkbox.checked = settings.enabled;
    if (badge) {
        badge.textContent = settings.enabled ? 'ON' : 'OFF';
        badge.style.background = settings.enabled ? 'rgba(100,200,100,0.15)' : 'rgba(200,100,100,0.15)';
        badge.style.color = settings.enabled ? '#7ecb7e' : '#e08080';
        badge.style.borderColor = settings.enabled ? 'rgba(100,200,100,0.3)' : 'rgba(200,100,100,0.3)';
    }
    if (wrap) wrap.style.opacity = settings.enabled ? '1' : '0.45';
}

function setupSettingsUI() {
    const container = document.getElementById('claude-custom-headers-settings');
    if (!container) return;

    updateEnabledState();
    refreshTable();

    const checkbox = document.getElementById('cch-enabled');
    checkbox?.addEventListener('change', () => {
        getSettings().enabled = checkbox.checked;
        saveSettingsDebounced();
        updateEnabledState();
    });

    document.getElementById('cch-add-btn')?.addEventListener('click', () => {
        getSettings().headers.push({ key: '', value: '' });
        saveSettingsDebounced();
        refreshTable();
        // Focus the last added key input
        const inputs = document.querySelectorAll('#cch-headers-body .header-key-input');
        inputs[inputs.length - 1]?.focus();
    });
}

// ---------------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------------

jQuery(async () => {
    // Ensure default settings exist
    getSettings();

    // Insert settings UI into Extensions panel
    const settingsHtml = `
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>Claude Custom Headers</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                ${SETTINGS_HTML}
            </div>
        </div>
    `;
    $('#extensions_settings').append(settingsHtml);

    setupSettingsUI();
});
