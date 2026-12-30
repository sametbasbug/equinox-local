// Pure shared IPC route policy; the renderer and authenticated backend use
// the same table. Native-only Brain web lifecycle actions stay separate.
// Explicit finite status projections. Paths cannot select arbitrary resources
// or fields, and are read-only under the existing authenticated IPC guard.
const PRESENTATION_VIEWS = new Map([
  ["/api/v1/presentation", "summary"], ["/api/v1/presentation/overview", "overview"],
  ["/api/v1/presentation/browser", "browser"], ["/api/v1/presentation/setup", "setup"],
  ["/api/v1/presentation/tasks", "tasks"], ["/api/v1/presentation/activity", "activity"],
  ["/api/v1/presentation/permissions", "permissions"],
]);
export function controlPresentationView(route) { return PRESENTATION_VIEWS.get(route) ?? null; }
const UI_READ_PATHS = new Set([
  ...PRESENTATION_VIEWS.keys(),
  "/api/v1/health", "/api/v1/status", "/api/v1/activity", "/api/v1/tasks", "/api/v1/assistant-task", "/api/v1/workspace/terminals", "/api/v1/workspace/skills", "/api/v1/workspace/connector-refresh",
  "/api/v1/onboarding", "/api/v1/doctor", "/api/v1/doctor/repairs",
  "/api/v1/config", "/api/v1/update", "/api/v1/turn-budget",
  "/api/v1/integrations/peekaboo", "/api/v1/integrations/telegram",
  "/api/v1/integrations/telegram/pair", "/api/v1/integrations/http-profiles",
  "/api/v1/files/import-settings", "/api/v1/plugins",
]);
const UI_WRITE_PATHS = {
  POST: new Set([
    "/api/v1/workspace/connector-refresh",

    "/api/v1/workspace/skills/preview", "/api/v1/workspace/skills/read", "/api/v1/workspace/skills/import", "/api/v1/workspace/skills/enable", "/api/v1/workspace/skills/remove",
    "/api/v1/workspace/assistant-project-context", "/api/v1/workspace/review", "/api/v1/workspace/terminal-output", "/api/v1/workspace/terminal-stop",
    "/api/v1/agent/pause", "/api/v1/agent/resume", "/api/v1/runtime/restart",
    "/api/v1/browser/agent/open", "/api/v1/doctor/repair", "/api/v1/update/check",
    "/api/v1/update/apply", "/api/v1/uninstall", "/api/v1/folder-picker",
    "/api/v1/onboarding/tunnel", "/api/v1/integrations/telegram/pair/start",
    "/api/v1/integrations/telegram/pair/confirm", "/api/v1/integrations/telegram/pair/cancel",
    "/api/v1/integrations/telegram/test", "/api/v1/integrations/telegram/disconnect",
    "/api/v1/integrations/http-profiles/test", "/api/v1/integrations/http-profiles/delete",
    "/api/v1/plugins/brain/connect", "/api/v1/plugins/brain/install", "/api/v1/plugins/brain/disconnect",
    "/api/v1/plugins/brain/search-access", "/api/v1/plugins/brain/sync", "/api/v1/plugins/brain/write-access", "/api/v1/plugins/brain/preferences", "/api/v1/plugins/brain/diagnostics", "/api/v1/plugins/brain/update/plan", "/api/v1/plugins/brain/update/apply", "/api/v1/plugins/brain/lifecycle-access", "/api/v1/plugins/brain/context-review", "/api/v1/plugins/brain/browser-lifecycle-access",
  ]),
  PUT: new Set([
    "/api/v1/config", "/api/v1/turn-budget", "/api/v1/browser/settings",
    "/api/v1/files/import-settings", "/api/v1/integrations/telegram/downloads",
    "/api/v1/integrations/telegram/remote-control", "/api/v1/integrations/telegram",
    "/api/v1/integrations/http-profiles/management", "/api/v1/integrations/http-profiles/profile",
  ]),
};

/** Renderer-accessible Control Center operations. */
export function allowedUiOperation(method, route) {
  if (method === "GET" && (UI_READ_PATHS.has(route) || /^\/api\/v1\/tasks\/task-[a-z0-9-]{6,80}$/u.test(route))) return true;
  if ((method === "POST" || method === "PUT") && UI_WRITE_PATHS[method].has(route)) return true;
  const match = /^\/api\/v1\/tasks\/task-[a-z0-9-]{6,80}(?:\/(complete|cancel|delete|continuation\/cancel|fresh-resume\/cancel|fresh-resume\/abandon|human-step\/resolve|steering|admission|worker|goal|schedule))?$/u.exec(route);
  return Boolean(match && ((method === "PUT" && !match[1]) || (method === "POST" && match[1])));
}

export function allowedDesktopUiOperation(method, route) {
  return allowedUiOperation(method,route) || (method === "POST" && (route === "/api/v1/plugins/brain/web/open" || route === "/api/v1/plugins/brain/web/stop"));
}
