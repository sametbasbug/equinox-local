"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron = require("electron");
const { contextBridge, ipcRenderer } = electron;
const COMPANION_IDS = ["nyx", "hemera", "asteria", "selene"];
const isCompanionId = (value) => COMPANION_IDS.some(id => id === value);
// No Electron objects, event handles, generic IPC or arbitrary paths cross this boundary.
if (process.isMainFrame && location.protocol === "equinox:" && location.hostname === "control" && location.pathname === "/") {
    contextBridge.exposeInMainWorld("equinoxShell", Object.freeze({
        getLanguage: () => {
            const language = ipcRenderer.sendSync("equinox-shell:language-snapshot");
            return language === "tr" ? "tr" : language === "en" ? "en" : null;
        },
        pickFolder: () => ipcRenderer.invoke("equinox-shell:pick-folder"),
        openBrainVault: () => ipcRenderer.invoke("equinox-shell:open-brain-vault"),
        openBrainWeb: () => ipcRenderer.invoke("equinox-shell:brain-web-open"),
        stopBrainWeb: () => ipcRenderer.invoke("equinox-shell:brain-web-stop"),
        prepareBrainReview: (value) => ipcRenderer.invoke("equinox-shell:brain-review-prepare", value),
        appendBrainReview: (value) => ipcRenderer.invoke("equinox-shell:brain-review-append", value),
        cancelBrainReview: () => ipcRenderer.invoke("equinox-shell:brain-review-cancel"),
        prepareAssistantDraft: (projectId = null) => ipcRenderer.invoke("equinox-shell:assistant-draft-prepare", projectId),
        appendAssistantDraft: (value) => ipcRenderer.invoke("equinox-shell:assistant-draft-append", value),
        cancelAssistantDraft: () => ipcRenderer.invoke("equinox-shell:assistant-draft-cancel"),
        copyText: (value) => ipcRenderer.invoke("equinox-shell:copy-text", value),
        returnToTask: (taskId, checkpointRevision) => ipcRenderer.invoke("equinox-shell:task-return", { taskId, checkpointRevision }),
        getCommandHistory: () => ipcRenderer.invoke("equinox-shell:command-history-status"),
        setCommandHistory: (value) => {
            if (typeof value !== "boolean")
                return Promise.reject(new Error("Invalid history preference."));
            return ipcRenderer.invoke("equinox-shell:command-history-enable", value);
        },
        clearCommandHistory: () => ipcRenderer.invoke("equinox-shell:command-history-clear"),
        getAssistantHome: () => ipcRenderer.sendSync("equinox-shell:assistant-home-snapshot") === "type" ? "type" : "portrait",
        setAssistantHome: (value) => {
            if (value !== "portrait" && value !== "type")
                return Promise.reject(new Error("Unsupported Assistant home."));
            return ipcRenderer.invoke("equinox-shell:assistant-home", value);
        },
        getChatIdentity: () => ipcRenderer.invoke("equinox-shell:chat-identity"),
        setChatAgentName: (value) => ipcRenderer.invoke("equinox-shell:chat-agent-name", value),
        chooseChatAvatar: () => ipcRenderer.invoke("equinox-shell:chat-avatar-choose"),
        removeChatAvatar: () => ipcRenderer.invoke("equinox-shell:chat-avatar-remove"),
        getCompanionId: () => {
            const id = ipcRenderer.sendSync("equinox-shell:companion-snapshot");
            return isCompanionId(id) ? id : "nyx";
        },
        setChatAccent: (value) => ipcRenderer.invoke("equinox-shell:chat-accent", value),
        setCompanionId: (id) => {
            if (!isCompanionId(id))
                return Promise.resolve(false);
            return ipcRenderer.invoke("equinox-shell:companion-select", id);
        },
        onCompanionChanged: (callback) => {
            if (typeof callback !== "function")
                return () => { };
            const listener = (_event, id) => {
                if (isCompanionId(id))
                    callback(id);
            };
            ipcRenderer.on("equinox-shell:companion-changed", listener);
            return () => ipcRenderer.removeListener("equinox-shell:companion-changed", listener);
        },
        onCompanionWorkspaceRequest: (callback) => {
            if (typeof callback !== "function")
                return () => { };
            const listener = (_event, destination) => {
                if (destination === "chat" || destination === "control-center")
                    callback(destination);
            };
            ipcRenderer.on("equinox-shell:companion-workspace", listener);
            return () => ipcRenderer.removeListener("equinox-shell:companion-workspace", listener);
        },
        setAppearance: (value) => {
            if (value === "system" || value === "light" || value === "dark") {
                void ipcRenderer.invoke("equinox-shell:appearance", value).catch(() => { });
            }
        },
        requestJson: (request) => ipcRenderer.invoke("equinox-shell:control-request", request),
        assistantTabs: (value) => ipcRenderer.invoke("equinox-shell:assistant-tabs", value),
        assistantPresentation: (active = true, readinessOnly = false) => ipcRenderer.invoke("equinox-shell:assistant-presentation", active, readinessOnly),
        assistantPresentationAct: (value) => {
            const action = value && typeof value === "object" ? value.action : undefined;
            if (action?.kind === "send" && action.projectId !== undefined && !navigator.userActivation?.isActive)
                return Promise.resolve({ outcome: "refused", reason: "project-send-user-gesture" });
            return ipcRenderer.invoke("equinox-shell:assistant-presentation-act", value);
        },
        assistantNativeMenu: (value) => {
            const request = value && typeof value === "object" ? value : null;
            // Native account choices include file pickers, preference writes and
            // separate explicit commits. Never let a synthetic shell event admit them.
            if (request?.kind === "account" && request.operation === "select" && !navigator.userActivation?.isActive)
                return Promise.resolve({ outcome: "refused", reason: "account-menu-user-activation-required" });
            return ipcRenderer.invoke("equinox-shell:assistant-native-menu", value);
        },
        assistantSidebarAction: (value) => {
            const operation = value && typeof value === "object" ? value.operation : undefined;
            if (operation !== "recover" && !navigator.userActivation?.isActive)
                return Promise.resolve({ outcome: "refused", reason: "sidebar-user-gesture" });
            return ipcRenderer.invoke("equinox-shell:assistant-sidebar-action", value);
        },
        assistantTemporarySend: (value) => navigator.userActivation?.isActive ? ipcRenderer.invoke("equinox-shell:assistant-temporary-send", value) : Promise.resolve({ outcome: "refused" }),
        assistantModeSwitch: (value) => navigator.userActivation?.isActive ? ipcRenderer.invoke("equinox-shell:assistant-mode-switch", value) : Promise.resolve({ outcome: "refused" }),
        assistantTemporaryOpen: (value) => navigator.userActivation?.isActive ? ipcRenderer.invoke("equinox-shell:assistant-temporary-open", value) : Promise.resolve({ outcome: "refused" }),
        assistantProjectSources: (value) => {
            const operation = value && typeof value === "object" ? value.operation : undefined;
            if (operation !== "recover" && !navigator.userActivation?.isActive)
                return Promise.resolve({ outcome: "refused", reason: "project-source-user-gesture" });
            return ipcRenderer.invoke("equinox-shell:assistant-project-sources", value);
        },
        assistantHistoryCatalogueOpen: (value) => navigator.userActivation?.isActive ? ipcRenderer.invoke("equinox-shell:assistant-history-catalogue-open", value) : Promise.resolve({ outcome: "refused", reason: "sidebar-history-user-gesture" }),
        assistantSidebarLoadMore: (value) => navigator.userActivation?.isActive ? ipcRenderer.invoke("equinox-shell:assistant-sidebar-load-more", value) : Promise.resolve({ outcome: "refused", reason: "sidebar-history-user-gesture" }),
        assistantWorkspace: (value) => navigator.userActivation?.isActive ? ipcRenderer.invoke("equinox-shell:assistant-workspace", value) : Promise.resolve({ outcome: "refused", reason: "workspace-user-gesture" }),
        assistantWorkTest: (value) => navigator.userActivation?.isActive ? ipcRenderer.invoke("equinox-shell:assistant-work-test", value) : Promise.resolve({ outcome: "refused", reason: "work-test-user-gesture" }),
        assistantProjectCreate: (value) => {
            const operation = value && typeof value === "object" ? value.operation : undefined;
            if (operation !== "recover" && !navigator.userActivation?.isActive)
                return Promise.resolve({ outcome: "refused", reason: "project-create-user-gesture" });
            return ipcRenderer.invoke("equinox-shell:assistant-project-create", value);
        },
        assistantProjectMenu: (value) => {
            const operation = value && typeof value === "object" ? value.operation : undefined;
            if (operation !== "recover" && !navigator.userActivation?.isActive)
                return Promise.resolve({ outcome: "refused", reason: "project-menu-user-gesture" });
            return ipcRenderer.invoke("equinox-shell:assistant-project-menu", value);
        },
        assistantSidebarProject: (value) => navigator.userActivation?.isActive ? ipcRenderer.invoke("equinox-shell:assistant-sidebar-project", value) : Promise.resolve({ outcome: "refused", reason: "sidebar-project-user-gesture" }),
        assistantTranscriptActions: (value) => {
            if (!navigator.userActivation?.isActive)
                return Promise.resolve({ outcome: "refused", reason: "transcript-user-gesture" });
            return ipcRenderer.invoke("equinox-shell:assistant-transcript-actions", value);
        },
        assistantAttachment: (value) => {
            // A file chooser/upload/removal/send must originate in a real local UI
            // gesture; acknowledgement only retires an already confirmed receipt.
            const operation = value && typeof value === "object" ? value.operation : undefined;
            if (operation !== "acknowledge" && !navigator.userActivation?.isActive)
                return Promise.resolve({ outcome: "refused", reason: "attachment-user-gesture" });
            return ipcRenderer.invoke("equinox-shell:assistant-attachment", value);
        },
        assistantAccountShortcut: (value) => navigator.userActivation?.isActive ?
            ipcRenderer.invoke("equinox-shell:assistant-account-shortcut", value) : Promise.resolve({ outcome: "refused", reason: "account-shortcut-user-activation-required" }),
        assistantAccountText: (value) => navigator.userActivation?.isActive ?
            ipcRenderer.invoke("equinox-shell:assistant-account-text", value) : Promise.resolve({ outcome: "refused", reason: "account-text-user-activation-required" }),
        assistantAccountPluginTool: (value) => navigator.userActivation?.isActive ?
            ipcRenderer.invoke("equinox-shell:assistant-account-plugin-tool", value) : Promise.resolve({ outcome: "refused", reason: "account-plugin-tool-user-activation-required" }),
        assistantAccountPrivacy: (value) => ipcRenderer.invoke("equinox-shell:assistant-account-privacy", value),
        assistantSignIn: (value) => ipcRenderer.invoke("equinox-shell:assistant-sign-in", value),
        assistantDraftPresence: (value) => ipcRenderer.invoke("equinox-shell:assistant-draft-presence", value),
        assistantPresentationReconcile: (value) => ipcRenderer.invoke("equinox-shell:assistant-presentation-reconcile", value),
        onAssistantTabs: (callback) => {
            if (typeof callback !== "function")
                return () => { };
            const listener = (_event, value) => callback(value);
            ipcRenderer.on("equinox-shell:assistant-tabs", listener);
            return () => ipcRenderer.removeListener("equinox-shell:assistant-tabs", listener);
        },
        setEmbeddedChatBounds: (bounds, expectedTabId = null) => ipcRenderer.invoke("equinox-shell:embedded-chat-layout", bounds, expectedTabId),
        retryEmbeddedChat: () => ipcRenderer.invoke("equinox-shell:embedded-chat-retry"),
        onEmbeddedChatStatus: (callback) => {
            if (typeof callback !== "function")
                return () => { };
            const listener = (_event, value) => {
                if (value === "loading" || value === "ready" || value === "offline" || value === "failed")
                    callback(value);
            };
            ipcRenderer.on("equinox-shell:embedded-chat-status", listener);
            return () => ipcRenderer.removeListener("equinox-shell:embedded-chat-status", listener);
        },
        onAssistantConversationChanged: (callback) => {
            if (typeof callback !== "function")
                return () => { };
            const listener = (_event, value) => callback(value);
            ipcRenderer.on("equinox-shell:assistant-conversation-changed", listener);
            return () => ipcRenderer.removeListener("equinox-shell:assistant-conversation-changed", listener);
        },
        onNativeTurnBudget: (callback) => {
            if (typeof callback !== "function")
                return () => { };
            const listener = (_event, value) => {
                if (value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 120 * 60_000))
                    callback(value);
            };
            ipcRenderer.on("equinox-shell:native-turn-budget", listener);
            return () => ipcRenderer.removeListener("equinox-shell:native-turn-budget", listener);
        },
        requestEmbeddedChatMicrophone: () => ipcRenderer.invoke("equinox-shell:embedded-chat-microphone"),
        setLanguage: (language) => {
            if (language === "en" || language === "tr") {
                void ipcRenderer.invoke("equinox-shell:language", language).catch(() => { });
            }
        },
    }));
}
