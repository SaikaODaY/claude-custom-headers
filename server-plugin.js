/**
 * Claude Custom Headers — Server Plugin
 *
 * SillyTavern loads this file automatically when the extension is active.
 * It intercepts outgoing requests to Anthropic's Claude API and injects
 * custom headers (including User-Agent) that were set in the extension UI.
 *
 * How it works:
 *   1. The frontend (index.js) adds `_customHeaders` to the JSON body of every
 *      request sent to SillyTavern's Claude backend endpoint.
 *   2. This plugin patches the route middleware so it reads `_customHeaders`
 *      from the request body before forwarding the request to Anthropic.
 *   3. The patched headers are added to the outgoing Anthropic HTTP request.
 *
 * Requires SillyTavern with server-plugin support (1.11.0+).
 */

'use strict';

/**
 * Plugin entry point. SillyTavern calls this with the express Router
 * dedicated to this plugin and the global app Router.
 *
 * @param {{ router: import('express').Router, app: import('express').Application }} args
 */
async function init({ router }) {
    console.log('[claude-custom-headers] Server plugin initialised');

    // Patch the global fetch (Node 18+) used by SillyTavern's Claude backend.
    // We wrap it so that when the claude endpoint handler calls fetch() to reach
    // Anthropic, we can inject the custom headers stored on the request context.

    const originalFetch = globalThis.fetch;

    /**
     * Thread-local-like storage: stores custom headers for the current async
     * call chain (one generation request).  Uses AsyncLocalStorage if available.
     */
    let AsyncLocalStorage;
    try {
        ({ AsyncLocalStorage } = await import('node:async_hooks'));
    } catch {
        // Node < 12 fallback — use a simple Map keyed by a random id
    }

    const storage = AsyncLocalStorage ? new AsyncLocalStorage() : null;

    /**
     * Helper: get custom headers for the currently executing async context.
     */
    function getCurrentHeaders() {
        if (storage) return storage.getStore() ?? {};
        return globalThis.__cchCurrentHeaders ?? {};
    }

    // Wrap fetch so we can add headers for Anthropic calls.
    globalThis.fetch = async function wrappedFetch(resource, init = {}) {
        const url = typeof resource === 'string' ? resource : resource?.url ?? '';
        const customHeaders = getCurrentHeaders();

        if (
            Object.keys(customHeaders).length > 0 &&
            (url.includes('anthropic.com') || url.includes('api.claude'))
        ) {
            const headers = new Headers(init.headers ?? {});
            for (const [key, value] of Object.entries(customHeaders)) {
                if (key && value !== undefined && value !== null) {
                    headers.set(key, String(value));
                }
            }
            init = { ...init, headers };
            console.log(
                '[claude-custom-headers] Injecting headers into Anthropic request:',
                Object.keys(customHeaders).join(', '),
            );
        }

        return originalFetch.call(this, resource, init);
    };

    // Express middleware: intercept the Claude generation body, extract
    // _customHeaders, store them in async context, then call next().
    router.use(async (req, res, next) => {
        const customHeaders = req.body?._customHeaders;

        if (customHeaders && typeof customHeaders === 'object' && Object.keys(customHeaders).length > 0) {
            // Remove from the body so the Claude handler doesn't see it
            delete req.body._customHeaders;

            if (storage) {
                // Run the rest of the middleware chain inside the async context
                storage.run(customHeaders, next);
            } else {
                // Fallback: use a global (not safe for concurrent requests, but
                // works for single-user local ST instances)
                globalThis.__cchCurrentHeaders = customHeaders;
                res.on('finish', () => {
                    if (globalThis.__cchCurrentHeaders === customHeaders) {
                        globalThis.__cchCurrentHeaders = {};
                    }
                });
                next();
            }
        } else {
            next();
        }
    });

    // Expose a small status endpoint so the frontend can verify the plugin is active.
    router.get('/status', (req, res) => {
        res.json({ active: true, version: '1.0.0' });
    });
}

module.exports = { init };
