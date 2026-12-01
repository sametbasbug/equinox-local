import { createTaskSchedule, disableSchedule, normalizeTaskSchedule, prepareScheduleOccurrence, reconcileSchedule, scheduleBindingHash, schedulePending } from "./task-schedule.js";
import { normalizeReviewer, normalizeReviewResult, normalizeReviewDisposition, reviewText, assertReviewPacketSafe, reviewerNeedsDisposition } from "./task-reviewer.js";
import { normalizeGoal, createGoal, goalAction, recordGoalReport, assertGoalContinuation, reserveGoalContinuation, settleGoalContinuation, pauseGoalForStop, goalExhausted } from "./task-goal.js";
import { normalizeWorker, workerText } from "./task-worker.js";
import { normalizeAdmission, admissionError } from "./task-admission.js";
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
        ...(record.schedule ? { schedule: normalizeTaskSchedule(record.schedule) } : {}),
        ...(record.plan ? { plan: cloneTaskPlan(record.plan) } : {}),
        ...(record.worker ? { worker: normalizeWorker(record.worker) } : {}),
        ...(record.goal ? { goal: normalizeGoal(record.goal) } : {}),
        ...(record.reviewer ? { reviewer: normalizeReviewer(record.reviewer) } : {}),
        ...(record.admission ? { admission: { ...record.admission, ...(record.admission.bridge ? { bridge: { ...record.admission.bridge } } : {}) } } : {}),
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
        steeringOnly: value.steeringOnly === true, reviewedAt: value.reviewedAt ?? null,
        armedAt: value.armedAt, expiresAt: value.expiresAt, chainId: value.chainId, hop: value.hop, reason: value.reason ?? null,
        deliveryStartedAt: value.deliveryStartedAt ?? null, deliveryCompletedAt: value.deliveryCompletedAt ?? null,
        target: value.target ? { browserContext: value.target.browserContext, mode: value.target.mode, tabId: value.target.tabId, title: value.target.title } : null,
    };
}
function publicTask(record) {
    return Object.freeze({
        taskId: record.taskId, schemaVersion: record.schemaVersion, title: record.title, objective: record.objective,
        ...(record.schedule ? { schedule: normalizeTaskSchedule(record.schedule) } : {}),
        ...(record.plan ? { plan: cloneTaskPlan(record.plan) } : {}),
        ...(record.worker ? { worker: normalizeWorker(record.worker) } : {}),
        ...(record.goal ? { goal: normalizeGoal(record.goal) } : {}),
        ...(record.reviewer ? { reviewer: normalizeReviewer(record.reviewer) } : {}),
        ...(record.admission ? { admission: { ...record.admission, ...(record.admission.bridge ? { bridge: { ...record.admission.bridge } } : {}) } } : {}),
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
        if (item.reviewedAt !== undefined && (item.status !== "failed" || typeof item.reviewedAt !== "string" || !Number.isFinite(Date.parse(item.reviewedAt))))
            throw new Error("Continuation review timestamp is invalid.");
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
    const schedule = normalizeTaskSchedule(record.schedule);
    const admission = normalizeAdmission(record.admission);
    const reviewer = normalizeReviewer(record.reviewer);
    const goal = normalizeGoal(record.goal);
    const worker = normalizeWorker(record.worker);
    if ((goal || reviewer) && worker)
        throw new Error("Goal and reviewer modes are only for root tasks.");
    if (reviewer?.status === "running" && record.status !== "active")
        throw new Error("Terminal task cannot have a running reviewer.");
    if (goal?.pendingDelivery && (continuation?.status !== "delivering" || continuation.continuationId !== goal.pendingDelivery))
        throw new Error("Goal reservation does not match its continuation.");
    if (worker?.parentTaskId === record.taskId)
        throw new Error("Worker cannot be its own parent.");
    return { ...record, ...normalized, ...(plan ? { plan } : {}), ...(humanStep ? { humanStep } : {}), ...(steering ? { steering } : {}), ...(schedule ? { schedule } : {}), ...(admission ? { admission } : {}), ...(worker ? { worker } : {}), ...(goal ? { goal } : {}), ...(reviewer ? { reviewer } : {}), contextCoveredCompleted: normalized.context ? coverage : 0, continuation: cloneContinuation(continuation), freshResume: cloneFreshResume(freshResume), chatBinding: cloneChatBinding(chatBinding), humanInput: cloneHumanInput(humanInput), lastHumanInputSourceId };
}
export function createTaskCapsuleStore({ rootDir, now = () => Date.now(), randomId = () => randomUUID().slice(0, 10), maxRetained = DEFAULT_MAX_RETAINED, maxStateBytes = DEFAULT_MAX_STATE_BYTES, getAdmissionLimit = () => 3, getWorkerLimit = () => 2, onEvent = null } = {}) {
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
        if (record.schedule) {
            let schedule = record.schedule;
            if (record.status !== "active" || scheduleBindingHash(record.chatBinding) !== schedule.bindingHash || record.worker || record.goal) {
                const queued = schedule.last?.status === "queued" && record.steering?.items.some(item => item.id === schedule.last?.steeringId && item.status === "queued");
                if (queued) {
                    record.steering = decideSteering(record.steering, schedule.last.steeringId, "cancel", iso(now()));
                    if (record.continuation?.steeringOnly && !steeringPending(record.steering))
                        clearContinuation(record, "scheduled_occurrence_cancelled");
                }
                schedule = disableSchedule(schedule);
            }
            const last = schedule.last;
            if (last?.status === "queued" && last.armId && (record.continuation?.continuationId !== last.armId || !["armed", "delivering"].includes(record.continuation.status))) {
                const item = record.steering?.items.find(item => item.id === last.steeringId);
                if (item?.status === "queued")
                    record.steering = decideSteering(record.steering, item.id, "cancel", iso(now()));
                schedule = disableSchedule(schedule);
            }
            record.schedule = reconcileSchedule(schedule, record.steering, now());
        }
        if (record.status === "active" && record.goal?.status === "accepted" && record.goal.report?.checkpointRevision !== record.checkpointRevision)
            record.goal = { ...record.goal, status: "review", revision: record.goal.revision + 1 };
        // Remove an automatic queue intent when its authoritative arm ends.
        // Explicit manual waiting survives until the human retries or sleeps.
        if (record.admission?.status === "queued" && (record.admission.queueReason === "continuation" && record.continuation?.status !== "armed" ||
            record.admission.queueReason === "fresh_resume" && record.freshResume?.status !== "prepared")) {
            record.admission = nextAdmission(record, "idle");
        }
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
        if (record.admission?.bridge)
            throw admissionError("Task has a reserved or unconfirmed managed chat operation. Review the saved conversation before changing it.", "TASK_ADMISSION_BLOCKED");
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
        const removable = [...records.values()].filter((record) => record.status !== "active" && (!record.worker || records.get(record.worker.parentTaskId)?.status !== "active")).sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)));
        while (records.size >= maxRetained && removable.length) {
            const record = removable.shift();
            records.delete(record.taskId);
            await fs.rm(statePath(record.taskId), { force: true });
        }
        if (records.size >= maxRetained)
            throw new Error("Task Capsule retention limit is full of active tasks; finish or cancel a task before creating another.");
    };
    function limit() {
        const value = getAdmissionLimit();
        if (!Number.isInteger(value) || value < 1 || value > 12)
            throw new Error("Managed chat limit must be between 1 and 12.");
        return value;
    }
    const admitted = () => [...records.values()].filter(record => record.status === "active" && record.admission?.status === "admitted");
    const runningReviewers = () => [...records.values()].filter(record => record.status === "active" && record.reviewer?.status === "running");
    const occupied = () => admitted().length + runningReviewers().length;
    const workersOccupied = () => admitted().filter(record => Boolean(record.worker)).length + runningReviewers().length;
    const workerLimit = () => {
        const value = getWorkerLimit();
        if (!Number.isInteger(value) || value < 1 || value > 8)
            throw new Error("Worker limit must be between 1 and 8.");
        return value;
    };
    const childWorkers = (parentTaskId) => [...records.values()].filter(record => record.worker?.parentTaskId === parentTaskId);
    const assertWorkerApproved = (record) => {
        if (!record.worker)
            return;
        const parent = records.get(record.worker.parentTaskId);
        if (record.worker.approval !== "approved" || !parent || parent.worker || parent.status !== "active")
            throw admissionError("Worker proposal requires human approval and an active root task.", "TASK_ADMISSION_BLOCKED");
    };
    const workerSlotAvailable = (record) => !record.worker || workersOccupied() < workerLimit();
    const queued = () => [...records.values()].filter(record => record.status === "active" && record.admission?.status === "queued")
        .sort((a, b) => Date.parse(a.admission.requestedAt) - Date.parse(b.admission.requestedAt) || a.taskId.localeCompare(b.taskId));
    const checkConversationOwner = (record, binding) => {
        if (binding && [...records.values()].some(other => other.taskId !== record.taskId && other.status === "active" && other.chatBinding?.conversationId === binding.conversationId && (other.admission?.status === "admitted" || Boolean(other.worker) || Boolean(record.worker))))
            throw admissionError("Another admitted task already owns this conversation.", "TASK_ADMISSION_BLOCKED");
    };
    const nextAdmission = (record, status, bridge, queueReason = "manual") => {
        const timestamp = iso(now());
        const revision = (record.admission?.revision ?? 0) + 1;
        if (!Number.isSafeInteger(revision))
            throw new Error("Admission revision limit reached.");
        return { status, revision, requestedAt: record.admission?.status === "queued" || record.admission?.status === "admitted" ? record.admission.requestedAt : timestamp,
            updatedAt: timestamp, ...(status === "queued" ? { queueReason } : {}), ...(bridge ? { bridge } : {}) };
    };
    const persistAdmission = async (record, admission) => {
        const updated = { ...record, admission, updatedAt: admission.updatedAt };
        await persist(updated);
        records.set(record.taskId, updated);
        emit({ component: "task-capsule", type: "task.admission_changed", severity: "info", status: admission.status, message: "Managed task admission changed.", details: { taskId: record.taskId, revision: admission.revision } });
        return updated;
    };
    // The existing capsule mutation lock serializes all capacity decisions.
    // No independent scheduler or cross-file transaction is required.
    const admitWork = async (record, explicit = false, queueReason = "manual") => {
        if (record.status !== "active")
            throw admissionError("Only active tasks can occupy a managed slot.", "TASK_ADMISSION_BLOCKED");
        if (loadErrors.length)
            throw admissionError("Managed admission is unavailable until unreadable Task Capsules are reviewed.", "TASK_ADMISSION_BLOCKED");
        if (record.admission?.bridge)
            throw admissionError("A managed chat operation needs review.", "TASK_ADMISSION_BLOCKED");
        if (record.admission?.status === "sleeping" && !explicit)
            throw admissionError("This managed task is sleeping. Wake it explicitly.", "TASK_ADMISSION_BLOCKED");
        assertWorkerApproved(record);
        checkConversationOwner(record, record.chatBinding);
        if (record.admission?.status === "admitted")
            return record;
        const waiting = queued().filter(other => other.taskId !== record.taskId && workerSlotAvailable(other));
        const ahead = record.admission?.status === "queued" ? waiting.filter(other => Date.parse(other.admission.requestedAt) < Date.parse(record.admission.requestedAt) ||
            (other.admission.requestedAt === record.admission.requestedAt && other.taskId < record.taskId)) : waiting;
        if (occupied() >= limit() || !workerSlotAvailable(record) || ahead.length) {
            if (record.admission?.status !== "queued" || explicit && record.admission.queueReason !== "manual")
                record = await persistAdmission(record, nextAdmission(record, "queued", undefined, queueReason));
            if (explicit)
                return record;
            throw admissionError("Managed chat capacity is queued. No browser mutation was started.", "TASK_ADMISSION_QUEUED");
        }
        return persistAdmission(record, nextAdmission(record, "admitted"));
    };
    const assertUncertainDeliveryReviewed = (record) => {
        if (record.continuation?.status === "failed" && !record.continuation.reviewedAt)
            throw admissionError("Review the uncertain continuation before starting more managed work.", "TASK_ADMISSION_BLOCKED");
    };
    const assertAdmissionAwake = (record) => {
        assertWorkerApproved(record);
        if (record.admission?.status === "sleeping")
            throw admissionError("This managed task is sleeping. Wake it explicitly.", "TASK_ADMISSION_BLOCKED");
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
                let record = validateStoredRecord(JSON.parse(loaded.data));
                if (!record.chatBinding) {
                    const source = record.continuation?.status === "armed" ? record.continuation.target : record.freshResume?.status === "prepared" ? record.freshResume.source : null;
                    if (source)
                        record = { ...record, chatBinding: normalizeChatBinding(source) };
                }
                if (record.admission?.bridge?.status === "reserved") {
                    const bridge = { ...record.admission.bridge, status: "ambiguous" };
                    record = { ...record, admission: nextAdmission(record, "admitted", bridge), updatedAt: iso(now()) };
                    await persist(record);
                }
                if (record.reviewer?.status === "running") {
                    record = { ...record, reviewer: { ...record.reviewer, revision: record.reviewer.revision + 1, status: "interrupted", finishedAt: iso(now()) }, updatedAt: iso(now()) };
                    await persist(record);
                }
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
            if (record.worker && (snapshot.title !== record.worker.title || snapshot.objective !== record.worker.brief))
                throw new Error("The approved worker title and brief cannot be changed by a checkpoint.");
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
    const requestWorker = ({ parentTaskId, expectedRevision, requestId, title, brief, modelChoice, effortLevel }) => withMutation(async () => {
        await initialize();
        const parent = requireTask(parentTaskId);
        if (parent.status !== "active" || parent.worker || !parent.chatBinding)
            throw new Error("Worker proposals need an active, bound root task.");
        if (parent.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, parent.checkpointRevision);
        const proposal = normalizeWorker({ parentTaskId, requestId, revision: 1, title, brief, approval: "pending", ...(modelChoice !== undefined ? { modelChoice } : {}), ...(effortLevel !== undefined ? { effortLevel } : {}) });
        const siblings = childWorkers(parentTaskId);
        const existing = siblings.find(child => child.worker?.requestId === requestId);
        if (existing) {
            if (existing.worker.brief !== proposal.brief || existing.worker.modelChoice !== proposal.modelChoice || existing.worker.effortLevel !== proposal.effortLevel || existing.worker.title !== proposal.title)
                throw new Error("Worker request ID already belongs to a different proposal.");
            return publicTask(existing);
        }
        if (siblings.filter(child => child.status === "active").length >= 8)
            throw new Error("This task has eight active worker proposals. Resolve existing workers first.");
        await prune();
        const taskId = "task-" + randomId(), timestamp = iso(now());
        const snapshot = normalizeSnapshot({ title: proposal.title, objective: proposal.brief, completed: [], next: ["Review the proposed worker with the human."], references: [] });
        const child = { taskId, schemaVersion: TASK_CAPSULE_SCHEMA_VERSION, ...snapshot, status: "active", checkpointRevision: 1, createdAt: timestamp, updatedAt: timestamp,
            completedAt: null, continuation: null, freshResume: null, chatBinding: null, humanInput: null, lastHumanInputSourceId: null, worker: proposal };
        await persist(child);
        records.set(taskId, child);
        emit({ component: "task-capsule", type: "task.worker_proposed", severity: "info", status: "pending", message: "A worker proposal requires human review.", details: { taskId, parentTaskId } });
        return publicTask(child);
    });
    const requestWorkerMessage = ({ parentTaskId, expectedRevision, taskId, expectedWorkerRevision, requestId, text }) => withMutation(async () => {
        await initialize();
        const parent = requireTask(parentTaskId), record = requireTask(taskId), worker = record.worker;
        if (parent.status !== "active" || parent.worker || parent.checkpointRevision !== expectedRevision || record.status !== "active" || worker?.parentTaskId !== parentTaskId || worker.approval !== "approved" || !record.chatBinding)
            throw new Error("A message proposal requires the active root and its approved bound worker.");
        assertDeliveryNotCommitted(record, "propose worker message");
        const message = workerText(text, 2400, "Worker suggestion");
        if (!/^[a-z0-9-]{8,64}$/u.test(requestId))
            throw new Error("Invalid worker suggestion request ID.");
        if (worker.suggestion?.requestId === requestId) {
            if (worker.suggestion.text !== message)
                throw new Error("Worker suggestion request ID already has different text.");
            return publicTask(record);
        }
        if (worker.revision !== expectedWorkerRevision)
            throw admissionError("Worker changed. Refresh first.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        if (worker.suggestionIds?.includes(requestId))
            throw new Error("That worker suggestion was already reviewed.");
        if (worker.suggestion?.status === "pending")
            throw new Error("The previous worker suggestion still needs review.");
        if ((worker.suggestionIds?.length ?? 0) >= 32)
            throw new Error("Worker suggestion history is full. Continue with manually reviewed messages.");
        const updated = { ...record, worker: { ...worker, revision: worker.revision + 1, suggestionIds: [...(worker.suggestionIds ?? []), requestId],
                suggestion: { requestId, text: message, status: "pending", requestedAt: iso(now()) } }, updatedAt: iso(now()) };
        await persist(updated);
        records.set(taskId, updated);
        return publicTask(updated);
    });
    const listWorkers = async (parentTaskId) => {
        await initialize();
        requireTask(parentTaskId);
        return childWorkers(parentTaskId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(publicTask);
    };
    const updateWorker = ({ taskId, expectedRevision, expectedWorkerRevision, action, text, outcome }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId), worker = record.worker;
        if (record.status !== "active" || !worker)
            throw new Error("Only an active worker can be changed.");
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if (worker.revision !== expectedWorkerRevision)
            throw admissionError("Worker changed. Refresh first.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        const parent = requireTask(worker.parentTaskId);
        if (parent.status !== "active" || parent.worker)
            throw new Error("Worker parent is no longer active.");
        assertDeliveryNotCommitted(record, "update worker");
        const timestamp = iso(now()), revision = worker.revision + 1;
        if (!Number.isSafeInteger(revision))
            throw new Error("Worker revision limit reached.");
        let next;
        if (action === "approve") {
            if (worker.approval !== "pending" || record.chatBinding)
                throw new Error("Worker proposal is no longer awaiting approval.");
            next = { ...worker, revision, approval: "approved", approvedAt: timestamp };
        }
        else if (action === "handoff") {
            if (worker.approval !== "approved" || !record.chatBinding || record.admission?.status !== "sleeping" || !["done", "blocked"].includes(outcome ?? ""))
                throw new Error("Sleep the approved worker before saving a reviewed handoff.");
            next = { ...worker, revision, handoff: { text: workerText(text, 2400, "Worker handoff"), outcome: outcome, savedAt: timestamp } };
        }
        else if (action === "dismiss_suggestion") {
            if (worker.suggestion?.status !== "pending")
                throw new Error("No pending worker suggestion.");
            next = { ...worker, revision, suggestion: { ...worker.suggestion, status: "dismissed" } };
        }
        else
            throw new Error("Invalid worker action.");
        const updated = { ...record, worker: next, updatedAt: timestamp };
        await persist(updated);
        records.set(taskId, updated);
        return publicTask(updated);
    });
    // Internal only until the human review UI and agent report tool are wired.
    const requestReviewer = ({ taskId, expectedRevision, requestId, purpose, evidence }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId), prior = record.reviewer;
        if (record.status !== "active" || record.worker || !record.chatBinding)
            throw new Error("Reviewer needs an active bound root task.");
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        const proposal = { purpose: reviewText(purpose, 800, "Review purpose"), evidence: reviewText(evidence, 16000, "Review evidence") };
        assertReviewPacketSafe(proposal.purpose, proposal.evidence);
        if (prior?.requestId === requestId) {
            if (prior.purpose !== proposal.purpose || prior.evidence !== proposal.evidence || prior.checkpointRevision !== expectedRevision)
                throw new Error("Review request ID already has different evidence.");
            return publicTask(record);
        }
        if (prior?.requestIds.includes(requestId))
            throw new Error("Review request ID was already used.");
        if (reviewerNeedsDisposition(prior))
            throw new Error("Resolve the previous review before proposing another.");
        if ((prior?.requestIds.length ?? 0) >= 32)
            throw new Error("Reviewer request history is full.");
        const reviewer = normalizeReviewer({ reviewerId: prior?.reviewerId ?? "reviewer-" + randomId(), revision: (prior?.revision ?? 0) + 1, requestId,
            requestIds: [...(prior?.requestIds ?? []), requestId], checkpointRevision: record.checkpointRevision, ...proposal, status: "pending", proposedAt: iso(now()), ...(prior?.profileId && prior.model ? { previousProvider: { profileId: prior.profileId, model: prior.model } } : prior?.previousProvider ? { previousProvider: prior.previousProvider } : {}) });
        const updated = { ...record, reviewer, updatedAt: iso(now()) };
        await persist(updated);
        records.set(taskId, updated);
        return publicTask(updated);
    });
    const reserveReviewer = ({ taskId, expectedRevision, expectedReviewerRevision, profileId, model }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId), prior = record.reviewer;
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if (prior?.revision !== expectedReviewerRevision)
            throw admissionError("Reviewer changed. Refresh first.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        if (record.status !== "active" || record.worker || prior.status !== "pending" || prior.checkpointRevision !== record.checkpointRevision)
            throw new Error("A current pending review is required.");
        if (record.admission?.status === "sleeping" || loadErrors.length)
            throw admissionError("Reviewer capacity is unavailable for this task.", "TASK_ADMISSION_BLOCKED");
        if (occupied() >= limit() || workersOccupied() >= workerLimit() || queued().some(workerSlotAvailable))
            throw admissionError("Reviewer capacity is busy. Retry from the reviewed proposal when a slot is free.", "TASK_ADMISSION_QUEUED");
        const reviewer = normalizeReviewer({ ...prior, revision: prior.revision + 1, status: "running", profileId, model, startedAt: iso(now()) });
        const updated = { ...record, reviewer, updatedAt: iso(now()) };
        await persist(updated);
        records.set(taskId, updated);
        return reviewer;
    });
    const settleReviewer = ({ taskId, requestId, status, result }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId), prior = record.reviewer;
        if (!prior || prior.status !== "running" || prior.requestId !== requestId)
            throw admissionError("Review reservation changed.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        if (!["completed", "unavailable", "timeout", "interrupted"].includes(status))
            throw new Error("Invalid reviewer outcome.");
        const reviewer = normalizeReviewer({ ...prior, revision: prior.revision + 1, status, finishedAt: iso(now()), ...(status === "completed" ? { result: normalizeReviewResult(result) } : {}) });
        const updated = { ...record, reviewer, updatedAt: iso(now()) };
        await persist(updated);
        records.set(taskId, updated);
        return publicTask(updated);
    });
    const dismissReviewer = ({ taskId, expectedRevision, expectedReviewerRevision }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId), prior = record.reviewer;
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if (prior?.revision !== expectedReviewerRevision)
            throw admissionError("Reviewer changed. Refresh first.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        if (prior.status !== "pending" || record.status !== "active")
            throw new Error("Only pending review proposals can be dismissed.");
        const updated = { ...record, reviewer: normalizeReviewer({ ...prior, revision: prior.revision + 1, status: "dismissed", finishedAt: iso(now()) }), updatedAt: iso(now()) };
        await persist(updated);
        records.set(taskId, updated);
        return publicTask(updated);
    });
    const recordReviewerDisposition = ({ taskId, expectedRevision, expectedReviewerRevision, note, decisions }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId), prior = record.reviewer;
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if (prior?.revision !== expectedReviewerRevision)
            throw admissionError("Reviewer changed. Refresh first.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        if (record.status !== "active" || !["completed", "unavailable", "timeout", "interrupted"].includes(prior.status))
            throw new Error("Review has no outcome to record.");
        const disposition = normalizeReviewDisposition({ note, decisions, checkpointRevision: record.checkpointRevision, savedAt: iso(now()) }, prior.result?.findings.length ?? 0);
        const updated = { ...record, reviewer: normalizeReviewer({ ...prior, revision: prior.revision + 1, disposition }), updatedAt: iso(now()) };
        await persist(updated);
        records.set(taskId, updated);
        return publicTask(updated);
    });
    const updateGoal = ({ taskId, expectedRevision, expectedGoalRevision, action, configuration }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId), prior = record.goal;
        if (record.status !== "active" || record.worker || !record.chatBinding)
            throw new Error("Goal mode requires an active bound root task.");
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if ((prior?.revision ?? 0) !== expectedGoalRevision)
            throw admissionError("Goal changed. Refresh first.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        assertDeliveryNotCommitted(record, "change goal");
        assertFreshResumeNotUnresolved(record, "change goal");
        let goal;
        if (action === "configure") {
            if (!configuration || prior && !["stopped", "accepted", "exhausted"].includes(prior.status) && !goalExhausted(prior, now()))
                throw new Error("Stop the existing goal before configuring another.");
            assertUncertainDeliveryReviewed(record);
            goal = createGoal(configuration, now(), (prior?.revision ?? 0) + 1);
        }
        else if (action === "manual") {
            if (!prior || !["stopped", "accepted"].includes(prior.status))
                throw new Error("Explicitly stop the goal before switching to manual mode.");
            goal = undefined;
        }
        else {
            if (!prior)
                throw new Error("No goal is configured.");
            if (action === "resume" || action === "accept")
                assertUncertainDeliveryReviewed(record);
            if (action === "resume" && record.admission?.status === "sleeping")
                throw new Error("Wake the task before resuming its goal.");
            goal = goalAction(prior, action, record.checkpointRevision, now());
        }
        const updated = { ...record, goal, checkpointRevision: record.checkpointRevision + (action === "manual" ? 1 : 0), updatedAt: iso(now()) };
        const cancelled = clearContinuation(updated, "goal_changed"), resumeCancelled = clearPreparedFreshResume(updated, "goal_changed");
        await persist(updated);
        records.set(taskId, updated);
        if (cancelled)
            emitContinuationState(updated);
        if (resumeCancelled)
            emitFreshResumeState(updated);
        return publicTask(updated);
    });
    const reportGoal = ({ taskId, expectedRevision, expectedGoalRevision, decision, findings, next }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId), goal = record.goal;
        if (record.status !== "active" || !goal)
            throw new Error("No active goal is configured.");
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if (goal.revision !== expectedGoalRevision)
            throw admissionError("Goal changed. Refresh first.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        assertDeliveryNotCommitted(record, "report goal");
        if (decision === "continue" && ((goal.lastAttemptCheckpointRevision ?? 0) >= record.checkpointRevision || goal.report?.consumed && goal.report.checkpointRevision === record.checkpointRevision))
            throw new Error("Save a new checkpoint before proposing another goal continuation.");
        const updated = { ...record, goal: recordGoalReport(goal, record.checkpointRevision, { decision, findings, next }, now()), updatedAt: iso(now()) };
        const cancelled = clearContinuation(updated, "goal_report_changed");
        await persist(updated);
        records.set(taskId, updated);
        if (cancelled)
            emitContinuationState(updated);
        return publicTask(updated);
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
    // The human-owned scheduler will call these internal operations through the
    // same Capsule mutation owner. No independent chat sender or model writer.
    const configureSchedule = ({ taskId, expectedRevision, expectedScheduleRevision, input }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if ((record.schedule?.revision ?? 0) !== expectedScheduleRevision)
            throw Object.assign(new Error("Schedule changed. Refresh first."), { code: TASK_CAPSULE_ERROR_CODES.revisionConflict });
        if (record.status !== "active" || !record.chatBinding || record.worker || record.goal)
            throw new Error("Scheduling requires an active bound root task in manual mode.");
        if (schedulePending(record.schedule) || (record.schedule?.last?.status === "ambiguous" && steeringUncertain(record.steering)))
            throw new Error("Resolve the existing scheduled occurrence before replacing its schedule.");
        assertDeliveryNotCommitted(record, "configure schedule");
        assertUncertainDeliveryReviewed(record);
        assertFreshResumeNotUnresolved(record, "configure schedule");
        const schedule = createTaskSchedule(input, "schedule-" + randomUUID(), scheduleBindingHash(record.chatBinding), expectedScheduleRevision + 1);
        const updated = { ...record, schedule, updatedAt: iso(now()) };
        await persist(updated);
        records.set(taskId, updated);
        return publicTask(updated);
    });
    const cancelSchedule = ({ taskId, expectedRevision, expectedScheduleRevision }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if (!record.schedule || record.schedule.revision !== expectedScheduleRevision)
            throw Object.assign(new Error("Schedule changed. Refresh first."), { code: TASK_CAPSULE_ERROR_CODES.revisionConflict });
        const updated = { ...record, schedule: disableSchedule(record.schedule), updatedAt: iso(now()) };
        const item = updated.steering?.items.find(item => item.id === record.schedule.last?.steeringId);
        if (item?.status === "queued") {
            updated.steering = decideSteering(updated.steering, item.id, "cancel", updated.updatedAt);
            if (updated.continuation?.steeringOnly && !steeringPending(updated.steering))
                clearContinuation(updated, "scheduled_occurrence_cancelled");
        }
        await persist(updated);
        records.set(taskId, updated);
        return publicTask(updated);
    });
    const queueScheduledOccurrence = ({ taskId, expectedRevision, expectedScheduleRevision, runNow = false }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId), schedule = record.schedule;
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if (!schedule || schedule.revision !== expectedScheduleRevision)
            throw Object.assign(new Error("Schedule changed. Refresh first."), { code: TASK_CAPSULE_ERROR_CODES.revisionConflict });
        if (record.status !== "active" || !record.chatBinding || record.worker || record.goal || schedule.bindingHash !== scheduleBindingHash(record.chatBinding))
            throw new Error("Scheduled task binding or mode changed.");
        if (!schedule.enabled || schedulePending(schedule) || schedule.last?.settledAt && !schedule.last.noticeAt)
            return { task: publicTask(record), outcome: "waiting" };
        const prepared = prepareScheduleOccurrence(schedule, now(), runNow);
        if (!prepared)
            return { task: publicTask(record), outcome: "waiting" };
        if (prepared.last?.status !== "skipped") {
            if (record.humanStep?.status === "open" || record.humanInput || record.reviewer?.status === "running" || record.continuation?.status === "armed" || steeringBlocked(record.steering))
                return { task: publicTask(record), outcome: "blocked" };
            assertAdmissionAwake(record);
            assertDeliveryNotCommitted(record, "schedule occurrence");
            assertUncertainDeliveryReviewed(record);
            assertNoLiveFreshResume(record, "schedule occurrence");
        }
        const updated = { ...record, schedule: prepared, updatedAt: iso(now()) };
        if (prepared.last?.status === "queued")
            updated.steering = enqueueSteering(record.steering, schedule.text, prepared.last.steeringId, updated.updatedAt);
        // Occurrence identity and exact steering item commit together. A restart
        // may resume the existing item but cannot enqueue the same occurrence.
        await persist(updated);
        records.set(taskId, updated);
        return { task: publicTask(updated), outcome: prepared.last?.status === "skipped" ? "skipped" : "queued" };
    });
    const scheduledTasks = async () => {
        await initialize();
        return [...records.values()].filter(record => record.schedule && (record.status === "active" && (record.schedule.enabled || schedulePending(record.schedule)) || record.schedule.last?.settledAt && !record.schedule.last.noticeAt)).map(publicTask);
    };
    const claimScheduleNotice = (taskId, occurrenceId) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId), schedule = record.schedule, last = schedule?.last;
        if (!schedule || !last || last.id !== occurrenceId || !last.settledAt || last.noticeAt)
            return null;
        const updated = { ...record, schedule: { ...schedule, revision: schedule.revision + 1, last: { ...last, noticeAt: iso(now()) } }, updatedAt: iso(now()) };
        await persist(updated);
        records.set(taskId, updated);
        return { taskId, status: last.status, notifyTelegram: schedule.notifyTelegram === true };
    });
    const admissionSnapshot = async () => {
        await initialize();
        return { limit: limit(), occupied: occupied(), queued: queued().length,
            waiting: queued().map(record => record.taskId), workerLimit: workerLimit(), workersOccupied: workersOccupied(), reviewersOccupied: runningReviewers().length, unreadable: loadErrors.length,
            scope: "managed_tasks", overLimit: occupied() > limit() };
    };
    const updateAdmission = ({ taskId, expectedRevision, expectedAdmissionRevision, action, expectedBinding }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status !== "active")
            throw admissionError("Only active tasks can change admission.", "TASK_ADMISSION_BLOCKED");
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if ((record.admission?.revision ?? 0) !== expectedAdmissionRevision)
            throw admissionError("The managed admission changed. Refresh first.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        if (action === "request") {
            return publicTask(await admitWork(record, true));
        }
        if (action === "acknowledge") {
            const uncertainBridge = record.admission?.bridge?.status === "ambiguous";
            const uncertainContinuation = record.continuation?.status === "failed" && !record.continuation.reviewedAt;
            if (!uncertainBridge && !uncertainContinuation)
                throw admissionError("No uncertain managed chat operation to acknowledge.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
            // Keep a previously admitted slot, but never acquire a new slot just to
            // acknowledge an old (pre-admission) continuation receipt.
            const updated = { ...record, admission: nextAdmission(record, record.admission?.status ?? "idle"),
                continuation: uncertainContinuation && record.continuation ? { ...record.continuation, reviewedAt: iso(now()) } : record.continuation, updatedAt: iso(now()) };
            if (updated.admission?.status === "queued" && record.admission?.queueReason)
                updated.admission.queueReason = record.admission.queueReason;
            await persist(updated);
            records.set(taskId, updated);
            return publicTask(updated);
        }
        if (action !== "sleep")
            throw new Error("Invalid admission action.");
        if (JSON.stringify(record.chatBinding) !== JSON.stringify(expectedBinding ?? null))
            throw admissionError("The task conversation changed. Refresh first.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        assertDeliveryNotCommitted(record, "sleep");
        if (record.reviewer?.status === "running")
            throw new Error("Stop the running reviewer before sleeping its parent.");
        assertUncertainDeliveryReviewed(record);
        assertFreshResumeNotUnresolved(record, "sleep");
        if (steeringUncertain(record.steering))
            throw admissionError("Review uncertain steering before releasing capacity.", "TASK_ADMISSION_BLOCKED");
        if (record.admission?.status === "sleeping")
            return publicTask(record);
        const updated = { ...record, admission: nextAdmission(record, "sleeping"), ...(record.goal ? { goal: pauseGoalForStop(record.goal) } : {}), updatedAt: iso(now()) };
        const cancelled = clearContinuation(updated, "task_sleeping"), resumeCancelled = clearPreparedFreshResume(updated, "task_sleeping");
        await persist(updated);
        records.set(taskId, updated);
        if (cancelled)
            emitContinuationState(updated);
        if (resumeCancelled)
            emitFreshResumeState(updated);
        return publicTask(updated);
    });
    // CLI and Telegram use the same slot and reservation as task continuation.
    // The existing browser bridge remains the only external send implementation.
    const reserveManagedChat = ({ taskId, expectedRevision, expectedAdmissionRevision, expectedWorkerRevision, kind, binding, message }) => withMutation(async () => {
        await initialize();
        let record = requireTask(taskId);
        if (record.checkpointRevision !== expectedRevision)
            throw revisionConflict(expectedRevision, record.checkpointRevision);
        if (expectedAdmissionRevision !== undefined && (record.admission?.revision ?? 0) !== expectedAdmissionRevision)
            throw admissionError("Managed admission changed.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        if (record.worker && record.worker.revision !== expectedWorkerRevision)
            throw admissionError("Worker revision changed or local review is missing.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        assertDeliveryNotCommitted(record, "start a managed chat operation");
        if (record.goal)
            throw new Error("Use the evidence-based goal continuation, or explicitly switch to manual mode.");
        assertUncertainDeliveryReviewed(record);
        assertNoLiveFreshResume(record, "start a managed chat operation");
        if (record.continuation?.status === "armed" || record.humanStep?.status === "open" || steeringBlocked(record.steering))
            throw admissionError("Resolve pending continuation, human step or steering before a separate chat send.", "TASK_ADMISSION_BLOCKED");
        if (kind === "start" ? Boolean(record.chatBinding) : !binding || JSON.stringify(record.chatBinding) !== JSON.stringify(normalizeChatBinding(binding)))
            throw admissionError("Managed chat operation does not match the saved conversation.", "TASK_ADMISSION_BLOCKED");
        record = await admitWork(record);
        const bridge = { id: "chatop-" + randomId(), kind, status: "reserved", reservedAt: iso(now()) };
        const updated = { ...record, admission: nextAdmission(record, "admitted", bridge), updatedAt: iso(now()) };
        if (kind === "send" && updated.worker) {
            const worker = updated.worker, suggestion = worker.suggestion;
            const consumed = suggestion?.status === "pending" && suggestion.text === message;
            if (worker.handoff || consumed) {
                const { handoff, ...rest } = worker;
                updated.worker = { ...rest, revision: worker.revision + 1, ...(consumed ? { suggestion: { ...suggestion, status: "used" } } : {}) };
            }
        }
        await persist(updated);
        records.set(taskId, updated);
        return bridge.id;
    });
    const settleManagedChat = ({ taskId, operationId, outcome, binding }) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        const bridge = record.admission?.bridge;
        if (!bridge || bridge.id !== operationId || bridge.status !== "reserved")
            throw admissionError("Managed chat reservation changed.", TASK_CAPSULE_ERROR_CODES.revisionConflict);
        if (!["confirmed", "not_started", "ambiguous"].includes(outcome))
            throw new Error("Invalid managed chat outcome.");
        const normalized = outcome === "confirmed" && binding ? normalizeChatBinding(binding) : null;
        if (outcome === "confirmed" && bridge.kind === "start" && !normalized)
            throw new Error("Confirmed chat start requires its exact binding.");
        if (normalized) {
            if (bridge.kind === "send" && (!record.chatBinding || record.chatBinding.conversationId !== normalized.conversationId ||
                record.chatBinding.browserContext !== normalized.browserContext || record.chatBinding.browserInstanceId !== normalized.browserInstanceId))
                throw new Error("Managed chat receipt differs from the saved conversation.");
            checkConversationOwner(record, normalized);
        }
        const updated = { ...record, chatBinding: normalized ?? record.chatBinding,
            admission: nextAdmission(record, "admitted", outcome === "ambiguous" ? { ...bridge, status: "ambiguous" } : undefined), updatedAt: iso(now()) };
        await persist(updated);
        records.set(taskId, updated);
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
        if (reviewerNeedsDisposition(record.reviewer))
            throw new Error("Resolve the reviewer proposal or record its outcome before finishing.");
        if (record.goal && (record.goal.status !== "accepted" || record.goal.report?.checkpointRevision !== record.checkpointRevision))
            throw new Error("Goal completion requires current evidence accepted by the human; stop and switch to manual mode if needed.");
        if (childWorkers(taskId).some(child => child.status === "active"))
            throw new Error("Finish or cancel active workers before finishing their parent.");
        if (record.worker && (!record.worker.handoff || record.admission?.status !== "sleeping" || record.worker.suggestion?.status === "pending"))
            throw new Error("Sleep the worker and save a reviewed handoff before finishing.");
        if (record.humanStep?.status === "open")
            throw new Error("Resolve the open human step before finishing the task.");
        if (steeringBlocked(record.steering))
            throw new Error("Resolve pending or uncertain human steering before finishing the task.");
        assertDeliveryNotCommitted(record, "finish");
        assertUncertainDeliveryReviewed(record);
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
        if (record.reviewer?.status === "running")
            throw new Error("Stop the running reviewer before cancelling its parent.");
        if (childWorkers(taskId).some(child => child.status === "active"))
            throw new Error("Cancel or finish active workers before cancelling their parent.");
        if (record.worker && record.chatBinding && record.admission?.status !== "sleeping")
            throw new Error("Sleep the bound worker before cancelling.");
        assertDeliveryNotCommitted(record, "cancel");
        assertUncertainDeliveryReviewed(record);
        assertFreshResumeNotUnresolved(record, "cancel");
        const continuationCancelled = clearContinuation(record, "task_cancelled");
        const resumeCancelled = clearPreparedFreshResume(record, "task_cancelled");
        if (record.goal && !["stopped", "accepted"].includes(record.goal.status))
            record.goal = goalAction(record.goal, "stop", record.checkpointRevision, now());
        if (record.reviewer?.status === "pending")
            record.reviewer = normalizeReviewer({ ...record.reviewer, revision: record.reviewer.revision + 1, status: "dismissed", finishedAt: iso(now()) });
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
        if (record.worker && records.get(record.worker.parentTaskId)?.status === "active")
            throw new Error("Worker history is retained until its parent is terminal.");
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
        if (record.worker && (!current || current.conversationId !== normalized.conversationId || current.browserContext !== normalized.browserContext))
            throw new Error("Worker chat ownership is set only by its approved start receipt.");
        if (record.admission?.bridge)
            throw admissionError("Managed chat operation has not settled.", "TASK_ADMISSION_BLOCKED");
        if (record.continuation?.status === "delivering" || record.freshResume?.status === "creating")
            throw new Error("A conversation delivery is in progress.");
        if (record.admission?.status === "admitted" || record.worker || [...records.values()].some(other => other.worker && other.status === "active" && other.chatBinding?.conversationId === normalized.conversationId))
            checkConversationOwner(record, normalized);
        if (steeringBlocked(record.steering) && (!current || current.browserContext !== normalized.browserContext ||
            current.browserInstanceId !== normalized.browserInstanceId || current.conversationId !== normalized.conversationId || current.canonicalUrl !== normalized.canonicalUrl))
            throw new Error("Pending steering belongs to the saved conversation.");
        if (current && current.browserContext === normalized.browserContext && current.browserInstanceId === normalized.browserInstanceId && current.tabId === normalized.tabId && current.conversationId === normalized.conversationId && current.canonicalUrl === normalized.canonicalUrl) {
            return publicTask(record);
        }
        if (record.goal)
            throw new Error("Goal mode retains its saved conversation; use explicit rebind while paused.");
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
        if (record.worker && (!record.chatBinding || record.chatBinding.conversationId !== binding.conversationId || record.chatBinding.browserContext !== binding.browserContext))
            throw new Error("Worker cannot transfer to another conversation or browser context.");
        assertUncertainDeliveryReviewed(record);
        if (record.admission?.status === "admitted" || record.worker || [...records.values()].some(other => other.worker && other.status === "active" && other.chatBinding?.conversationId === binding.conversationId))
            checkConversationOwner(record, binding);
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
        if (record.goal && (record.goal.status === "running" || prior?.conversationId !== normalized.conversationId))
            throw new Error("Pause the goal before recovering its existing conversation; switch to manual mode to change conversations.");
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
    const armContinuation = ({ taskId, ttlMinutes = 15, chainId = null, hop = 1, target = null, expectedRevision, steeringOnly = false, scheduledOccurrenceId } = {}) => withMutation(async () => {
        await initialize();
        const record = requireTask(taskId);
        if (record.status !== "active")
            throw new Error("Only active Task Capsules can arm Auto Continue.");
        if (record.humanStep?.status === "open")
            throw new Error("Auto Continue is waiting for an explicit human step.");
        assertAdmissionAwake(record);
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
        assertUncertainDeliveryReviewed(record);
        if ((steeringPending(record.steering) || steeringOnly) && !exactTarget(record, target))
            throw new Error("Steering requires the exact saved conversation.");
        if (steeringOnly && !steeringPending(record.steering))
            throw new Error("No queued steering remains.");
        const scheduled = record.schedule?.last;
        if (scheduled?.status === "queued") {
            if (!steeringOnly || scheduled.id !== scheduledOccurrenceId || scheduled.armId || !record.schedule?.enabled || record.humanInput || record.reviewer?.status === "running")
                throw new Error("The scheduled occurrence requires its exact delivery owner.");
        }
        else if (scheduledOccurrenceId)
            throw new Error("Scheduled occurrence changed.");
        if (steeringUncertain(record.steering))
            throw new Error("Acknowledge the uncertain steering delivery before continuing.");
        assertNoLiveFreshResume(record, "arm Auto Continue");
        if (target && record.chatBinding && !exactTarget(record, target))
            throw new Error("Auto Continue target differs from the saved conversation.");
        if (record.worker)
            throw new Error("Worker messages require explicit local review; use the saved worker conversation.");
        if (record.goal)
            assertGoalContinuation(record.goal, record.checkpointRevision, now());
        if (target && (record.admission?.status === "admitted" || [...records.values()].some(other => other.worker && other.status === "active" && other.chatBinding?.conversationId === target.conversationId)))
            checkConversationOwner(record, target);
        if (!Number.isInteger(ttlMinutes) || ttlMinutes < 1 || ttlMinutes > MAX_TTL_MINUTES)
            throw new Error(`Auto Continue TTL must be between 1 and ${MAX_TTL_MINUTES} minutes.`);
        if (!Number.isInteger(hop) || hop < 1 || hop > 100)
            throw new Error("Auto Continue hop must be between 1 and 100.");
        const normalizedTarget = normalizeContinuationTarget(target);
        const armedAtMs = now();
        if (normalizedTarget && !record.chatBinding)
            record.chatBinding = normalizeChatBinding(normalizedTarget);
        record.continuation = { ...(steeringOnly ? { steeringOnly: true } : {}), continuationId: `cont-${randomId()}`, status: "armed", checkpointRevision: record.checkpointRevision, armedAt: iso(armedAtMs), expiresAt: iso(armedAtMs + ttlMinutes * 60_000), chainId: chainId || `chain-${randomId()}`, hop, target: normalizedTarget, reason: null };
        if (scheduledOccurrenceId && record.schedule && scheduled)
            record.schedule = { ...record.schedule, revision: record.schedule.revision + 1, last: { ...scheduled, armId: record.continuation.continuationId } };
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
            const cancelled = clearContinuation(record, reason);
            const goal = record.goal && record.status === "active" ? pauseGoalForStop(record.goal) : record.goal;
            const schedule = reason === "emergency_stop" && record.schedule ? disableSchedule(record.schedule) : record.schedule;
            const scheduledItem = reason === "emergency_stop" && record.schedule?.last?.steeringId ? record.steering?.items.find(item => item.id === record.schedule.last.steeringId && item.status === "queued") : undefined;
            if (!cancelled && goal === record.goal && schedule === record.schedule && !scheduledItem)
                continue;
            if (scheduledItem)
                record.steering = decideSteering(record.steering, scheduledItem.id, "cancel", iso(now()));
            record.schedule = schedule;
            record.goal = goal;
            record.updatedAt = iso(now());
            await persist(record);
            changed.push(record.taskId);
            if (cancelled)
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
        assertAdmissionAwake(record);
        if (record.worker)
            throw new Error("A persistent worker retains its approved conversation.");
        if (record.goal)
            throw new Error("Switch explicitly to manual mode before a fresh-chat handoff.");
        assertDeliveryNotCommitted(record, "prepare Fresh Chat Resume");
        assertUncertainDeliveryReviewed(record);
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
        if (record.chatBinding && !exactTarget(record, normalizedSource))
            throw new Error("Fresh Chat Resume source differs from the saved conversation.");
        if (record.admission?.status === "admitted" || [...records.values()].some(other => other.worker && other.status === "active" && other.chatBinding?.conversationId === normalizedSource.conversationId))
            checkConversationOwner(record, normalizedSource);
        if (!record.chatBinding)
            record.chatBinding = normalizeChatBinding(normalizedSource);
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
        if (record.status !== "active" || !exactTarget(record, freshResume.source) || record.humanStep?.status === "open" || steeringBlocked(record.steering))
            throw admissionError("Fresh Chat Resume no longer matches the saved task.", "TASK_ADMISSION_BLOCKED");
        const admittedRecord = await admitWork(record, false, "fresh_resume");
        const started = iso(now());
        const updated = { ...admittedRecord, freshResume: { ...freshResume, status: "creating", mutationStartedAt: started, reason: null }, updatedAt: started };
        await persist(updated);
        records.set(taskId, updated);
        emit({ component: "task-capsule", type: "fresh_resume.mutation_reserved", severity: "info", status: "creating", message: "Fresh Chat Resume reserved browser mutation before creating a destination chat.", details: { taskId: record.taskId, resumeId } });
        return publicTask(updated);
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
            const confirmedDestination = normalizeFreshResumeDestination(destination, freshResume.source);
            checkConversationOwner(record, confirmedDestination);
            freshResume.destination = confirmedDestination;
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
            (continuation.target && !exactTarget(record, continuation.target)) ||
            ((steeringPending(record.steering) || continuation.steeringOnly) && !exactTarget(record, continuation.target)) ||
            (continuation.steeringOnly && !steeringPending(record.steering)) || steeringUncertain(record.steering)) {
            const updated = { ...record, continuation: { ...continuation, status: "cancelled", reason: "steering_binding_changed" }, updatedAt: iso(now()) };
            await persist(updated);
            records.set(taskId, updated);
            emitContinuationState(updated);
            throw new Error("Continuation reservation no longer matches the saved task.");
        }
        if (record.schedule?.last?.armId === continuationId && (record.humanInput || record.reviewer?.status === "running"))
            throw new Error("Scheduled delivery is waiting for human input or review.");
        if (record.goal) {
            if (goalExhausted(record.goal, now()) && record.goal.status === "running") {
                const updated = { ...record, goal: { ...record.goal, status: "exhausted", revision: record.goal.revision + 1 }, continuation: { ...continuation, status: "cancelled", reason: "goal_budget_exhausted" }, updatedAt: iso(now()) };
                await persist(updated);
                records.set(taskId, updated);
                emitContinuationState(updated);
                throw new Error("Goal budget exhausted.");
            }
            assertGoalContinuation(record.goal, record.checkpointRevision, now());
        }
        const admittedRecord = await admitWork(record, false, "continuation");
        const started = iso(now());
        const updated = { ...admittedRecord, continuation: { ...continuation, status: "delivering", reason: null, deliveryStartedAt: started },
            steering: reserveSteering(record.steering, continuationId), updatedAt: started };
        if (updated.worker?.handoff) {
            const { handoff, ...worker } = updated.worker;
            updated.worker = { ...worker, revision: worker.revision + 1 };
        }
        if (updated.goal)
            updated.goal = reserveGoalContinuation(updated.goal, updated.checkpointRevision, continuationId, now());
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
        if (updated.goal?.pendingDelivery)
            updated.goal = settleGoalContinuation(updated.goal, continuationId, status === "delivered", now());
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
                if (record.goal?.pendingDelivery)
                    record.goal = settleGoalContinuation(record.goal, continuation.continuationId, false, now());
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
    return Object.freeze({ initialize, checkpoint, requestReviewer, reserveReviewer, settleReviewer, dismissReviewer, recordReviewerDisposition, updateGoal, reportGoal, requestWorker, requestWorkerMessage, listWorkers, updateWorker, updatePlan, requestHumanStep, resolveHumanStep, updateSteering, configureSchedule, cancelSchedule, queueScheduledOccurrence, scheduledTasks, claimScheduleNotice, admissionSnapshot, updateAdmission, reserveManagedChat, settleManagedChat, read, readInternal, findBoundTasks, list, finish, cancel, remove, bindChat, rebindChat, queueHumanInput, armContinuation, cancelContinuation, cancelAllContinuations, pendingContinuations, reserveContinuationDelivery, settleContinuationDelivery, expireContinuation, reconcileContinuationsAfterRestart, prepareFreshResume, reserveFreshResumeMutation, settleFreshResume, cancelFreshResume, abandonFreshResume, cancelAllFreshResumes, reconcileFreshResumesAfterRestart, snapshot: async () => ({ tasks: await list({ limit: 50 }), loadErrors: [...loadErrors] }) });
}
