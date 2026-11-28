import { constants, existsSync } from 'node:fs';
import { access, chmod, readFile } from 'node:fs/promises';
import { statFile } from '@electron/asar';
import plist from 'plist';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { MakerZIP } from '@electron-forge/maker-zip';
import { MakerDeb } from '@electron-forge/maker-deb';
import { MakerRpm } from '@electron-forge/maker-rpm';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';

const resourcePath = relative => fileURLToPath(new URL(relative, import.meta.url));
const macIcon = resourcePath("./assets/miracode.icns");
const optionalResources = [
  "./Gemini_Assistant.miraext",
  "./HTML_Live_Preview.miraext",
  "./Workspace_Tools.miraext",
  "./Hello_World.miraext",
  "./examples/themes/Kyoto_Twilight.mira",
].map(resourcePath).filter(file => existsSync(file));

const config = {
  packagerConfig: {
    // Forge Vite otherwise copies only its build output.
    ignore: file => Boolean(file) && !/^\/(?:\.vite(?:\/|$)|node_modules(?:$|\/(?:node-pty|node-addon-api)(?:\/|$)))/.test(file),
    asar: { unpackDir: "node_modules/node-pty" },
    name: "MiraCode",
    icon: macIcon,
    protocols: [{ name: "MiraCode Extensions", schemes: ["miracode"] }],
    extraResource: [
      resourcePath("./assets/miracode.png"),
      resourcePath("./src/main/extensionHost.cjs"),
      resourcePath("./src/main/restrictedExtension.cjs"),
      resourcePath("./src/main/vendor"),
      ...optionalResources,
    ],
  },
  hooks: {
    async prePackage(_config, platform) {
      if (platform === "darwin") await access(macIcon);
    },
    async postPackage(_config, { platform, arch, outputPaths }) {
      if (platform !== "darwin") return;
      const expectedIcon = await readFile(macIcon);
      for (const outputPath of outputPaths) {
        const contents = path.join(outputPath, "MiraCode.app", "Contents");
        const resources = path.join(contents, "Resources");
        const info = plist.parse(await readFile(path.join(contents, "Info.plist"), "utf8"));
        const iconFile = info.CFBundleIconFile;
        if (typeof iconFile !== "string" || !iconFile) throw new Error("MiraCode.app has no Finder icon in Info.plist.");
        const installedIcon = await readFile(path.join(resources, path.extname(iconFile) ? iconFile : iconFile + ".icns"));
        if (!installedIcon.equals(expectedIcon)) throw new Error("MiraCode.app contains an outdated Finder icon.");
        const archive = path.join(resources, "app.asar");
        const modulePath = "node_modules/node-pty/lib/index.js";
        if (!statFile(archive, modulePath).unpacked) throw new Error("MiraCode.app is missing the unpacked terminal module.");
        await access(path.join(archive + ".unpacked", modulePath));
        if (arch === "arm64" || arch === "x64") {
          const candidates = ["build/Release", "build/Debug", `prebuilds/darwin-${arch}`];
          const pty = path.join(archive + ".unpacked", "node_modules", "node-pty");
          const available = await Promise.any(candidates.map(async directory => {
            const bin = path.join(pty, directory);
            await access(path.join(bin, "pty.node"));
            await access(path.join(bin, "spawn-helper"), constants.X_OK);
            return true;
          })).catch(() => false);
          if (!available) throw new Error(`MiraCode.app is missing the macOS ${arch} terminal binary or executable helper.`);
        }
        console.log("Verified MiraCode.app: Finder icon and node-pty.");
      }
    },
    async packageAfterPrune(_config, buildPath, _electronVersion, platform, arch) {
      const pty = path.join(buildPath, "node_modules", "node-pty");
      if (!existsSync(path.join(pty, "lib", "index.js"))) {
        throw new Error("node-pty is missing from the packaged app. Run npm install --save-prod node-pty.");
      }
      if (platform === "darwin") {
        const candidates = ["build/Release", "build/Debug", `prebuilds/darwin-${arch}`];
        let hasHelper = false;
        for (const directory of candidates) {
          const binary = path.join(pty, directory, "pty.node");
          const helper = path.join(pty, directory, "spawn-helper");
          if (existsSync(binary) && existsSync(helper)) {
            await chmod(helper, 0o755);
            hasHelper = true;
          }
        }
        if (!hasHelper) throw new Error(`node-pty has no usable macOS ${arch} binary and spawn-helper.`);
      }
    },
  },
  rebuildConfig: {},
  makers: [
    new MakerSquirrel({}),
    new MakerZIP({}, ['darwin']),
    new MakerRpm({ options: { icon: resourcePath("./assets/miracode.png") } }),
    new MakerDeb({ options: { icon: resourcePath("./assets/miracode.png") } }),
  ],
  plugins: [
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
  {
    entry: "src/main/main.js",
    config: "vite.main.config.mjs",
    target: "main",
  },
  {
    entry: "src/preload/preload.js",
    config: "vite.preload.config.mjs",
    target: "preload",
  },
],
renderer: [
  {
    name: "main_window",
    config: "vite.renderer.config.mjs",
  },
],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
