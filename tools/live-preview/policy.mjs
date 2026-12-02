// Read-only policy of the live preview: the only calls the card may make through the bridge.
// Everything else is blocked before it reaches Home Assistant.
//
//   services: music_assistant.search, music_assistant.get_library, music_assistant.get_queue
//             (each only with return_response)
//   WS:       media_player/browse_media
//   proxy:    GET/HEAD of relative HA URLs (images), forwarded without any credentials

export const ALLOWED_SERVICES = Object.freeze({
  music_assistant: Object.freeze(["search", "get_library", "get_queue"]),
});

export const ALLOWED_WS = Object.freeze(["media_player/browse_media"]);

/** Keys a browse request may carry (besides `type`). */
const BROWSE_KEYS = new Set(["type", "entity_id", "media_content_id", "media_content_type"]);

/** Relative HA URL prefixes the server forwards (GET/HEAD only, no credentials). */
export const PROXY_PREFIXES = Object.freeze(["/api/", "/local/", "/media/", "/static/"]);

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isPlayerId = (value) => typeof value === "string" && /^media_player\.[a-z0-9_]+$/.test(value);

function deny(reason) {
  return { allowed: false, reason };
}

/** Checks a `hass.callService(domain, service, data, target, notifyOnError, returnResponse)` call. */
export function checkServiceCall(call) {
  if (!isObject(call)) return deny("malformed request");
  const { domain, service, data, target, returnResponse } = call;
  if (typeof domain !== "string" || typeof service !== "string") return deny("malformed request");
  const label = `${domain}.${service}`;
  const allowed = Object.hasOwn(ALLOWED_SERVICES, domain) && ALLOWED_SERVICES[domain].includes(service);
  if (!allowed) return deny(`${label} is not on the read-only allowlist`);
  if (returnResponse !== true) return deny(`${label} is only allowed with return_response`);
  if (data !== undefined && data !== null && !isObject(data)) return deny(`${label}: data must be an object`);
  if (service === "get_queue") {
    const ids = target?.entity_id === undefined ? [] : [].concat(target.entity_id);
    const extra = isObject(target) ? Object.keys(target).filter((k) => k !== "entity_id") : ["target"];
    if (ids.length === 0 || extra.length > 0 || !ids.every(isPlayerId)) {
      return deny(`${label} needs target.entity_id with media_player entities only`);
    }
  } else if (target !== undefined && target !== null && !(isObject(target) && Object.keys(target).length === 0)) {
    return deny(`${label} takes no target`);
  }
  return { allowed: true, label };
}

/** Checks a `hass.callWS(msg)` message. */
export function checkWsCommand(msg) {
  if (!isObject(msg) || typeof msg.type !== "string") return deny("malformed request");
  if (!ALLOWED_WS.includes(msg.type)) return deny(`WS ${msg.type} is not on the read-only allowlist`);
  const extra = Object.keys(msg).filter((k) => !BROWSE_KEYS.has(k));
  if (extra.length > 0) return deny(`WS ${msg.type}: unexpected keys ${extra.join(", ")}`);
  if (!isPlayerId(msg.entity_id)) return deny(`WS ${msg.type} needs a media_player entity_id`);
  return { allowed: true, label: `WS ${msg.type}` };
}

/** True when a request path may be forwarded to HA (GET/HEAD, relative HA URL). */
export function checkProxyRequest(method, path) {
  if (method !== "GET" && method !== "HEAD") return deny(`${method} is not forwarded`);
  if (typeof path !== "string" || !path.startsWith("/")) return deny("malformed path");
  if (path.includes("..") || path.includes("\\") || /%2e%2e|%5c/i.test(path)) return deny("path traversal");
  if (/^\/api\/websocket\b/.test(path)) return deny("websocket endpoint is not forwarded");
  if (!PROXY_PREFIXES.some((prefix) => path.startsWith(prefix))) return deny("not a relative HA URL");
  return { allowed: true, label: `proxy ${path.split("?")[0]}` };
}
