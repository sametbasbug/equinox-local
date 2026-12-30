import { deriveEquinoxLocalPresentationState } from "./equinox-local-presentation-state.js";
import type { ControlPresentationView } from "./equinox-local-control-routes.mjs";

type View = ControlPresentationView | "full";
type Row = Record<string, any>;
type Context = "agent" | "user";
type BrowserUser = { ready: boolean; consentAccepted: boolean; controlEnabled: boolean };
type Options = {
  browserSnapshot: () => Row;
  settingsConnectionId: (context: Context) => string | null | undefined;
  readBrowserSettings: (context: Context, expectedConnectionId: string) => Promise<Row>;
  readAgentBrowser: () => Promise<Row>;
  readHealth: () => Promise<Row>;
  readOnboarding: (browser: BrowserUser | null, reconcile: boolean) => Promise<Row>;
  readTasks: (includeIndex: boolean) => Promise<{ facts: Row[]; index?: Row[] }>;
  readTurnBudget: () => Promise<Row>;
  turnBudgetSnapshot: () => Row;
  readAdmission: () => Promise<Row>;
  readActivity: () => Promise<unknown>;
  baseStatus: () => Row;
  nativeChatStatus: () => Row;
  capabilities: () => Row;
};

/** One current observation for every shell projection. Presentation is always
 * derived from the same authoritative health/control/task facts; expensive
 * view-specific reads are demanded only by the surface displaying them. */
export function createControlStatusReader(options: Options) {
  async function read(view: View) {
    const full = view === "full";
    const browserView = full || view === "browser";
    const overview = view === "overview";
    const setup = view === "setup";
    const taskView = view === "tasks";
    const permissions = view === "permissions";
    const browser = options.browserSnapshot();
    const settingsIds = { agent: options.settingsConnectionId("agent"), user: options.settingsConnectionId("user") };
    const settingsReads: Partial<Record<Context, Promise<Row | null>>> = {};
    const settingsFor = (context: Context): Promise<Row | null> => settingsReads[context] ??= (async () => {
      const id = settingsIds[context];
      if (!id) return null;
      try {
        const result = await options.readBrowserSettings(context, id);
        return options.settingsConnectionId(context) === id ? result : null;
      }
      catch { return null; } // Older/disconnected extension: no verified settings.
    })();
    const admittedSettings = (context: Context, settings: Row | null) =>
      settings && settingsIds[context] && options.settingsConnectionId(context) === settingsIds[context] ? settings : null;
    const browserUser = (observed: Row | null): BrowserUser => {
      const settings = admittedSettings("user", observed);
      return { ready: Boolean(options.browserSnapshot().contexts?.user?.ready),
        consentAccepted: settings?.consentAccepted === true, controlEnabled: settings?.enabled === true };
    };
    const onboardingRead = async () => {
      if (browserView || setup) return options.readOnboarding(browserUser(await settingsFor("user")), true);
      // Completed onboarding needs no browser probe. Incomplete managed setup
      // still reconciles against the exact Your Browser connection, even if
      // the window was hidden while the user completed the required steps.
      const stored = await options.readOnboarding(null, false);
      if (stored.available === true && stored.setupComplete !== true) {
        return options.readOnboarding(browserUser(await settingsFor("user")), true);
      }
      return stored;
    };
    const [health, tasks, onboarding, observedAgentSettings, agentBrowser, turnBudget, activity] = await Promise.all([
      options.readHealth(), options.readTasks(taskView), onboardingRead(),
      browserView || overview ? settingsFor("agent") : Promise.resolve(null),
      browserView ? options.readAgentBrowser()
        : overview && !browser.contexts?.agent?.ready ? Promise.resolve().then(options.readAgentBrowser).catch(() => null) : Promise.resolve(null),
      full ? options.readTurnBudget() : permissions ? options.turnBudgetSnapshot() : null,
      view === "activity" ? Promise.resolve().then(options.readActivity).catch(() => undefined) : undefined,
    ]);
    // A status read always keeps the exact owner current. The existing global
    // Turn Budget observer probes provider identity once per cadence; passive
    // UI settings display its current snapshot, not a second browser probe.
    const observedUserSettings = settingsReads.user ? await settingsReads.user : null;
    const admission = full ? await options.readAdmission()
      : taskView || permissions ? await Promise.resolve().then(options.readAdmission).catch(() => null) : null;
    // Observe readiness again after optional view-specific work. Replaced
    // Browser connections cannot inherit settings from the earlier identity.
    const currentBrowser = options.browserSnapshot();
    const agentSettings = admittedSettings("agent", observedAgentSettings);
    const userSettings = admittedSettings("user", observedUserSettings);
    const contextStatus = (context: Context, settings: Row | null) => ({
      ready: Boolean(currentBrowser.contexts?.[context]?.ready),
      connectedAt: currentBrowser.contexts?.[context]?.connectedAt ?? null,
      settingsConnectionId: settings ? settingsIds[context] ?? null : null,
      extensionVersion: currentBrowser.contexts?.[context]?.extension?.extensionVersion ?? null,
      consentAccepted: typeof settings?.consentAccepted === "boolean" ? settings.consentAccepted : null,
      controlEnabled: typeof settings?.enabled === "boolean" ? settings.enabled : null,
      agentCursorEnabled: typeof settings?.agentCursorEnabled === "boolean" ? settings.agentCursorEnabled : null,
      agentCursorName: typeof settings?.agentCursorName === "string" ? settings.agentCursorName : null,
    });
    const browserStatus = {
      active: Boolean(currentBrowser.active), ready: Boolean(currentBrowser.ready), connectedAt: currentBrowser.connectedAt ?? null,
      extensionVersion: currentBrowser.extension?.extensionVersion ?? null,
      consentAccepted: typeof userSettings?.consentAccepted === "boolean" ? userSettings.consentAccepted : null,
      consentVersion: Number.isInteger(userSettings?.consentVersion) ? userSettings!.consentVersion : null,
      requiredConsentVersion: Number.isInteger(userSettings?.requiredConsentVersion) ? userSettings!.requiredConsentVersion : null,
      controlEnabled: typeof userSettings?.enabled === "boolean" ? userSettings.enabled : null,
      agentCursorEnabled: typeof userSettings?.agentCursorEnabled === "boolean" ? userSettings.agentCursorEnabled : null,
      agentCursorName: typeof userSettings?.agentCursorName === "string" ? userSettings.agentCursorName : null,
      nativeHostConnected: Boolean(userSettings?.nativeHostConnected ?? currentBrowser.ready),
      localConnected: Boolean(userSettings?.localConnected ?? currentBrowser.ready), defaultTarget: "agent",
      agentBrowser, contexts: { agent: contextStatus("agent", agentSettings), user: contextStatus("user", userSettings) },
    };
    const status = {
      ...options.baseStatus(),
      health: { state: health.state, evaluatedAt: health.evaluatedAt, recentEventCount: health.recentEventCount, reasonCount: health.reasons.length },
      browser: browserStatus,
      ...(turnBudget ? { turnBudget } : {}),
      ...(full || taskView || permissions ? { taskAdmission: admission } : {}),
      ...(full || taskView ? { nativeChat: options.nativeChatStatus() } : {}),
      ...(full ? { capabilities: options.capabilities() } : {}),
    };
    // Omit browser flags, not falsely disconnected values, on an already
    // complete setup that was inspected without live Browser settings.
    const { browserConnected: _connected, browserConsentAccepted: _consent, browserControlEnabled: _control, ...storedOnboarding } = onboarding;
    const publicOnboarding = (browserView || setup || settingsReads.user) && settingsIds.user === options.settingsConnectionId("user")
      ? onboarding : storedOnboarding;
    const { browser: _browser, ...common } = status;
    return {status: { ...(browserView || overview || setup ? status : common), onboarding: publicOnboarding,
      presentation: deriveEquinoxLocalPresentationState({ status, tasks: tasks.facts, onboarding })},
      ...(taskView ? { tasks: tasks.index ?? [] } : {}),
      ...(view === "activity" && activity !== undefined ? { activity } : {}),
    };
  }
  return { read };
}
