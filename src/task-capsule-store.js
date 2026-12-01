import { cloneSteering, normalizeSteering, steeringPending, steeringBlocked, steeringUncertain, enqueueSteering, decideSteering, reserveSteering, settleSteering, cancelQueuedSteering } from "./task-steering.js";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { readBoundedNormalFile } from "./equinox-local-safe-file.js";
export const TASK_CAPSULE_SCHEMA_VERSION = 1;
export const TASK_CAPSULE_STATUSES = Object.freeze(["active", "completed", "cancelled"]);
export const TASK_CAPSULE_ERROR_CODES = Object.freeze({
    revisionConflict: "TASK_CAPSULE_REVISION_CONFLICT",
    notFound: "TASK_CAPSULE_NOT_FOUND",
    terminalRequired: "TASK_CAPSULE_TERMINAL_REQUIRED",
});
const STATUS_SET = new Set(TASK_CAPSULE_STATUSES);
const CONTINUATION_STATUS_SET = new Set(["armed", "delivering", "delivered", "cancelled", "expired", "failed"]);
const FRESH_RESUME_STATUS_SET = new Set(["prepared", "creating", "confirmed", "cancelled", "ambiguous"]);
const DEFAULT_MAX_RETAINED = 50;
const DEFAULT_MAX_STATE_BYTES = 256 * 1024;
const MAX_TTL_MINUTES = 60;
const REFERENCE_TYPES = new Set(["project", "branch", "commit", "file", "url", "note"]);
function iso(now) { return new Date(now).toISOString(); }
function bytes(value) { return Buffer.byteLength(value, "utf8"); }
function boundedText(value, { label, maxChars = null, maxBytes = null, allowEmpty = false }) {
    if (typeof value !== "string")
        throw new Error(`${label} must be text.`);
    if (/\0|[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))
        throw new Error(`${label} contains unsupported control characters.`);
    const normalized = value.replace(/\r\n?/gu, "\n").trim();
    if (!allowEmpty && !normalized)
        throw new Error(`${label} cannot be empty.`);
    if (maxChars !== null && normalized.length > maxChars)
        throw new Error(`${label} exceeds ${maxChars} characters.`);
    if (maxBytes !== null && bytes(normalized) > maxBytes)
        throw new Error(`${label} exceeds ${maxBytes} bytes.`);
    return normalized;
}
function normalizeItems(value, label) {
    const limit = label === "completed" ? 128 : 64;
    if (!Array.isArray(value) || value.length > limit)
        throw new Error(`${label} must be an array with at most ${limit} items; explicitly consolidate the snapshot before exceeding the bound.`);
    return value.map((item, index) => boundedText(item, { label: `${label}[${index}]`, maxBytes: 1024 }));
}
function normalizeReferences(value = []) {
    if (!Array.isArray(value) || value.length > 32)
        throw new Error("references must be an array with at most 32 items.");
    return value.map((item, index) => {
        if (!item || typeof item !== "object" || Array.isArray(item))
            throw new Error(`references[${index}] must be an object.`);
        if (Object.keys(item).some((key) => !["type", "label", "value"].includes(key)))
            throw new Error(`references[${index}] contains an unsupported field.`);
        if (!REFERENCE_TYPES.has(item.type))
            throw new Error(`references[${index}].type is unsupported.`);
        const label = boundedText(item.label, { label: `references[${index}].label`, maxChars: 120 });
        const valueText = boundedText(item.value, { label: `references[${index}].value`, maxBytes: 2048 });
        if (item.type === "file" && (path.isAbsolute(valueText) || valueText.split(/[\\/]/u).includes("..")))
            throw new Error(`references[${index}].value must be a safe relative file reference.`);
        if (item.type === "url") {
            let parsed;
            try {
                parsed = new URL(valueText);
            }
            catch {
                throw new Error(`references[${index}].value must be a valid HTTPS URL.`);
            }
            if (parsed.protocol !== "https:")
                throw new Error(`references[${index}].value must use HTTPS.`);
        }
        return { type: item.type, label, value: valueText };
    });
}
function normalizeSnapshot(input) {
    if (!input || typeof input !== "object" || Array.isArray(input))
        throw new Error("Task checkpoint input must be an object.");
    return {
        title: boundedText(input.title, { label: "title", maxChars: 160 }),
        objective: boundedText(input.objective, { label: "objective", maxBytes: 12 * 1024 }),
        ...(input.context === undefined ? {} : { context: boundedText(input.context, { label: "working context", maxBytes: 8192, allowEmpty: true }) }),
        completed: normalizeItems(input.completed ?? [], "completed"),
        next: normalizeItems(input.next ?? [], "next"),
        references: normalizeReferences(input.references ?? []),
    };
}
function normalizePlanSteps(value) {
    if (!Array.isArray(value) || value.length > 16)
        throw new Error("A task plan accepts at most 16 steps.");
    const ids = new Set();
    let active = 0;
    return value.map((raw, index) => {
        if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some(k => !["id", "title", "status", "detail"].includes(k)))
            throw new Error("Invalid task plan step.");
        const id = raw.id;
        if (typeof id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/u.test(id) || ids.has(id))
            throw new Error("Task plan step IDs must be unique and stable.");
        ids.add(id);
        const status = raw.status;
        if (!["pending", "in_progress", "done", "blocked"].includes(status))
            throw new Error("Task plan step status is invalid.");
        if (status === "in_progress" && ++active > 1)
            throw new Error("Only one task plan step may be in progress.");
        return { id, title: boundedText(raw.title, { label: "plan step " + (index + 1), maxChars: 120, maxBytes: 360 }), status,
            ...(raw.detail === undefined ? {} : { detail: boundedText(raw.detail, { label: "plan detail", maxChars: 240, maxBytes: 720, allowEmpty: true }) }) };
    });
}
function normalizeStoredPlan(value) {
    if (value === undefined)
        return undefined;
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("Stored task plan is invalid.");
    const plan = value;
    if (!Number.isSafeInteger(plan.revision) || plan.revision < 1 || typeof plan.updatedAt !== "string" || !Number.isFinite(Date.parse(plan.updatedAt)))
        throw new Error("Stored task plan revision or timestamp is invalid.");
    return { revision: plan.revision, updatedAt: plan.updatedAt, steps: normalizePlanSteps(plan.steps) };
}
function cloneTaskPlan(plan) {
    return plan ? { revision: plan.revision, updatedAt: plan.updatedAt, steps: plan.steps.map(step => ({ ...step })) } : undefined;
}
function normalizeHumanStepRequest(value) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("Human step request is invalid.");
    const input = value;
    const command = input.command;
    // This is a human-readable command, never an execution request. Preserve
    // the exact text rather than trimming shell syntax or heredoc whitespace.
    if (command !== undefined && (typeof command !== "string" || !command.trim() || Buffer.byteLength(command, "utf8") > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(command)))
        throw new Error("Human step command is invalid or too large.");
    const projectId = input.projectId === undefined ? undefined : boundedText(input.projectId, { label: "human step project", maxChars: 100, maxBytes: 300 });
    const workingDirectory = input.workingDirectory === undefined ? undefined : boundedText(input.workingDirectory, { label: "human step working directory", maxBytes: 1024 });
    if (command && (!projectId || !workingDirectory))
        throw new Error("A command requires an explicitly approved project and working directory.");
    if (workingDirectory && !projectId)
        throw new Error("A working directory requires an approved project.");
    return { purpose: boundedText(input.purpose, { label: "human step purpose", maxChars: 160, maxBytes: 480 }),
        instructions: boundedText(input.instructions, { label: "human step instructions", maxBytes: 2048 }),
        ...(command ? { command } : {}), ...(projectId ? { projectId } : {}), ...(workingDirectory ? { workingDirectory } : {}) };
}
function normalizeStoredHumanStep(value) {
    if (value === undefined)
        return undefined;
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("Stored human step is invalid.");
    const step = value;
    if (typeof step.stepId !== "string" || !/^step-[a-z0-9-]{6,80}$/u.test(step.stepId) || !["open", "done", "skipped", "cancelled"].includes(step.status) ||
        typeof step.requestedAt !== "string" || !Number.isFinite(Date.parse(step.requestedAt)))
        throw new Error("Stored human step identity is invalid.");
    const base = { ...normalizeHumanStepRequest(step), stepId: step.stepId, status: step.status, requestedAt: step.requestedAt };
    if (step.status === "open") {
        if (step.resolvedAt !== undefined || step.resolutionSource !== undefined || step.note !== undefined)
            throw new Error("An open human step cannot have a resolution.");
        return base;
    }
    if (typeof step.resolvedAt !== "string" || !Number.isFinite(Date.parse(step.resolvedAt)))
        throw new Error("Stored human step resolution timestamp is invalid.");
    if (step.status !== "cancelled" && step.resolutionSource !== "local" && step.resolutionSource !== "telegram")
        throw new Error("Human step completion requires a human source.");
    if (step.resolutionSource !== undefined && !["local", "telegram"].includes(step.resolutionSource))
        throw new Error("Stored human step source is invalid.");
    return { ...base, resolvedAt: step.resolvedAt, ...(step.resolutionSource ? { resolutionSource: step.resolutionSource } : {}),
        ...(step.note === undefined ? {} : { note: boundedText(step.note, { label: "human step note", maxBytes: 2048, allowEmpty: true }) }) };
}
function normalizeTaskId(value) {
    if (typeof value !== "string" || !/^task-[a-z0-9-]{6,80}$/u.test(value))
        throw new Error("Task id is invalid.");
    return value;
}
function revisionConflict(expectedRevision, currentRevision) {
    const error = new Error(`Task Capsule changed since revision ${expectedRevision}; current revision is ${currentRevision}. Refresh the task before saving.`);
    error.code = TASK_CAPSULE_ERROR_CODES.revisionConflict;
    return error;
}
function assertExpectedChatGptConversationUrl(canonicalUrl, conversationId, label) {
    const parsed = new URL(canonicalUrl);
    if (parsed.protocol !== "https:" || parsed.hostname !== "chatgpt.com")
        throw new Error(`${label} must be a chatgpt.com HTTPS URL.`);
    const match = parsed.pathname.match(/^\/(?:g\/[A-Za-z0-9_-]{8,160}\/)?c\/([A-Za-z0-9-]{8,160})\/?$/u);
    if (parsed.username || parsed.password || parsed.port || parsed.search || parsed.hash || match?.[1] !== conversationId) {
        throw new Error(`${label} must identify the exact ChatGPT conversation without URL credentials, port, query or fragment.`);
    }
}
function normalizeContinuationTarget(value) {
    if (value === null || value === undefined)
        return null;
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("Auto Continue target must be an object.");
    const browserContext = value.browserContext;
    if (!["agent", "user", "native"].includes(browserContext))
        throw new Error("Auto Continue browser context is invalid.");
    if (!["task-tab", "pinned"].includes(value.mode))
        throw new Error("Auto Continue target mode is invalid.");
    if (!Number.isInteger(value.tabId) || value.tabId < 1)
        throw new Error("Auto Continue target tab id is invalid.");
    const browserInstanceId = boundedText(value.browserInstanceId, { label: "browserInstanceId", maxChars: 128 });
    const conversationId = boundedText(value.conversationId, { label: "conversationId", maxChars: 160 });
    if (!/^[A-Za-z0-9-]{8,160}$/u.test(conversationId))
        throw new Error("Auto Continue conversation id is invalid.");
    const canonicalUrl = boundedText(value.canonicalUrl, { label: "canonicalUrl", maxChars: 500 });
    assertExpectedChatGptConversationUrl(canonicalUrl, conversationId, "Auto Continue canonical URL");
    const title = boundedText(value.title || "ChatGPT", { label: "target title", maxChars: 200 });
    const userEpoch = boundedText(value.userEpoch, { label: "userEpoch", maxChars: 200 });
    const assistantTurnKey = boundedText(value.assistantTurnKey, { label: "assistantTurnKey", maxChars: 200 });
    if (!Number.isInteger(value.autoContinueVersion) || value.autoContinueVersion < 1 || value.autoContinueVersion > 100)
        throw new Error("Auto Continue capability version is invalid.");
    return { browserContext, browserInstanceId, mode: value.mode, tabId: value.tabId, conversationId, canonicalUrl, title, userEpoch, assistantTurnKey, autoContinueVersion: value.autoContinueVersion };
}
function normalizeFreshResumeSource(value) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("Fresh Chat Resume source must be an object.");
    const browserContext = value.browserContext;
    if (!["agent", "user", "native"].includes(browserContext))
        throw new Error("Fresh Chat Resume browser context is invalid.");
    if (!["task-tab", "pinned"].includes(value.mode))
        throw new Error("Fresh Chat Resume source mode is invalid.");
    if (!Number.isInteger(value.tabId) || value.tabId < 1)
        throw new Error("Fresh Chat Resume source tab id is invalid.");
    const browserInstanceId = boundedText(value.browserInstanceId, { label: "fresh resume browserInstanceId", maxChars: 128 });
    const conversationId = boundedText(value.conversationId, { label: "fresh resume conversationId", maxChars: 160 });
    if (!/^[A-Za-z0-9-]{8,160}$/u.test(conversationId))
        throw new Error("Fresh Chat Resume source conversation id is invalid.");
    const canonicalUrl = boundedText(value.canonicalUrl, { label: "fresh resume canonicalUrl", maxChars: 500 });
    assertExpectedChatGptConversationUrl(canonicalUrl, conversationId, "Fresh Chat Resume source URL");
    const title = boundedText(value.title || "ChatGPT", { label: "fresh resume source title", maxChars: 200 });
    const userEpoch = boundedText(value.userEpoch, { label: "fresh resume userEpoch", maxChars: 200 });
    const assistantTurnKey = boundedText(value.assistantTurnKey, { label: "fresh resume assistantTurnKey", maxChars: 200 });
    if (!Number.isInteger(value.freshChatResumeVersion) || value.freshChatResumeVersion < 1 || value.freshChatResumeVersion > 100)
        throw new Error("Fresh Chat Resume capability version is invalid.");
    return { browserContext, browserInstanceId, mode: value.mode, tabId: value.tabId, conversationId, canonicalUrl, title, userEpoch, assistantTurnKey, freshChatResumeVersion: value.freshChatResumeVersion };
}
function normalizeChatBinding(value) {
    if (value === null || value === undefined)
        return null;
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("Chat binding must be an object.");
    const browserContext = value.browserContext;
    if (!["agent", "user", "native"].includes(browserContext))
        throw new Error("Chat binding browser context is invalid.");
    const browserInstanceId = boundedText(value.browserInstanceId, { label: "chat binding browserInstanceId", maxChars: 128 });
    if (!Number.isInteger(value.tabId) || value.tabId < 1)
        throw new Error("Chat binding tab id is invalid.");
    const conversationId = boundedText(value.conversationId, { label: "chat binding conversationId", maxChars: 160 });
    if (!/^[A-Za-z0-9-]{8,160}$/u.test(conversationId))
        throw new Error("Chat binding conversation id is invalid.");
    const canonicalUrl = boundedText(value.canonicalUrl, { label: "chat binding canonicalUrl", maxChars: 500 });
    assertExpectedChatGptConversationUrl(canonicalUrl, conversationId, "Chat binding URL");
    return { browserContext, browserInstanceId, tabId: value.tabId, conversationId, canonicalUrl };
}
function normalizeFreshResumeDestination(value, source = null) {
    const binding = normalizeChatBinding(value);
    if (!binding)
        throw new Error("Fresh Chat Resume destination is required.");
    if (source && (binding.browserContext !== source.browserContext || binding.browserInstanceId !== source.browserInstanceId)) {
        throw new Error("Fresh Chat Resume destination must stay in the source browser context and instance.");
    }
    return binding;
}
function normalizeHumanAttachments(value = []) {
    if (!Array.isArray(value) || value.length > 4)
        throw new Error("Task human input attachments must contain at most 4 items.");
    return value.map((item, index) => {
        if (!item || typeof item !== "object" || Array.isArray(item))
            throw new Error(`Task human input attachment ${index} must be an object.`);
        const attachmentId = boundedText(item.attachmentId, { label: `human attachment ${index} id`, maxChars: 120 });
        if (!/^tgatt-[a-z0-9-]{6,100}$/u.test(attachmentId))
            throw new Error(`Task human input attachment ${index} id is invalid.`);
        if (!["photo", "document"].includes(item.kind))
            throw new Error(`Task human input attachment ${index} kind is invalid.`);
        const fileName = boundedText(item.fileName, { label: `human attachment ${index} filename`, maxChars: 255 });
        if (path.basename(fileName) !== fileName || fileName === "." || fileName === ".." || fileName.includes("\0"))
            throw new Error(`Task human input attachment ${index} filename is invalid.`);
        const mimeType = boundedText(item.mimeType || "application/octet-stream", { label: `human attachment ${index} mime type`, maxChars: 200 });
        if (!Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > 20 * 1024 * 1024)
            throw new Error(`Task human input attachment ${index} size is invalid.`);
        const sha256 = boundedText(item.sha256, { label: `human attachment ${index} sha256`, maxChars: 64 });
        if (!/^[a-f0-9]{64}$/u.test(sha256))
            throw new Error(`Task human input attachment ${index} sha256 is invalid.`);
        const storagePath = boundedText(item.storagePath, { label: `human attachment ${index} storage path`, maxChars: 4096 });
        if (!path.isAbsolute(storagePath) || storagePath.includes("\0"))
            throw new Error(`Task human input attachment ${index} storage path is invalid.`);
        return { attachmentId, kind: item.kind, fileName, mimeType, bytes: item.bytes, sha256, storagePath };
    });
}
function normalizeHumanInput(value) {
    if (value === null || value === undefined)
        return null;
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new Error("Task human input must be an object.");
    const inputId = boundedText(value.inputId, { label: "human input id", maxChars: 120 });
    if (!/^input-[a-z0-9-]{6,100}$/u.test(inputId))
        throw new Error("Task human input id is invalid.");
    const source = boundedText(value.source, { label: "human input source", maxChars: 40 });
    if (source !== "telegram")
        throw new Error("Task human input source is unsupported.");
    const sourceId = boundedText(value.sourceId, { label: "human input source id", maxChars: 120 });
    const text = boundedText(value.text, { label: "human input text", maxChars: 4_000, maxBytes: 12 * 1024 });
    const attachments = normalizeHumanAttachments(value.attachments ?? []);
    if (typeof value.receivedAt !== "string" || !Number.isFinite(Date.parse(value.receivedAt)))
        throw new Error("Task human input timestamp is invalid.");
    return { inputId, source, sourceId, text, attachments, receivedAt: new Date(value.receivedAt).toISOString() };
}
function cloneHumanInput(value) {
    return value ? { ...value, attachments: (value.attachments ?? []).map((item) => ({ ...item })) } : null;
}
function publicHumanInput(value) {
    return value ? {
        inputId: value.inputId, source: value.source, text: value.text,
        attachments: (value.attachments ?? []).map(({ storagePath: _storagePath, ...item }) => ({ ...item })),
        receivedAt: value.receivedAt,
    } : null;
}
function cloneFreshResume(value) {
    return value ? { ...value, source: value.source ? { ...value.source } : null, destination: value.destination ? { ...value.destination } : null } : null;
}
function cloneChatBinding(value) { return value ? { ...value } : null; }
function publicFreshResume(value) {
    if (!value)
        return null;
    return {
        resumeId: value.resumeId,
        status: value.status,
        checkpointRevision: value.checkpointRevision,
        preparedAt: value.preparedAt,
        mutationStartedAt: value.mutationStartedAt ?? null,
        completedAt: value.completedAt ?? null,
        reason: value.reason ?? null,
        source: value.source ? { browserContext: value.source.browserContext, mode: value.source.mode, tabId: value.source.tabId, title: value.source.title } : null,
        destination: value.destination ? { browserContext: value.destination.browserContext, tabId: value.destination.tabId } : null,
    };
}
function publicChatBinding(value) {
    return value ? { browserContext: value.browserContext, tabId: value.tabId } : null;
}
function cloneContinuation(value) { return value ? { ...value, target: value.target ? { ...value.target } : null } : null; }
function cloneContinuationRecord(record) {
    return {
        ...record,
        ...(record.plan ? { plan: cloneTaskPlan(record.plan) } : {}),
        ...(record.humanStep ? { humanStep: { ...record.humanStep } } : {}),
        ...(record.steering ? { steering: cloneSteering(record.steering) } : {}),
        completed: [...record.completed],
        next: [...record.next],
        references: record.references.map((item) => ({ ...item })),
        continuation: cloneContinuation(record.continuation),
        freshResume: cloneFreshResume(record.freshResume),
        chatBinding: cloneChatBinding(record.chatBinding),
        humanInput: cloneHumanInput(record.humanInput),
    };
}
function publicContinuation(value) {
    if (!value)
        return null;
    return {
        continuationId: value.continuationId, status: value.status, checkpointRevision: value.checkpointRevision,
        steeringOnly: value.steeringOnly === true,
        armedAt: value.armedAt, expiresAt: value.expiresAt, chainId: value.chainId, hop: value.hop, reason: value.reason ?? null,
        deliveryStartedAt: value.deliveryStartedAt ?? null, deliveryCompletedAt: value.deliveryCompletedAt ?? null,
        target: value.target ? { browserContext: value.target.browserContext, mode: value.target.mode, tabId: value.target.tabId, title: value.target.title } : null,
    };
}
function publicTask(record) {
    return Object.freeze({
        taskId: record.taskId, schemaVersion: record.schemaVersion, title: record.title, objective: record.objective,
        ...(record.plan ? { plan: cloneTaskPlan(record.plan) } : {}),
        ...(record.humanStep ? { humanStep: { ...record.humanStep } } : {}),
        ...(record.steering ? { steering: cloneSteering(record.steering) } : {}),
        status: record.status, checkpointRevision: record.checkpointRevision, ...(record.context === undefined ? {} : { context: record.context, contextCoveredCompleted: record.contextCoveredCompleted ?? 0 }), completed: [...record.completed], next: [...record.next],
        references: record.references.map((item) => ({ ...item })), createdAt: record.createdAt, updatedAt: record.updatedAt,
        completedAt: record.completedAt, continuation: publicContinuation(record.continuation),
        freshResume: publicFreshResume(record.freshResume), chatBinding: publicChatBinding(record.chatBinding),
        humanInput: publicHumanInput(record.humanInput),
    });
}
function validateStoredRecord(record) {
    if (!record || typeof record !== "object" || Array.isArray(record))
        throw new Error("Stored Task Capsule must be an object.");
    if (record.schemaVersion !== TASK_CAPSULE_SCHEMA_VERSION)
        throw new Error(`Unsupported Task Capsule schema version: ${record.schemaVersion}`);
    normalizeTaskId(record.taskId);
    if (!STATUS_SET.has(record.status))
        throw new Error(`Invalid Task Capsule status: ${record.status}`);
    if (!Number.isInteger(record.checkpointRevision) || record.checkpointRevision < 1)
        throw new Error("Task Capsule checkpoint revision is invalid.");
    const normalized = normalizeSnapshot(record);
    if (typeof record.createdAt !== "string" || typeof record.updatedAt !== "string")
        throw new Error("Task Capsule timestamps are invalid.");
    if (record.completedAt !== null && typeof record.completedAt !== "string")
        throw new Error("Task Capsule completedAt is invalid.");
    const continuation = record.continuation ?? null;
    if (continuation !== null) {
        const item = continuation;
        if (!item || typeof item !== "object" || typeof item.continuationId !== "string" || !/^cont-[a-z0-9-]{6,80}$/u.test(item.continuationId))
            throw new Error("Task continuation record is invalid.");
        if (!CONTINUATION_STATUS_SET.has(item.status) || !Number.isInteger(item.checkpointRevision))
            throw new Error("Task continuation state is invalid.");
        if (item.target !== null)
            item.target = normalizeContinuationTarget(item.target);
    }
    let freshResume = record.freshResume ?? null;
    if (freshResume !== null) {
        if (!freshResume || typeof freshResume !== "object" || typeof freshResume.resumeId !== "string" || !/^resume-[a-z0-9-]{6,80}$/u.test(freshResume.resumeId))
            throw new Error("Fresh Chat Resume record is invalid.");
        if (!FRESH_RESUME_STATUS_SET.has(freshResume.status) || !Number.isInteger(freshResume.checkpointRevision))
            throw new Error("Fresh Chat Resume state is invalid.");
        if (typeof freshResume.preparedAt !== "string")
            throw new Error("Fresh Chat Resume preparedAt is invalid.");
        if (freshResume.mutationStartedAt !== null && freshResume.mutationStartedAt !== undefined && typeof freshResume.mutationStartedAt !== "string")
            throw new Error("Fresh Chat Resume mutationStartedAt is invalid.");
        if (freshResume.completedAt !== null && freshResume.completedAt !== undefined && typeof freshResume.completedAt !== "string")
            throw new Error("Fresh Chat Resume completedAt is invalid.");
        const source = normalizeFreshResumeSource(freshResume.source);
        const destination = freshResume.destination == null ? null : normalizeFreshResumeDestination(freshResume.destination, source);
        freshResume = { ...freshResume, source, destination, reason: freshResume.reason ?? null };
    }
    const chatBinding = normalizeChatBinding(record.chatBinding ?? null);
    const humanInput = normalizeHumanInput(record.humanInput ?? null);
    const lastHumanInputSourceId = record.lastHumanInputSourceId == null
        ? null
        : boundedText(record.lastHumanInputSourceId, { label: "last human input source id", maxChars: 120 });
    const candidateCoverage = record.contextCoveredCompleted ?? 0;
    // A historical client may have replaced the completed list without knowing
    // about this advisory field. Fall back to full history, not a lost task.
    const coverage = Number.isInteger(candidateCoverage) && candidateCoverage >= 0 && candidateCoverage <= normalized.completed.length ? candidateCoverage : 0;
    const plan = normalizeStoredPlan(record.plan);
    const humanStep = normalizeStoredHumanStep(record.humanStep);
    const steering = normalizeSteering(record.steering, continuation);
    return { ...record, ...normalized, ...(plan ? { plan } : {}), ...(humanStep ? { humanStep } : {}), ...(steering ? { steering } : {}), contextCoveredCompleted: normalized.context ? coverage : 0, continuation: cloneContinuation(continuation), freshResume: cloneFreshResume(freshResume), chatBinding: cloneChatBinding(chatBinding), humanInput: cloneHumanInput(humanInput), lastHumanInputSourceId };
}
export function createTaskCapsuleStore({ rootDir, now = () => Date.now(), randomId = () => randomUUID().slice(0, 10), maxRetained = DEFAULT_MAX_RETAINED, maxStateBytes = DEFAULT_MAX_STATE_BYTES, onEvent = null } = {}) {
    if (typeof rootDir !== "string" || !path.isAbsolute(rootDir))
        throw new Error("Task Capsule storage root must be an absolute path.");
    const records = new Map();
    const loadErrors = [];
    let initialized = false;
    let mutation = Promise.resolve();
    const emit = (event) => { if (typeof onEvent === "function")
        void Promise.resolve(onEvent(event)).catch(() => { }); };
    const statePath = (taskId) => path.join(rootDir, `${normalizeTaskId(taskId)}.json`);
    const withMutation = (fn) => { const run = mutation.then(fn, fn); mutation = run.then(() => undefined, () => undefined); return run; };
    const persist = async (record) => {
        const output = `${JSON.stringify(record, null, 2)}\n`;
        if (bytes(output) > maxStateBytes)
            throw new Error("Task Capsule exceeds the state size limit.");
        const target = statePath(record.taskId);
        const temporary = `${target}.${process.pid}.${randomId()}.tmp`;
        await fs.writeFile(temporary, output, { mode: 0o600, flag: "wx" });
        try {
            const existing = await fs.lstat(target).catch((error) => error?.code === "ENOENT" ? null : Promise.reject(error));
            if (existing && (existing.isSymbolicLink() || !existing.isFile()))
                throw new Error("Task Capsule target must be a normal file.");
            await fs.rename(temporary, target);
            await fs.chmod(target, 0o600).catch(() => { });
        }
        finally {
            await fs.rm(temporary, { force: true }).catch(() => { });
        }
    };
    const requireTask = (taskId) => {
        const record = records.get(normalizeTaskId(taskId));
        if (!record) {
            const error = new Error(`Task Capsule not found: ${taskId}`);
            error.code = TASK_CAPSULE_ERROR_CODES.notFound;
            throw error;
        }
        return record;
    };
    const exactTarget = (record, target) => {
        const binding = record.chatBinding;
        return Boolean(binding && target && binding.browserContext === target.browserContext && binding.browserInstanceId === target.browserInstanceId &&
            binding.tabId === target.tabId && binding.conversationId === target.conversationId && binding.canonicalUrl === target.canonicalUrl);
    };
    const clearContinuation = (record, reason) => {
        if (!record.continuation || record.continuation.status !== "armed")
            return false;
        record.continuation = { ...record.continuation, status: "cancelled", reason };
        return true;
    };
    const emitContinuationState = (record) => {
        const c = record.continuation;
        if (!c || !["cancelled", "expired", "failed"].includes(c.status))
            return;
        const type = c.status === "failed" ? "continuation.delivery_failed" : "continuation." + c.status;
        emit({ component: "task-capsule", type, severity: c.status === "failed" ? "warn" : "info", status: c.status,
            message: "Auto Continue reached a recorded terminal state.", details: { taskId: record.taskId, continuationId: c.continuationId, reason: c.reason } });
    };
    const emitFreshResumeState = (record) => {
        const r = record.freshResume;
        if (!r || !["cancelled", "ambiguous"].includes(r.status))
            return;
        emit({ component: "task-capsule", type: "fresh_resume." + r.status, severity: r.status === "ambiguous" ? "warn" : "info", status: r.status,
            message: "Fresh Chat Resume reached a recorded terminal state.", details: { taskId: record.taskId, resumeId: r.resumeId, reason: r.reason } });
    };
    const clearPreparedFreshResume = (record, reason) => {
        if (!record.freshResume || record.freshResume.status !== "prepared")
            return false;
        const completedAt = iso(now());
        record.freshResume = { ...record.freshResume, status: "cancelled", reason, completedAt };
        return true;
    };
    const assertDeliveryNotCommitted = (record, action) => {
        if (record.continuation?.status === "delivering") {
            throw new Error(`Task Capsule cannot ${action} after Auto Continue delivery has been reserved.`);
        }
    };
    const assertFreshResumeNotUnresolved = (record, action) => {
        if (["creating", "ambiguous"].includes(record.freshResume?.status)) {
            throw new Error(`Task Capsule cannot ${action} while Fresh Chat Resume is ${record.freshResume.status}; resolve or abandon the transition first.`);
        }
    };
    const assertNoLiveFreshResume = (record, action) => {
        if (["prepared", "creating", "ambiguous"].includes(record.freshResume?.status)) {
            throw new Error(`Task Capsule cannot ${action} while Fresh Chat Resume is ${record.freshResume.status}.`);
        }
    };
    const prune = async () => {
        if (records.size < maxRetained)
            return;
        const removable = [...records.values()].filter((record) => record.status !== "active").sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)));
        while (records.size >= maxRetained && removable.length) {
            const record = removable.shift();
            records.delete(record.taskId);
            await fs.rm(statePath(record.taskId), { force: true });
        }
        if (records.size >= maxRetained)
            throw new Error("Task Capsule retention limit is full of active tasks; finish or cancel a task before creating another.");
    };
    const initialize = async () => {
        if (initialized)
            return { loaded: records.size, errors: [...loadErrors] };
        await fs.mkdir(rootDir, { recursive: true, mode: 0o700 });
        const stat = await fs.lstat(rootDir);
        if (stat.isSymbolicLink() || !stat.isDirectory())
            throw new Error("Task Capsule storage root must be a normal directory.");
        await fs.chmod(rootDir, 0o700).catch(() => { });
        for (const entry of await fs.readdir(rootDir, { withFileTypes: true })) {
            if (!/^task-[a-z0-9-]{6,80}\.json$/u.test(entry.name))
                continue;
            try {
                if (!entry.isFile() || entry.isSymbolicLink())
                    throw new Error("Task Capsule entry is not a normal file.");
                const loaded = await readBoundedNormalFile(path.join(rootDir, entry.name), { maxBytes: maxStateBytes, encoding: "utf8", label: "Task Capsule state" });
                const record = validateStoredRecord(JSON.parse(loaded.data));
                records.set(record.taskId, record);
            }
            catch (error) {
                loadErrors.push({ file: entry.name, error: error instanceof Error ? error.message : String(error) });
            }
        }
        initialized = true;
        return { loaded: records.size, errors: [...loadErrors] };
    };
    const checkpoint = (input) => withMutation(async () => {
        await initialize();
        const requestedId = input.taskId ?? input.task_id ?? null;
        if (input.mode === "delta" && !requestedId)
            throw new Error("Delta checkpoint requires an existing task id.");
        if (requestedId) {
            const record = requireTask(requestedId);
            if (record.status !== "active")
                throw new Error("Only active Task Capsules can receive a new checkpoint.");
            const expectedRevision = input.expectedRevision ?? input.expected_revision ?? null;
            if (input.mode === "delta" && expectedRevision === null)
                throw new Error("Delta checkpoint requires expected_revision from the current task read.");
            if (expectedRevision !== null) {
                if (!Number.isInteger(expectedRevision) || expectedRevision < 1)
                    throw new Error("expectedRevision must be a positive integer.");
                if (record.checkpointRevision !== expectedRevision)
                    throw revisionConflict(expectedRevision, record.checkpointRevision);
            }
            assertDeliveryNotCommitted(record, "change checkpoint");
            assertFreshResumeNotUnresolved(record, "change checkpoint");
            const snapshot = input.mode === "delta" ? normalizeSnapshot({
                title: input.title ?? record.title,
                objective: input.objective ?? record.objective,
                context: input.context ?? record.context,
                completed: [...new Set([...record.completed, ...normalizeItems(input.completed ?? [], "completed")])],
                next: input.next ?? record.next,
                references: [...new Map([...record.references, ...normalizeReferences(input.references ?? [])]
                        .map(ref => [JSON.stringify([ref.type, ref.label, ref.value]), ref])).values()],
            }) : normalizeSnapshot({ ...input, context: input.context ?? record.context });
            // Validate and persist a candidate before replacing the authoritative in-memory
            // record; a failed write must not invalidate the previous continuation.
            const sameHistory = record.completed.length === snapshot.completed.length && record.completed.every((item, index) => item === snapshot.completed[index]);
            const contextCoveredCompleted = !snapshot.context ? 0 : input.context !== undefined ? snapshot.completed.length :
                input.mode === "delta" || sameHistory ? record.contextCoveredCompleted ?? 0 : 0;
            const updated = { ...record, ...snapshot, contextCoveredCompleted };
            // Human steering already armed against the same turn survives ordinary
            // checkpoint progress; the eventual reservation reads the newest revision.
            const keepSteeringArm = record.continuation?.status === "armed" && steeringPending(record.steering) && exactTarget(record, record.continuation.target);
            const continuationCancelled = keepSteeringArm ? false : clearContinuation(updated, "checkpoint_changed");
            const resumeCancelled = clearPreparedFreshResume(updated, "checkpoint_changed");
            updated.humanInput = null;
            updated.checkpointRevision += 1;
            if (keepSteeringArm && record.continuation)
                updated.continuation = { ...record.continuation, checkpointRevision: updated.checkpointRevision };
            updated.updatedAt = iso(now());
            await persist(updated);
            if (continuationCancelled)
                emitContinuationState(updated);
            if (resumeCancelled)
                emitFreshResumeState(updated);
            records.set(updated.taskId, updated);
            emit({ component: "task-capsule", type: "task.checkpointed", severity: "info", status: "updated", message: "Task Capsule checkpoint was updated.", details: { taskId: updated.taskId, checkpointRevision: updated.checkpointRevision } });
            return publicTask(updated);
        }
        const snapshot = normalizeSnapshot(input);
        await prune();
        const taskId = `task-${randomId()}`;
        const timestamp = iso(now());
        const record = { taskId, schemaVersion: TASK_CAPSULE_SCHEMA_VERSION, ...snapshot, contextCoveredCompleted: snapshot.context ? snapshot.completed.length : 0, status: "active", checkpointRevision: 1, createdAt: timestamp, updatedAt: timestamp, completedAt: null, continuation: null, freshResume: null, chatBinding: null, humanInput: null, lastHumanInputSourceId: null };
        await persist(record);
        records.set(taskId, record);
        emit({ component: "task-capsule", type: "task.created", severity: "info", status: "active", message: "Task Capsule was created.", details: { taskId, checkpointRevision: 1 } });
        return publicTask(record);
    });
    const updatePlan = ({ taskId, expectedRevision, expectedPlanRevision, steps }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status !== "active")
            throw new Error("Only active Task Capsules can update their plan.");
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== record.checkpointRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        const prior = record.plan?.revision ?? 0;
        if (!Number.isSafeInteger(expectedPlanRevision) || expectedPlanRevision !== prior)
            throw new Error("Task plan revision changed. Read the task before updating its plan.");
        assertDeliveryNotCommitted(record, "update task plan");
        assertFreshResumeNotUnresolved(record, "update task plan");
        const normalized = normalizePlanSteps(steps);
        if (prior >= Number.MAX_SAFE_INTEGER)
            throw new Error("Task plan revision limit reached.");
        // A cleared plan retains its revision, so old writers cannot recreate it.
        if (record.plan && JSON.stringify(record.plan.steps) === JSON.stringify(normalized))
            return { taskId: record.taskId, checkpointRevision: record.checkpointRevision, plan: cloneTaskPlan(record.plan) };
        const timestamp = iso(now());
        const updated = { ...record, plan: { revision: prior + 1, updatedAt: timestamp, steps: normalized }, updatedAt: timestamp };
        await persist(updated);
        records.set(updated.taskId, updated);
        emit({ component: "task-capsule", type: "task.plan_updated", severity: "info", status: "updated", message: "Task plan was updated.", details: { taskId: record.taskId, checkpointRevision: record.checkpointRevision, planRevision: prior + 1, stepCount: normalized.length } });
        return { taskId: updated.taskId, checkpointRevision: updated.checkpointRevision, plan: cloneTaskPlan(updated.plan) };
    });
    const requestHumanStep = ({ taskId, expectedRevision, request }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status !== "active")
            throw new Error("Only active tasks can request a human step.");
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== record.checkpointRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        assertDeliveryNotCommitted(record, "request a human step");
        assertFreshResumeNotUnresolved(record, "request a human step");
        const normalized = normalizeHumanStepRequest(request);
        if (record.humanStep?.status === "open") {
            if (JSON.stringify(normalizeHumanStepRequest(record.humanStep)) === JSON.stringify(normalized))
                return publicTask(record);
            throw new Error("Resolve the existing human step before requesting another.");
        }
        const timestamp = iso(now());
        const updated = { ...record, humanStep: { ...normalized, stepId: "step-" + randomId(), status: "open", requestedAt: timestamp },
            checkpointRevision: record.checkpointRevision + 1, updatedAt: timestamp };
        const continuationCancelled = clearContinuation(updated, "human_step_requested");
        const resumeCancelled = clearPreparedFreshResume(updated, "human_step_requested");
        await persist(updated);
        records.set(updated.taskId, updated);
        if (continuationCancelled)
            emitContinuationState(updated);
        if (resumeCancelled)
            emitFreshResumeState(updated);
        emit({ component: "task-capsule", type: "task.human_step_requested", severity: "info", status: "waiting", message: "A task is waiting for an explicit human step.", details: { taskId: updated.taskId, checkpointRevision: updated.checkpointRevision } });
        return publicTask(updated);
    });
    const resolveHumanStep = ({ taskId, stepId, expectedRevision, outcome, source, note }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status !== "active")
            throw new Error("Only active tasks can resolve a human step.");
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== record.checkpointRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        const step = record.humanStep;
        if (!step || step.stepId !== stepId || step.status !== "open")
            throw new Error("The open human step changed. Refresh before responding.");
        if (!["done", "skipped"].includes(outcome) || !["local", "telegram"].includes(source))
            throw new Error("Human step resolution is invalid.");
        assertDeliveryNotCommitted(record, "resolve a human step");
        assertFreshResumeNotUnresolved(record, "resolve a human step");
        const timestamp = iso(now());
        const updated = { ...record, humanStep: { ...step, status: outcome, resolvedAt: timestamp, resolutionSource: source,
                ...(note === undefined ? {} : { note: boundedText(note, { label: "human step note", maxBytes: 2048, allowEmpty: true }) }) },
            checkpointRevision: record.checkpointRevision + 1, updatedAt: timestamp };
        await persist(updated);
        records.set(updated.taskId, updated);
        emit({ component: "task-capsule", type: "task.human_step_resolved", severity: "info", status: outcome, message: "A human explicitly resolved a task step.", details: { taskId: updated.taskId, checkpointRevision: updated.checkpointRevision, source } });
        return publicTask(updated);
    });
    const updateSteering = ({ taskId, expectedRevision, expectedSteeringRevision, action, text, itemId }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status !== "active")
            throw new Error("Only active tasks can change steering.");
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if ((record.steering?.revision ?? 0) !== expectedSteeringRevision) {
            const error = new Error("The steering queue changed; refresh before responding.");
            error.code = TASK_CAPSULE_ERROR_CODES.revisionConflict;
            throw error;
        }
        if (!["enqueue", "cancel", "acknowledge"].includes(action))
            throw new Error("Steering action is invalid.");
        assertDeliveryNotCommitted(record, "change steering");
        assertFreshResumeNotUnresolved(record, "change steering");
        if (action === "enqueue") {
            assertNoLiveFreshResume(record, "queue steering");
            if (!record.chatBinding)
                throw new Error("Steering requires an exact saved conversation.");
            if (steeringUncertain(record.steering))
                throw new Error("Acknowledge the uncertain steering delivery first.");
        }
        const timestamp = iso(now());
        const steering = action === "enqueue" ? enqueueSteering(record.steering, text, "steer-" + randomId(), timestamp) : decideSteering(record.steering, itemId ?? "", action, timestamp);
        const updated = { ...record, steering, updatedAt: timestamp };
        const cancelled = updated.continuation?.steeringOnly === true && !steeringPending(steering) && clearContinuation(updated, "steering_cancelled");
        await persist(updated);
        records.set(updated.taskId, updated);
        if (cancelled)
            emitContinuationState(updated);
        emit({ component: "task-capsule", type: "task.steering_updated", severity: "info", status: "updated", message: "Human steering queue changed.", details: { taskId, steeringRevision: steering.revision } });
        return publicTask(updated);
    });
    const read = async (taskId) => { await initialize(); return publicTask(requireTask(taskId)); };
    const list = async ({ status = null, limit = 50 } = {}) => {
        await initialize();
        if (status !== null && !STATUS_SET.has(status))
            throw new Error("Task status filter is invalid.");
        if (!Number.isInteger(limit) || limit < 1 || limit > 100)
            throw new Error("Task list limit must be between 1 and 100.");
        return [...records.values()].filter((record) => status === null || record.status === status).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, limit).map(publicTask);
    };
    const finish = (taskId) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status === "cancelled")
            throw new Error("A cancelled Task Capsule cannot be marked completed.");
        if (record.status === "completed")
            return publicTask(record);
        if (record.humanStep?.status === "open")
            throw new Error("Resolve the open human step before finishing the task.");
        if (steeringBlocked(record.steering))
            throw new Error("Resolve pending or uncertain human steering before finishing the task.");
        assertDeliveryNotCommitted(record, "finish");
        assertFreshResumeNotUnresolved(record, "finish");
        const continuationCancelled = clearContinuation(record, "task_completed");
        const resumeCancelled = clearPreparedFreshResume(record, "task_completed");
        record.status = "completed";
        record.humanInput = null;
        record.completedAt = iso(now());
        record.updatedAt = record.completedAt;
        await persist(record);
        if (continuationCancelled)
            emitContinuationState(record);
        if (resumeCancelled)
            emitFreshResumeState(record);
        emit({ component: "task-capsule", type: "task.completed", severity: "info", status: "completed", message: "Task Capsule was completed.", details: { taskId: record.taskId } });
        return publicTask(record);
    });
    const cancel = (taskId) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status === "completed")
            throw new Error("A completed Task Capsule cannot be cancelled.");
        if (record.status === "cancelled")
            return publicTask(record);
        assertDeliveryNotCommitted(record, "cancel");
        assertFreshResumeNotUnresolved(record, "cancel");
        const continuationCancelled = clearContinuation(record, "task_cancelled");
        const resumeCancelled = clearPreparedFreshResume(record, "task_cancelled");
        record.status = "cancelled";
        record.humanInput = null;
        record.completedAt = iso(now());
        record.updatedAt = record.completedAt;
        if (record.humanStep?.status === "open")
            record.humanStep = { ...record.humanStep, status: "cancelled", resolvedAt: record.completedAt };
        record.steering = cancelQueuedSteering(record.steering, record.completedAt);
        await persist(record);
        if (continuationCancelled)
            emitContinuationState(record);
        if (resumeCancelled)
            emitFreshResumeState(record);
        emit({ component: "task-capsule", type: "task.cancelled", severity: "info", status: "cancelled", message: "Task Capsule was cancelled.", details: { taskId: record.taskId } });
        return publicTask(record);
    });
    const remove = (taskId) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status === "active") {
            const error = new Error("Active Task Capsules must be completed or cancelled before deletion.");
            error.code = TASK_CAPSULE_ERROR_CODES.terminalRequired;
            throw error;
        }
        await fs.rm(statePath(record.taskId), { force: true });
        records.delete(record.taskId);
        emit({ component: "task-capsule", type: "task.deleted", severity: "info", status: "deleted", message: "Terminal Task Capsule was deleted.", details: { taskId: record.taskId, previousStatus: record.status } });
        return Object.freeze({ taskId: record.taskId, status: record.status, deleted: true });
    });
    const bindChat = ({ taskId, binding } = {}) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status !== "active")
            return publicTask(record);
        const normalized = normalizeChatBinding(binding);
        if (!normalized)
            throw new Error("Task chat binding is required.");
        const current = record.chatBinding;
        if (steeringBlocked(record.steering) && (!current || current.browserContext !== normalized.browserContext ||
            current.browserInstanceId !== normalized.browserInstanceId || current.conversationId !== normalized.conversationId || current.canonicalUrl !== normalized.canonicalUrl))
            throw new Error("Pending steering belongs to the saved conversation.");
        if (current && current.browserContext === normalized.browserContext && current.browserInstanceId === normalized.browserInstanceId && current.tabId === normalized.tabId && current.conversationId === normalized.conversationId && current.canonicalUrl === normalized.canonicalUrl) {
            return publicTask(record);
        }
        record.chatBinding = normalized;
        await persist(record);
        emit({ component: "task-capsule", type: "task.chat_bound", severity: "info", status: "updated", message: "Task Capsule was bound to a ChatGPT conversation.", details: { taskId: record.taskId, browserContext: normalized.browserContext } });
        return publicTask(record);
    });
    // Only the explicit task_rebind_chat path uses this mutation. The former
    // exact binding is checked inside the store lock so a concurrent handoff
    // cannot silently overwrite a newer conversation selection.
    const rebindChat = ({ taskId, expectedBinding, binding }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status !== "active")
            throw new Error("Only active Task Capsules can be rebound to a conversation.");
        assertDeliveryNotCommitted(record, "rebind task chat");
        if (steeringBlocked(record.steering))
            throw new Error("Resolve steering before rebinding this task.");
        assertNoLiveFreshResume(record, "rebind task chat");
        const normalized = normalizeChatBinding(binding);
        const expected = normalizeChatBinding(expectedBinding);
        if (!normalized)
            throw new Error("Task chat binding is required.");
        const current = record.chatBinding;
        if (JSON.stringify(current) !== JSON.stringify(expected))
            throw new Error("Task chat binding changed during rebind; read the current Task Capsule before retrying.");
        const prior = current || record.continuation?.target || null;
        if (prior && prior.browserContext !== normalized.browserContext &&
            (!((prior.browserContext === "native" && normalized.browserContext === "user") ||
                (prior.browserContext === "user" && normalized.browserContext === "native")) ||
                prior.conversationId !== normalized.conversationId || prior.canonicalUrl !== normalized.canonicalUrl)) {
            throw new Error("Task chat rebind cannot cross isolated contexts or transfer to a different conversation.");
        }
        if (current && JSON.stringify(current) === JSON.stringify(normalized))
            return publicTask(record);
        const continuationCancelled = clearContinuation(record, "chat_rebound");
        record.chatBinding = normalized;
        record.checkpointRevision += 1;
        record.updatedAt = iso(now());
        await persist(record);
        if (continuationCancelled)
            emitContinuationState(record);
        emit({ component: "task-capsule", type: "task.chat_rebound", severity: "info", status: "updated",
            message: "Active Task Capsule was explicitly rebound to a verified ChatGPT conversation.",
            details: { taskId: record.taskId, browserContext: normalized.browserContext, checkpointRevision: record.checkpointRevision } });
        return publicTask(record);
    });
    const queueHumanInput = ({ taskId, source = "telegram", sourceId, text, attachments = [] } = {}) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status !== "active")
            throw new Error("Only active Task Capsules can receive human input.");
        const normalizedSource = boundedText(source, { label: "human input source", maxChars: 40 });
        if (normalizedSource !== "telegram")
            throw new Error("Task human input source is unsupported.");
        const normalizedSourceId = boundedText(sourceId, { label: "human input source id", maxChars: 120 });
        if (record.lastHumanInputSourceId === normalizedSourceId)
            return publicTask(record);
        assertDeliveryNotCommitted(record, "receive human input");
        assertFreshResumeNotUnresolved(record, "receive human input");
        const continuationCancelled = clearContinuation(record, "human_input_received");
        const resumeCancelled = clearPreparedFreshResume(record, "human_input_received");
        record.humanInput = {
            inputId: `input-${randomId()}`,
            source: normalizedSource,
            sourceId: normalizedSourceId,
            text: boundedText(text, { label: "human input text", maxChars: 4_000, maxBytes: 12 * 1024 }),
            attachments: normalizeHumanAttachments(attachments),
            receivedAt: iso(now()),
        };
        record.lastHumanInputSourceId = normalizedSourceId;
        record.checkpointRevision += 1;
        record.updatedAt = record.humanInput.receivedAt;
        await persist(record);
        if (continuationCancelled)
            emitContinuationState(record);
        if (resumeCancelled)
            emitFreshResumeState(record);
        emit({ component: "task-capsule", type: "task.human_input", severity: "info", status: "updated", message: "Task Capsule received bounded human input.", details: { taskId: record.taskId, source: normalizedSource, checkpointRevision: record.checkpointRevision } });
        return publicTask(record);
    });
    const armContinuation = ({ taskId, ttlMinutes = 15, chainId = null, hop = 1, target = null, expectedRevision, steeringOnly = false } = {}) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status !== "active")
            throw new Error("Only active Task Capsules can arm Auto Continue.");
        if (record.humanStep?.status === "open")
            throw new Error("Auto Continue is waiting for an explicit human step.");
        if (expectedRevision !== undefined) {
            if (record.checkpointRevision !== expectedRevision)
                throw revisionConflict(expectedRevision, record.checkpointRevision);
            const binding = record.chatBinding;
            if (!binding || !target || binding.browserContext !== target.browserContext || binding.browserInstanceId !== target.browserInstanceId ||
                binding.tabId !== target.tabId || binding.conversationId !== target.conversationId || binding.canonicalUrl !== target.canonicalUrl)
                throw new Error("The saved task conversation binding changed before continuation was armed.");
            if (record.continuation?.status === "armed")
                throw new Error("A continuation is already armed for this checkpoint.");
        }
        assertDeliveryNotCommitted(record, "arm Auto Continue");
        if ((steeringPending(record.steering) || steeringOnly) && !exactTarget(record, target))
            throw new Error("Steering requires the exact saved conversation.");
        if (steeringOnly && !steeringPending(record.steering))
            throw new Error("No queued steering remains.");
        if (steeringUncertain(record.steering))
            throw new Error("Acknowledge the uncertain steering delivery before continuing.");
        assertNoLiveFreshResume(record, "arm Auto Continue");
        if (!Number.isInteger(ttlMinutes) || ttlMinutes < 1 || ttlMinutes > MAX_TTL_MINUTES)
            throw new Error(`Auto Continue TTL must be between 1 and ${MAX_TTL_MINUTES} minutes.`);
        if (!Number.isInteger(hop) || hop < 1 || hop > 100)
            throw new Error("Auto Continue hop must be between 1 and 100.");
        const armedAtMs = now();
        record.continuation = { ...(steeringOnly ? { steeringOnly: true } : {}), continuationId: `cont-${randomId()}`, status: "armed", checkpointRevision: record.checkpointRevision, armedAt: iso(armedAtMs), expiresAt: iso(armedAtMs + ttlMinutes * 60_000), chainId: chainId || `chain-${randomId()}`, hop, target: normalizeContinuationTarget(target), reason: null };
        record.updatedAt = iso(now());
        await persist(record);
        emit({ component: "task-capsule", type: "continuation.armed", severity: "info", status: "armed", message: "Auto Continue was armed for a Task Capsule.", details: { taskId: record.taskId, continuationId: record.continuation.continuationId, checkpointRevision: record.checkpointRevision, hop } });
        return publicTask(record);
    });
    const cancelContinuation = (taskId, reason = "cancelled") => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        const normalizedReason = boundedText(String(reason), { label: "continuation cancellation reason", maxChars: 120 });
        assertDeliveryNotCommitted(record, "cancel Auto Continue");
        if (!clearContinuation(record, normalizedReason))
            return publicTask(record);
        record.updatedAt = iso(now());
        await persist(record);
        emitContinuationState(record);
        return publicTask(record);
    });
    const cancelAllContinuations = (reason = "emergency_stop") => withMutation(async () => {
        await initialize();
        const changed = [];
        for (const record of records.values()) {
            if (!clearContinuation(record, reason))
                continue;
            record.updatedAt = iso(now());
            await persist(record);
            changed.push(record.taskId);
            emitContinuationState(record);
        }
        if (changed.length)
            emit({ component: "task-capsule", type: "continuation.cancelled_all", severity: "warn", status: "cancelled", message: "Pending Auto Continue arms were cancelled.", details: { count: changed.length, reason } });
        return { cancelled: changed.length, taskIds: changed };
    });
    const prepareFreshResume = ({ taskId, source } = {}) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.humanStep?.status === "open")
            throw new Error("Fresh Chat Resume is waiting for an explicit human step.");
        if (steeringBlocked(record.steering))
            throw new Error("Resolve steering before handing off to a fresh chat.");
        if (record.status !== "active")
            throw new Error("Only active Task Capsules can prepare Fresh Chat Resume.");
        if (["armed", "delivering"].includes(record.continuation?.status))
            throw new Error("Fresh Chat Resume cannot start while Auto Continue is pending.");
        if (["prepared", "creating"].includes(record.freshResume?.status))
            throw new Error(`Fresh Chat Resume is already ${record.freshResume.status}.`);
        if (record.freshResume?.status === "ambiguous")
            throw new Error("Fresh Chat Resume is ambiguous; abandon or resolve the previous transition before trying again.");
        if (record.freshResume?.status === "confirmed" && record.freshResume.checkpointRevision === record.checkpointRevision) {
            throw new Error("This Task Capsule checkpoint has already been resumed into a fresh chat.");
        }
        const normalizedSource = normalizeFreshResumeSource(source);
        const preparedAt = iso(now());
        record.freshResume = {
            resumeId: `resume-${randomId()}`,
            status: "prepared",
            checkpointRevision: record.checkpointRevision,
            preparedAt,
            mutationStartedAt: null,
            completedAt: null,
            source: normalizedSource,
            destination: null,
            reason: null,
        };
        record.updatedAt = preparedAt;
        await persist(record);
        emit({ component: "task-capsule", type: "fresh_resume.prepared", severity: "info", status: "prepared", message: "Fresh Chat Resume was prepared for a Task Capsule.", details: { taskId: record.taskId, resumeId: record.freshResume.resumeId, checkpointRevision: record.checkpointRevision } });
        return publicTask(record);
    });
    const reserveFreshResumeMutation = (taskId, resumeId) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        const freshResume = record.freshResume;
        if (!freshResume || freshResume.resumeId !== resumeId)
            throw new Error("Fresh Chat Resume reservation no longer matches the current task checkpoint.");
        if (freshResume.status !== "prepared")
            throw new Error(`Fresh Chat Resume cannot reserve browser mutation from state ${freshResume.status}.`);
        if (freshResume.checkpointRevision !== record.checkpointRevision)
            throw new Error("Fresh Chat Resume checkpoint changed before browser mutation.");
        freshResume.status = "creating";
        freshResume.mutationStartedAt = iso(now());
        freshResume.reason = null;
        record.updatedAt = freshResume.mutationStartedAt;
        await persist(record);
        emit({ component: "task-capsule", type: "fresh_resume.mutation_reserved", severity: "info", status: "creating", message: "Fresh Chat Resume reserved browser mutation before creating a destination chat.", details: { taskId: record.taskId, resumeId } });
        return publicTask(record);
    });
    const settleFreshResume = (taskId, resumeId, status, { destination = null, reason = null } = {}) => withMutation(async () => {
        await initialize();
        if (!["confirmed", "ambiguous"].includes(status))
            throw new Error("Fresh Chat Resume settlement state is invalid.");
        const record = requireTask(taskId);
        const freshResume = record.freshResume;
        if (!freshResume || freshResume.resumeId !== resumeId)
            throw new Error("Fresh Chat Resume settlement no longer matches the current task checkpoint.");
        if (freshResume.status !== "creating") {
            if (freshResume.status === status)
                return publicTask(record);
            throw new Error(`Fresh Chat Resume cannot settle from state ${freshResume.status}.`);
        }
        if (status === "confirmed") {
            freshResume.destination = normalizeFreshResumeDestination(destination, freshResume.source);
            record.chatBinding = cloneChatBinding(freshResume.destination);
            freshResume.reason = null;
        }
        else {
            freshResume.destination = null;
            freshResume.reason = boundedText(String(reason || "browser_transition_ambiguous"), { label: "Fresh Chat Resume ambiguous reason", maxChars: 160 });
        }
        freshResume.status = status;
        freshResume.completedAt = iso(now());
        record.updatedAt = freshResume.completedAt;
        await persist(record);
        emit({ component: "task-capsule", type: status === "confirmed" ? "fresh_resume.confirmed" : "fresh_resume.ambiguous", severity: status === "confirmed" ? "info" : "warn", status, message: status === "confirmed" ? "Fresh Chat Resume destination was confirmed and bound to the task." : "Fresh Chat Resume ended in an ambiguous state and will not retry automatically.", details: { taskId: record.taskId, resumeId, reason: freshResume.reason } });
        return publicTask(record);
    });
    const cancelFreshResume = (taskId, reason = "cancelled") => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        const freshResume = record.freshResume;
        if (!freshResume || ["cancelled", "confirmed"].includes(freshResume.status))
            return publicTask(record);
        const normalizedReason = boundedText(String(reason), { label: "Fresh Chat Resume cancellation reason", maxChars: 120 });
        const completedAt = iso(now());
        if (freshResume.status === "creating") {
            freshResume.status = "ambiguous";
            freshResume.reason = `${normalizedReason}_during_creating`.slice(0, 160);
        }
        else {
            freshResume.status = "cancelled";
            freshResume.reason = normalizedReason;
        }
        freshResume.completedAt = completedAt;
        record.updatedAt = completedAt;
        await persist(record);
        emit({ component: "task-capsule", type: freshResume.status === "ambiguous" ? "fresh_resume.ambiguous" : "fresh_resume.cancelled", severity: freshResume.status === "ambiguous" ? "warn" : "info", status: freshResume.status, message: freshResume.status === "ambiguous" ? "Fresh Chat Resume was interrupted after browser mutation reservation; automatic retry is disabled." : "Fresh Chat Resume was cancelled before browser mutation.", details: { taskId: record.taskId, resumeId: freshResume.resumeId, reason: freshResume.reason } });
        return publicTask(record);
    });
    const abandonFreshResume = (taskId, reason = "abandoned") => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        const freshResume = record.freshResume;
        if (!freshResume || freshResume.status === "cancelled")
            return publicTask(record);
        if (freshResume.status === "confirmed")
            throw new Error("A confirmed Fresh Chat Resume cannot be abandoned.");
        if (freshResume.status === "creating")
            throw new Error("Fresh Chat Resume cannot be abandoned while browser mutation is in progress.");
        const normalizedReason = boundedText(String(reason), { label: "Fresh Chat Resume abandon reason", maxChars: 120 });
        freshResume.status = "cancelled";
        freshResume.reason = normalizedReason;
        freshResume.completedAt = iso(now());
        record.updatedAt = freshResume.completedAt;
        await persist(record);
        emit({ component: "task-capsule", type: "fresh_resume.cancelled", severity: "info", status: "cancelled", message: "Fresh Chat Resume recovery state was explicitly abandoned.", details: { taskId: record.taskId, resumeId: freshResume.resumeId, reason: normalizedReason } });
        return publicTask(record);
    });
    const cancelAllFreshResumes = (reason = "emergency_stop") => withMutation(async () => {
        await initialize();
        const cancelled = [];
        const ambiguous = [];
        const timestamp = iso(now());
        for (const record of records.values()) {
            const freshResume = record.freshResume;
            if (!freshResume || record.status !== "active")
                continue;
            if (freshResume.status === "prepared") {
                freshResume.status = "cancelled";
                freshResume.reason = reason;
                freshResume.completedAt = timestamp;
                record.updatedAt = timestamp;
                await persist(record);
                emitFreshResumeState(record);
                cancelled.push(record.taskId);
            }
            else if (freshResume.status === "creating") {
                freshResume.status = "ambiguous";
                freshResume.reason = `${reason}_during_creating`.slice(0, 160);
                freshResume.completedAt = timestamp;
                record.updatedAt = timestamp;
                await persist(record);
                emitFreshResumeState(record);
                ambiguous.push(record.taskId);
            }
        }
        if (cancelled.length || ambiguous.length)
            emit({ component: "task-capsule", type: "fresh_resume.cancelled_all", severity: "warn", status: ambiguous.length ? "ambiguous" : "cancelled", message: "Pending Fresh Chat Resume transitions were stopped.", details: { cancelled: cancelled.length, ambiguous: ambiguous.length, reason } });
        return { cancelled: cancelled.length, ambiguous: ambiguous.length, taskIds: [...cancelled, ...ambiguous] };
    });
    const reconcileFreshResumesAfterRestart = () => withMutation(async () => {
        await initialize();
        const resumable = [];
        const retired = [];
        for (const record of records.values()) {
            const freshResume = record.freshResume;
            if (!freshResume || record.status !== "active")
                continue;
            if (freshResume.status === "creating") {
                freshResume.status = "ambiguous";
                freshResume.reason = "runtime_restart_ambiguous_resume";
                freshResume.completedAt = iso(now());
                record.updatedAt = freshResume.completedAt;
                await persist(record);
                emitFreshResumeState(record);
                retired.push(record.taskId);
            }
            else if (freshResume.status === "prepared") {
                resumable.push(cloneContinuationRecord(record));
            }
        }
        return { resumable, retired };
    });
    const readInternal = async (taskId) => { await initialize(); return cloneContinuationRecord(requireTask(taskId)); };
    // Private native panel lookup: exact current binding, never select by
    // timestamp, title, project, or tab alone. Terminal tasks remain viewable.
    const findBoundTasks = async (binding) => {
        await initialize();
        const exact = normalizeChatBinding(binding);
        if (!exact)
            return [];
        return [...records.values()].filter(record => {
            const b = record.chatBinding;
            return b !== null && b.browserContext === exact.browserContext && b.browserInstanceId === exact.browserInstanceId &&
                b.tabId === exact.tabId && b.conversationId === exact.conversationId && b.canonicalUrl === exact.canonicalUrl;
        }).map(publicTask);
    };
    const pendingContinuations = async () => {
        await initialize();
        return [...records.values()]
            .filter((record) => record.status === "active" && ["armed", "delivering"].includes(record.continuation?.status))
            .map(cloneContinuationRecord);
    };
    const reserveContinuationDelivery = (taskId, continuationId) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        const continuation = record.continuation;
        if (!continuation || continuation.continuationId !== continuationId)
            throw new Error("Auto Continue delivery reservation no longer matches the current task checkpoint.");
        if (continuation.status !== "armed")
            throw new Error(`Auto Continue cannot reserve delivery from state ${continuation.status}.`);
        if (Date.parse(continuation.expiresAt) <= now()) {
            continuation.status = "expired";
            continuation.reason = "ttl_expired";
            record.updatedAt = iso(now());
            await persist(record);
            emitContinuationState(record);
            throw new Error("Auto Continue expired before delivery reservation.");
        }
        if (record.status !== "active" || continuation.checkpointRevision !== record.checkpointRevision || record.humanStep?.status === "open" ||
            ((steeringPending(record.steering) || continuation.steeringOnly) && !exactTarget(record, continuation.target)) ||
            (continuation.steeringOnly && !steeringPending(record.steering)) || steeringUncertain(record.steering)) {
            const updated = { ...record, continuation: { ...continuation, status: "cancelled", reason: "steering_binding_changed" }, updatedAt: iso(now()) };
            await persist(updated);
            records.set(taskId, updated);
            emitContinuationState(updated);
            throw new Error("Continuation reservation no longer matches the saved task.");
        }
        const started = iso(now());
        const updated = { ...record, continuation: { ...continuation, status: "delivering", reason: null, deliveryStartedAt: started },
            steering: reserveSteering(record.steering, continuationId), updatedAt: started };
        await persist(updated);
        records.set(taskId, updated);
        emit({ component: "task-capsule", type: "continuation.delivery_reserved", severity: "info", status: "delivering", message: "Auto Continue delivery was reserved before browser mutation.", details: { taskId: record.taskId, continuationId } });
        return publicTask(updated);
    });
    const settleContinuationDelivery = (taskId, continuationId, status, reason = null) => withMutation(async () => {
        await initialize();
        if (!["delivered", "failed"].includes(status))
            throw new Error("Auto Continue delivery settlement state is invalid.");
        const record = requireTask(taskId);
        const continuation = record.continuation;
        if (!continuation || continuation.continuationId !== continuationId)
            throw new Error("Auto Continue delivery settlement no longer matches the current task checkpoint.");
        if (continuation.status !== "delivering") {
            if (continuation.status === status)
                return publicTask(record);
            throw new Error(`Auto Continue cannot settle delivery from state ${continuation.status}.`);
        }
        const settled = iso(now());
        const finalReason = reason === null ? null : boundedText(String(reason), { label: "delivery reason", maxChars: 120 });
        const updated = { ...record, continuation: { ...continuation, status, reason: finalReason, deliveryCompletedAt: settled },
            steering: settleSteering(record.steering, continuationId, status === "delivered" ? "sent" : "ambiguous", settled), updatedAt: settled };
        await persist(updated);
        records.set(taskId, updated);
        emit({ component: "task-capsule", type: status === "delivered" ? "continuation.delivered" : "continuation.delivery_failed", severity: status === "delivered" ? "info" : "warn", status, message: status === "delivered" ? "Auto Continue delivery was confirmed." : "Auto Continue delivery failed without retry.", details: { taskId: record.taskId, continuationId, reason: finalReason } });
        return publicTask(updated);
    });
    const expireContinuation = (taskId, continuationId) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        const continuation = record.continuation;
        if (!continuation || continuation.continuationId !== continuationId || continuation.status !== "armed")
            return publicTask(record);
        continuation.status = "expired";
        continuation.reason = "ttl_expired";
        record.updatedAt = iso(now());
        await persist(record);
        emitContinuationState(record);
        return publicTask(record);
    });
    const reconcileContinuationsAfterRestart = () => withMutation(async () => {
        await initialize();
        const resumable = [];
        const retired = [];
        for (const record of records.values()) {
            const continuation = record.continuation;
            if (!continuation || record.status !== "active")
                continue;
            if (continuation.status === "delivering") {
                continuation.status = "failed";
                continuation.reason = "runtime_restart_ambiguous_delivery";
                continuation.deliveryCompletedAt = iso(now());
                record.updatedAt = continuation.deliveryCompletedAt;
                record.steering = settleSteering(record.steering, continuation.continuationId, "ambiguous", record.updatedAt);
                await persist(record);
                emitContinuationState(record);
                retired.push(record.taskId);
                continue;
            }
            if (continuation.status === "armed" && Date.parse(continuation.expiresAt) <= now()) {
                continuation.status = "expired";
                continuation.reason = "ttl_expired";
                record.updatedAt = iso(now());
                await persist(record);
                emitContinuationState(record);
                retired.push(record.taskId);
                continue;
            }
            if (continuation.status === "armed")
                resumable.push(cloneContinuationRecord(record));
        }
        return { resumable, retired };
    });
    return Object.freeze({ initialize, checkpoint, updatePlan, requestHumanStep, resolveHumanStep, updateSteering, read, readInternal, findBoundTasks, list, finish, cancel, remove, bindChat, rebindChat, queueHumanInput, armContinuation, cancelContinuation, cancelAllContinuations, pendingContinuations, reserveContinuationDelivery, settleContinuationDelivery, expireContinuation, reconcileContinuationsAfterRestart, prepareFreshResume, reserveFreshResumeMutation, settleFreshResume, cancelFreshResume, abandonFreshResume, cancelAllFreshResumes, reconcileFreshResumesAfterRestart, snapshot: async () => ({ tasks: await list({ limit: 50 }), loadErrors: [...loadErrors] }) });
}
