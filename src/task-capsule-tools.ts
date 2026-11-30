import type * as zod from "zod/v4";

type TaskId = string;
type TaskStatus = "active" | "completed" | "cancelled";
type ReferenceType = "project" | "branch" | "commit" | "file" | "url" | "note";
type TaskReference = Readonly<{ type: ReferenceType; label: string; value: string }>;
type TaskSnapshot = {
  task_id?: string | undefined;
  chat_context?: "agent" | "user" | "native" | undefined;
  title: string;
  objective: string;
  completed: string[];
  next: string[];
  references: TaskReference[];
};
type TaskCheckpoint = TaskSnapshot & { taskId: string | undefined };
type TaskIdentity = { taskId: string };
type TaskListing = { status?: TaskStatus; limit: number };
type ArmInput = { task_id: TaskId; ttl_minutes: number; chat_context?: "agent" | "user" | "native" | undefined };
type CancelInput = { task_id: TaskId };
type ToolInputs = {
  task_checkpoint: TaskSnapshot & {auto_continue?: boolean};
  task_read: CancelInput;
  task_list: TaskListing;
  task_finish: CancelInput;
  task_cancel: CancelInput;
  task_rebind_chat: {task_id: TaskId; chat_context?: "agent" | "user" | "native" | undefined};
  continuation_arm: ArmInput;
  continuation_cancel: CancelInput;
  task_resume_fresh: CancelInput;
  task_resume_cancel: CancelInput;
  task_resume_abandon: CancelInput;
};
type ToolName = keyof ToolInputs;
type ToolResult = {content: {type:"text";text:string}[]};
type ToolDefinition = {
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {title: string;readOnlyHint: boolean;destructiveHint: boolean;idempotentHint: boolean;openWorldHint: boolean};
};
type RegisterRawTool = <Name extends ToolName>(
  name: Name,
  definition: ToolDefinition,
  handler: (input: ToolInputs[Name]) => Promise<ToolResult>,
  options: {capabilityDomain:"runtime"},
) => unknown;
type Store = {
  checkpoint: (input: TaskCheckpoint) => Promise<TaskIdentity>;
  read: (taskId: TaskId) => Promise<unknown>;
  list: (query: TaskListing) => Promise<unknown>;
  finish: (taskId: TaskId) => Promise<unknown>;
  cancel: (taskId: TaskId) => Promise<unknown>;
};
type AutoContinueController = {
  captureBinding: (taskId: TaskId, preferredContext?: "agent" | "user" | "native") => Promise<unknown>;
  armBound: (input: {taskId: TaskId;ttlMinutes: number;preferredContext?: "agent" | "user" | "native" | undefined}) => Promise<unknown>;
  rebindCurrent: (taskId: TaskId, preferredContext?: "agent" | "user" | "native") => Promise<unknown>;
  cancel: (taskId: TaskId, reason: "agent_cancelled") => Promise<unknown>;
};
type FreshChatResumeController = {
  prepare: (input: {taskId: TaskId}) => Promise<unknown>;
  cancel: (taskId: TaskId, reason: "agent_cancelled") => Promise<unknown>;
  abandon: (taskId: TaskId, reason: "agent_abandoned") => Promise<unknown>;
};
type RegistrationOptions = {
  registerRawTool?: RegisterRawTool | undefined;
  z?: typeof zod | undefined;
  store?: Store | undefined;
  autoContinueController?: AutoContinueController | undefined;
  freshChatResumeController?: FreshChatResumeController | undefined;
};

export function registerTaskCapsuleTools({ registerRawTool, z, store, autoContinueController, freshChatResumeController }:RegistrationOptions = {}):void {
  if (typeof registerRawTool !== "function" || !z || !store || !autoContinueController || !freshChatResumeController) throw new Error("Task Capsule tool registration dependencies are missing.");
  const referenceSchema = z.object({
    type: z.enum(["project", "branch", "commit", "file", "url", "note"]),
    label: z.string().min(1).max(120),
    value: z.string().min(1).max(2048),
  }).strict();
  const taskIdSchema = z.string().regex(/^task-[a-z0-9-]{6,80}$/u);
  const snapshotSchema = {
    title: z.string().min(1).max(160),
    objective: z.string().min(1).max(12 * 1024),
    completed: z.array(z.string().min(1).max(1024)).max(64).default([]),
    next: z.array(z.string().min(1).max(1024)).max(64).default([]),
    references: z.array(referenceSchema).max(32).default([]),
  };
  const jsonResult = (value:unknown):ToolResult => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });

  registerRawTool("task_checkpoint", {
    description: "Save a durable checkpoint for long-running work. If work remains when ending this turn, set auto_continue=true to arm the next hop on the exact task/chat binding, then send a normal final response. Updating invalidates older pending continuations. The saved checkpoint survives a failed arm.",
    inputSchema: { task_id: taskIdSchema.optional(), chat_context: z.enum(["agent", "user", "native"]).optional().describe("Use native inside Equinox Local Assistant, user in Your Browser, agent in Agent Browser; checkpointing never transfers an existing task to another context."), ...snapshotSchema, auto_continue: z.boolean().default(false).describe("Arm one bounded Auto Continue hop after saving this checkpoint; use only when work remains at turn end.") },
    annotations: { title: "Save task checkpoint", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (input) => {
    const {auto_continue, ...snapshot} = input;
    if (auto_continue && snapshot.next.length === 0) throw new Error("Auto Continue requires remaining work in next.");
    const task = await store.checkpoint({ ...snapshot, taskId: snapshot.task_id });
    const bound = await autoContinueController.captureBinding(task.taskId, snapshot.chat_context);
    if (!auto_continue) return jsonResult(bound);
    try {
      return jsonResult(await autoContinueController.armBound({taskId:task.taskId,ttlMinutes:15,...(snapshot.chat_context ? {preferredContext:snapshot.chat_context} : {})}));
    } catch (error) {
      return jsonResult({checkpoint:await store.read(task.taskId),autoContinue:{status:"check_saved_state",error:(error instanceof Error ? error.message : String(error)).slice(0,500)}});
    }
  }, { capabilityDomain: "runtime" });

  registerRawTool("task_read", {
    description: "Read one durable Task Capsule by id.",
    inputSchema: { task_id: taskIdSchema },
    annotations: { title: "Read task checkpoint", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id }) => jsonResult(await store.read(task_id)), { capabilityDomain: "runtime" });

  registerRawTool("task_list", {
    description: "List bounded recent Task Capsules, newest first.",
    inputSchema: { status: z.enum(["active", "completed", "cancelled"]).optional(), limit: z.number().int().min(1).max(100).default(50) },
    annotations: { title: "List tasks", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (input) => jsonResult(await store.list(input)), { capabilityDomain: "runtime" });

  registerRawTool("task_finish", {
    description: "Mark a Task Capsule completed and cancel any pending Auto Continue arm.",
    inputSchema: { task_id: taskIdSchema },
    annotations: { title: "Finish task", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id }) => jsonResult(await store.finish(task_id)), { capabilityDomain: "runtime" });

  registerRawTool("task_cancel", {
    description: "Cancel an active Task Capsule and cancel any pending Auto Continue arm.",
    inputSchema: { task_id: taskIdSchema },
    annotations: { title: "Cancel task", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id }) => jsonResult(await store.cancel(task_id)), { capabilityDomain: "runtime" });

  registerRawTool("task_rebind_chat", {
    description: "Explicitly rebind an active task to the current verified generating ChatGPT conversation in its original context. If the human opened the SAME conversation in native Assistant or Your Browser, explicitly pass chat_context to transfer between those two contexts. Agent Browser remains isolated. Does not silently transfer task_checkpoint bindings, select arbitrary tab URLs or send a message. Cancels any pending Auto Continue arm, increments the checkpoint revision and refuses in-flight delivery or Fresh Chat Resume. Then use continuation_arm normally.",
    inputSchema: {task_id: taskIdSchema, chat_context: z.enum(["agent", "user", "native"]).optional().describe("Explicit destination context; a native/Your Browser transfer requires the identical verified conversation.")},
    annotations: { title: "Rebind task to current chat", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({task_id,chat_context}) => jsonResult(await autoContinueController.rebindCurrent(task_id,chat_context)), { capabilityDomain: "runtime" });

  registerRawTool("continuation_arm", {
    description: "Arm one bounded next-turn Auto Continue for an active Task Capsule. Use chat_context native when working inside Equinox Local Assistant, user for personal Chrome, agent for Agent Browser. A saved binding must match; if the human moved the same conversation, explicitly rebind first. Without a saved binding or explicit context, resolve the existing pinned/current generating target. Every automatic hop must be armed again.",
    inputSchema: { task_id: taskIdSchema, ttl_minutes: z.number().int().min(1).max(60).default(15), chat_context: z.enum(["agent","user","native"]).optional().describe("Explicit conversation context; does not silently transfer an existing task binding.") },
    annotations: { title: "Arm Auto Continue", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ task_id, ttl_minutes, chat_context }) => jsonResult(await autoContinueController.armBound({ taskId: task_id, ttlMinutes: ttl_minutes, ...(chat_context ? {preferredContext:chat_context} : {}) })), { capabilityDomain: "runtime" });

  registerRawTool("continuation_cancel", {
    description: "Cancel the pending Auto Continue arm for a Task Capsule without cancelling the task.",
    inputSchema: { task_id: taskIdSchema },
    annotations: { title: "Cancel Auto Continue", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id }) => jsonResult(await autoContinueController.cancel(task_id, "agent_cancelled")), { capabilityDomain: "runtime" });


  registerRawTool("task_resume_fresh", {
    description: "Prepare one guarded Fresh Chat Resume for an active Task Capsule. The current ChatGPT task conversation is resolved with the same current/pinned target semantics as Auto Continue; after the current assistant turn finishes, Equinox opens one fresh chat in the same ChatGPT project scope when present and submits a deterministic Task Capsule handoff.",
    inputSchema: { task_id: taskIdSchema },
    annotations: { title: "Resume task in fresh chat", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ task_id }) => jsonResult(await freshChatResumeController.prepare({ taskId: task_id })), { capabilityDomain: "runtime" });

  registerRawTool("task_resume_cancel", {
    description: "Cancel a prepared Fresh Chat Resume before browser mutation. If mutation has already been reserved, the transition becomes ambiguous instead of being retried.",
    inputSchema: { task_id: taskIdSchema },
    annotations: { title: "Cancel fresh chat resume", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id }) => jsonResult(await freshChatResumeController.cancel(task_id, "agent_cancelled")), { capabilityDomain: "runtime" });

  registerRawTool("task_resume_abandon", {
    description: "Explicitly abandon a cancelled or ambiguous Fresh Chat Resume recovery state so the Task Capsule can move forward. This never retries browser mutation and cannot abandon a confirmed or actively creating transition.",
    inputSchema: { task_id: taskIdSchema },
    annotations: { title: "Abandon fresh chat recovery", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ task_id }) => jsonResult(await freshChatResumeController.abandon(task_id, "agent_abandoned")), { capabilityDomain: "runtime" });
}
