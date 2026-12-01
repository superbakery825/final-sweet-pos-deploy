/**
 * Centralized API Client & React Query Configuration
 * ====================================================
 * Configures the global TanStack QueryClient instance, defaults,
 * HTTP error parsing, and credentials management for session cookies.
 */

import { QueryClient, QueryFunction } from "@tanstack/react-query";

/**
 * Validates HTTP response status and throws a formatted Error if non-2xx.
 * Extracts JSON error details or falls back to status text.
 */
async function throwIfResNotOk(res: Response): Promise<void> {
  if (!res.ok) {
    const rawText = (await res.text()) || res.statusText;
    let message = rawText;
    try {
      const parsed = JSON.parse(rawText);
      if (parsed) {
        if (typeof parsed.detail === "string") {
          message = parsed.detail;
        } else if (Array.isArray(parsed.detail) && parsed.detail.length > 0) {
          // Pydantic validation error array
          const firstErr = parsed.detail[0];
          let errMsg = firstErr.msg || "Validation error";
          // Clean up "Value error, " prefix from Pydantic
          errMsg = errMsg.replace(/^Value error,\s*/i, "");
          message = errMsg;
        } else if (parsed.message) {
          message = parsed.message;
        }
      }
    } catch {
      // not json, keep rawText
    }
    throw new Error(message);
  }
}

/**
 * Reads the session-bound CSRF token from the XSRF-TOKEN cookie.
 */
function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp("(^|;\\s*)XSRF-TOKEN=([^;]*)"));
  return match ? decodeURIComponent(match[2]) : null;
}

/**
 * Standardized HTTP API fetch wrapper sending JSON payloads and cookies.
 *
 * @param method - HTTP verb ("GET", "POST", "PUT", "DELETE", "PATCH")
 * @param url - Destination endpoint path (e.g. "/api/sales")
 * @param data - Optional serializable request body
 * @returns Promise resolving to the raw fetch Response
 */
export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (data) {
    headers["Content-Type"] = "application/json";
  }
  
  // Attach session-bound CSRF token to state-changing operations
  const upperMethod = method.toUpperCase();
  if (["POST", "PUT", "PATCH", "DELETE"].includes(upperMethod)) {
    const csrfToken = getCsrfToken();
    if (csrfToken) {
      headers["X-CSRF-Token"] = csrfToken;
    }
  }

  const res = await fetch(url, {
    method,
    headers,
    body: data ? JSON.stringify(data) : undefined,
    credentials: "include", // Ensure session cookies are sent with cross-origin requests
  });

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";

/**
 * Factory for creating custom query functions with configurable 401 handling.
 */
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await fetch(queryKey.join("/") as string, {
      credentials: "include",
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

/**
 * Global QueryClient instance configured for retail POS stability:
 * - Disables aggressive automatic window focus refetches to prevent cashier input loss
 * - Sets explicit staleTime to avoid unnecessary repetitive background queries
 * - Disables mutation retries to prevent duplicate financial or sales transactions
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
