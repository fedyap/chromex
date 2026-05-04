import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { writeExtensionLocaleFiles } from "./extension-locales.mjs";

const root = process.cwd();
const outdir = resolve(root, "dist");
const buildId = process.env.CODEX_EXTENSION_BUILD_ID ?? new Date().toISOString().replace(/[-:.TZ]/gu, "");
const personalRemoteBuild = process.env.CHROMEX_PERSONAL_REMOTE_BUILD === "1";
const defaultBridgeTransport =
  process.env.CHROMEX_DEFAULT_BRIDGE_TRANSPORT === "remote" || personalRemoteBuild ? "remote" : "native";
const defaultRemoteBridgeUrl = process.env.CHROMEX_DEFAULT_REMOTE_BRIDGE_URL ?? "";

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

await build({
  entryPoints: {
    background: resolve(root, "src/background/index.ts"),
    content: resolve(root, "src/content/index.ts"),
    sidepanel: resolve(root, "src/sidepanel/index.ts"),
    "mic-permission": resolve(root, "src/mic-permission/index.ts"),
    offscreen: resolve(root, "src/offscreen/index.ts"),
  },
  outdir,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["chrome116"],
  sourcemap: true,
  define: {
    "process.env.CHROMEX_DEFAULT_BRIDGE_TRANSPORT": JSON.stringify(defaultBridgeTransport),
    "process.env.CHROMEX_DEFAULT_REMOTE_BRIDGE_URL": JSON.stringify(defaultRemoteBridgeUrl),
  },
});

await cp(resolve(root, "public"), outdir, { recursive: true });
await writeExtensionLocaleFiles(resolve(outdir, "_locales"));
await writeBuildManifest(resolve(outdir, "manifest.json"));

const sidepanelHtmlPath = resolve(outdir, "sidepanel.html");
const sidepanelHtml = await readFile(sidepanelHtmlPath, "utf8");
await writeFile(
  sidepanelHtmlPath,
  sidepanelHtml
    .replace(/href="sidepanel\.css(?:\?v=[^"]*)?"/u, `href="sidepanel.css?v=${buildId}"`)
    .replace(/src="sidepanel\.js(?:\?v=[^"]*)?"/u, `src="sidepanel.js?v=${buildId}"`),
);
await writeFile(
  resolve(outdir, "build-info.json"),
  JSON.stringify(
    {
      buildId,
      builtAt: new Date().toISOString(),
    },
    null,
    2,
  ),
);

async function writeBuildManifest(manifestPath) {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (personalRemoteBuild) {
    manifest.permissions = (manifest.permissions ?? []).filter((permission) => permission !== "nativeMessaging");
  }

  const gatewayOrigin = process.env.CHROMEX_GATEWAY_ORIGIN?.trim();
  if (gatewayOrigin) {
    const origins = resolveGatewayConnectOrigins(gatewayOrigin);
    manifest.content_security_policy = {
      extension_pages: `script-src 'self'; object-src 'self'; connect-src 'self' ${origins.join(" ")}`,
    };
  }

  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

function resolveGatewayConnectOrigins(origin) {
  const parsed = new URL(origin);
  const httpOrigin = `${parsed.protocol}//${parsed.host}`;
  const websocketProtocol = parsed.protocol === "http:" ? "ws:" : "wss:";
  return [httpOrigin, `${websocketProtocol}//${parsed.host}`];
}
