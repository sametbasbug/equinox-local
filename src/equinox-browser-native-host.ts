#!/usr/bin/env node

import { createEquinoxBrowserNativeHostRuntime } from "./equinox-browser-native-host-runtime.js";
import { equinoxBrowserIpcEndpoint } from "./equinox-browser-socket.js";

type NativeHostRuntime = {
  start: () => void;
  close: () => void;
};
type NativeHostRuntimeFactory = (options: {
  bridgeEndpoint: ReturnType<typeof equinoxBrowserIpcEndpoint>;
  origin: string | null;
  onFatal: (reason: { code: number }) => void;
}) => NativeHostRuntime;

const BRIDGE_ENDPOINT = equinoxBrowserIpcEndpoint({
  namespace: process.env.EQUINOX_LOCAL_BROWSER_SOCKET_NAMESPACE || null,
});
const origin = process.argv[2] || null;

const runtime = (createEquinoxBrowserNativeHostRuntime as NativeHostRuntimeFactory)({
  bridgeEndpoint: BRIDGE_ENDPOINT,
  origin,
  onFatal: ({ code }) => {
    process.exitCode = code;
    process.stdin.destroy();
  },
});

runtime.start();

process.stdin.on("end", () => { runtime.close(); });
process.on("SIGTERM", () => {
  runtime.close();
  process.exit(0);
});
