// Worker records are child Capsule metadata, not a new execution engine.
export type TaskWorker = {
  parentTaskId: string;
  requestId: string;
  revision: number;
  title: string;
  brief: string;
  modelChoice?: string;
  effortLevel?: number;
  approval: "pending" | "approved";
  approvedAt?: string;
  handoff?: { text: string; outcome: "done" | "blocked"; savedAt: string };
  suggestion?: { requestId: string; text: string; status: "pending" | "used" | "dismissed"; requestedAt: string };
  suggestionIds?: string[];
};

const validDate = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));

export function workerText(value: unknown, max: number, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > max ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))
    throw new Error(label + " is invalid or too long.");
  return value.replace(/\r\n?/gu, "\n").trim();
}

export function normalizeWorker(value: unknown): TaskWorker | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Stored worker is invalid.");
  const w = value as TaskWorker;
  if (!/^task-[a-z0-9-]{6,80}$/u.test(w.parentTaskId) || !/^[a-z0-9-]{8,64}$/u.test(w.requestId) ||
      !Number.isSafeInteger(w.revision) || w.revision < 1 || !["pending", "approved"].includes(w.approval) ||
      (w.approval === "approved" ? !validDate(w.approvedAt) : w.approvedAt !== undefined))
    throw new Error("Worker identity is invalid.");
  const title = workerText(w.title, 160, "Worker title");
  const brief = workerText(w.brief, 2400, "Worker brief");
  const modelChoice = w.modelChoice === undefined ? undefined : workerText(w.modelChoice, 80, "Provider model");
  if (w.effortLevel !== undefined && (!modelChoice || !Number.isInteger(w.effortLevel) || w.effortLevel < 0 || w.effortLevel > 12))
    throw new Error("Worker effort is invalid.");
  const suggestion=w.suggestion;
  const ids=w.suggestionIds;
  if(ids!==undefined&&(!Array.isArray(ids)||ids.length>32||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=="string"||!/^[a-z0-9-]{8,64}$/u.test(id))))throw new Error("Worker suggestion history is invalid.");
  if(suggestion!==undefined&&(!suggestion||!ids?.includes(suggestion.requestId)||!["pending","used","dismissed"].includes(suggestion.status)||!validDate(suggestion.requestedAt)))throw new Error("Worker suggestion is invalid.");
  const h = w.handoff;
  if (h !== undefined && (!h || w.approval !== "approved" || !["done", "blocked"].includes(h.outcome) || !validDate(h.savedAt)))
    throw new Error("Worker handoff is invalid.");
  return { parentTaskId: w.parentTaskId, requestId: w.requestId, revision: w.revision, title, brief, approval: w.approval,
    ...(modelChoice ? { modelChoice } : {}), ...(w.effortLevel !== undefined ? { effortLevel: w.effortLevel } : {}),
    ...(w.approvedAt ? { approvedAt: w.approvedAt } : {}),
    ...(ids?{suggestionIds:[...ids]}:{}),...(suggestion?{suggestion:{requestId:suggestion.requestId,text:workerText(suggestion.text,2400,"Worker suggestion"),status:suggestion.status,requestedAt:suggestion.requestedAt}}:{}),
    ...(h ? { handoff: { text: workerText(h.text, 2400, "Worker handoff"), outcome: h.outcome, savedAt: h.savedAt } } : {}) };
}
