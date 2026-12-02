/**
 * Global CSRF Protection Interceptor for Browser Fetch
 * ====================================================
 * Automatically extracts the session-bound CSRF token from the 'XSRF-TOKEN' cookie
 * and attaches the 'X-CSRF-Token' request header to all state-changing HTTP requests
 * (POST, PUT, PATCH, DELETE) made across the application (via fetch, apiRequest, or react-query).
 *
 * Guarantees:
 * 1. Single point of truth: no React page can accidentally omit the CSRF token.
 * 2. Transparent to binary / Blob downloads (e.g., ZIP backup exports).
 * 3. Transparent to multipart / FormData uploads (e.g., ZIP restore uploads).
 * 4. Ensures credentials: 'include' so session cookies are always transmitted.
 * 5. Automatic Recovery: If a mutating request encounters missing or desynced CSRF token,
 *    it fetches a fresh token from /api/auth/csrf-token and transparently recovers.
 */

export function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp("(^|;\\s*)XSRF-TOKEN=([^;]*)"));
  return match ? decodeURIComponent(match[2]) : null;
}

let csrfSyncPromise: Promise<string | null> | null = null;

export async function refreshCsrfToken(): Promise<string | null> {
  if (csrfSyncPromise) {
    return csrfSyncPromise;
  }
  csrfSyncPromise = (async () => {
    try {
      const res = await originalFetch("/api/auth/csrf-token", {
        method: "GET",
        credentials: "include",
      });
      if (res.ok) {
        const data = await res.json();
        return data.csrfToken || getCsrfToken();
      }
    } catch {
      // ignore
    } finally {
      csrfSyncPromise = null;
    }
    return getCsrfToken();
  })();
  return csrfSyncPromise;
}

const originalFetch = window.fetch;

export function installCsrfFetchInterceptor(): void {
  window.fetch = async function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const options: RequestInit = init ? { ...init } : {};

    // Determine HTTP method
    let method = "GET";
    if (options.method) {
      method = options.method.toUpperCase();
    } else if (typeof input === "object" && "method" in input && input.method) {
      method = input.method.toUpperCase();
    }

    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

    // Determine whether the request targets our own origin
    let isSameOrigin = urlStr.startsWith("/api");
    if (!isSameOrigin && typeof window !== "undefined") {
      try {
        isSameOrigin = new URL(urlStr, window.location.origin).origin === window.location.origin;
      } catch {
        isSameOrigin = false;
      }
    }

    // Ensure session cookies are always sent with same-origin / POS API requests
    if (options.credentials === undefined && isSameOrigin) {
      options.credentials = "include";
    }

    // Attach CSRF header only on same-origin mutating requests
    if (isSameOrigin && ["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      // Don't intercept public or auth login/setup/csrf-token endpoints
      const isCsrfExempt = urlStr.includes("/api/auth/login") || 
                           urlStr.includes("/api/auth/setup") || 
                           urlStr.includes("/api/auth/csrf-token") || 
                           urlStr.includes("/api/transliterate-urdu");

      if (!isCsrfExempt) {
        let token = getCsrfToken();
        if (!token) {
          // Attempt on-demand synchronization if cookie is missing
          token = await refreshCsrfToken();
        }

        if (token) {
          if (!options.headers) {
            options.headers = { "X-CSRF-Token": token };
          } else if (options.headers instanceof Headers) {
            options.headers.set("X-CSRF-Token", token);
          } else if (Array.isArray(options.headers)) {
            const idx = options.headers.findIndex(([k]) => k.toLowerCase() === "x-csrf-token");
            if (idx >= 0) {
              options.headers[idx] = ["X-CSRF-Token", token];
            } else {
              options.headers.push(["X-CSRF-Token", token]);
            }
          } else if (typeof options.headers === "object") {
            const headersObj = options.headers as Record<string, string>;
            headersObj["X-CSRF-Token"] = token;
          }
        }
      }
    }

    const res = await originalFetch.call(this, input, options);

    // If a request failed due to CSRF desync (403 with CSRF message), try one sync & retry
    if (res.status === 403 && ["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      try {
        const cloned = res.clone();
        const text = await cloned.text();
        if (text.includes("CSRF validation failed")) {
          const freshToken = await refreshCsrfToken();
          if (freshToken) {
            const retryOptions: RequestInit = { ...options };
            if (!retryOptions.headers) {
              retryOptions.headers = { "X-CSRF-Token": freshToken };
            } else if (retryOptions.headers instanceof Headers) {
              retryOptions.headers.set("X-CSRF-Token", freshToken);
            } else if (typeof retryOptions.headers === "object") {
              (retryOptions.headers as Record<string, string>)["X-CSRF-Token"] = freshToken;
            }
            return originalFetch.call(this, input, retryOptions);
          }
        }
      } catch {
        // Fall back to returning original response
      }
    }

    return res;
  };
}
