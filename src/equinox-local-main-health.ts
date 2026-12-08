import path from "node:path";
import { readEquinoxLocalMainNativePointer } from "./equinox-local-main-native-state.js";
import { readEquinoxLocalPrivateStatus } from "./equinox-local-ipc-status.js";

const HEALTH_ATTEMPTS=40;
const FRESH_WINDOWS_NATIVE_HEALTH_ATTEMPTS=180;
const HEALTH_DELAY_MS=500;
const errorMessage=(error:unknown)=>error instanceof Error?error.message:String(error);

// Direct signed Main installations have no Git checkout. Their health gate
// must bind the immutable native-store pointer to the RESPONDING process; a
// healthy old A process at the same manually displayed version is not enough.
export async function waitForExactNativeMainHealth({
  transactionRoot, sourceSha, target, version, runtimeContractSha256,
  readStatusImpl = readEquinoxLocalPrivateStatus,
  readNativePointerImpl = readEquinoxLocalMainNativePointer,
  sleepImpl = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  attempts = HEALTH_ATTEMPTS,
}: {
  transactionRoot:string;sourceSha:string;target:string;version:string;
  runtimeContractSha256:string;readStatusImpl?:typeof readEquinoxLocalPrivateStatus;
  readNativePointerImpl?:typeof readEquinoxLocalMainNativePointer;
  sleepImpl?:(ms:number)=>Promise<unknown>;attempts?:number;
}):Promise<boolean> {
  if (typeof transactionRoot !== "string" || !path.isAbsolute(transactionRoot) ||
      path.resolve(transactionRoot) !== transactionRoot ||
      !/^[a-f0-9]{40}$/u.test(sourceSha) ||
      !/^(darwin|win32)-(arm64|x64)$/u.test(target) ||
      !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u.test(version) ||
      !/^[a-f0-9]{64}$/u.test(runtimeContractSha256) ||
      !Number.isInteger(attempts) || attempts < 1 || attempts > FRESH_WINDOWS_NATIVE_HEALTH_ATTEMPTS) {
    throw new Error("Signed Main native health identity or bounded attempts are invalid.");
  }
  const pointerPath = path.join(transactionRoot, "current-native.json");
  const pointer = await readNativePointerImpl(pointerPath,{transactionRoot});
  if (pointer.sourceSha !== sourceSha || pointer.target !== target ||
      pointer.runtimeContractSha256 !== runtimeContractSha256 ||
      pointer.payloadVersion !== version) {
    throw new Error("Installed native pointer does not match the exact signed Main identity.");
  }
  let lastError:unknown = null;
  for (let attempt=0;attempt<attempts;attempt++) {
    try {
      const result = await readStatusImpl();
      const observed = result?.status;
      const installed = observed?.installation;
      if (observed?.health?.state === "HEALTHY" &&
          observed?.server?.version === version &&
          ["managed-main","managed-source"].includes(installed?.kind) &&
          installed?.target === target &&
          installed?.sourceSha === sourceSha &&
          installed?.mainNativeSha === sourceSha) {
        // Recheck local durable pointer immediately after exact runtime status,
        // rather than accepting a concurrent change of the installed release.
        const latest = await readNativePointerImpl(pointerPath,{transactionRoot});
        if (latest.sourceSha === sourceSha && latest.target === target &&
            latest.runtimeContractSha256 === runtimeContractSha256 &&
            latest.payloadVersion === version) return true;
      }
      throw new Error("Signed Main native runtime source SHA or health has not converged.");
    } catch(error) {
      lastError = error;
      if (attempt+1<attempts) await sleepImpl(HEALTH_DELAY_MS);
    }
  }
  throw new Error("Signed Main native runtime did not become healthy: "+errorMessage(lastError));
}
