export const EQUINOX_LOCAL_NODE_VERSION = "26.15.1";
export const EQUINOX_LOCAL_DUGITE_VERSION = "2.56.1-1";
export const EQUINOX_LOCAL_DUGITE_BUILD = "43cd244";
export const EQUINOX_LOCAL_TUNNEL_CLIENT_VERSION = "0.0.23";
export const EQUINOX_LOCAL_PEEKABOO_VERSION = "4.11.1";
export const EQUINOX_LOCAL_WINAPP_VERSION = "0.9.0";
export const EQUINOX_LOCAL_BUNDLED_WINAPP_SINCE_VERSION = "5.2.1";
export const EQUINOX_LOCAL_NATIVE_JOB_OBJECT_HELPER_SINCE_VERSION = "5.2.1";
export const EQUINOX_LOCAL_NODE_RUNTIME_GATE_SINCE_VERSION = "5.2.1";
export const EQUINOX_LOCAL_BUNDLED_PEEKABOO_SINCE_VERSION = "4.4.0";
export const EQUINOX_LOCAL_PEEKABOO_TEAM_ID = "FWJYW4S8P8";
export const PEEKABOO_DISTRIBUTION = Object.freeze({
    filename: "peekaboo-macos-universal.tar.gz",
    sha256: "12dcda62c5120eaabef1343e52ce5f0491110c5eaf759b7b58bb88bcb8883517",
    archiveRoot: "peekaboo-macos-universal",
    architectures: Object.freeze(["arm64", "x86_64"]),
});
export const WINAPP_DISTRIBUTIONS = Object.freeze({
    "win32-arm64": Object.freeze({
        filename: `winappcli-arm64.zip`,
        bytes: 131_812_143,
        sha256: "2cd3eabd3f04909173f5ecc92a60bc8809869ac6fe6af957475e57f3d3f6630b",
        fileArchitecture: "arm64",
    }),
    "win32-x64": Object.freeze({
        filename: `winappcli-x64.zip`,
        bytes: 134_916_342,
        sha256: "6532dd5f90eadc348f9a781dd181ef12a5ccb090e561497c6b754d30ba235915",
        fileArchitecture: "x86_64",
    }),
});
export const DUGITE_DISTRIBUTIONS = Object.freeze({
    "darwin-arm64": Object.freeze({
        filename: `dugite-native-v2.56.1-${EQUINOX_LOCAL_DUGITE_BUILD}-macOS-arm64.tar.gz`,
        bytes: 63_505_301,
        sha256: "50d3cc0c2370304a137f52083912607b458fd05b2e1fed323379a8d264b5582a",
    }),
    "darwin-x64": Object.freeze({
        filename: `dugite-native-v2.56.1-${EQUINOX_LOCAL_DUGITE_BUILD}-macOS-x64.tar.gz`,
        bytes: 67_474_483,
        sha256: "4522e2bdcc52c8f205f5fe561d337a24fa0a16d190ac47eb85fcc09a5fdb9da4",
    }),
    "win32-arm64": Object.freeze({
        filename: `dugite-native-v2.56.1-${EQUINOX_LOCAL_DUGITE_BUILD}-windows-arm64.tar.gz`,
        bytes: 44_389_682,
        sha256: "81ca7b488dd09fa1a6d034130ed567f9ab59f3bfbf3006a0f383f43d37641a09",
    }),
    "win32-x64": Object.freeze({
        filename: `dugite-native-v2.56.1-${EQUINOX_LOCAL_DUGITE_BUILD}-windows-x64.tar.gz`,
        bytes: 47_023_412,
        sha256: "1f5d4b9bea63233fdf76edd66b5b9555da12e5ca6769fc5bed2937a7d9bd4725",
    }),
});
export const NODE_DISTRIBUTIONS = Object.freeze({
    "darwin-arm64": Object.freeze({
        filename: `node-v${EQUINOX_LOCAL_NODE_VERSION}-darwin-arm64.tar.gz`,
        bytes: 58_495_756,
        sha256: "61736b6519adcc3142aba5a7cffe0763cd750f96b58a27ea4c95f109d9fe6515",
        fileArchitecture: "arm64",
    }),
    "darwin-x64": Object.freeze({
        filename: `node-v${EQUINOX_LOCAL_NODE_VERSION}-darwin-x64.tar.gz`,
        bytes: 60_010_689,
        sha256: "e03baed9ebdf74d98987bff133984d3546458ace517fe6669c6e995ff0c61a32",
        fileArchitecture: "x86_64",
    }),
    "win32-arm64": Object.freeze({
        filename: `node-v${EQUINOX_LOCAL_NODE_VERSION}-win-arm64.zip`,
        bytes: 36_992_411,
        sha256: "41319cc1ed09ff2ec785fcc23343867d03e9479c5ebed3546a7fa50fb220729a",
        fileArchitecture: "arm64",
    }),
    "win32-x64": Object.freeze({
        filename: `node-v${EQUINOX_LOCAL_NODE_VERSION}-win-x64.zip`,
        bytes: 41_382_715,
        sha256: "d2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e",
        fileArchitecture: "x86_64",
    }),
});
export const TUNNEL_CLIENT_DISTRIBUTIONS = Object.freeze({
    "darwin-arm64": Object.freeze({
        assetTag: "darwin-arm64",
        filename: `tunnel-client-v${EQUINOX_LOCAL_TUNNEL_CLIENT_VERSION}-darwin-arm64.zip`,
        sha256: "945de1baef2786169f61ea487e6ba5d97ceaa675fa4d4be6f96908eba70232e7",
        fileArchitecture: "arm64",
    }),
    "darwin-x64": Object.freeze({
        assetTag: "darwin-amd64",
        filename: `tunnel-client-v${EQUINOX_LOCAL_TUNNEL_CLIENT_VERSION}-darwin-amd64.zip`,
        sha256: "26de56db159b428c583e29ddeaf5fdce29847c42bf9cd3b2e05c33ff9fdf11ee",
        fileArchitecture: "x86_64",
    }),
    "win32-arm64": Object.freeze({
        assetTag: "windows-arm64",
        filename: `tunnel-client-v${EQUINOX_LOCAL_TUNNEL_CLIENT_VERSION}-windows-arm64.zip`,
        sha256: "29e8c117560d0ec4b81c0ae4ce99d9469a4070a6c842ce18af8f46a0c7270ba1",
        fileArchitecture: "arm64",
    }),
    "win32-x64": Object.freeze({
        assetTag: "windows-amd64",
        filename: `tunnel-client-v${EQUINOX_LOCAL_TUNNEL_CLIENT_VERSION}-windows-amd64.zip`,
        sha256: "9a6916c05318ec1eca4caeb2b1706e6f888560476633784aa93b887519bc5e36",
        fileArchitecture: "x86_64",
    }),
});
