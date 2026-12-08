// Shared release identity helpers; no numbered Stable network updater.
import { equinoxLocalReleaseTarget } from "./equinox-local-platform.js";
const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;
export function equinoxLocalUpdateTarget(options = {}) {
    return equinoxLocalReleaseTarget(options);
}
export function parseEquinoxVersion(value) {
    if (typeof value !== "string")
        throw new Error("Version must be text.");
    const match = VERSION_PATTERN.exec(value);
    if (!match)
        throw new Error(`Unsupported Equinox Local version: ${value}`);
    return Object.freeze({
        text: value,
        major: Number(match[1]),
        minor: Number(match[2]),
        patch: Number(match[3]),
    });
}
export function compareEquinoxVersions(left, right) {
    const a = typeof left === "string" ? parseEquinoxVersion(left) : left;
    const b = typeof right === "string" ? parseEquinoxVersion(right) : right;
    for (const key of ["major", "minor", "patch"]) {
        if (a[key] !== b[key])
            return a[key] < b[key] ? -1 : 1;
    }
    return 0;
}
