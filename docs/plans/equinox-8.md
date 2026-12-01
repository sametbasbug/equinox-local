# Equinox Local 8.0: source-parity scope

The maintainer narrowed the approved scope to features and user-facing behavior present in [Chat On Steroids](https://github.com/totec448-spec/chat-on-steroids), inspected at `6488f3d23b7e5f8f520f66ce062749f7bee2cabe`. The signed 7.2.0 baseline is `6245db92beb2b12618402e4875b9eb1947af8410`. Prior v8 implementation evidence is preserved in Git history; it does not describe the revised candidate.

## Scope

Keep the existing Equinox architecture, permission boundaries, exact chat identity, active operation reservations, and transport idempotence. Do not add product-specific approval ceremonies or unrelated automation. A settled uncertain send is reported without replay, not a mandatory whole-task review.

| Capability | Source reference | Revised scope |
|---|---|---|
| Recovery history | `src/renderer/recovery-episode.ts` | Keep lifecycle history and bounded recovery. |
| Live plan | `src/main/mcp/plan-tool.ts` | Keep explicit ordered progress. |
| Human steps | `src/main/mcp/user-request-tools.ts` | Local request and resolution; independent work is not locked. |
| Steering | `src/main/session/input.ts` | Queue instructions and settle individual deliveries; no mandatory acknowledgement. |
| Chat limit | `src/main/chats-at-once.ts` | Limit concurrent work, not lifetime root tasks. |
| Workers | Worker controls and execution | Keep explicit start, message and sleep; no separate approval, manual handoff or sleep-before-finish requirement. Closing the parent retires its pending child tasks using the existing cancellation path. |
| Goal | `src/main/goal.ts` | Objective, bounded continuation, stop/pause and reached status; no evidence acceptance ceremony. |
| Reviewer | `src/main/goal-reviewer.ts` | Remove the non-equivalent external API implementation; do not replace it with a new subsystem. |
| Git review | `src/main/project-git.ts` | Keep actual project Git changes. |
| Terminal Dock | `src/renderer/workspace-terminal.ts` | Keep owned-session output. |
| Usage | Existing usage surfaces | Remove the v8 panel that duplicates Local metrics and exposes reviewer receipts. Preserve pre-v8 metrics. |
| Skills | Skills import and update controls | Explicit import enables an entry; update preserves enabled state. |
| Scheduled tasks | `src/main/scheduled-runs.ts` | Keep explicit local scheduling and occurrence identity. |
| MCP plugins | MCP connection controls | Explicit connection and tool permissions; no extra acknowledgement of uncertain calls or model-managed sequence protocol. |
| Connector refresh | Connector refresh controls | One opt-in, exact binding, idle refresh; no recurring confirmation requirement. |
| Related folders | `src/main/projects.ts` | Context-only associations; unavailable roots remain unavailable. |

## Verification and rollout

- [x] Complete source cleanup and verify generated runtime, desktop and tooling parity, typecheck and existing static checks. Verified 165 runtime, 16 desktop and 26 tooling generated files; 219 JavaScript modules and 6 shell scripts passed existing checks. Native application acceptance remains open.
- [ ] Verify local Factory candidate and ordinary task cancellation/continuation.
- [ ] Run consolidated four-target candidate CI; physical Windows validation is waived for this revision.
- [ ] Keep signed public Main unchanged until the candidate is accepted. No new repository tests, additional branches, or extra worktrees.
