import { access, lstat, rm } from 'node:fs/promises';

await access(new URL('./src/renderer/ExtensionFrame.jsx',import.meta.url));
const apply = process.argv.includes('--apply');
const paths = [
  "Editor_Workbench.miraext",
  "MILK_HTML_UI.md",
  "MILK_NATIVE_UI.md",
  "Mira_Video_Editor_Sway.miraext",
  "Release_Checklist.miraext",
  "SWAY_EDITING_STATUS.md",
  "SWAY_JS_TS.md",
  "SWAY_LANGUAGE.md",
  "SWAY_UI_COMPONENTS.md",
  "SWAY_VIDEO_EDITOR.md",
  "Sway_Editing.miraext",
  "Sway_Text_Analyzer.miraext",
  "Sway_Timeline.miraext",
  "Sway_UI_Gallery.miraext",
  "examples/editor-workbench/extension.cjs",
  "examples/editor-workbench/manifest.json",
  "examples/editor-workbench/models/pyramid.obj",
  "examples/editor-workbench/studio.sway",
  "examples/editor-workbench/workbench.sway",
  "examples/mira-ui/extension.cjs",
  "examples/mira-ui/manifest.json",
  "examples/mira-ui/release.milk",
  "examples/mira-ui/release.muil",
  "examples/sway-analysis/analysis.sway",
  "examples/sway-analysis/build.mjs",
  "examples/sway-analysis/dist/extension.mjs",
  "examples/sway-analysis/extension.ts",
  "examples/sway-analysis/manifest.json",
  "examples/sway-editing/editor.sway",
  "examples/sway-editing/manifest.json",
  "examples/sway-site-builder/editor.sway",
  "examples/sway-site-builder/manifest.json",
  "examples/sway-timeline/manifest.json",
  "examples/sway-timeline/timeline.sway",
  "examples/sway-ui-suite/gallery.sway",
  "examples/sway-ui-suite/manifest.json",
  "examples/sway-video/editor.sway",
  "examples/sway-video/manifest.json",
  "examples/themes/Kyoto_Twilight.swaystyle",
  "src/renderer/MilkAdvancedUI.jsx",
  "src/renderer/MilkDataDisplay.jsx",
  "src/renderer/MilkFileTree.jsx",
  "src/renderer/MilkHtmlDocument.jsx",
  "src/renderer/MilkNativeControls.jsx",
  "src/renderer/MilkNodeEditor.jsx",
  "src/renderer/MilkPropertyEditor.jsx",
  "src/renderer/MilkSettingsLayout.jsx",
  "src/renderer/MilkSuiteLayout.jsx",
  "src/renderer/MilkToolFrame.jsx",
  "src/renderer/MilkVideoEditor.jsx",
  "src/renderer/MilkVideoTimeline.jsx",
  "src/renderer/MilkVirtualList.jsx",
  "src/renderer/MilkWebGLScene.js",
  "src/renderer/milk-site-builder.html",
  "src/renderer/milk-tailwind.css",
  "src/renderer/milk-video-timeline.html",
  "src/renderer/registerMilkLanguage.js",
  "src/renderer/settings.sway",
  "src/renderer/sway-theme.css",
  "src/shared/milk.mjs",
  "src/shared/milkCodegen.mjs",
  "src/shared/milkComponents.mjs",
  "src/shared/milkData.mjs",
  "src/shared/milkGraph.mjs",
  "src/shared/milkLanguage.mjs",
  "src/shared/milkNativeRegistry.mjs",
  "src/shared/milkView.mjs",
  "src/shared/swayFiles.mjs",
  "tools/milk-lsp.mjs",
  "tools/milk.mjs",
  "tools/sway-lsp.mjs",
  "tools/sway.mjs"
];
for (const relative of paths) {
  const file = new URL(relative,import.meta.url);
  const info = await lstat(file).catch(error=>{
    if (error.code!=='ENOENT') throw error;
    return null;
  });
  if (!info || !info.isFile()) continue;
  if (apply) await rm(file);
  console.log(relative);
}
