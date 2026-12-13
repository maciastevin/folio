import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { enqueue } from "@/lib/offlineQueue";
import { getThisDevice } from "@/lib/device";
import { DEVICE_HEADER } from "@shared/continuity";

/** Every request says which device sent it, so other devices see live changes. */
export function deviceHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { [DEVICE_HEADER]: getThisDevice().id, ...extra };
}

const API_BASE = "__PORT_5000__".startsWith("__") ? "" : "__PORT_5000__";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

/**
 * apiRequest — makes an API call. If the device is offline (fetch throws a
 * TypeError / network error) and the method is mutating, the request is
 * stored in IndexedDB and replayed when connectivity is restored.
 */
export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  try {
    const res = await fetch(`${API_BASE}${url}`, {
      method,
      headers: deviceHeaders(data ? { "Content-Type": "application/json" } : {}),
      body: data ? JSON.stringify(data) : undefined,
    });

    await throwIfResNotOk(res);
    return res;
  } catch (err) {
    // Check if this is a network failure (offline) for a mutating request
    const isMutation = method !== "GET" && method !== "HEAD";
    const isNetworkError =
      err instanceof TypeError ||
      (err instanceof Error && err.message.toLowerCase().includes("failed to fetch"));

    if (isMutation && isNetworkError) {
      // Queue it for later replay
      await enqueue({ method, url, body: data ?? null });
      // Return a synthetic 202 Accepted so callers don't crash
      return new Response(JSON.stringify({ queued: true, offline: true }), {
        status: 202,
        headers: { "Content-Type": "application/json" },
      });
    }

    throw err;
  }
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await fetch(`${API_BASE}${queryKey.join("/")}`, { headers: deviceHeaders() });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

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
