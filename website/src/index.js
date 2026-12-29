const SECURITY_HEADERS = Object.freeze({
  "Content-Security-Policy": "default-src 'none'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; script-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; upgrade-insecure-requests",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=()",
  "X-Content-Type-Options": "nosniff",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
});

const INSTALLER_PATHS = new Set([
  "/downloads/updates/install-equinox-local.sh",
  "/downloads/updates/install-equinox-local.ps1",
]);

const RELEASE_ASSET_PATTERN = /^\/downloads\/updates\/equinox-local-((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))-(darwin-(?:arm64|x64)|win32-(?:arm64|x64))\.(tar\.gz|zip)$/u;

export function releaseAssetOriginForPath(pathname) {
  if (typeof pathname !== "string") return null;
  const match = RELEASE_ASSET_PATTERN.exec(pathname);
  if (!match) return null;
  const [, version, target, suffix] = match;
  const expectedSuffix = target.startsWith("win32-") ? "zip" : "tar.gz";
  if (suffix !== expectedSuffix) return null;
  return `https://github.com/sametbasbug/equinox-local/releases/download/v${version}/equinox-local-${version}-${target}.${expectedSuffix}`;
}

function withSecurityHeaders(response, { immutable = false, privacy = false, noStore = false } = {}) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  if (noStore || response.status >= 400) {
    // Installer bootstrap scripts must never be served stale after a repair.
    headers.set("Cache-Control", "no-store");
  } else if (immutable) {
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
  } else if (privacy) {
    headers.set("Cache-Control", "public, max-age=300, must-revalidate");
  } else {
    headers.set("Cache-Control", "public, max-age=3600, stale-while-revalidate=86400");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function fetchReleaseAsset(request, upstreamUrl) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return withSecurityHeaders(new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    }));
  }

  const headers = new Headers();
  const range = request.headers.get("Range");
  if (range) headers.set("Range", range);

  try {
    let url = new URL(upstreamUrl);
    for(let redirects=0;redirects<=4;redirects++){
      if(url.protocol!=="https:"||url.username||url.password||url.port||
         !["github.com","release-assets.githubusercontent.com","objects.githubusercontent.com"].includes(url.hostname))
        throw new Error("Unexpected release asset origin");
      const upstream=await fetch(url,{method:request.method,headers,redirect:"manual"});
      if([301,302,303,307,308].includes(upstream.status)){
        const location=upstream.headers.get("location");
        await upstream.body?.cancel();
        if(!location)throw new Error("Missing release redirect");
        url=new URL(location,url);
        continue;
      }
      if(!upstream.ok){await upstream.body?.cancel();break;}
      const assetHeaders=new Headers();
      for(const key of ["content-type","content-length","content-disposition","content-range","accept-ranges","etag","last-modified"]){
        const value=upstream.headers.get(key);if(value!==null)assetHeaders.set(key,value);
      }
      return withSecurityHeaders(new Response(upstream.body,{status:upstream.status,statusText:upstream.statusText,headers:assetHeaders}),{immutable:true});
    }
  }catch{/* A failed upstream request must not become a cached failure. */}
  return withSecurityHeaders(new Response("Release asset unavailable",{status:502}));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const releaseAssetOrigin = releaseAssetOriginForPath(url.pathname);
    if (releaseAssetOrigin) return fetchReleaseAsset(request, releaseAssetOrigin);

    // During the cutover keep the public bootstrap on the previously shipped
    // verifier until the new signed selector has been promoted and checked.
    // Resolve these two fixed paths inside the same asset store, never via an
    // HTTP redirect. The candidate's bundled installers already point to v6.
    let assetRequest = request;
    if (INSTALLER_PATHS.has(url.pathname)) {
      const asset = new URL(url);
      asset.pathname = asset.pathname.replace("/downloads/updates/", "/downloads/updates/legacy-v5/");
      assetRequest = new Request(asset, request);
    }
    const response = await env.ASSETS.fetch(assetRequest);
    return withSecurityHeaders(response, {
      privacy: /^\/(?:tr\/)?privacy(?:\/|$)/.test(url.pathname),
      noStore: INSTALLER_PATHS.has(url.pathname) || /^\/downloads\/updates\/(?:install-main-verify(?:-v\d+)?\.mjs|bootstrap-[a-z0-9-]+\.txt|equinox-local-windows-release-zip\.ps1)$/u.test(url.pathname),
    });
  },
};
