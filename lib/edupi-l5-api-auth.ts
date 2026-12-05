import { DESKTOP_API_TOKEN_ENV } from "@/lib/desktop-api";
import { isDesktopApiRequestAllowed } from "@/lib/desktop-api-auth";
import { isApiRequestAllowed } from "@/lib/request-security";

/**
 * Authorize L5 Engine API requests strictly:
 * - In packaged Desktop builds (`PI_DESKTOP_API_TOKEN` configured), require valid
 *   per-process `X-Pi-Desktop-Token` + loopback Host + same-origin checks.
 * - In local browser dev mode (no desktop token), require `isApiRequestAllowed`
 *   AND strict loopback-only Host & request URL hostname (blocking LAN IPs).
 */
export function isL5EngineApiRequestAllowed(request: Request): boolean {
  const desktopToken = process.env[DESKTOP_API_TOKEN_ENV];
  if (desktopToken !== undefined) {
    return isDesktopApiRequestAllowed(request, desktopToken);
  }
  if (!isApiRequestAllowed(request)) return false;
  const host = request.headers.get("host");
  if (!host) return false;
  try {
    const hostname = new URL(`http://${host}`).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    const requestHostname = new URL(request.url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return [hostname, requestHostname].every(
      (value) => value === "localhost" || value === "127.0.0.1" || value === "::1"
    );
  } catch {
    return false;
  }
}
