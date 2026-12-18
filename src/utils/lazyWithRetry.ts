import React, { ComponentType, lazy } from 'react';

const RETRY_KEY_PREFIX = 'sanad_lazy_reload_';

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('Loading chunk') ||
    msg.includes('Loading CSS chunk') ||
    msg.includes('error loading dynamically imported module')
  );
}

/**
 * Wraps React.lazy with automatic retries on transient Vite/network module fetch errors,
 * plus a single-shot safe reload if chunk hashes became stale after a server restart or deploy.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  moduleName: string,
  maxRetries = 3
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const mod = await importer();
        if (typeof window !== 'undefined') {
          try {
            sessionStorage.removeItem(`${RETRY_KEY_PREFIX}${moduleName}`);
          } catch {}
        }
        return mod;
      } catch (err) {
        lastError = err;
        if (!isChunkLoadError(err) || attempt === maxRetries) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, attempt * 450));
      }
    }

    // If all retries failed due to a stale chunk/module reference, trigger a single guarded reload
    if (typeof window !== 'undefined' && isChunkLoadError(lastError)) {
      const storageKey = `${RETRY_KEY_PREFIX}${moduleName}`;
      try {
        const alreadyReloaded = sessionStorage.getItem(storageKey);
        if (!alreadyReloaded) {
          sessionStorage.setItem(storageKey, '1');
          window.location.reload();
          // Return a never-resolving promise while the browser navigates/reloads
          return new Promise<{ default: T }>(() => {});
        }
      } catch {}
    }

    throw lastError;
  });
}
