// Worker records are child Capsule metadata, not a new execution engine.
export type TaskWorker = {
  parentTaskId: string;
  requestId: string;
  revision: number;
  title: string;
  brief: string;
  modelChoice?: string;
  effortLevel?: number;
  reviewer?: true;

};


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
      !Number.isSafeInteger(w.revision) || w.revision < 1)
    throw new Error("Worker identity is invalid.");
  if(w.reviewer!==undefined&&w.reviewer!==true)throw new Error("Invalid worker role.");
  const title = workerText(w.title, 160, "Worker title");
  const brief = workerText(w.brief, 2400, "Worker brief");
  const modelChoice = w.modelChoice === undefined ? undefined : workerText(w.modelChoice, 80, "Provider model");
  if (w.effortLevel !== undefined && (!modelChoice || !Number.isInteger(w.effortLevel) || w.effortLevel < 0 || w.effortLevel > 12))
    throw new Error("Worker effort is invalid.");
  return {parentTaskId:w.parentTaskId,requestId:w.requestId,revision:w.revision,title,brief,
    ...(modelChoice!==undefined?{modelChoice}:{}),
    ...(w.effortLevel!==undefined?{effortLevel:w.effortLevel}:{}),
    ...(w.reviewer===true?{reviewer:true as const}:{})};
}
