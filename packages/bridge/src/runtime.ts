import { CodexBrowserActionPlane } from "./browser-actions.js";
import { CodexAgenticRouterPlane } from "./agentic-router.js";
import { AppServerCodexPlane, CodexImagePlane, CodexVoicePlane } from "./codex-plane.js";
import { CodexAppServerClient } from "./codex-app-server.js";
import { BridgeDiagnosticLogStore } from "./diagnostics.js";
import { BridgeHarnessRuntime } from "./harness.js";
import { BridgeImageAssetStore, resolveGeneratedImageOutputDir } from "./image-assets.js";
import { BridgeLocalFilePlane } from "./local-files.js";
import { BridgeRpcRouter } from "./router.js";
import { InMemoryBridgeSecrets } from "./secrets.js";
import { ExternalSkillArchiveStore } from "./skill-archives.js";
import { PlaywrightRuntimeManager } from "./playwright-runtime.js";
import type { BridgeEvent } from "./types.js";

export type BridgeRuntimeEventSink = (event: BridgeEvent) => void;

export type BridgeRuntime = {
  router: BridgeRpcRouter;
  client: CodexAppServerClient;
  diagnostics: BridgeDiagnosticLogStore;
  setEventSink(sink: BridgeRuntimeEventSink): void;
  shutdown(): Promise<void>;
};

export function createBridgeRuntime(options: { emit?: BridgeRuntimeEventSink } = {}): BridgeRuntime {
  let eventSink = options.emit ?? (() => undefined);
  const emit = (event: BridgeEvent) => eventSink(event);

  const secrets = new InMemoryBridgeSecrets();
  const client = new CodexAppServerClient({
    experimentalApi: true,
    enabledFeatures: ["realtime_conversation", "goals", "collaboration_modes"],
  });
  const configuredWorkspaceRoot = process.env.CHROMEX_WORKSPACE_ROOT ?? process.env.CODEX_SIDEPANEL_WORKSPACE;
  const harness = new BridgeHarnessRuntime({
    ...(configuredWorkspaceRoot ? { workspaceRoot: configuredWorkspaceRoot } : {}),
    ...(process.env.CODEX_SIDEPANEL_HOME ? { userRoot: process.env.CODEX_SIDEPANEL_HOME } : {}),
  });
  const diagnostics = new BridgeDiagnosticLogStore({
    ...(process.env.CHROMEX_LOG_DIR ? { rootDir: process.env.CHROMEX_LOG_DIR } : {}),
  });
  const externalSkills = new ExternalSkillArchiveStore(harness.resolveUserPath("external-skills"));
  const playwrightRuntime = new PlaywrightRuntimeManager();
  const imageAssets = new BridgeImageAssetStore({
    ...(process.env.CHROMEX_ASSET_DIR ? { rootDir: Promise.resolve(process.env.CHROMEX_ASSET_DIR) } : {}),
    outputDir: async () => process.env.CHROMEX_ASSET_DIR ?? resolveGeneratedImageOutputDir(await harness.getWorkspaceRoot()),
    diagnostics,
  });
  const router = new BridgeRpcRouter({
    codex: new AppServerCodexPlane({
      client,
      harness,
      secrets,
      emitEvent: emit,
      imageAssets,
      diagnostics,
    }),
    voice: new CodexVoicePlane({
      client,
      harness,
      emitEvent: emit,
      diagnostics,
    }),
    image: new CodexImagePlane(harness, { imageAssets, diagnostics }),
    localFiles: new BridgeLocalFilePlane(),
    route: new CodexAgenticRouterPlane({
      client,
      harness,
    }),
    browserAction: new CodexBrowserActionPlane({
      client,
      harness,
    }),
    workspace: {
      readHarness: async () => harness.readSnapshot(),
      readConfig: async () => {
        const runtime = await client.inspectRuntime();
        return {
          workspaceRoot: await harness.getWorkspaceRoot(),
          codexBinPath: client.getConfiguredCommand(),
          resolvedCodexBinPath: runtime.resolvedCommand,
          codexBinSource: runtime.source,
          configuredCodexBinPathInvalid: runtime.configuredCommandInvalid,
        };
      },
      updateConfig: async (config) => {
        await harness.configure(
          typeof config.workspaceRoot === "string" ? { workspaceRoot: config.workspaceRoot } : {},
        );
        await client.configure(typeof config.codexBinPath === "string" ? { command: config.codexBinPath } : {});
        const runtime = await client.inspectRuntime();
        return {
          workspaceRoot: await harness.getWorkspaceRoot(),
          codexBinPath: client.getConfiguredCommand(),
          resolvedCodexBinPath: runtime.resolvedCommand,
          codexBinSource: runtime.source,
          configuredCodexBinPathInvalid: runtime.configuredCommandInvalid,
        };
      },
      readPlaywrightRuntime: async () => playwrightRuntime.readStatus(),
      installPlaywrightRuntime: async () => playwrightRuntime.installChromium(),
      listExternalSkills: async (params) => externalSkills.listSkills(params?.cwd ?? (await harness.getWorkspaceRoot())),
      listExternalSkillRoots: async () => externalSkills.listScanRoots(),
      installSkillArchive: async (params) =>
        externalSkills.installArchive(params, params.cwd ?? (await harness.getWorkspaceRoot())),
    },
    diagnostics,
  });

  return {
    router,
    client,
    diagnostics,
    setEventSink(sink) {
      eventSink = sink;
    },
    async shutdown() {
      await client.shutdown();
    },
  };
}
