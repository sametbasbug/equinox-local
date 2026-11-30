function createGuardedInvocation({ name, config, handler, options, exposeToMcp, beforeHandler, errorResult, runtimeRestartGuardError, agentControl, noteManagedAgentCommand, }) {
    return async (...args) => {
        const restartGuardError = runtimeRestartGuardError(name);
        if (restartGuardError) {
            return errorResult(restartGuardError);
        }
        if (options.pauseGuard !== false &&
            config.annotations?.readOnlyHint !== true) {
            try {
                agentControl.assertMutationAllowed(name);
            }
            catch (error) {
                return errorResult(error);
            }
        }
        if (exposeToMcp) {
            await noteManagedAgentCommand();
        }
        return beforeHandler(args, handler);
    };
}
// Count executions inside the replay guard, not duplicate MCP deliveries.
// The callback receives only fixed tool/operation names and numeric metadata.
function invocationOutcome(result) {
    if (!result || typeof result !== "object")
        return "uncertain";
    const value = result;
    if (value.isError === true)
        return "reported_failure";
    const blocks = Array.isArray(value.content) ? value.content : [];
    const first = blocks.find(block => block?.type === "text" && typeof block.text === "string");
    if (!first || first.text.length > 150_000)
        return "returned";
    try {
        const payload = JSON.parse(first.text.split("\n\n[Equinox Local · Turn Budget]")[0]);
        if (payload && typeof payload === "object") {
            if (payload.ok === false || payload.primaryActionSucceeded === false || payload.status === "failed")
                return "reported_failure";
            if (payload.autoContinue?.status === "check_saved_state" || payload.status === "ambiguous" || payload.status === "uncertain")
                return "uncertain";
        }
    }
    catch { /* ordinary non-JSON responses are not classified as success */ }
    return "returned";
}
function wrapAtMcpBoundary({ name, exposeToMcp, handler, mcpToolReplayGuard, onInvocation, resolveMetricOperation, }) {
    if (!exposeToMcp)
        return handler;
    return (...args) => mcpToolReplayGuard.run({
        toolName: name,
        input: args[0],
        extra: args[1],
        invoke: async () => {
            const started = performance.now();
            let outcome = "uncertain";
            let payloadBytes = null;
            try {
                const result = await handler(...args);
                outcome = invocationOutcome(result);
                try {
                    const encoded = JSON.stringify(result);
                    if (typeof encoded === "string")
                        payloadBytes = Buffer.byteLength(encoded, "utf8");
                }
                catch { }
                return result;
            }
            catch (error) {
                outcome = "reported_failure";
                throw error;
            }
            finally {
                try {
                    await onInvocation?.({ tool: name, operation: resolveMetricOperation?.(name, args[0]) ?? name,
                        durationMs: Math.max(0, Math.round(performance.now() - started)), payloadBytes, outcome });
                }
                catch { /* observability cannot break an owned invocation */ }
            }
        },
    });
}
export function createEquinoxLocalToolRegistrar({ server, capabilityRegistry, runtimeRestartGuardError, errorResult, agentControl, noteManagedAgentCommand, mcpToolReplayGuard, getToolMutationScopes, getMutationLockPlan, withMutationLockPlan, projectContextStorage, defaultProject, projectIdSchema, resolveProjectContext, z, extractTextContent, onInvocation, resolveMetricOperation, } = {}) {
    let registeredToolCount = 0;
    const registerBoundary = ({ name, config, inputSchema, registeredConfig, options, wrappedHandler, }) => {
        const exposeToMcp = options.mcpExposed ?? false;
        const registerCapability = options.capability ?? true;
        const registration = exposeToMcp
            ? server.registerTool(name, registeredConfig, wrappedHandler)
            : null;
        if (exposeToMcp) {
            registeredToolCount += 1;
        }
        if (registerCapability) {
            capabilityRegistry.register({
                name,
                config: registeredConfig,
                inputSchema,
                domain: options.capabilityDomain,
                invoke: (input) => wrappedHandler(input),
            });
        }
        return registration;
    };
    function registerTextTool(name, config, handler, options = {}) {
        const projectAware = options.projectAware ?? true;
        const exposeToMcp = options.mcpExposed ?? false;
        const projectSchema = options.projectSchema ?? projectIdSchema;
        const resolveContext = options.resolveContext ?? resolveProjectContext;
        const inputSchema = projectAware
            ? {
                project: projectSchema,
                ...(config.inputSchema ?? {}),
            }
            : (config.inputSchema ?? {});
        const mutationScopes = getToolMutationScopes(name, config, options, projectAware);
        const registeredConfig = {
            ...config,
            inputSchema,
            outputSchema: config.outputSchema ?? { text: z.string() },
        };
        const guardedHandler = createGuardedInvocation({
            name,
            config: registeredConfig,
            handler,
            options,
            exposeToMcp,
            errorResult,
            runtimeRestartGuardError,
            agentControl,
            noteManagedAgentCommand,
            beforeHandler: async (args, targetHandler) => {
                const executeHandler = async (forwardedArgs) => {
                    const result = await targetHandler(...forwardedArgs);
                    if (!result || result.isError || result.structuredContent) {
                        return result;
                    }
                    return {
                        ...result,
                        structuredContent: {
                            text: extractTextContent(result),
                        },
                    };
                };
                if (!projectAware) {
                    try {
                        const lockPlan = getMutationLockPlan(mutationScopes, undefined);
                        return await withMutationLockPlan(lockPlan, () => executeHandler(args));
                    }
                    catch (error) {
                        return errorResult(error);
                    }
                }
                const [rawInput = {}, ...rest] = args;
                const input = rawInput && typeof rawInput === "object"
                    ? rawInput
                    : {};
                const { project = defaultProject, ...handlerInput } = input;
                try {
                    const context = await resolveContext(project);
                    const lockPlan = getMutationLockPlan(mutationScopes, context);
                    return projectContextStorage.run(context, () => withMutationLockPlan(lockPlan, () => executeHandler([handlerInput, ...rest])));
                }
                catch (error) {
                    return errorResult(error);
                }
            },
        });
        const wrappedHandler = wrapAtMcpBoundary({
            name,
            exposeToMcp,
            handler: guardedHandler,
            mcpToolReplayGuard,
            onInvocation,
            resolveMetricOperation,
        });
        return registerBoundary({
            name,
            config,
            inputSchema,
            registeredConfig,
            options,
            wrappedHandler,
        });
    }
    function registerRawTool(name, config, handler, options = {}) {
        const exposeToMcp = options.mcpExposed ?? false;
        const inputSchema = config.inputSchema ?? {};
        const guardedHandler = createGuardedInvocation({
            name,
            config,
            handler,
            options,
            exposeToMcp,
            errorResult,
            runtimeRestartGuardError,
            agentControl,
            noteManagedAgentCommand,
            beforeHandler: async (args, targetHandler) => {
                try {
                    return await targetHandler(...args);
                }
                catch (error) {
                    return errorResult(error);
                }
            },
        });
        const wrappedHandler = wrapAtMcpBoundary({
            name,
            exposeToMcp,
            handler: guardedHandler,
            mcpToolReplayGuard,
            onInvocation,
            resolveMetricOperation,
        });
        return registerBoundary({
            name,
            config,
            inputSchema,
            registeredConfig: config,
            options,
            wrappedHandler,
        });
    }
    return Object.freeze({
        registerTextTool,
        registerRawTool,
        get registeredToolCount() {
            return registeredToolCount;
        },
    });
}
