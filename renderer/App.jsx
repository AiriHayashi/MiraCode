import { useMemo } from 'react';
import InlineCreate from './InlineCreate';
import { debugLanguage } from '../shared/debugLanguages.mjs';
import NewTabLauncher from './NewTabLauncher';
import './workspace-startup.css';
import './file-tree-drop.css';
import './editor-tab-drop.css';
import './file-tree-dock.css';
import FileTree, {previewExtensions} from './FileTree';
import GuiDebuggerPanel from "./GuiDebuggerPanel";
import { readEditorSession, writeEditorSession, orderTabs } from "./editorSession";
import { LocaleProvider, useLocale } from "./i18n";
import { DiffEditor } from "@monaco-editor/react";
import miraIcon from "./miracode-icon.png";
import MiraExtensionView from "./MiraExtensionView";
import IsolatedExtensionView from "./IsolatedExtensionView";
import DeclarativePanel from "./DeclarativePanel";
import DocumentPreviewPanel from "./DocumentPreviewPanel";

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";

import {
  PanelLeft,
  Settings2, Puzzle,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  FilePlus2,
  FileCode2,
  ChevronRight,
  ArrowLeft,
  Save,
  TerminalSquare,
  OctagonX,
  TriangleAlert,
  CheckCircle2,
  FolderGit2, Ellipsis, X, Columns2,
  Copy, ClipboardPaste, Pencil, Trash2, Files,
} from "lucide-react";
import CodeEditor from "./CodeEditor";
import ConsolePanel, { installConsoleCapture, subscribeConsoleStatus } from "./ConsolePanel";
import TerminalPanel, { ShellView } from "./TerminalPanel";
import { WorkspaceTools, ExtensionPanel, readLayout, writeLayout } from "./WorkspaceTools";
import GitHistoryPanel from "./GitHistoryPanel";
import GitPanel from "./GitPanel";
import AssistantPanel from "./AssistantPanel";
import SettingsPanel from "./SettingsPanel";
import HtmlLivePreview from "./HtmlLivePreview";
import "./mira-scrollbar.css";
import "./mira-chrome.css";
import { formatCode } from "./formatCode";

// ----------------------------------
// File Tree
// ----------------------------------

// ----------------------------------
// Menu Item
// ----------------------------------

function MenuItem({
  icon: Icon,
  children,
  onClick,
  arrow = false,
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="
        flex w-full items-center gap-3
        rounded-xl px-3 py-2.5
        text-left text-[12px]
        text-neutral-700
        transition-colors duration-150
        hover:bg-black/[0.045]
        active:bg-black/[0.08]
      "
    >
      <Icon
        size={16}
        strokeWidth={1.6}
        className="shrink-0 text-neutral-500"
      />

      <span className="min-w-0 flex-1 truncate">
        {children}
      </span>

      {arrow && (
        <ChevronRight
          size={13}
          className="text-neutral-400"
        />
      )}
    </button>
  );
}

const DEFAULT_MIRA = { theme: 'light', opacity: 1, surfaceOpacity: 1, colors: { background: '#ffffff', surface: '#ffffff', text: '#171717', muted: '#737373', border: '#e5e5e5', accent: '#2563eb', button: '#f5f5f5', selection: '#e5e7eb', error: '#dc2626' }, editor: { fontSize: 13, lineHeight: 24, fontFamily: 'SFMono-Regular, SF Mono, Menlo, Monaco, monospace', minimap: true, wordWrap: true, background: '#ffffff', foreground: '#171717' }, syntax: {}, extensions: [] };
const MIRA_COLORS = { background:'アプリ背景', surface:'パネル背景', text:'基本文字', muted:'補助文字', border:'境界線', accent:'アクセント', button:'ボタン背景', selection:'選択色', error:'エラー色' };

// ----------------------------------
// Main App
// ----------------------------------

export default function App() {
  return <LocaleProvider><AppWindow /></LocaleProvider>;
}

function AppWindow() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('mode') === 'extension') {
    return <StandaloneMiraView extensionId={params.get('extension')} viewId={params.get('view')} />;
  }
  if (params.get('mode') === 'panel') {
    return <EditorApp detachedPanel={params.get('panel')} detachedProject={params.get('project')} />;
  }
  const inherited = params.get('mode') === 'editor' && params.get('project');
  return <EditorApp initialProject={inherited ? { id: inherited, name: params.get('projectName'), sessionKey: params.get('sessionKey'),
    transferredTab: params.has('tabKind') ? {
      kind: params.get('tabKind'), path: params.get('tabPath'),
      extensionId: params.get('tabExtension'), viewId: params.get('tabView'),
    } : null } : null} />;
}

function StandaloneMiraView({ extensionId, viewId }) {
  const [settings,setSettings] = useState(DEFAULT_MIRA);
  const {colors} = settings;
  useEffect(() => {
    const refresh = () => window.mira?.readAppSettings?.().then(settings => {
      if (settings?.colors) setSettings(settings);
    }).catch(() => {});
    refresh();
    return window.mira?.onAppSettingsChanged?.(refresh);
  }, []);
  return <div data-theme={settings.theme} className="mira-root flex h-screen flex-col" style={{
    color:colors.text,backgroundColor:colors.background,'--mira-bg':colors.background,
    '--mira-text':colors.text,'--mira-surface':colors.surface,'--mira-accent':colors.accent,
    '--mira-button':colors.button,'--mira-border':colors.border,'--mira-selection':colors.selection,
    '--mira-muted':colors.muted,'--mira-error':colors.error,
  }}>
    <MiraExtensionView settings={settings} extensionId={extensionId} viewId={viewId} standalone />
  </div>;
}

function EditorApp({ detachedPanel = null, detachedProject = null, initialProject = null } = {}) {
  const { t: uiText } = useLocale();
  useEffect(() => { installConsoleCapture(); }, []);
  const settingsOnly = new URLSearchParams(window.location.search).get('mode') === 'settings';
  const toolsRef = useRef(null);
  const extensionLauncherRef = useRef(null);
  const [layout, setLayout] = useState(readLayout);
  const [split, setSplit] = useState(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitLauncher, setSplitLauncher] = useState(false);
  const [splitFiles, setSplitFiles] = useState([]);
  const [splitViewId, setSplitViewId] = useState(null);
  const splitRequest = useRef(0);
  const splitRef = useRef(null);
  const splitSaveQueue = useRef(Promise.resolve());
  const [openTabs, setOpenTabs] = useState([]);
  const [newTabOpen, setNewTabOpen] = useState(false);
  const newTabButton = useRef(null);
  function closeNewTab(restoreFocus = false) {
    setNewTabOpen(false);
    if (restoreFocus) newTabButton.current?.focus();
  }
  const [tabOrder, setTabOrder] = useState([]);
  const [pinnedTabs, setPinnedTabs] = useState([]);
  const draggingTab = useRef(null);
  const [tabDrag, setTabDrag] = useState(null);
  const tabTransferPending = useRef(false);
  const [runningTasks, setRunningTasks] = useState([]);
  const [taskByProject, setTaskByProject] = useState({});
  function startRunningTask(task) {
    setRunningTasks(previous => [...previous, task]);
    setTaskByProject(previous => ({ ...previous, [task.projectId]: task.runId }));
  }
  const [guiDebug, setGuiDebug] = useState(null);
  const [breakpointFiles, setBreakpointFiles] = useState({});
  function toggleBreakpoint(line, file) {
    if (!file || !Number.isInteger(line) || line < 1 || line > 1000000) return;
    const key = JSON.stringify([activeId, file]);
    const existing = breakpointFiles[key] || [];
    const next = existing.includes(line) ? existing.filter(item => item !== line) : [...existing, line].sort((a,b) => a-b);
    if (next.length > 100) return;
    setBreakpointFiles({...breakpointFiles, [key]:next});
    if (guiDebug?.project === activeId && guiDebug.path === file) {
      window.mira.debugGuiCommand('breakpoints', next).catch(error => setError(error.message));
    }
  }
  function stopGuiDebug() {
    if (guiDebug) window.mira.debugGuiCommand('stop').catch(() => {});
    setGuiDebug(null);
  }
  const [customPanel, setCustomPanel] = useState(null);
  const fileRequest = useRef(0);
  useEffect(() => {
    const sync = () => setLayout(readLayout());
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function updateLayout(patch) {
    try {
      const next = { ...readLayout(), ...patch };
      writeLayout(next);
      setLayout(next);
    } catch (error) { setError(error.message); }
  }

  function changeSplit(next) {
    splitRef.current = next;
    setSplit(next);
  }

  const [menuOpen, setMenuOpen] = useState(Boolean(initialProject));
  const [bottomPanel, setBottomPanel] = useState(detachedPanel);
  const panelStackRef = useRef(null);
  const resizeRef = useRef(null);
  const [dragHeight, setDragHeight] = useState(null);
  const [miraSettings, setMiraSettings] = useState(DEFAULT_MIRA);
  const [installedExtensions, setInstalledExtensions] = useState([]);
  const { id: localeId, t } = useLocale();
  const languagePacks = installedExtensions.filter(ext => ext.enabled && ext.runtime === 'language-pack-v1');
  function chooseLocale(id) {
    window.mira.chooseLocale(id).catch(error => setError(error.message));
  }
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupTheme, setSetupTheme] = useState('light');
  const [setupBusy, setSetupBusy] = useState(false);
  useEffect(() => {
    if (settingsOnly || detachedPanel || initialProject) return;
    let live = true;
    const refresh = () => window.mira?.setupNeeded?.().then(needed => { if (live) setNeedsSetup(needed); })
      .catch(error => { if (live) setError(error.message); });
    refresh();
    const unsubscribe = window.mira?.onAppSettingsChanged?.(refresh);
    return () => { live = false; unsubscribe?.(); };
  }, [settingsOnly, detachedPanel, initialProject]);
  async function finishSetup(theme) {
    setSetupBusy(true);
    try { await window.mira.completeSetup(theme); setNeedsSetup(false); }
    catch (error) { setError(error.message); }
    finally { setSetupBusy(false); }
  }
  const [loadedSettings, setLoadedSettings] = useState(null);
  const [extensionError, setExtensionError] = useState('');
  useEffect(() => {
    if (!settingsOnly && !detachedPanel) window.mira?.setWindowOpacity?.(miraSettings.opacity ?? 1)?.catch(err => setError(err.message));
  }, [miraSettings.opacity, settingsOnly, detachedPanel]);
  async function reloadExtensions() {
    try {
      if (!window.mira?.listExtensions) throw new Error(uiText("ui.78896af4646b"));
      setInstalledExtensions(await window.mira.listExtensions());
      setExtensionError('');
    } catch (err) {
      setExtensionError(err.message);
    }
  }
  useEffect(() => {
    reloadExtensions();
    return window.mira?.onExtensionsChanged?.(reloadExtensions);
  }, []);
  useEffect(() => window.mira?.onExtensionMessage?.(value => {
    if (value?.message) window.alert(`${value.extension}: ${value.message}`);
  }), []);
  const settingsWriteQueueRef = useRef(Promise.resolve());
  const currentSettingsRef = useRef(miraSettings);
  currentSettingsRef.current = miraSettings;
  function updateSettings(patch, options = {}) {
    if (!settingsOnly || loadedSettings !== 'app') return Promise.resolve();
    const previous = currentSettingsRef.current;
    const next = { ...previous, ...patch, colors: options.replaceAppearance ? { ...patch.colors } : { ...previous.colors, ...patch.colors }, editor: options.replaceAppearance ? { ...patch.editor } : { ...previous.editor, ...patch.editor }, syntax: options.replaceAppearance ? { ...patch.syntax } : { ...previous.syntax, ...patch.syntax }, terminal: options.replaceAppearance ? { ...patch.terminal } : { ...previous.terminal, ...patch.terminal } };
    currentSettingsRef.current = next;
    setMiraSettings(next);
    const task = settingsWriteQueueRef.current.catch(() => {}).then(() => window.mira.writeAppSettings(next));
    settingsWriteQueueRef.current = task;
    return task.then(saved => {
      if (currentSettingsRef.current === next) { currentSettingsRef.current = saved; setMiraSettings(saved); }
      return saved;
    }).catch(err => { setError(err.message); throw err; });
  }
  const hasHtmlPreview = installedExtensions.some(ext =>
    ext.enabled && ext.commands?.some(command => command.action === 'htmlPreview')
  );
  useEffect(() => {
    if (bottomPanel === 'htmlPreview' && !hasHtmlPreview) setBottomPanel(null);
  }, [bottomPanel, hasHtmlPreview]);

  const [assistant, setAssistant] = useState(null);
  const assistantExtension = assistant && installedExtensions.find(extension =>
    extension.enabled && extension.id === assistant.extensionId &&
    extension.contributes?.commands.some(command => command.command === assistant.command && ['assistant','agent'].includes(command.presentation)));
  useEffect(() => {
    if (bottomPanel === 'assistant' && !assistantExtension) setBottomPanel(null);
  }, [bottomPanel, assistantExtension]);

  function executeExtensionAction(action) {
    const handlers = {
      save: () => actionsRef.current.saveFile(),
      quickOpen: () => actionsRef.current.quickOpen(),
      search: () => showIdeOverlay('search'),
      commands: () => showIdeOverlay('commands'),
      console: () => togglePanel('console'),
      terminal: () => togglePanel('terminal'),
      git: openGitTab,
      gemini: () => setError(uiText("ui.6c287385274c")),
      htmlPreview: () => setBottomPanel('htmlPreview'),
    };
    handlers[action]?.();
  }
  const [declaredPanel, setDeclaredPanel] = useState(null);
  const declaredExtensions = installedExtensions.filter(extension => extension.enabled && extension.runtime === 'declarative-v1');
  const extensionDecorations = declaredExtensions.flatMap(extension => extension.contributes.decorations || []).slice(0,100);
  const selectedDeclaration = declaredExtensions.find(extension => extension.id === declaredPanel?.extensionId);
  const declaration = selectedDeclaration?.contributes.panels.find(panel => panel.id === declaredPanel.panelId);

  function openDeclaredPanel(extensionId, panelId) {
    setDeclaredPanel({ extensionId, panelId });
    const panel = declaredExtensions.find(item => item.id === extensionId)?.contributes.panels.find(item => item.id === panelId);
    if (panel?.slot === 'sidebar') {
      setMenuPage(activeId ? 'project' : 'home');
      setMenuOpen(true);
    } else setBottomPanel('declared-panel');
  }

  const [activeId, setActiveId] = useState(initialProject?.id ?? null);
  const [miraView, setMiraView] = useState(null);
  const [editorExtension, setEditorExtension] = useState(null);
  const editorLanguages = useMemo(() => installedExtensions.filter(extension => extension.enabled)
    .flatMap(extension => (extension.contributes?.languages || []).map(language => ({
      ...language, id: 'mira-ext:' + extension.id + ':' + language.id,
    }))), [installedExtensions]);
  const [extensionTabs, setExtensionTabs] = useState([]);
  const transferredViewOpened = useRef(false);
  useEffect(() => {
    const tab = initialProject?.transferredTab;
    if (tab?.kind !== 'view' || transferredViewOpened.current || activeId !== initialProject.id) return;
    const view = installedExtensions.find(ext => ext.id === tab.extensionId && ext.enabled)
      ?.contributes?.views?.find(view => view.id === tab.viewId);
    if (!view) return;
    transferredViewOpened.current = true;
    openEditorExtension(tab, 'editor').catch(error => setError(error.message));
  }, [installedExtensions, activeId, initialProject]);
  const cursorLine = useRef(null);
  const windowSessionKeys = useRef(new Map());
  useEffect(() => window.mira?.onExtensionWindowClosed?.(instance => {
    setExtensionTabs(tabs => tabs.filter(tab => tab.id !== instance || tab.location !== 'window'));
    const key = windowSessionKeys.current.get(instance);
    windowSessionKeys.current.delete(instance);
    const saved = readEditorSession(key);
    if (saved?.views?.some(tab => tab.id === instance)) writeEditorSession(key,
      {...saved,views:saved.views.filter(tab => tab.id !== instance)});
  }), []);
  const [gitTab, setGitTab] = useState(false);
  const [gitEditorOpen, setGitEditorOpen] = useState(false);
  const [editorPreview, setEditorPreview] = useState(null);
  function openGitTab() {
    setEditorExtension(null);
    setBottomPanel(null);
    setGitTab(true);
    setGitEditorOpen(true);
  }
  function closeGitTab() {
    setGitTab(false);
    setGitEditorOpen(false);
  }
  function openEditorPreview(extensionId, command) {
    setGitEditorOpen(false);
    setEditorExtension(null);
    setBottomPanel(null);
    setEditorPreview({ extensionId, command });
  }
  function lineFor(file) {
    return cursorLine.current?.file === file && cursorLine.current.project === activeId ? cursorLine.current.line : 1;
  }

  async function openEditorExtension(view, location) {
    const declaration = installedExtensions.find(extension => extension.enabled && extension.id === view.extensionId)
      ?.contributes?.views?.find(candidate => candidate.id === view.viewId);
    location ??= declaration?.slot;
    const declaredLocations = declaration?.locations || [declaration?.slot];
    const locations = declaredLocations.some(place => place === 'editor' || place === 'split')
      ? [...new Set([...declaredLocations, 'editor', 'split'])] : declaredLocations;
    if (!declaration || !locations.includes(location)) return;
    if (location === 'inline' && (!activeFile || preview || showGitComparison)) throw Error(uiText('views.inlineRequiresFile'));
    if (location === 'panel') {
      setMiraView(view);
      setBottomPanel('mira-view');
      return;
    }
    const identity = `${view.extensionId}:${view.viewId}`;
    const id = view.id ?? (view.document ? JSON.stringify([identity, view.document.projectId, view.document.path])
      : declaration.multipleInstances ? identity + ':' + crypto.randomUUID() : identity + (location === 'split' ? ':split' : ''));
    const title = view.document ? view.document.name + ' · ' + declaration.title : declaration.title;
    const instance = { ...view, id, title, location, sessionProject:activeId, restoreSession:declaration.restoreSession, anchor: location === 'inline' ? activeFile.path : null, anchorLine: location === 'inline' ? lineFor(activeFile.path) : null, locations: view.document ? ['editor', 'split'] : locations };
    if (location === 'window') {
      if (!(await window.mira.openExtensionWindow(view.extensionId, view.viewId, id))) return;
      windowSessionKeys.current.set(id, sessionKey);
      if (activeProjectRef.current !== activeId) return;
    }
    setExtensionTabs(tabs => [...tabs.filter(tab => tab.id !== id), instance]);
    if (location === 'split') {
      showSplitView(id);
      return;
    }
    if (location === 'editor') setEditorExtension(id);
    setGitEditorOpen(false);
    setBottomPanel(null);
  }
  function closeExtensionTab(id) {
    setExtensionTabs(tabs => tabs.filter(tab => tab.id !== id));
    setEditorExtension(selected => selected === id ? null : selected);
    setSplitViewId(selected => selected === id ? null : selected);
  }
  async function moveExtensionTab(tab, location) {
    if (!tab.locations.includes(location)) throw Error(uiText('views.unsupportedLocation'));
    if (location === 'window' || location === 'panel') {
      await openEditorExtension(tab, location);
      if (location === 'panel') closeExtensionTab(tab.id);
      else setEditorExtension(selected => selected === tab.id ? null : selected);
      return;
    }
    if (location === 'inline' && (!activeFile || preview || showGitComparison)) throw Error(uiText('views.inlineRequiresFile'));
    const anchor = location === 'inline' ? activeFile.path : null;
    const anchorLine = anchor ? lineFor(anchor) : null;
    setExtensionTabs(tabs => tabs.map(item => item.id === tab.id ? {...item, location, anchor, anchorLine} : item));
    setEditorExtension(selected => location === 'editor' ? tab.id : selected === tab.id ? null : selected);
    if (location === 'split') showSplitView(tab.id);
    else setSplitViewId(selected => selected === tab.id ? null : selected);
  }
  const availableExtensionTabs = extensionTabs.filter(tab => (!tab.document || tab.document.projectId === activeId) && installedExtensions.some(extension =>
    extension.enabled && extension.id === tab.extensionId &&
    extension.contributes?.views?.some(view => view.id === tab.viewId)));
  const currentEditorExtension = availableExtensionTabs.find(tab => tab.id === editorExtension && tab.location === 'editor');
  const extensionIn = location => availableExtensionTabs.filter(tab => tab.location === location).at(-1);
  function applyViewReply(extensionId, reply, origin) {
    if (typeof reply?.miraOpenView?.id === 'string') {
      return openEditorExtension({extensionId, viewId:reply.miraOpenView.id}, reply.miraOpenView.location);
    }
    const action = reply?.miraViewAction;
    if (!action || typeof action.id !== 'string') return;
    const tab = origin?.viewId === action.id ? origin : availableExtensionTabs.findLast(item =>
      item.extensionId === extensionId && item.viewId === action.id);
    if (!tab || tab.extensionId !== extensionId) return;
    if (action.action === 'move') return moveExtensionTab(tab, action.location);
    if (action.action === 'saveState' && JSON.stringify(action.state ?? null).length <= 8000) {
      setExtensionTabs(items => items.map(item => item.id === tab.id ? {...item, viewState:action.state ?? null} : item));
    }
    if (action.action === 'focus') {
      if (tab.location === 'editor') {
        setEditorExtension(tab.id);
        setGitEditorOpen(false);
      } else {
        setExtensionTabs(items => [...items.filter(item => item.id !== tab.id), tab]);
      }
      requestAnimationFrame(() => document.getElementById('mira-view-' + tab.id)?.focus());
    }
  }

  async function executeViewCommand(tab, action, input) {
    const file = tab.document;
    const approved = file && tab.documentAccess && file.projectId === activeId &&
      !file.path.split('/').some(part => part.startsWith('.') || part === 'node_modules') &&
      !previewExtensions.test(file.name);
    let base;
    if (approved) {
      if (!(await flushAutoSave())) throw Error(uiText('git.saveBeforeOperation'));
      base = await window.mira.readFile(file.projectId, file.path);
      if (base.length > 32000 || base.includes('\0') || base.includes('\uFFFD')) throw Error(uiText('views.documentLimit'));
      input = {...input, document:{...input.document, content:base}};
    }
    const reply = await window.mira.runExtensionCommand(tab.extensionId, action, {...input, viewState:tab.viewState ?? null});
    const replacement = reply?.miraDocumentEdit?.content;
    if (typeof replacement === 'string') {
      if (base === undefined || replacement.length > 32000) throw Error(uiText('views.documentLimit'));
      if (activeProjectRef.current !== file.projectId) return;
      const enabled = (await window.mira.listExtensions()).find(ext => ext.id === tab.extensionId && ext.enabled);
      if (!enabled?.contributes?.customEditors?.some(editor => editor.view === tab.viewId && editor.documentAccess &&
        editor.extensions.some(suffix => file.name.toLowerCase().endsWith(suffix)))) return;
      if (!window.confirm(uiText('views.confirmWrite', [file.path]))) return;
      await runDiskChange(() => window.mira.applyWorkspaceAction(file.projectId,
        {kind:'edit', path:file.path, content:replacement}, base));
      return;
    }
    await applyViewReply(tab.extensionId, reply, tab);
    return reply;
  }

  function renderExtensionTab(tab) {
    return <MiraExtensionView settings={miraSettings} key={tab.id} {...tab} standalone storageScope={projects.find(project=>project.id === activeId)?.sessionKey}
      projectTree={activeId ? {projectId:activeId,items:tree,refreshKey,openFile: tab.location === 'split' ? openSplit : openFile} : null} onClose={() => closeExtensionTab(tab.id)}
      onCommand={(action,input) => executeViewCommand(tab, action, input)}
      onMove={location => moveExtensionTab(tab, location).catch(error => setError(error.message))} />;
  }
  function customEditorsFor(item) {
    return installedExtensions.filter(ext => ext.enabled).flatMap(ext =>
      (ext.contributes?.customEditors || []).filter(editor =>
        editor.extensions.some(suffix => item.name.toLowerCase().endsWith(suffix))).map(editor => ({
        extensionId: ext.id, viewId: editor.view, default: editor.default, documentAccess: editor.documentAccess,
        title: ext.contributes.views.find(view => view.id === editor.view)?.title,
      })));
  }

  const extensionCommands = installedExtensions.filter(ext => ext.enabled).flatMap(ext => [
    ...(ext.contributes?.views || []).map(view => ({
      id:`${ext.id}:mira-view:${view.id}`, label:`${ext.name}: ${view.title}`,
      run: async () => {
        try {
          await openEditorExtension({extensionId:ext.id,viewId:view.id}, view.defaultLocation || view.slot);
        } catch (error) { setError(error.message); }
      },
    })),
    ...(ext.contributes?.panels || []).map(panel => ({
      id: `${ext.id}:panel:${panel.id}`,
      label: `${ext.name}: ${panel.title}`,
      run: () => openDeclaredPanel(ext.id, panel.id),
    })),
    ...(ext.commands || []).map((command, index) => ({
      id: `${ext.id}:action:${index}`,
      label: `${ext.name}: ${command.label}`,
      action: command.action,
      run: () => executeExtensionAction(command.action),
    })),
    ...(ext.contributes?.commands || []).map(command => ({
      id: `${ext.id}:${command.command}`,
      label: `${command.presentation === 'agent' ? 'AI · ' : ''}${ext.name}: ${command.title}`,
      run: async () => {
        if (command.presentation === 'preview' && command.slot === 'editor') {
          if (!activeFile || !/\.(?:md|markdown|mdown|mkd)$/i.test(activeFile.name)) {
            setError(uiText('ui.f96f2d3913f2'));
            return;
          }
          openEditorPreview(ext.id, command.command);
          return;
        }
        if (['panel', 'preview', 'webview'].includes(command.presentation)) {
          setCustomPanel({ extensionId: ext.id, command: command.command });
          setBottomPanel('extension-panel');
          return;
        }
        if (['assistant', 'agent'].includes(command.presentation)) {
          setAssistant({ extensionId: ext.id, command: command.command, split: command.presentation === 'agent' });
          setEditorExtension(null);
          setGitEditorOpen(false);
          setBottomPanel(command.presentation === 'agent' ? null : 'assistant');
          return;
        }
        try {
          const reply = await window.mira.runExtensionCommand(ext.id, command.command);
          if (ext.runtime === 'restricted-v1') await applyViewReply(ext.id, reply);
        } catch (err) {
          setError(err.message);
        }
      },
    })),
  ]);
  const panelExtension = customPanel && installedExtensions.find(ext => ext.id === customPanel.extensionId && ext.enabled);
  const panelCommand = panelExtension?.contributes?.commands.find(command =>
    command.command === customPanel.command && ['panel', 'preview', 'webview'].includes(command.presentation));
  const renderDocumentPreview = useCallback(input =>
    window.mira.runExtensionCommand(customPanel?.extensionId, customPanel?.command, input),
  [customPanel?.extensionId, customPanel?.command]);
  const editorPreviewExtension = editorPreview && installedExtensions.find(extension =>
    extension.enabled && extension.id === editorPreview.extensionId);
  const editorPreviewCommand = editorPreviewExtension?.contributes?.commands.find(command =>
    command.presentation === 'preview' && command.command === editorPreview.command);
  const renderEditorPreview = useCallback(input =>
    window.mira.runExtensionCommand(editorPreview?.extensionId, editorPreview?.command, input),
  [editorPreview?.extensionId, editorPreview?.command]);
  const fileMenu = installedExtensions.filter(ext => ext.enabled).flatMap(ext =>
    (ext.contributes?.fileMenu || []).map(id => ({
      extensionId: ext.id, command: id, label: ext.contributes.commands.find(command => command.command === id)?.title,
    })).filter(item => item.label));
  const [consoleStatus, setConsoleStatus] = useState({ errors: 0, warnings: 0 });
  const [terminalProjects, setTerminalProjects] = useState([]);
  const [terminalStatuses, setTerminalStatuses] = useState({});
  const visibleTerminalProject = bottomPanel === 'terminal' ? activeId : null;
  const mountedTerminalProjects = visibleTerminalProject && !terminalProjects.includes(visibleTerminalProject)
    ? [...terminalProjects, visibleTerminalProject] : terminalProjects;
  const terminalStatus = terminalStatuses[activeId] ?? 'idle';
  const projectTasks = runningTasks.filter(task => task.projectId === activeId);
  const runningTask = projectTasks.find(task => task.runId === taskByProject[activeId]) ?? projectTasks.at(-1);
  function removeRunningTask(id) {
    setRunningTasks(previous => previous.filter(task => task.runId !== id));
  }
  useEffect(() => subscribeConsoleStatus(setConsoleStatus), []);
  useEffect(() => {
    if (!visibleTerminalProject) return;
    setTerminalProjects(previous => previous.includes(visibleTerminalProject)
      ? previous : [...previous, visibleTerminalProject]);
  }, [visibleTerminalProject]);
  function switchTerminalProject(nextProjectId) {
    if (nextProjectId === activeId) return;
    setTerminalProjects([]);
    setTerminalStatuses({});
    setRunningTasks([]);
    setTaskByProject({});
  }

  const togglePanel = (panel) => setBottomPanel(prev => prev === panel ? null : panel);
  const [menuPage, setMenuPage] = useState(initialProject ? "project" : "home");

  const [projects, setProjects] = useState(() => initialProject ? [initialProject] : []);
  const [projectHistory, setProjectHistory] = useState([]);
  const [restoreMode, setRestoreMode] = useState(() => localStorage.getItem('mira.project-restore') || 'recent');
  const [restoreRequest, setRestoreRequest] = useState(() => initialProject && { id: initialProject.id });
  const [restoredProject, setRestoredProject] = useState(null);
  useEffect(() => {
    if (!initialProject) return;
    let live = true;
    window.mira.readTree(initialProject.id).then(tree => { if (live) setTree(tree); })
      .catch(error => { if (live) setError(error.message); });
    return () => { live = false; };
  }, [initialProject]);
  useEffect(() => {
    if (!detachedPanel && !settingsOnly && activeId) {
      window.mira?.setWindowProject?.(activeId)?.catch(error => setError(error.message));
    }
  }, [activeId, detachedPanel, settingsOnly]);
  useEffect(() => {
    if (activeId || settingsOnly || detachedPanel) return;
    let live = true;
    window.mira?.recentProjects?.().then(items => { if (live) setProjectHistory(items); })
      .catch(error => { if (live) setError(error.message); });
    return () => { live = false; };
  }, [activeId, settingsOnly, detachedPanel]);

  useEffect(() => {
    let live = true;
    let sequence = 0;
    async function readSettings() {
      const request = ++sequence;
      try {
        await settingsWriteQueueRef.current.catch(() => {});
        const before = currentSettingsRef.current;
        const value = await window.mira?.readAppSettings?.();
        if (live && sequence === request && currentSettingsRef.current === before) {
          currentSettingsRef.current = value || DEFAULT_MIRA;
          setMiraSettings(currentSettingsRef.current);
          setLoadedSettings('app');
        }
      } catch (error) {
        if (live && sequence === request) setError(error.message);
      }
    }
    readSettings();
    const unsubscribe = settingsOnly ? undefined : window.mira?.onAppSettingsChanged?.(readSettings);
    return () => { live = false; unsubscribe?.(); };
  }, [settingsOnly]);
  const [tree, setTree] = useState([]);

  const [activeFile, setActiveFile] = useState(null);
  const [gitComparison, setGitComparison] = useState(null);
  const gitRequest = useRef(0);
  async function compareGit(hash) {
    const request = ++gitRequest.current;
    const id = activeId;
    const file = activeFile.path;
    try {
      const original = hash ? await window.mira.gitFileRevision(id, file, hash) : await window.mira.gitEditorBase(id, file);
      if (request === gitRequest.current && latestDocumentRef.current?.projectId === id && latestDocumentRef.current?.path === file) {
        setGitComparison({ id, file, original, hash });
      }
    } catch (error) { if (request === gitRequest.current) setError(error.message); }
  }
  const showGitComparison = gitComparison?.id === activeId && gitComparison?.file === activeFile?.path;
  useEffect(() => { ++gitRequest.current; setGitComparison(null); }, [activeId, activeFile?.path]);
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [preview, setPreview] = useState(null);

  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState("");
  async function requestWindow(action) {
    try {
      await window.mira[action]();
    } catch (error) {
      setError(error.message);
    }
  }
  useEffect(() => {
    function dismiss(event) {
      const tools = toolsRef.current;
      if (tools?.open && (event.key === 'Escape' || (event.type === 'pointerdown' && !tools.contains(event.target)))) {
        tools.open = false;
        if (event.key === 'Escape') tools.querySelector('summary')?.focus();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', dismiss);
    };
  }, []);

  // Auto-save: debounce typing and serialize disk writes.
  const autoSaveTimerRef = useRef(null);
  const saveQueueRef = useRef(Promise.resolve());
  const activeProjectRef = useRef(null);
  const [agentWriting, setAgentWriting] = useState(false);
  activeProjectRef.current = activeId;
  const latestDocumentRef = useRef(null);
  const saveErrorRef = useRef(false);
  const actionsRef = useRef({});
  const promptRef = useRef(null);
  const promptInputRef = useRef(null);
  const [promptState, setPromptState] = useState(null);
  const [promptValue, setPromptValue] = useState("");
  const [selectedItem, setSelectedItem] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [clipboardItem, setClipboardItem] = useState(null);
  const [draggingPath, setDraggingPath] = useState(null);
  const [treeDrop, setTreeDrop] = useState(null);
  const [treeImportStatus, setTreeImportStatus] = useState('');
  const dropDestination = menuOpen && menuPage === 'project' && treeDrop?.project === activeId ? treeDrop : null;

  function changeTreeDragSource(path) {
    setDraggingPath(path);
    setTreeDrop(null);
  }
  // Keep folder expansion when the dropdown closes or the tree refreshes.
  const [expandedFolders, setExpandedFolders] = useState({});
  const toggleTreeFolder = useCallback((folderPath) => {
    setExpandedFolders((previous) => ({
      ...previous,
      [folderPath]: !previous[folderPath],
    }));
  }, []);
  const [navigationFolder, setNavigationFolder] = useState("");
  const [recentFiles, setRecentFiles] = useState([]);
  const [recentIndex, setRecentIndex] = useState(-1);
  const [projectFiles, setProjectFiles] = useState([]);
  // Search/commands are transient overlays; editor and terminal stay mounted.
  const [ideOverlay, setIdeOverlay] = useState(null);
  const [ideQuery, setIdeQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [jumpToLine, setJumpToLine] = useState(null);
  const ideInputRef = useRef(null);
  const searchSequenceRef = useRef(0);
  useEffect(() => { if (ideOverlay) ideInputRef.current?.focus(); }, [ideOverlay]);
  useEffect(() => {
    if (ideOverlay !== 'search' || !activeId || !ideQuery.trim()) {
      setSearchResults([]); setSearchBusy(false); return;
    }
    const seq = ++searchSequenceRef.current;
    setSearchBusy(true);
    const timer = setTimeout(() => {
      window.mira.searchProject(activeId, ideQuery).then(results => {
        if (seq === searchSequenceRef.current) setSearchResults(results);
      }).catch(err => {
        if (seq === searchSequenceRef.current) setError(err.message);
      }).finally(() => { if (seq === searchSequenceRef.current) setSearchBusy(false); });
    }, 220);
    return () => { clearTimeout(timer); searchSequenceRef.current++; };
  }, [ideOverlay, ideQuery, activeId]);
  function showIdeOverlay(mode) { setIdeQuery(''); setIdeOverlay(mode); }


  function askText(title, initial = "") {
    return new Promise((resolve) => {
      if (promptRef.current) promptRef.current(null);
      promptRef.current = resolve;
      setPromptValue(initial);
      setPromptState({ title });
    });
  }
  function finishPrompt(value) {
    const resolve = promptRef.current;
    promptRef.current = null;
    setPromptState(null);
    resolve?.(value);
  }
  useEffect(() => {
    if (promptState) promptInputRef.current?.focus();
  }, [promptState]);

  const activeProject = projects.find(
    (project) => project.id === activeId
  );

  const sessionKey = activeProject?.transferredTab ? null : activeProject?.sessionKey;
  useEffect(() => {
    if (!restoreRequest || restoreRequest.id !== activeId) return;
    let live = true;
    async function restore() {
      const transferred = activeProject?.transferredTab;
      if (transferred) {
        if (transferred.kind === 'file') {
          await openFile({ path: transferred.path, name: transferred.path.split('/').at(-1), type: 'file' }, { remember: false, standard: true });
        } else if (transferred.kind === 'git') {
          openGitTab();
        }
        return;
      }
      const session = restoreMode === 'clean' ? null : readEditorSession(sessionKey);
      if (session) {
        const files = (session.files || []).filter(item => typeof item?.path === 'string' && typeof item.name === 'string').slice(0, 60);
        const file = files.find(item => item.path === session.activePath);
        const request = fileRequest.current;
        const existing = await Promise.all(files.map(async item => {
          try {
            if (previewExtensions.test(item.name)) await window.mira.readPreview(activeId, item.path);
            else await window.mira.readFile(activeId, item.path);
            return item;
          } catch { return null; }
        }));
        if (!live || request !== fileRequest.current) return;
        const valid = existing.filter(Boolean);
        setOpenTabs(valid);
        setTabOrder(Array.isArray(session.order) ? session.order : []);
        setPinnedTabs(Array.isArray(session.pins) ? session.pins : []);
        const current = valid.find(item => item.path === file?.path) ?? valid[0];
        if (current) await openFile(current, {remember:false, standard:true});
        if (!live || fileRequest.current !== request + Number(Boolean(current))) return;
        if (session.split) {
          try {
            const isPreview = previewExtensions.test(session.split.name);
            const preview = isPreview ? await window.mira.readPreview(activeId, session.split.path) : null;
            const text = isPreview ? '' : await window.mira.readFile(activeId, session.split.path);
            if (live && fileRequest.current === request + Number(Boolean(current))) {
              changeSplit({item:session.split, projectId:activeId, content:text, saved:text, preview});
              setSplitOpen(session.splitOpen !== false);
            }
          } catch { /* The split file may have been moved. */ }
        }
        if (!live || fileRequest.current !== request + Number(Boolean(current))) return;
        setSplitFiles(Array.isArray(session.splitFiles) ? session.splitFiles.slice(0, 60) : session.split ? [session.split] : []);
        const restoredSplitView = (Array.isArray(session.views) ? session.views : []).find(tab => tab.id === session.selectedSplitView && tab.location === 'split');
        if (restoredSplitView) showSplitView(restoredSplitView.id);
        else if (session.splitOpen) {
          setSplitOpen(true);
          setSplitLauncher(Boolean(session.splitLauncher));
        }
        setExtensionTabs(Array.isArray(session.views) ? session.views.slice(0, 24).map(tab => ({
          ...tab, sessionProject: activeId, document: tab.document ? {...tab.document, projectId: activeId} : undefined,
        })) : []);
        for (const tab of (Array.isArray(session.views) ? session.views : []).filter(item => item?.location === 'window').slice(0, 8)) {
          if (!live) break;
          const declaration = await window.mira.readExtensionView(tab.extensionId, tab.viewId).catch(() => null);
          if (live && declaration?.restoreSession && declaration.locations.includes('window')) {
            const opened = await window.mira.openExtensionWindow(tab.extensionId, tab.viewId, tab.id)
              .catch(error => { setError(error.message); return false; });
            if (opened) windowSessionKeys.current.set(tab.id, sessionKey);
            else if (live) setExtensionTabs(items => items.filter(item => item.id !== tab.id));
          } else if (live) {
            setExtensionTabs(items => items.filter(item => item.id !== tab.id));
          }
        }
        if (!live) return;
        setEditorExtension(session.selectedView || null);
        setGitTab(Boolean(session.git));
        setGitEditorOpen(Boolean(session.gitActive));
      } else if (restoreMode !== 'clean') {
        const request = fileRequest.current;
        const item = await window.mira?.restoreProjectFile?.(activeId, restoreMode);
        if (live && item && request === fileRequest.current) await openFile(item, {remember:false});
      }
    }
    restore().catch(error => { if (live) setError(error.message); }).finally(() => {
      if (live) { setRestoredProject(activeId); setRestoreRequest(null); }
    });
    return () => { live = false; };
  }, [activeId, restoreRequest, restoreMode, sessionKey]);

  useEffect(() => {
    if (!sessionKey || restoredProject !== activeId || restoreRequest) return;
    const views = extensionTabs.filter(tab => tab.restoreSession && tab.sessionProject === activeId ).slice(0, 24);
    writeEditorSession(sessionKey, {files:openTabs.slice(0, 60), activePath:activeFile?.path, split:split?.item,
      splitFiles:splitFiles.slice(0, 60), splitOpen, splitLauncher,
      selectedSplitView:views.some(tab => tab.id === splitViewId && tab.location === 'split') ? splitViewId : null,
      pins:pinnedTabs, order:tabOrder, views, selectedView: views.some(tab => tab.id === editorExtension) ? editorExtension : null,
      git:gitTab, gitActive:gitEditorOpen});
  }, [sessionKey, restoredProject, restoreRequest, activeId, openTabs, activeFile, split?.item, splitFiles, splitOpen, splitLauncher, splitViewId, pinnedTabs, tabOrder,
    extensionTabs, editorExtension, gitTab, gitEditorOpen]);

  const dirty =
    activeFile !== null && !preview &&
    content !== savedContent;

  // Keep the latest editor text accessible to async navigation handlers.
  latestDocumentRef.current = activeFile && !preview
    ? { projectId: activeId, path: activeFile.path, content, saved: savedContent }
    : null;

  function enqueueSave(document) {
    if (!document || document.content === document.saved) return Promise.resolve(true);
    const task = saveQueueRef.current.catch(() => {}).then(async () => {
      const opened = latestDocumentRef.current;
      const expected = opened?.projectId === document.projectId && opened?.path === document.path ? opened.saved : document.saved;
      await window.mira.saveFile(document.projectId, document.path, document.content, expected);
      const latest = latestDocumentRef.current;
      if (latest?.projectId === document.projectId && latest?.path === document.path) {
        latestDocumentRef.current = { ...latest, saved: document.content };
      }
      // Only update the saved marker for the same open document.
      setSavedContent((previous) => {
        const current = latestDocumentRef.current;
        return current?.projectId === document.projectId && current?.path === document.path
          ? document.content
          : previous;
      });
      saveErrorRef.current = false;
      return true;
    });
    saveQueueRef.current = task;
    return task.catch((err) => {
      saveErrorRef.current = true;
      setError(uiText("ui.462c0fa65b46", [err.message]));
      return false;
    });
  }

  function saveSplit() {
    const task = splitSaveQueue.current.then(async () => {
      const current = splitRef.current;
      if (!current || current.preview || current.content === current.saved) return true;
      try {
        await window.mira.saveFile(current.projectId, current.item.path, current.content, current.saved);
        const latest = splitRef.current;
        if (latest?.item !== current.item) return false;
        changeSplit({ ...latest, saved: current.content });
        return latest.content === current.content;
      } catch (error) {
        setError(error.message);
        return false;
      }
    });
    splitSaveQueue.current = task;
    return task;
  }

  useEffect(() => {
    if (!split || split.content === split.saved) return;
    const timer = setTimeout(saveSplit, 900);
    return () => clearTimeout(timer);
  }, [split]);

  async function flushAutoSave({ includeSplit = true } = {}) {
    if (includeSplit && !(await saveSplit())) return false;
    clearTimeout(autoSaveTimerRef.current);
    const document = latestDocumentRef.current;
    if (!document) return true;
    return enqueueSave({ ...document });
  }

  useEffect(() => {
    if (!activeFile || !dirty) return;
    clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      const document = latestDocumentRef.current;
      if (document) enqueueSave({ ...document });
    }, 900);
    return () => clearTimeout(autoSaveTimerRef.current);
  }, [activeId, activeFile?.path, content, dirty]);

  useEffect(() => () => clearTimeout(autoSaveTimerRef.current), []);

  useEffect(() => {
    if (settingsOnly || detachedPanel || !activeId || !window.mira?.readFile) return;
    let live = true;
    let checking = false;
    const check = async () => {
      if (!document.hasFocus() || checking) return;
      const opened = latestDocumentRef.current;
      if (!opened || opened.content !== opened.saved || splitRef.current?.item.path === opened.path) return;
      checking = true;
      try {
        const disk = await window.mira.readFile(opened.projectId, opened.path);
        const latest = latestDocumentRef.current;
        if (!live || disk === opened.saved || latest?.projectId !== opened.projectId ||
            latest?.path !== opened.path || latest.content !== opened.content || latest.saved !== opened.saved) return;
        latestDocumentRef.current = { ...opened, content: disk, saved: disk };
        setContent(disk);
        setSavedContent(disk);
      } catch {
        // A deleted or unavailable file must not replace the open buffer.
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(check, 2000);
    window.addEventListener('focus', check);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener('focus', check); };
  }, [activeId, settingsOnly, detachedPanel]);


  // ----------------------------------
  // Menu
  // ----------------------------------

  function toggleMenu() {
    if (menuOpen) {
      closeMenu();
    } else {
      // Opening the sidebar must not reset the active project or editor.
      // Once a project exists, always open directly to its file tree.
      setMenuPage(activeId ? "project" : "home");
      setMenuOpen(true);
    }
  }

  function closeMenu() {
    setTreeDrop(null);
    setCreateDraft(null);
    setMenuOpen(false);
    setContextMenu(null);
  }

  // ----------------------------------
  // Project
  // ----------------------------------

  async function loadTree(id) {
    const result = await window.mira.readTree(id);

    setTree(result);
    setRefreshKey((prev) => prev + 1);
  }

  function confirmDiscard() {
    // Auto-save handles unsaved changes before navigation.
    return true;
  }

  async function addProject(type, root) {
    if (!(await flushAutoSave())) return;

    if (!window.mira) {
      setError(uiText("ui.cdf39b7c1699"));
      return;
    }

    try {
      setError("");

      const project =
        root ? await window.mira.reopenProject(root) : await window.mira.openProject();

      if (!project) return;

      const result = await window.mira.readTree(
        project.id
      );

      setProjects((prev) => [
        ...prev.filter(
          (item) => item.id !== project.id
        ),
        project,
      ]);

      ++fileRequest.current;
      setOpenTabs([]);
      stopGuiDebug();
      setBottomPanel(panel => ['terminal', 'task-run', 'gui-debug'].includes(panel) ? null : panel);
      setRestoredProject(null);
      setPinnedTabs([]);
      setTabOrder([]);
      setExtensionTabs([]);
      ++splitRequest.current;
      setSplitFiles([]);
      setSplitOpen(false);
      setSplitLauncher(false);
      setSplitViewId(null);
      setEditorExtension(null);
      closeGitTab();
      changeSplit(null);
      switchTerminalProject(project.id);
      setActiveId(project.id);
      setRestoreRequest({ id: project.id });
      setTree(result);

      setActiveFile(null);
      setPreview(null);
      setSelectedItem(null);
      setNavigationFolder("");
      setRecentFiles([]);
      setRecentIndex(-1);
      setContent("");
      setSavedContent("");

      setRefreshKey((prev) => prev + 1);
      setMenuPage("project");
      setMenuOpen(true);
    } catch (err) {
      setError(err.message);
    }
  }

  async function selectProject(project) {
    if (!(await flushAutoSave())) return;

    try {
      setError("");

      await loadTree(project.id);

      ++fileRequest.current;
      setOpenTabs([]);
      stopGuiDebug();
      setBottomPanel(panel => ['terminal', 'task-run', 'gui-debug'].includes(panel) ? null : panel);
      setRestoredProject(null);
      setPinnedTabs([]);
      setTabOrder([]);
      setExtensionTabs([]);
      ++splitRequest.current;
      setSplitFiles([]);
      setSplitOpen(false);
      setSplitLauncher(false);
      setSplitViewId(null);
      setEditorExtension(null);
      closeGitTab();
      changeSplit(null);
      switchTerminalProject(project.id);
      setActiveId(project.id);
      setRestoreRequest({ id: project.id });
      setActiveFile(null);
      setPreview(null);
      setSelectedItem(null);
      setNavigationFolder("");
      setRecentFiles([]);
      setRecentIndex(-1);
      setContent("");
      setSavedContent("");

      setMenuPage("project");
    } catch (err) {
      setError(err.message);
    }
  }

  // ----------------------------------
  // Files
  // ----------------------------------

  
async function openFile(item, { remember = true, standard = false } = {}) {
    const request = ++fileRequest.current;
    if (!activeId || !(await flushAutoSave({ includeSplit: false })) || request !== fileRequest.current) return;
    closeNewTab();
    try {
      setError("");
      const defaults = standard ? [] : customEditorsFor(item).filter(editor => editor.default);
      if (defaults.length === 1) {
        await openEditorExtension({...defaults[0], document: {projectId: activeId, path: item.path, name: item.name}}, 'editor');
        return;
      }
      const isPreview = previewExtensions.test(item.name);
      let original = "";
      let formatted = "";
      let nextPreview = null;
      if (isPreview) {
        nextPreview = await window.mira.readPreview(activeId, item.path);
      } else {
        original = await window.mira.readFile(activeId, item.path);
        formatted = /\.(?:md|markdown|mdown|mkd)$/i.test(item.name) ? original : await formatCode(original, item.name);
      }
      if (request !== fileRequest.current) return;
      setOpenTabs(tabs => tabs.some(tab => tab.path === item.path) ? tabs : [...tabs, item]);
      setEditorExtension(null);
      setGitEditorOpen(false);
      setActiveFile(item);
      setEditorPreview(null);
      setSelectedItem(item);
      setNavigationFolder(item.path.replaceAll("\\", "/").split("/").slice(0, -1).join("/"));
      setPreview(nextPreview);
      setContent(formatted);
      setSavedContent(isPreview ? formatted : original);
      if (remember) window.mira.rememberProjectFile?.(activeId, item.path)?.catch(console.warn);
      if (remember) setRecentFiles((previous) => {
        const next = [...previous.filter((x) => x.path !== item.path), item];
        setRecentIndex(next.length - 1);
        return next;
      });
      setCreateDraft(null);
      setContextMenu(null);
      return true;
    } catch (err) { setError(err.message); }
  }

  async function runDiskChange(execute) {
    if (!(await flushAutoSave())) throw Error(uiText('git.saveBeforeOperation'));
    const project = activeId;
    const file = activeFile;
    const secondary = splitRef.current?.item;
    setAgentWriting(true);
    try { return await execute(); }
    finally {
      if (activeProjectRef.current === project) {
        ++fileRequest.current;
        setActiveFile(null);
        setPreview(null);
        setContent('');
        setSavedContent('');
        latestDocumentRef.current = null;
        changeSplit(null);
        await loadTree(project).catch(error => setError(error.message));
        const restore = async item => {
          if (!item) return null;
          try {
            const data = previewExtensions.test(item.name)
              ? { preview: await window.mira.readPreview(project, item.path), text: '' }
              : { preview: null, text: await window.mira.readFile(project, item.path) };
            return data;
          } catch { return null; }
        };
        const guard = fileRequest.current;
        const splitGuard = splitRequest.current;
        const [main, splitData] = await Promise.all([restore(file), restore(secondary)]);
        if (activeProjectRef.current === project) {
          if (main && guard === fileRequest.current) {
            setActiveFile(file);
            setPreview(main.preview);
            setContent(main.text);
            setSavedContent(main.text);
          }
          if (splitData && splitGuard === splitRequest.current) changeSplit({item: secondary, projectId: project, content: splitData.text, saved: splitData.text, preview: splitData.preview});
        }
      }
      setAgentWriting(false);
    }
  }

  function showSplitView(id) {
    ++splitRequest.current;
    setSplitViewId(id);
    setSplitLauncher(false);
    setSplitOpen(true);
  }

  async function openSplit(item) {
    if (!activeId) return;
    const request = ++splitRequest.current;
    if (!(await saveSplit()) || request !== splitRequest.current || activeProjectRef.current !== activeId) return;
    try {
      const isPreview = previewExtensions.test(item.name);
      const result = isPreview
        ? await window.mira.readPreview(activeId, item.path)
        : await window.mira.readFile(activeId, item.path);
      if (request !== splitRequest.current || activeProjectRef.current !== activeId) return;
      const text = isPreview ? '' : result;
      changeSplit({ item, projectId: activeId, content: text, saved: text, preview: isPreview ? result : null });
      setSplitFiles(files => files.some(file => file.path === item.path) ? files : [...files, item]);
      showSplitView(null);
      return true;
    } catch (error) {
      if (request === splitRequest.current) setError(error.message);
    }
  }

  async function closeSplitFile(item) {
    const request = splitRequest.current;
    const current = splitRef.current?.item.path === item.path;
    if (current && (!(await saveSplit()) || request !== splitRequest.current)) return;
    setSplitFiles(files => files.filter(file => file.path !== item.path));
    if (!current) return;
    changeSplit(null);
    if (splitViewId || splitLauncher) return;
    const next = splitFiles.find(file => file.path !== item.path);
    if (next) await openSplit(next);
  }

  async function closeTab(item) {
    if (item.path === activeFile?.path) {
      if (!(await flushAutoSave({ includeSplit: false }))) return;
      const next = openTabs.find(tab => tab.path !== item.path);
      if (!next || !(await openFile(next, {standard: true}))) {
        ++fileRequest.current;
        clearTimeout(autoSaveTimerRef.current);
        setActiveFile(null); setPreview(null); setContent(''); setSavedContent('');
      }
    }
    setOpenTabs(tabs => tabs.filter(tab => tab.path !== item.path));
    setPinnedTabs(tabs => tabs.filter(key => key !== 'file:' + item.path));
    setRecentFiles(files => files.filter(file => file.path !== item.path));
    return true;
  }

  async function applyWorkspaceAction({workspaceId, operation, base}) {
    function isCurrent() {
      const current = latestDocumentRef.current;
      return activeProjectRef.current === workspaceId && (operation.kind === 'create' ||
        (current?.path === operation.path && current.content === base?.content));
    }
    if (!isCurrent()) {
      throw Error(uiText("ui.6d3d2bbebb98"));
    }
    if (operation.kind !== 'create') clearTimeout(autoSaveTimerRef.current);
    setAgentWriting(true);
    try {
      await saveQueueRef.current;
      if (!isCurrent()) throw Error(uiText("ui.84941f45243b"));
      await window.mira.applyWorkspaceAction(workspaceId, operation, base?.content, savedContent);
    } finally { setAgentWriting(false); }
    if (activeProjectRef.current !== workspaceId) return;
    const current = latestDocumentRef.current;
    if (operation.kind !== 'create' && current?.path === operation.path && current.content === base?.content) {
      clearTimeout(autoSaveTimerRef.current);
      if (operation.kind === 'edit') {
        latestDocumentRef.current = {...current, content:operation.content};
        setContent(operation.content); setSavedContent(operation.content);
      } else {
        latestDocumentRef.current = null;
        setActiveFile(null); setContent(''); setSavedContent('');
        setOpenTabs(tabs => tabs.filter(tab => tab.path !== operation.path));
        setRecentFiles(files => files.filter(file => file.path !== operation.path));
      }
    }
    try { await loadTree(workspaceId); }
    catch (error) { setError(error.message); }
  }

  async function applyAssistantEdit({ base, replacement }) {
    const current = latestDocumentRef.current;
    if (!current || current.projectId !== base.projectId || current.path !== base.path || current.content !== base.content) {
      throw new Error(uiText("ui.2cfcaa69565a"));
    }
    clearTimeout(autoSaveTimerRef.current);
    const updated = { ...current, content: replacement };
    latestDocumentRef.current = updated;
    setContent(replacement);
    const saved = await enqueueSave(updated);
    if (!saved) throw new Error(uiText("ui.77e1af51560b"));
  }

  async function saveFile() {
    return flushAutoSave();
  }

  const [createDraft, setCreateDraft] = useState(null);
  function createItem(type) {
    if (!activeId) { setError(uiText("ui.35af3fe743ad")); return; }
    const parent = selectedItem?.type === "folder" ? selectedItem.path
      : selectedItem?.path ? parentOf(selectedItem.path) : navigationFolder || "";
    if (parent) setExpandedFolders(previous => {
      const expanded = {...previous};
      const parts = parent.split('/');
      for (let i=1;i<=parts.length;i++) expanded[parts.slice(0,i).join('/')]=true;
      return expanded;
    });
    setMenuPage("project");
    setMenuOpen(true);
    setCreateDraft({project:activeId,parent,type});
  }

  async function submitCreate(draft, name) {
    const isFile = draft.type === "file";
    const trimmed = name.trim();
    if (!trimmed || trimmed === "." || trimmed === ".." || /[\\/\0]/.test(trimmed)) {
      throw Error(uiText("ui.7134091da260"));
    }
    if (activeProjectRef.current !== draft.project) return;
    const created = isFile
      ? await window.mira.createFile(draft.project, draft.parent, trimmed)
      : await window.mira.createFolder(draft.project, draft.parent, trimmed);
    setCreateDraft(current=>current===draft ? null : current);
    if (activeProjectRef.current !== draft.project) return;
    await loadTree(draft.project);
    if (isFile && activeProjectRef.current === draft.project) await openFile(created);
  }

  function renderCreateRow(parent) {
    if (!menuOpen || createDraft?.project !== activeId || createDraft?.parent !== parent) return null;
    return <InlineCreate key={parent + ':' + createDraft.type}
      label={createDraft.type === 'file' ? 'ファイル名' : 'フォルダー名'}
      onSubmit={name=>submitCreate(createDraft,name)} onCancel={()=>setCreateDraft(null)} />;
  }

  function parentOf(relative) {
    return relative.replaceAll("\\", "/").split("/").slice(0, -1).join("/");
  }
  function joinRelative(parent, name) { return parent ? `${parent}/${name}` : name; }
  function isWithin(child, parent) { return child === parent || child.startsWith(parent + "/"); }
  async function uniqueDestination(parent, name) {
    const existing = await window.mira.readTree(activeId, parent);
    const taken = new Set(existing.map(item => item.name));
    if (!taken.has(name)) return joinRelative(parent, name);
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    for (let i = 1; i < 10000; i++) {
      const candidate = `${stem} copy${i === 1 ? "" : ` ${i}`}${ext}`;
      if (!taken.has(candidate)) return joinRelative(parent, candidate);
    }
    throw new Error(uiText("ui.16e5453c3344"));
  }
  async function updateAfterMutation(oldPath, newPath = null) {
    await loadTree(activeId);
    if (oldPath) {
      if (splitRef.current && isWithin(splitRef.current.item.path, oldPath)) {
        ++splitRequest.current;
        changeSplit(null);
      }
      const updateTabs = tabs => tabs.flatMap(item => {
        if (!isWithin(item.path, oldPath)) return [item];
        if (!newPath) return [];
        const nextPath = newPath + item.path.slice(oldPath.length);
        return [{ ...item, path: nextPath, name: nextPath.split('/').pop() }];
      });
      setSplitFiles(updateTabs);
      setOpenTabs(updateTabs);
    }
    if (oldPath && activeFile && isWithin(activeFile.path, oldPath)) {
      if (!newPath) {
        clearTimeout(autoSaveTimerRef.current);
        setActiveFile(null); setPreview(null); setContent(""); setSavedContent("");
      } else {
        const suffix = activeFile.path.slice(oldPath.length);
        const nextPath = newPath + suffix;
        setActiveFile(prev => prev ? { ...prev, path: nextPath, name: nextPath.split("/").pop() } : null);
      }
    }
    setRecentFiles(prev => prev.flatMap(item => {
      if (!oldPath || !isWithin(item.path, oldPath)) return [item];
      if (!newPath) return [];
      const nextPath = newPath + item.path.slice(oldPath.length);
      return [{ ...item, path: nextPath, name: nextPath.split("/").pop() }];
    }));
    setExpandedFolders(prev => {
      if (!oldPath) return prev;
      const next = {};
      for (const [key, value] of Object.entries(prev)) {
        if (isWithin(key, oldPath)) {
          if (newPath) next[newPath + key.slice(oldPath.length)] = value;
        } else next[key] = value;
      }
      return next;
    });
    setSelectedItem(null);
  }
  async function performItemAction(action, item = selectedItem, destinationFolder = null) {
    setContextMenu(null);
    if (!activeId || !item) return;
    try {
      setError("");
      if (action === "copy" || action === "cut") {
        setClipboardItem({ projectId: activeId, path: item.path, name: item.name, cut: action === "cut" });
        return;
      }
      if (action === "rename") {
        const name = await askText(uiText("ui.68031094968c"), item.name);
        if (name === null || name.trim() === item.name) return;
        if (!(await flushAutoSave())) return;
        const result = await window.mira.renameItem(activeId, item.path, name.trim());
        await updateAfterMutation(item.path, result.path);
        return;
      }
      if (action === "trash") {
        if (!window.confirm(uiText("ui.d05b38566c2b", [item.name]))) return;
        if (!(await flushAutoSave())) return;
        await window.mira.trashItem(activeId, item.path);
        await updateAfterMutation(item.path);
        return;
      }
      if (action === "duplicate") {
        if (!(await flushAutoSave())) return;
        const destination = await uniqueDestination(parentOf(item.path), item.name);
        await window.mira.copyItem(activeId, item.path, destination);
        await updateAfterMutation(null);
        return;
      }
      if (action === "paste" && clipboardItem?.projectId === activeId) {
        if (!(await flushAutoSave())) return;
        const parent = destinationFolder ?? (item.type === "folder" ? item.path : parentOf(item.path));
        if (clipboardItem.cut && isWithin(parent, clipboardItem.path)) throw new Error(uiText("ui.f204055b863b"));
        const dest = clipboardItem.cut
          ? joinRelative(parent, clipboardItem.name)
          : await uniqueDestination(parent, clipboardItem.name);
        if (clipboardItem.path === dest) return;
        if (clipboardItem.cut) {
          await window.mira.moveItem(activeId, clipboardItem.path, dest);
          await updateAfterMutation(clipboardItem.path, dest);
          setClipboardItem(null);
        } else {
          await window.mira.copyItem(activeId, clipboardItem.path, dest);
          await updateAfterMutation(null);
        }
      }
    } catch (err) { setError(err.message); }
  }
  function getTreeDrop(event) {
    const transfer = event.dataTransfer;
    const external = transfer.types.includes('Files');
    if (!external && !draggingPath) return null;
    const branch = event.target.closest?.('[data-tree-destination]');
    const folder = branch && event.currentTarget.contains(branch) ? branch.dataset.treeDestination : '';
    const copy = external || event.altKey;
    if (!external && (isWithin(folder, draggingPath) || (!copy && parentOf(draggingPath) === folder))) return null;
    return { project: activeId, folder, external, copy, label: external ? uiText('ui.d91017c932b5') : copy ? uiText('ui.70f7ae4afacd') : '移動' };
  }

  function handleTreeDragOver(event) {
    const destination = getTreeDrop(event);
    if (event.dataTransfer.types.includes('Files') || draggingPath) event.preventDefault();
    if (!destination) {
      event.dataTransfer.dropEffect = 'none';
      setTreeDrop(null);
      return;
    }
    event.dataTransfer.dropEffect = destination.copy ? 'copy' : 'move';
    setTreeDrop(previous => previous?.project === destination.project && previous.folder === destination.folder &&
      previous.external === destination.external && previous.copy === destination.copy ? previous : destination);
  }

  function handleTreeDrop(event) {
    const destination = getTreeDrop(event);
    if (event.dataTransfer.types.includes('Files') || draggingPath) event.preventDefault();
    changeTreeDragSource(null);
    if (!destination) return;
    if (destination.external) {
      void handleDropFiles(Array.from(event.dataTransfer.files), destination.folder);
    } else {
      const source = event.dataTransfer.getData('application/x-miracode-path');
      if (source) void handleDropItem(source, destination.folder, destination.copy);
    }
  }

  async function handleDropFiles(files, folder) {
    const project = activeId;
    if (!project || !files.length) return;
    setError('');
    setTreeImportStatus('');
    try {
      const result = await window.mira.importDroppedItems(project,folder,files);
      if (activeProjectRef.current !== project) return;
      if (result.copied) {
        await updateAfterMutation(null);
        if (activeProjectRef.current !== project) return;
        if (folder) setExpandedFolders(prev=>({...prev,[folder]:true}));
        setTreeImportStatus(`${folder || projects.find(item => item.id === project)?.name || '/'} に ${result.copied} 件追加しました`);
      }
      if (result.failures.length) setError(result.failures.join(' / '));
    } catch (error) { if (activeProjectRef.current === project) setError(error.message); }
  }

  async function handleDropItem(source, folder, copy = false) {
    if (!activeId || !source || isWithin(folder, source)) return;
    try {
      setError("");
      if (!(await flushAutoSave())) return;
      const name = source.replaceAll("\\", "/").split("/").pop();
      const dest = copy ? await uniqueDestination(folder, name) : joinRelative(folder, name);
      if (source === dest) return;
      if (copy) {
        await window.mira.copyItem(activeId, source, dest);
        await updateAfterMutation(null);
      } else {
        await window.mira.moveItem(activeId, source, dest);
        await updateAfterMutation(source, dest);
      }
      setExpandedFolders(prev => ({ ...prev, [folder]: true }));
    } catch (err) { setError(err.message); }
  }
  function showContextMenu(item, x, y) {
    setContextMenu({ item, x: Math.min(x, window.innerWidth - 190), y: Math.min(y, window.innerHeight - 260) });
  }

  async function getAllFiles(parent = "") {
    const items = await window.mira.readTree(activeId, parent);
    const nested = await Promise.all(items.map(async (item) => {
      if (item.type !== "folder") return [item];
      return getAllFiles(item.path);
    }));
    return nested.flat();
  }

  async function quickOpen() {
    if (!activeId) { setError(uiText("ui.35af3fe743ad")); return; }
    try {
      const files = await getAllFiles();
      if (!files.length) { setError(uiText("ui.c52f93dc542a")); return; }
      const query = await askText(uiText("ui.8127d8cd855a"), "");
      if (query === null) return;
      const matches = files.filter((item) => item.path.toLowerCase().includes(query.toLowerCase()));
      if (matches.length === 1) return openFile(matches[0]);
      const choice = await askText("候補（パスを入力）: " + matches.slice(0, 8).map((x) => x.path).join(" / "), matches[0]?.path || "");
      if (choice === null) return;
      const found = files.find((item) => item.path === choice);
      if (!found) { setError(uiText("ui.8bcbb5cbc46e")); return; }
      await openFile(found);
    } catch (err) { setError(err.message); }
  }

  async function switchRecent(delta) {
    if (!recentFiles.length) return;
    const nextIndex = (Math.min(recentIndex, recentFiles.length - 1) + delta + recentFiles.length) % recentFiles.length;
    const item = recentFiles[nextIndex];
    if (await openFile(item, { remember: false })) setRecentIndex(nextIndex);
  }

  // Keyboard navigation changes the OPEN FILE, never moves files on disk.
  const navigationBusyRef = useRef(false);

  async function navigateFiles(direction) {
    if (!activeId || navigationBusyRef.current) return;
    navigationBusyRef.current = true;
    try {
      setError("");
      const items = await window.mira.readTree(activeId, navigationFolder);
      const files = items.filter((item) => item.type !== "folder")
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      if (!files.length) { setError(uiText("ui.94de9cc91eeb")); return; }
      const index = files.findIndex((item) => item.path === activeFile?.path);
      const next = index < 0
        ? (direction > 0 ? 0 : files.length - 1)
        : (index + direction + files.length) % files.length;
      if (files[next].path !== activeFile?.path) await openFile(files[next]);
    } catch (err) { setError(err.message); }
    finally { navigationBusyRef.current = false; }
  }

  async function navigateFolder(direction) {
    if (!activeId || navigationBusyRef.current) return;
    navigationBusyRef.current = true;
    try {
      setError("");
      if (direction === "parent") {
        if (!navigationFolder) return;
        const parent = navigationFolder.replaceAll("\\", "/").split("/").slice(0, -1).join("/");
        setNavigationFolder(parent);
        // Folder navigation does not discard or modify the open document.
        setSelectedItem(null);
      } else {
        const items = await window.mira.readTree(activeId, navigationFolder);
        const folders = items.filter((item) => item.type === "folder")
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        const chosen = folders.find((item) => item.path === selectedItem?.path) || folders[0];
        if (!chosen) { setError(uiText("ui.0e9f35ff94b9")); return; }
        setNavigationFolder(chosen.path);
        setSelectedItem(chosen);
      }
    } catch (err) { setError(err.message); }
    finally { navigationBusyRef.current = false; }
  }

  actionsRef.current = {
    openIntegrationFile: file => openFile({path:file,name:file.split('/').at(-1),type:'file'}, {standard:true}),
    openProject: () => addProject('open'),
    newProject: () => addProject('open'),
    toggleGit: openGitTab,
    toggleWorkspaceTools: () => togglePanel('workspace-tools'),
    toggleExtensions: () => togglePanel('extensions'),
    createFile: () => createItem("file"),
    createFolder: () => createItem("folder"),
    quickOpen, switchRecent, saveFile, navigateFiles, navigateFolder,
    renameSelected: () => performItemAction("rename"),
    copySelected: () => performItemAction("copy"),
    cutSelected: () => performItemAction("cut"),
    pasteSelected: () => performItemAction("paste", selectedItem || { type: "folder", path: "" }),
    trashSelected: () => performItemAction("trash"),
    toggleConsole: () => togglePanel('console'),
    toggleTerminal: () => togglePanel('terminal'),
    showSearch: () => showIdeOverlay('search'),
    showCommands: () => showIdeOverlay('commands'),
  };

  // ----------------------------------
  // Keyboard shortcuts
  // ----------------------------------

  useEffect(() => {
    function shortcuts(event) {
      if (settingsOnly || detachedPanel || promptRef.current) return;
      if (event.key === 'Escape') {
        setContextMenu(null);
        setIdeOverlay(null);
      }
      const target = event.target;
      const editing = target?.closest?.('input,textarea,[contenteditable="true"],.monaco-editor,.xterm');
      const cmd = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (key === 'f1' && target?.closest?.('.monaco-editor')) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (cmd && event.shiftKey && !event.altKey && key === 'p') {
        event.preventDefault();
        event.stopPropagation();
        actionsRef.current.showCommands();
        return;
      }
      if (cmd && event.shiftKey && key === 'f') { event.preventDefault(); actionsRef.current.showSearch(); return; }
      if (!editing && cmd && key === "c") { event.preventDefault(); actionsRef.current.copySelected(); }
      else if (!editing && cmd && key === "x") { event.preventDefault(); actionsRef.current.cutSelected(); }
      else if (!editing && cmd && key === "v") { event.preventDefault(); actionsRef.current.pasteSelected(); }
      else if (!editing && (key === "backspace" || key === "delete") && (event.metaKey || event.ctrlKey)) { event.preventDefault(); actionsRef.current.trashSelected(); }
      else if (!editing && key === "f2") { event.preventDefault(); actionsRef.current.renameSelected(); }
      else if (cmd && key === "j" && !event.shiftKey && !event.altKey) {
        event.preventDefault(); actionsRef.current.toggleConsole();
      } else if (cmd && key === '`' && !event.shiftKey && !event.altKey) {
        event.preventDefault(); actionsRef.current.toggleTerminal();
      } else if (cmd && key === "n" && !event.altKey) {
        event.preventDefault();
        if (event.shiftKey) actionsRef.current.createFolder();
        else actionsRef.current.createFile();
      } else if (cmd && key === "p" && !event.shiftKey && !event.altKey) {
        event.preventDefault(); actionsRef.current.quickOpen();

      } else if (event.ctrlKey && !event.metaKey && !event.altKey && key === "tab") {
        event.preventDefault(); actionsRef.current.switchRecent(event.shiftKey ? -1 : 1);
      } else if (cmd && key === "s" && !event.shiftKey && !event.altKey) {
        event.preventDefault(); actionsRef.current.saveFile();
      }
    }
    document.addEventListener("keydown", shortcuts, true);
    return () => document.removeEventListener("keydown", shortcuts, true);
  }, []);

  useEffect(() => {
    if (settingsOnly || detachedPanel) return;
    return window.mira?.onEditorMenuAction?.(action => {
      if (promptRef.current || !Object.hasOwn(actionsRef.current, action)) return;
      Promise.resolve().then(() => actionsRef.current[action]()).catch(error => setError(error.message));
    });
  }, [settingsOnly, detachedPanel]);

  useEffect(() => {
    if (settingsOnly || detachedPanel) return;
    return window.mira?.onLocalIntegrationAction?.(({action,project,file}) => {
      if (promptRef.current) return;
      if (action === 'openFile' && project === activeProjectRef.current) void actionsRef.current.openIntegrationFile(file);
      if (action === 'toggleGit') actionsRef.current.toggleGit();
      if (action === 'showCommands') actionsRef.current.showCommands();
    });
  }, [settingsOnly, detachedPanel]);

  // Electron intercepts navigation shortcuts before Monaco can select text.
  useEffect(() => {
    if (!window.mira?.onNavigationShortcut) return;
    return window.mira.onNavigationShortcut((action) => {
      if (promptRef.current) return;
      if (action === "file-prev") actionsRef.current.navigateFiles(-1);
      if (action === "file-next") actionsRef.current.navigateFiles(1);
      if (action === "folder-parent") actionsRef.current.navigateFolder("parent");
      if (action === "folder-child") actionsRef.current.navigateFolder("child");
    });
  }, []);

  // ----------------------------------
  // Render
  // ----------------------------------

  const errorCount = consoleStatus.errors + Number(Boolean(error)) + Number(terminalStatus === 'error');
  const warningCount = consoleStatus.warnings;
  const diagnosticState = errorCount ? 'error' : warningCount ? 'warning' : undefined;
  const diagnosticLabel = uiText("ui.3e0308f83964", [errorCount, warningCount]);
  useEffect(() => {
    if (ideOverlay !== 'extensions') return;
    function dismiss(event) {
      if (event.type === 'pointerdown' && !extensionLauncherRef.current?.contains(event.target)) setIdeOverlay(null);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [ideOverlay]);
  const markdownFile = Boolean(/\.(?:md|markdown|mdown|mkd)$/i.test(activeFile?.name ?? "") && !preview);
  const showEditorPreview = markdownFile && !showGitComparison && Boolean(editorPreviewCommand);
  const filteredExtensionCommands = ideOverlay === 'extensions'
    ? extensionCommands.filter(command => command.label.toLowerCase().includes(ideQuery.trim().toLowerCase()))
    : [];
  const fileSuffix = activeFile?.name.match(/\.[^.]+$/)?.[0].toLowerCase();
  const assistantPanel = assistantExtension && <AssistantPanel inEditor={assistant.split} theme={miraSettings.theme}
          key={`${assistant.extensionId}:${assistant.command}:${assistantExtension.version}`}
          name={assistantExtension.name}
          onBackgroundReply={answer => window.alert(assistantExtension.name + "\n" + answer.slice(0, 3000))}
          onAsk={(input, task) => window.mira.runExtensionCommand(assistant.extensionId, assistant.command, input, task)}
          document={activeFile && !preview ? { projectId: activeId, path: activeFile.path, content } : null}
          workspaceId={activeId}
          onWorkspaceApply={assistantExtension.contributes.commands.find(command =>
            command.command === assistant.command)?.workspaceActions === true ? applyWorkspaceAction : undefined}
          onApply={applyAssistantEdit} onClose={() => { setAssistant(null); if (bottomPanel === 'assistant') setBottomPanel(null); }} />;
  const inlineExtensionTabs = activeFile && !currentEditorExtension && !gitEditorOpen
    ? availableExtensionTabs.filter(tab => tab.location === 'inline' && tab.anchor === activeFile.path && tab.sessionProject === activeId)
    : [];
  const debugTargets = installedExtensions.filter(extension => extension.enabled &&
    extension.runtime === 'debugger-v1' && extension.debugger.extensions.includes(fileSuffix));
  const builtinDebug = {node:'Node.js Debugger', python:'Python Debugger', c:'C · LLDB', cpp:'C++ · LLDB'}[debugLanguage(activeFile?.name)];
  const debugCommands = [
    ...(builtinDebug ? [{id:null,name:builtinDebug}] : []),
    ...debugTargets,
  ].map(target => ({ id: 'debug:' + (target.id || 'builtin'),
    label: t('debug.with', [target.name]), run: async () => {
      setIdeOverlay(null);
      if (!(await flushAutoSave())) return;
      if (!target.id || target.debugger?.protocol) {
        try {
          const file = activeFile.path;
          const started = await window.mira.debugGuiStart(activeId, file, breakpointFiles[JSON.stringify([activeId,file])] || [], target.id);
          if (started) { setGuiDebug({project:activeId, path:file, name:target.name, id:crypto.randomUUID()}); setBottomPanel('gui-debug'); }
        } catch (error) { setError(error.message); }
        return;
      }
      startRunningTask({ name: target.name, projectId: activeId, runId: crypto.randomUUID(),
        debugFile: activeFile.path, debugExtensionId: target.id });
      setBottomPanel('task-run');
    },
  }));
  const paletteCommands = [
    { id: 'git', label: t('git.editor'), run: openGitTab },
    { id: 'search', label: uiText("ui.c7d2840a50b5"), run: actionsRef.current.showSearch },
    { id: 'quick-open', label: uiText("ui.b6d7a368eb9d"), run: quickOpen },
    { id: 'new-file', label: uiText("ui.3ff761656ab8"), run: actionsRef.current.createFile, disabled: !activeId },
    { id: 'new-folder', label: uiText("ui.533ec6681ee1"), run: actionsRef.current.createFolder, disabled: !activeId },
    { id: 'save', label: uiText("ui.a3030bf8f16d"), run: saveFile, disabled: !activeFile && !split },
    { id: 'terminal', label: uiText("ui.b4b3dba2233d"), run: actionsRef.current.toggleTerminal },
    { id: 'console', label: uiText("ui.5723fe3a63b9"), run: actionsRef.current.toggleConsole },
    { id: 'settings', label: uiText("ui.03cb5a0bd281"), run: () => requestWindow('openAppSettings') },
    { id: 'new-window', label: uiText("ui.266d7ec81e3c"), run: () => requestWindow('newWindow') },
    ...(activeFile && !preview ? [
      { id: 'history', label: uiText("ui.76bf12fcfecf"), run: () => setBottomPanel('git-history') },
      { id: 'compare', label: t('git.compare'), run: compareGit },
      ...debugCommands,
    ] : []),
    ...extensionCommands,
  ].filter(command => !command.disabled && command.label.toLowerCase().includes(ideQuery.trim().toLowerCase()));
  function runPaletteCommand(command) {
    if (!command) return;
    setIdeOverlay(null);
    Promise.resolve().then(() => command.run()).catch(error => setError(error.message));
  }
  const pinnableTools = [
    { id: 'save', label: uiText("ui.a3030bf8f16d"), icon: Save, run: saveFile, disabled: (!activeFile || Boolean(preview)) && !split },
    { id: 'console', label: uiText("ui.5723fe3a63b9"), icon: errorCount ? OctagonX : warningCount ? TriangleAlert : CheckCircle2, run: () => togglePanel('console') },
    { id: 'terminal', label: uiText("ui.b4b3dba2233d"), icon: TerminalSquare, run: () => togglePanel('terminal') },
    { id: 'git', label: uiText("ui.b949c922b6ef"), icon: FolderGit2, run: openGitTab },
    ...extensionCommands.map(command => ({ ...command, icon: FileCode2 })),
  ];
  const splitExtensions = availableExtensionTabs.filter(tab => tab.location === 'split');
  const currentSplitExtension = splitExtensions.find(tab => tab.id === splitViewId) ||
    (!split ? splitExtensions.at(-1) : null);
  const showSplitLauncher = splitLauncher || (!currentSplitExtension && !split);
  const splitTabs = [
    ...splitFiles.map(item => ({
      key: 'file:' + item.path, title: item.name, tooltip: item.path, item,
      current: !showSplitLauncher && !currentSplitExtension && split?.item.path === item.path,
      activate: () => openSplit(item), close: () => closeSplitFile(item),
    })),
    ...splitExtensions.map(tab => ({
      key: 'view:' + tab.id, title: tab.title, view: tab, current: !showSplitLauncher && currentSplitExtension?.id === tab.id,
      activate: () => showSplitView(tab.id), close: () => closeExtensionTab(tab.id),
    })),
  ];
  const splitLauncherExtensions = installedExtensions.filter(extension => extension.enabled).flatMap(extension =>
    (extension.contributes?.views || []).filter(view =>
      (view.locations || [view.slot]).some(location => location === 'editor' || location === 'split')
    ).map(view => ({
      id: extension.id + ':' + view.id, label: extension.name,
      run: () => openEditorExtension({extensionId: extension.id, viewId: view.id}, 'split').catch(error => setError(error.message)),
    })));
  const workspaceTabs = orderTabs([
    ...openTabs.map(item => ({
      key: 'file:' + item.path, title: item.name, tooltip: item.path, item,
      current: !gitEditorOpen && !currentEditorExtension && activeFile?.path === item.path,
      activate: () => {
        if (activeFile?.path !== item.path) openFile(item, {standard:true});
        else { setEditorExtension(null); setGitEditorOpen(false); }
      },
      close: () => closeTab(item),
    })),
    ...availableExtensionTabs.filter(tab => tab.location === 'editor').map(tab => ({
      key: 'view:' + tab.id, title: tab.title, view: tab, current: currentEditorExtension?.id === tab.id,
      activate: () => { setEditorExtension(tab.id); setGitEditorOpen(false); },
      close: () => closeExtensionTab(tab.id),
    })),
    ...(gitTab ? [{key:'git', title:'Git', current:gitEditorOpen, activate:openGitTab, close:closeGitTab}] : []),
  ], tabOrder, pinnedTabs);

  function startTabDrag(event, tab, from) {
    const source = { tab, from };
    draggingTab.current = source;
    setTabDrag(source);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-mira-tab', tab.key);
  }

  function endTabDrag() {
    draggingTab.current = null;
    setTabDrag(null);
  }

  function allowTabDrop(event) {
    if (!draggingTab.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }

  async function dropTab(event, destination, target) {
    const source = draggingTab.current;
    if (!source) return;
    event.preventDefault();
    event.stopPropagation();
    endTabDrag();
    if (tabTransferPending.current) return;
    const {tab, from} = source;
    if (destination === from) {
      if (from === 'editor') reorderTab(tab.key, target);
      return;
    }
    if (destination === 'split' && (tab.key === 'git' || tab.view?.document)) return;
    const project = activeId;
    tabTransferPending.current = true;
    try {
      if (destination === 'window') {
        if (tab.view?.document) return;
        if (tab.item && !(await flushAutoSave())) return;
        if (activeProjectRef.current !== project) return;
        const payload = tab.item ? { kind: 'file', path: tab.item.path }
          : tab.view ? { kind: 'view', extensionId: tab.view.extensionId, viewId: tab.view.viewId } : { kind: 'git' };
        if (!(await window.mira.detachEditorTab(project, payload)) || activeProjectRef.current !== project) return;
      } else if (tab.item) {
        if (!(await flushAutoSave()) || activeProjectRef.current !== project) return;
        const opened = destination === 'split' ? await openSplit(tab.item) : await openFile(tab.item, { standard: true });
        if (!opened || activeProjectRef.current !== project) return;
      } else if (tab.view) {
        await moveExtensionTab(tab.view, destination);
        return;
      }
      await tab.close();
    } catch (error) {
      setError(error.message);
    } finally {
      tabTransferPending.current = false;
    }
  }

  function reorderTab(source, target) {
    if (!source || source === target || pinnedTabs.includes(source) !== pinnedTabs.includes(target)) return;
    const keys = workspaceTabs.map(tab => tab.key);
    if (!keys.includes(source) || !keys.includes(target)) return;
    const index = keys.indexOf(target);
    keys.splice(keys.indexOf(source), 1);
    keys.splice(index, 0, source);
    setTabOrder(keys);
  }

  const panelProject = detachedPanel ? detachedProject || null : activeId;
  const panelHeight = dragHeight ?? layout.height;
  const panelStyle = panelHeight ? { '--mira-panel-height': `min(${panelHeight}px, 65vh)` } : undefined;
  async function runTask(task) {
    if (!activeId || !(await flushAutoSave())) return;
    startRunningTask({ ...task, projectId: activeId, runId: crypto.randomUUID() });
    setBottomPanel('task-run');
  }

  function movePanelDivider(event) {
    const drag = resizeRef.current;
    if (!drag) return;
    drag.height = Math.max(155, Math.min(650, Math.floor(window.innerHeight * 0.65),
      Math.round(drag.startHeight + drag.startY - event.clientY)));
    setDragHeight(drag.height);
  }

  const expandPanel = ['terminal', 'extensions'].includes(bottomPanel)
    ? <button type="button" className="mira-panel-expand" aria-label={uiText("ui.e352476db1d7")} title={uiText("ui.e352476db1d7")}
        onClick={() => window.mira.openPanelWindow(bottomPanel, activeId).catch(error => setError(error.message))}>
        <ExternalLink size={14} aria-hidden="true" />
      </button>
    : null;
  const closePanel = () => detachedPanel ? window.close() : setBottomPanel(null);
  const [detachedSettings, setDetachedSettings] = useState(DEFAULT_MIRA);
  useEffect(() => {
    if (!detachedPanel) return;
    let disposed = false;
    const refresh = async () => {
      try {
        const settings = await window.mira.readAppSettings();
        if (!disposed && settings?.colors) setDetachedSettings(settings);
      } catch (error) { if (!disposed) setError(error.message); }
    };
    refresh();
    const unsubscribe = window.mira?.onAppSettingsChanged?.(refresh);
    return () => { disposed = true; unsubscribe?.(); };
  }, [detachedPanel, detachedProject]);

  if (detachedPanel) {
    const c = detachedSettings.colors;
    return <main className="mira-root mira-detached-panel flex h-screen flex-col" style={{
      backgroundColor: c.surface, color: c.text, '--mira-surface': c.surface, '--mira-text': c.text,
      '--mira-muted': c.muted, '--mira-border': c.border, '--mira-bg': c.background,
      '--mira-accent': c.accent, '--mira-button': c.button, '--mira-selection': c.selection,
    }}>
      {detachedPanel === 'git' && <GitPanel projectId={panelProject} settings={detachedSettings} onClose={closePanel} />}
      {detachedPanel === 'terminal' && <TerminalPanel projectId={panelProject} settings={detachedSettings} onClose={closePanel} />}
      {detachedPanel === 'extensions' && <SettingsPanel initialTab="extensions" fullHeight settings={detachedSettings} installedExtensions={installedExtensions} reloadExtensions={reloadExtensions} extensionError={extensionError}
        setExtensionError={setExtensionError} onClose={closePanel} />}
      {error && <p role="alert" className="px-3 py-1 text-xs">{error}</p>}
    </main>;
  }

  return (
    <div data-theme={miraSettings.theme} className="mira-root relative flex h-screen w-full flex-col overflow-hidden bg-white text-neutral-900" style={{ '--mira-bg': miraSettings.colors.background, '--mira-surface': `color-mix(in srgb, ${miraSettings.colors.surface} ${Math.round((miraSettings.surfaceOpacity ?? 1)*100)}%, transparent)`, '--mira-text': miraSettings.colors.text, '--mira-muted': miraSettings.colors.muted, '--mira-border': miraSettings.colors.border, '--mira-accent': miraSettings.colors.accent, '--mira-button': miraSettings.colors.button, '--mira-selection': miraSettings.colors.selection, '--mira-error': miraSettings.colors.error }}>
      <style>{`
        .mira-root { background-color: var(--mira-bg) !important; color: var(--mira-text) !important; }
        .mira-root .bg-white, .mira-root [class*="bg-white/"] { background-color: var(--mira-surface) !important; }
        .mira-root [class*="text-neutral-"] { color: var(--mira-muted) !important; }
        .mira-root [class*="border-neutral-"] { border-color: var(--mira-border) !important; }
        .mira-root .bg-neutral-900 { background-color: var(--mira-accent) !important; color: white !important; }
        .mira-root .bg-neutral-100, .mira-root [class*="bg-neutral-200"] { background-color: var(--mira-button) !important; }
        .mira-root input, .mira-root textarea, .mira-root select { color: var(--mira-text); }
        .mira-root ::selection { background: var(--mira-selection); }
        .mira-root [class*="text-red-"] { color: var(--mira-error) !important; }
      `}</style>

      {settingsOnly ? (
        <SettingsPanel appWide languagePacks={languagePacks} localeId={localeId} chooseLocale={chooseLocale} settings={miraSettings} canEdit={loadedSettings === 'app'}
          updateSettings={updateSettings} installedExtensions={installedExtensions} reloadExtensions={reloadExtensions}
          extensionError={extensionError} setExtensionError={setExtensionError}
          onClose={() => requestWindow('closeAppSettings')} />
      ) : <>
      {/* Draggable Header */}
      <header
        className="
          mira-titlebar flex h-9 shrink-0 items-center justify-center
          text-neutral-400
        "
        style={{
          WebkitAppRegion: "drag",
        }}
      >
        <div className="flex min-w-0 max-w-[calc(100%-160px)] items-center gap-2 text-sm font-medium">
          <img src={miraIcon} alt="" className="h-4 w-4 shrink-0" />
          <span className="shrink-0">{uiText("ui.27524f9aeffb")}</span>
          {activeFile && <>
            <span aria-hidden="true">·</span>
            <span className="min-w-0 truncate" title={activeFile.path}>{activeFile.name}</span>
            {dirty && <span aria-label={uiText("ui.6a1be012c99c")}>•</span>}
          </>}
        </div>
      </header>

      <div className="fixed left-2 top-[40px] z-50" style={{ WebkitAppRegion: 'no-drag' }}>
        {/* Original Liquid Glass Button */}
        <button
          type="button"
          onClick={toggleMenu}
          aria-label={uiText("ui.7e3c9a32e2b7")}
          aria-expanded={menuOpen}
          aria-controls="mira-dropdown"
          className="mira-glass-button mira-glass-tree"
        >
          <PanelLeft
            size={20}
            strokeWidth={1.5}
          />
        </button>

      </div>

      <div className="sr-only" role="status">{treeImportStatus}</div>

      {contextMenu && (
        <div className="fixed inset-0 z-[90]" onPointerDown={() => setContextMenu(null)} onContextMenu={event => {event.preventDefault();setContextMenu(null);}}>
          <div className="absolute max-h-[55vh] w-[180px] overflow-y-auto rounded-xl border border-neutral-200 bg-white/95 p-1 shadow-xl backdrop-blur-xl" style={{ left: Math.max(4, contextMenu.x), top: Math.max(4, contextMenu.y) }} onPointerDown={event => event.stopPropagation()}>
            {[[uiText("ui.70f7ae4afacd"), "copy", Copy], [uiText("ui.8b892f41b852"), "cut", Files], [uiText("ui.f1a3feffc5bb"), "paste", ClipboardPaste], [uiText("ui.bb6dad578c81"), "duplicate", Files], [uiText("ui.68031094968c"), "rename", Pencil], [uiText("ui.156cc6c1a10e"), "trash", Trash2]].map(([label, action, Icon]) => (
              <button key={action} type="button" disabled={action === "paste" && (!clipboardItem || clipboardItem.projectId !== activeId)} onClick={() => performItemAction(action, contextMenu.item)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[11px] text-neutral-700 hover:bg-neutral-100 disabled:opacity-30"><Icon size={13}/>{label}</button>
            ))}
            {contextMenu.item.type === 'file' && <>
              {activeFile && activeFile.path !== contextMenu.item.path && !previewExtensions.test(contextMenu.item.name) &&
                <button className="block w-full rounded px-2 py-2 text-left text-xs hover:bg-neutral-100" onClick={() => {
                  openSplit(contextMenu.item); setContextMenu(null);
                }}>{uiText("ui.6f04713ec62e")}</button>}
              {customEditorsFor(contextMenu.item).length > 0 && <details className="px-2 py-1 text-xs">
                <summary>{uiText('views.openWith')}</summary>
                <button type="button" className="block w-full py-2 text-left" onClick={() => {
                  const item = contextMenu.item;
                  setContextMenu(null);
                  openFile(item, {standard: true});
                }}>{uiText('views.standardEditor')}</button>
                {customEditorsFor(contextMenu.item).map(editor =>
                  <button key={`${editor.extensionId}:${editor.viewId}`} type="button" className="block w-full py-2 text-left"
                    onClick={() => {
                      const {path, name} = contextMenu.item;
                      setContextMenu(null);
                      openEditorExtension({...editor, document: {projectId: activeId, path, name}}, 'editor').catch(error => setError(error.message));
                    }}>{editor.title}</button>)}
              </details>}
              {contextMenu.item.path === activeFile?.path && !preview && <>
                <button type="button" className="block w-full rounded px-2 py-2 text-left text-xs hover:bg-neutral-100"
                  onClick={() => { setContextMenu(null); setBottomPanel('git-history'); }}>{uiText("ui.76bf12fcfecf")}</button>
                <button type="button" className="block w-full rounded px-2 py-2 text-left text-xs hover:bg-neutral-100"
                  onClick={() => { setContextMenu(null); void compareGit(); }}>{t('git.compare')}</button>
                {debugCommands.map(command => <button key={command.id} type="button"
                  className="block w-full rounded px-2 py-2 text-left text-xs hover:bg-neutral-100"
                  onClick={() => { setContextMenu(null); void command.run(); }}>{command.label}</button>)}
              </>}
              {fileMenu.map(entry => <button key={`${entry.extensionId}:${entry.command}`} className="block w-full rounded px-2 py-2 text-left text-xs hover:bg-neutral-100" onClick={async () => {
                const { path, name } = contextMenu.item;
                setContextMenu(null);
                try { await window.mira.runExtensionCommand(entry.extensionId, entry.command, { path, name }); }
                catch (error) { setError(error.message); }
              }}>{entry.label}</button>)}
            </>}
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside id="mira-dropdown" hidden={!menuOpen} aria-label="ファイルツリー"
          className="mira-file-tree-dock mira-file-tree-scroll">
          {/* Home Menu */}
          {menuPage === "home" && (
            <div>
              <p className="px-3 py-2 text-[10px] font-semibold tracking-wider text-neutral-400">{uiText("ui.d1fb402f1269")}</p>

              <MenuItem icon={FolderOpen} onClick={() => addProject("open")}>フォルダーを選択</MenuItem>

              {projects.length > 0 && (
                <>
                  <div className="my-2 h-px bg-black/5" />

                  <p className="px-3 py-2 text-[10px] font-semibold tracking-wider text-neutral-400">{uiText("ui.59891d08e1d3")}</p>

                  {projects.map((project) => (
                    <MenuItem
                      key={project.id}
                      icon={Folder}
                      arrow
                      onClick={() =>
                        selectProject(project)
                      }
                    >
                      {project.name}
                    </MenuItem>
                  ))}
                </>
              )}
            </div>
          )}

          {/* Project file tree: opening the sidebar never reloads the project. */}
          {declaration?.slot === 'sidebar' && <DeclarativePanel
            key={`${selectedDeclaration.id}:${selectedDeclaration.version}:${declaration.id}`}
            panel={declaration} compact onClose={() => setDeclaredPanel(null)} />}
          {menuPage === "project" && activeProject && (
            <div>
              <div className="flex items-center gap-1 px-1 py-1">
                <button
                  type="button"
                  onClick={() => { setTreeDrop(null); setMenuPage("home"); }}
                  aria-label={uiText("ui.359b94416254")}
                  title={uiText("ui.359b94416254")}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-neutral-500 hover:bg-black/5"
                >
                  <ArrowLeft size={14} strokeWidth={1.6} />
                </button>
                <p className="min-w-0 flex-1 truncate px-1 text-[11px] font-semibold text-neutral-700" title={activeProject.name}>
                  {activeProject.name}
                </p>
              </div>
              <div className="flex items-center gap-1 px-2 py-1" aria-label={uiText("ui.fd9fde03c52f")}>
                <button type="button" onClick={() => createItem("file")} title={uiText("ui.000b78027791")} aria-label={uiText("ui.02bda8d32ed1")} className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-black/5"><FilePlus2 size={14}/></button>
                <button type="button" onClick={() => createItem("folder")} title={uiText("ui.4148306613be")} aria-label={uiText("ui.e5edf3495fed")} className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-black/5"><FolderPlus size={14}/></button>
              </div>
              <div className="flex items-center gap-1 px-2 py-1" aria-label={uiText("ui.61dfa81b4a3f")}>
                <button type="button" title={uiText("ui.70f7ae4afacd")} aria-label={uiText("ui.70f7ae4afacd")} onClick={() => performItemAction("copy")} disabled={!selectedItem} className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-black/5 disabled:opacity-30"><Copy size={14}/></button>
                <button type="button" title={uiText("ui.f1a3feffc5bb")} aria-label={uiText("ui.f1a3feffc5bb")} onClick={() => performItemAction("paste", selectedItem || {type:"folder",path:""})} disabled={!clipboardItem || clipboardItem.projectId !== activeId} className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-black/5 disabled:opacity-30"><ClipboardPaste size={14}/></button>
                <button type="button" title={uiText("ui.e524f133fbb7")} aria-label={uiText("ui.e524f133fbb7")} onClick={() => performItemAction("rename")} disabled={!selectedItem} className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-black/5 disabled:opacity-30"><Pencil size={14}/></button>
                <button type="button" title={uiText("ui.93f614b58f06")} aria-label={uiText("ui.93f614b58f06")} onClick={() => performItemAction("trash")} disabled={!selectedItem} className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 hover:bg-black/5 disabled:opacity-30"><Trash2 size={14}/></button>
              </div>
              <div className="my-1 h-px bg-black/5" />
              <div className="mira-tree-root" data-tree-highlight={dropDestination?.folder === '' || undefined}
                onDragOver={handleTreeDragOver}
                onDragLeave={event => {
                  if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setTreeDrop(null);
                }}
                onDrop={handleTreeDrop}>
              {renderCreateRow("")}
              {tree.length === 0 ? (
                <p className="px-3 py-3 text-[12px] text-neutral-400">{uiText("ui.3b87d5ccdc5b")}</p>
              ) : (
                tree.map((item) => (
                  <FileTree
                    key={`${activeId}:${item.path}`}
                    item={item}
                    projectId={activeId}
                    onOpenFile={openFile}
                    onSelectItem={setSelectedItem}
                    refreshKey={refreshKey}
                    activePath={activeFile?.path}
                    selectedPath={selectedItem?.path}
                    expandedFolders={expandedFolders}
                    onToggleFolder={toggleTreeFolder}
                    onContextAction={showContextMenu}
                    dropDestination={dropDestination}
                    renderCreateRow={renderCreateRow}
                    onDragPath={changeTreeDragSource}
                  />
                ))
              )}
              <span className="mira-tree-root-drop-label" aria-hidden="true">
                {dropDestination?.folder === '' && `${activeProject.name} に${dropDestination.label}`}
              </span>
              </div>
            </div>
          )}
        </aside>
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className={`mira-editor-tab-strip pr-2 ${menuOpen ? "pl-2" : "pl-16"}`} onDragOver={allowTabDrop}
              onDrop={event => dropTab(event, 'editor')}>
              <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto" aria-label={uiText("ui.87683296a693")}>
                {workspaceTabs.map(tab => {
                  const pinned = pinnedTabs.includes(tab.key);
                  return <div key={tab.key} draggable className={`flex shrink-0 rounded-md ${tab.current ? 'bg-neutral-100' : ''}`}
                    onDragStart={event => startTabDrag(event, tab, 'editor')}
                    onDragEnd={endTabDrag} onDragOver={allowTabDrop}
                    onDrop={event => dropTab(event, 'editor', tab.key)}>
                    <button type="button" aria-current={!newTabOpen && tab.current ? 'true' : undefined} title={tab.tooltip || tab.title}
                      className="max-w-32 truncate px-2 py-1" onClick={() => { closeNewTab(); void tab.activate(); }}
                      onKeyDown={event => {
                        if (!event.altKey || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
                        const target = workspaceTabs[workspaceTabs.indexOf(tab) + (event.key === 'ArrowLeft' ? -1 : 1)];
                        if (target) { event.preventDefault(); reorderTab(tab.key, target.key); }
                      }}>{tab.title}</button>
                    <button type="button" aria-label={uiText('tabs.pin', [tab.title])} title={uiText('tabs.pin', [tab.title])}
                      aria-pressed={pinned} className="px-1" onClick={() => setPinnedTabs(items =>
                        pinned ? items.filter(key => key !== tab.key) : [...items, tab.key])}>{pinned ? '◆' : '◇'}</button>
                    {!pinned && <button type="button" aria-label={uiText("ui.8d272bdff291", [tab.title])}
                      onClick={tab.close} className="px-1"><X size={11}/></button>}
                  </div>;
                })}
                {newTabOpen && <div className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1">
                  <span aria-current="true">{uiText('tabs.new')}</span>
                  <button type="button" aria-label={uiText('tabs.closeLauncher')} onClick={()=>closeNewTab(true)}><X size={11}/></button>
                </div>}
              </div>
              <button ref={newTabButton} type="button" className="mira-status-action" aria-expanded={newTabOpen}
                aria-label={uiText('tabs.new')} title={uiText('tabs.new')} onClick={()=>setNewTabOpen(true)}>
                <span aria-hidden="true" className="text-base leading-none">＋</span>
              </button>
              <button type="button" className="mira-status-action" title={uiText("ui.195d0bf99b4b")}
                aria-label={uiText("ui.195d0bf99b4b")} aria-expanded={splitOpen} aria-controls="mira-split-group"
                onClick={async () => {
                  if (!splitOpen) { setSplitOpen(true); return; }
                  if (await saveSplit()) {
                    ++splitRequest.current;
                    setSplitOpen(false);
                  }
                }}><Columns2 size={15}/></button>
            </div>
        {newTabOpen && <NewTabLauncher key={activeId || 'welcome'} projectId={activeId} refreshKey={refreshKey}
              extensions={installedExtensions.filter(extension=>extension.enabled).map(extension=>({
                id:extension.id,
                label:extension.name,
                run:extensionCommands.find(command=>command.id.startsWith(extension.id + ':'))?.run,
              }))} onOpenFile={openFile} onClose={closeNewTab} />}
        <div className={newTabOpen ? "hidden" : "contents"}>
        <div className="relative flex min-h-0 flex-1">
          {extensionIn('sidebar') && <aside className="mira-extension-sidebar">{renderExtensionTab(extensionIn('sidebar'))}</aside>}
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">

        {gitEditorOpen && <div className="mira-git-editor absolute inset-0 z-30 flex min-h-0 flex-col">
          <GitPanel inEditor onWorktreeOperation={runDiskChange} onOpenFile={file => openFile({ path: file, name: file.split(/[\\/]/).at(-1), type: 'file' })} resolveConflict={async (file, fingerprint, merged) => {
          if (latestDocumentRef.current?.path === file || splitRef.current?.item.path === file) {
            throw Error(uiText("ui.69bd3112d71e"));
          }
          await window.mira.gitResolve(activeId, file, fingerprint, merged);
        }} headerAction={<button type="button" className="mira-status-action" aria-label={uiText("ui.e352476db1d7")}
          title={uiText("ui.e352476db1d7")} onClick={() => window.mira.openPanelWindow('git', activeId).catch(error => setError(error.message))}>
          <ExternalLink size={14} aria-hidden="true" /></button>} key={activeId || 'welcome'} projectId={activeId} settings={miraSettings} onClose={closeGitTab} />
        </div>}
            {currentEditorExtension && <div className="absolute inset-0 z-20 flex min-h-0 flex-col">{renderExtensionTab(currentEditorExtension)}</div>}
            <div className="flex min-h-0 flex-1 flex-col" inert={Boolean(currentEditorExtension || gitEditorOpen)} aria-hidden={currentEditorExtension || gitEditorOpen ? true : undefined}>
            {activeFile ? (
              <div className="flex min-h-0 flex-1 flex-col">
            <div className={`flex min-h-0 flex-1 ${showEditorPreview ? "mira-preview-split" : ""}`}>
<div className="min-h-0 min-w-0 flex-1">
  {preview?.kind === 'extension-package' ? (
    <section aria-label={uiText("ui.8ffdd8a1cdf4")} className="h-full overflow-auto px-4 py-3 text-xs">
      <h2 className="mb-2 font-semibold">manifest.json</h2>
      <pre className="mira-code-editor whitespace-pre-wrap break-all rounded-md border border-neutral-200 p-2">{preview.manifest}</pre>
      {preview.entries.length > 0 && <details className="mt-3">
        <summary>{uiText("ui.6b03e8cc03d8")}{preview.entries.length}{uiText("ui.98b4c196e911")}</summary>
        <ul className="mt-2 space-y-1">{preview.entries.map((entry, index) => <li key={index} className="break-all font-mono">{entry}</li>)}</ul>
      </details>}
      <p className="mt-3 text-neutral-500">{uiText("ui.bba41e8e6129")}</p>
    </section>
  ) : preview ? (
    <div className="flex h-full w-full items-center justify-center overflow-auto bg-white p-5">
      {preview.mime === "application/pdf" ? (
        <iframe title={activeFile.name} src={preview.dataUrl} className="h-full w-full rounded-lg border-0" />
      ) : (
        <img alt={activeFile.name} src={preview.dataUrl} className="max-h-full max-w-full object-contain" />
      )}
    </div>
  ) : showGitComparison ? <section className="flex h-full min-h-0 flex-col" aria-label={t("git.compare")}>
      <header className="flex justify-between px-3 py-2 text-xs">
        <span>{gitComparison.hash ? uiText("ui.bb88d94fdac9", [gitComparison.hash.slice(0, 10)]) : t("git.index")}</span>
        <button type="button" onClick={() => setGitComparison(null)}>{t("git.back")}</button>
      </header>
      <div className="min-h-0 flex-1"><DiffEditor original={gitComparison.original} modified={content}
        theme={miraSettings.theme === 'dark' ? 'vs-dark' : 'light'}
        options={{ readOnly: true, contextmenu: false, renderSideBySide: false, automaticLayout: true, minimap: { enabled: false } }} /></div>
    </section> : <CodeEditor editorLanguages={editorLanguages}
    readOnly={agentWriting}
    value={content}
    onChange={(next) => {
      setContent(next);
      if (latestDocumentRef.current) {
        latestDocumentRef.current = { ...latestDocumentRef.current, content: next };
      }
    }}
    breakpoints={breakpointFiles[JSON.stringify([activeId,activeFile.path])]}
    onToggleBreakpoint={(builtinDebug || debugTargets.some(target => target.debugger.protocol)) ? line => toggleBreakpoint(line, activeFile.path) : undefined}
    decorations={extensionDecorations}
    onCursorLine={line => { cursorLine.current = {project:activeId,file:activeFile.path,line}; }}
    inlineViews={inlineExtensionTabs.map(tab => ({id:tab.id,line:tab.anchorLine,content:renderExtensionTab(tab)}))}
    modelPath={`${activeId}/${activeFile.path}`}
    filename={activeFile?.name}
    onSave={saveFile}
    jumpToLine={jumpToLine}
    editorTheme={miraSettings.theme}
    editorFontSize={miraSettings.editor?.fontSize || 13}
    editorSettings={miraSettings.editor}
    syntaxSettings={miraSettings.syntax}
  />}
</div>
              {showEditorPreview && <DocumentPreviewPanel inEditor
                key={`${editorPreviewExtension.id}:${editorPreviewExtension.version}:${editorPreviewCommand.command}`}
                title={editorPreviewCommand.title} projectId={activeId} path={activeFile.path} content={content}
                renderPreview={renderEditorPreview} onClose={() => setEditorPreview(null)} />}
            </div>
          </div>
        ) : (
          <section className={activeId ? "mira-welcome flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-auto px-6 py-4 text-center" : "mira-welcome mira-startup"} aria-label={uiText("ui.bf4ba582a1ca")}>
            {!activeId && needsSetup ? <section className="mira-startup-setup" aria-label={uiText("ui.9733677e796e")}>
              <h1 className="text-lg font-semibold">{uiText("ui.3b6c5c8a1396")}</h1>
              <label className="flex justify-between gap-2">{uiText("ui.997bdc9ac0e8")}<select value={setupTheme} onChange={event => setSetupTheme(event.target.value)}>
                  <option value="light">{uiText("ui.b1b817447078")}</option><option value="dark">{uiText("ui.33935e9c0d7a")}</option>
                </select>
              </label>
              <div className="flex justify-end gap-2">
                <button disabled={setupBusy} type="button" onClick={() => finishSetup(null)}>{uiText("ui.23f1e8f9d0cd")}</button>
                <button disabled={setupBusy} type="button" className="mira-primary rounded-lg px-3 py-2" onClick={() => finishSetup(setupTheme)}>{uiText("ui.bd0c4f7b17bc")}</button>
              </div>
            </section> : <>
            <div className={!activeId ? "mira-startup-content" : "contents"}>
            <div className={!activeId ? "mira-startup-hero" : undefined}>
              <img src={miraIcon} alt="" className={activeId ? "mx-auto mb-3 h-12 w-12" : "mira-startup-icon"} />
              <h1 className="text-[25px] font-semibold tracking-tight">{t("home.welcome")}</h1>
              <p className={activeId ? "mt-2 text-xs text-neutral-500" : "mira-startup-description"}>
                {activeId ? uiText("ui.de1ea079b708") : uiText("ui.812d93b2332b")}
              </p>
            </div>
            <div className={activeId ? "flex flex-wrap justify-center gap-2 text-xs" : "mira-startup-actions"}>
              {activeId ? <>
                <button type="button" onClick={quickOpen} className="rounded-md border border-neutral-200 px-3 py-2">{uiText("ui.696fde4fb1cd")}</button>
                <button type="button" onClick={() => createItem('file')} className="rounded-md border border-neutral-200 px-3 py-2">{uiText("ui.02bda8d32ed1")}</button>
              </> : <>
                <button type="button" onClick={() => addProject('open')} className="mira-primary">
                  <FolderOpen size={16} aria-hidden="true" />フォルダーを選択
                </button>
                <button type="button" onClick={() => requestWindow('openAppSettings')}>
                  <Settings2 size={16} aria-hidden="true" />{uiText("ui.03cb5a0bd281")}
                </button>
              </>}
            </div>
            {!activeId && projectHistory.length > 0 && <div className="mira-startup-history">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{t("home.recent")}</h2>
                <label className="flex items-center gap-1">{uiText("ui.719f73144ebf")}<select value={restoreMode} onChange={event => {
                    localStorage.setItem('mira.project-restore', event.target.value);
                    setRestoreMode(event.target.value);
                  }}>
                    <option value="recent">{uiText("ui.ef3c66c73949")}</option>
                    <option value="frequent">{uiText("ui.7fa58d3c365e")}</option>
                    <option value="clean">{uiText("ui.1d082d16b2da")}</option>
                  </select>
                </label>
              </div>
              <ul className="mira-project-grid">
                {projectHistory.map(project => <li className="mira-project-card" key={project.root}>
                  <button type="button" title={project.root} onClick={() => addProject('open', project.root)}
                    className="mira-project-open">
                    <Folder size={17} aria-hidden="true" />
                    <strong className="block truncate">{project.name}</strong>
                    <span className="block truncate text-neutral-500">{project.root}</span>
                  </button>
                  <button type="button" className="mira-project-forget" aria-label={uiText("ui.960268f47838", [project.name])} title={uiText("ui.81b75266ba49")} onClick={async () => {
                    try {
                      await window.mira.forgetProject(project.root);
                      setProjectHistory(history => history.filter(item => item.root !== project.root));
                    } catch (error) { setError(error.message); }
                  }}><X size={13} aria-hidden="true" /></button>
                </li>)}
              </ul>
            </div>}
            </div>
            </>}
          </section>
        )}
        </div>
        </div>
          {assistant?.split && assistantPanel && !currentEditorExtension && !gitEditorOpen && <aside className="mira-extension-split mira-agent-split">{assistantPanel}</aside>}
        </div>
        </div>
        </div>
        {(splitOpen || splitTabs.length > 0) && <section id="mira-split-group" onDragOver={allowTabDrop}
          onDrop={event => dropTab(event, 'split')} aria-label={uiText("ui.195d0bf99b4b")}
          className={splitOpen ? "flex min-h-0 min-w-0 flex-1 flex-col border-l border-neutral-200" : "hidden"}>
          <div className="mira-editor-tab-strip px-2">
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {splitTabs.map(tab => <div key={tab.key} draggable
                onDragStart={event => startTabDrag(event, tab, 'split')} onDragEnd={endTabDrag}
                className={`flex shrink-0 rounded-md ${tab.current ? 'bg-neutral-100' : ''}`}>
                <button type="button" className="max-w-40 truncate px-2 py-1" aria-pressed={tab.current}
                  title={tab.tooltip || tab.title} onClick={tab.activate}>{tab.title}</button>
                <button type="button" className="px-1" aria-label={uiText('tabs.closeLauncher') + ' · ' + tab.title}
                  onClick={tab.close}><X size={11}/></button>
              </div>)}
            </div>
            <button type="button" className="mira-status-action" aria-label={uiText('tabs.new')}
              title={uiText('tabs.new')} onClick={() => { ++splitRequest.current; setSplitLauncher(true); }}>
              <span aria-hidden="true" className="text-base leading-none">＋</span>
            </button>
          </div>
          {splitOpen && showSplitLauncher && <NewTabLauncher projectId={activeId} refreshKey={refreshKey}
            extensions={splitLauncherExtensions} onOpenFile={openSplit}
            onClose={manual => {
              if (!manual) return;
              if (split || splitExtensions.length) setSplitLauncher(false);
              else setSplitOpen(false);
            }} />}
          {splitExtensions.map(tab => <div key={tab.id}
            className={!showSplitLauncher && currentSplitExtension?.id === tab.id ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            {renderExtensionTab(tab)}
          </div>)}
          {!showSplitLauncher && !currentSplitExtension && (split?.preview ? <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-3">
              {split.preview.kind === 'extension-package' ? <pre className="h-full w-full whitespace-pre-wrap text-xs">{split.preview.manifest}</pre>
                : split.preview.mime === 'application/pdf' ? <iframe title={split.item.name} src={split.preview.dataUrl} className="h-full w-full border-0" />
                : <img alt={split.item.name} src={split.preview.dataUrl} className="max-h-full max-w-full object-contain" />}
            </div>
            : split && <div className="min-h-0 flex-1"><CodeEditor editorLanguages={editorLanguages}
              decorations={extensionDecorations} modelPath={`split/${activeId}/${split.item.path}`}
              filename={split.item.name} value={split.content} readOnly={agentWriting}
              onChange={next => {
                if (splitRef.current?.item === split.item) changeSplit({ ...splitRef.current, content: next });
              }}
              onSave={saveSplit} editorTheme={miraSettings.theme} editorFontSize={miraSettings.editor?.fontSize || 13}
              editorSettings={miraSettings.editor} syntaxSettings={miraSettings.syntax} /></div>)}
        </section>}
        </div>
        {tabDrag && <div className="mira-tab-drop-targets" aria-label="タブの移動先">
          {tabDrag.from === 'split' && <div onDragOver={allowTabDrop} onDrop={event => dropTab(event, 'editor')}>左のエディター</div>}
          {tabDrag.from === 'editor' && tabDrag.tab.key !== 'git' && !tabDrag.tab.view?.document &&
            <div onDragOver={allowTabDrop} onDrop={event => dropTab(event, 'split')}>右に分割</div>}
          {!tabDrag.tab.view?.document && activeId &&
            <div onDragOver={allowTabDrop} onDrop={event => dropTab(event, 'window')}>新規ウィンドウ</div>}
        </div>}
        <div ref={panelStackRef} className={`mira-panel-stack ${panelHeight ? 'mira-panel-resized' : ''}`} style={panelStyle}>
        {bottomPanel && <div className="mira-panel-edge" role="separator" aria-label={uiText("ui.bd6c985be59b")} aria-orientation="horizontal"
            title={uiText("ui.26c4fd23ccf0")}
            onDoubleClick={() => updateLayout({ height: null })}
            aria-valuemin={155} aria-valuemax={650} aria-valuenow={panelHeight ?? 300} tabIndex={0}
            onPointerDown={event => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              const height = panelStackRef.current.getBoundingClientRect().height;
              resizeRef.current = { startY: event.clientY, startHeight: height, height };
            }}
            onPointerMove={movePanelDivider}
            onLostPointerCapture={() => {
              if (!resizeRef.current) return;
              updateLayout({ height: Math.max(155, Math.min(650, Math.round(resizeRef.current.height))) });
              resizeRef.current = null;
              setDragHeight(null);
            }}
            onKeyDown={event => {
              if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
              event.preventDefault();
              const current = panelStackRef.current.getBoundingClientRect().height;
              updateLayout({ height: Math.max(155, Math.min(650, Math.round(current) + (event.key === 'ArrowUp' ? 24 : -24))) });
            }} />}
        {bottomPanel === 'workspace-tools' && <WorkspaceTools layout={layout} update={updateLayout} tools={pinnableTools}
          projectId={activeId} onRun={runTask} onClose={() => setBottomPanel(null)} />}
        {bottomPanel === 'mira-view' && miraView && <MiraExtensionView settings={miraSettings}
          key={`${miraView.extensionId}:${miraView.viewId}`} {...miraView} projectTree={activeId ? {projectId:activeId,items:tree,refreshKey,openFile} : null} onOpenEditor={() => openEditorExtension(miraView, 'editor')} onClose={() => setBottomPanel(null)} />}
        {bottomPanel === 'declared-panel' && declaration && declaration.slot !== 'sidebar' && <DeclarativePanel
          key={`${selectedDeclaration.id}:${selectedDeclaration.version}:${declaration.id}`}
          panel={declaration} onClose={() => setBottomPanel(null)} />}
        {bottomPanel === 'extension-panel' && panelCommand?.presentation === 'webview' && <IsolatedExtensionView
          key={`${panelExtension.id}:${panelExtension.version}:${panelCommand.command}`} title={panelCommand.title}
          onRun={renderDocumentPreview} onClose={() => setBottomPanel(null)} />}
        {bottomPanel === 'extension-panel' && panelCommand?.presentation === 'preview' && <DocumentPreviewPanel
          key={`${panelExtension.id}:${panelExtension.version}:${panelCommand.command}`}
          title={panelCommand.title} projectId={activeId} path={activeFile?.path} content={content}
          renderPreview={renderDocumentPreview} onOpenEditor={() => openEditorPreview(panelExtension.id, panelCommand.command)} onClose={() => setBottomPanel(null)} />}
        {bottomPanel === 'extension-panel' && panelCommand?.presentation === 'panel' && <ExtensionPanel key={`${panelExtension.id}:${panelExtension.version}:${panelCommand.command}`}
          extension={panelExtension} command={panelCommand} onClose={() => setBottomPanel(null)}
          onRun={input => window.mira.runExtensionCommand(panelExtension.id, panelCommand.command, { input })} />}
        {bottomPanel === 'gui-debug' && guiDebug && <GuiDebuggerPanel key={guiDebug.id} session={guiDebug}
          breakpoints={breakpointFiles[JSON.stringify([guiDebug.project,guiDebug.path])] || []}
          onToggleBreakpoint={toggleBreakpoint} onClose={() => { stopGuiDebug(); setBottomPanel(null); }} />}
        {runningTasks.map(task => {
          const visible = bottomPanel === 'task-run' && task.runId === runningTask?.runId;
          return <div key={task.runId} hidden={!visible}
            className="mira-running-task h-[245px] flex-col border-t border-neutral-200 bg-white text-xs">
            <header className="mira-titlebar flex items-center justify-between gap-2 px-3 py-2">
              <select aria-label="実行タスク" value={task.runId}
                onChange={event => setTaskByProject(previous => ({ ...previous, [activeId]: event.target.value }))}>
                {projectTasks.map(entry => <option key={entry.runId} value={entry.runId}>{entry.name}</option>)}
              </select>
              <button type="button" onClick={() => {
                removeRunningTask(task.runId);
                if (projectTasks.length === 1) setBottomPanel(null);
              }}>タスクを終了</button>
              <button type="button" onClick={() => setBottomPanel(null)}>{uiText("ui.f6c244f98893")}</button>
            </header>
            <ShellView visible={visible} projectId={task.projectId} task={task.command} debugFile={task.debugFile} debugExtensionId={task.debugExtensionId}
              theme={{ background: miraSettings.colors.surface, foreground: miraSettings.colors.text, ...miraSettings.terminal }} />
          </div>;
        })}
        {bottomPanel === 'extensions' && <SettingsPanel headerAction={expandPanel} canEdit={loadedSettings === 'app'} initialTab="extensions" activeId={activeId} settings={miraSettings} updateSettings={updateSettings} installedExtensions={installedExtensions} reloadExtensions={reloadExtensions} extensionError={extensionError} setExtensionError={setExtensionError} onClose={() => setBottomPanel(null)} />}
        {bottomPanel === 'htmlPreview' && hasHtmlPreview && <HtmlLivePreview filename={activeFile?.name} html={content} projectId={activeId} onClose={() => setBottomPanel(null)} />}
        {bottomPanel === 'assistant' && assistantPanel}
        {bottomPanel === 'git-history' && activeId && activeFile && !preview && <GitHistoryPanel
          key={`${activeId}:${activeFile.path}`} projectId={activeId} file={activeFile}
          onCompare={hash => { void compareGit(hash); }} onClose={() => setBottomPanel(null)} />}
        {bottomPanel === 'console' && <ConsolePanel onClose={() => setBottomPanel(null)} />}
        {bottomPanel === 'terminal' && !activeId && <div className="mira-terminal-wrap" style={{display:'contents'}}>
          <TerminalPanel headerAction={expandPanel} settings={miraSettings} onClose={() => setBottomPanel(null)} />
        </div>}
        {mountedTerminalProjects.map(projectId => {
          const visible = visibleTerminalProject === projectId;
          return <div key={projectId} className="mira-terminal-wrap" style={{display: visible ? 'contents' : 'none'}}>
            <TerminalPanel headerAction={visible ? expandPanel : null} settings={miraSettings}
              projectId={projectId} visible={visible} onClose={() => setBottomPanel(null)}
              onStatusChange={status => setTerminalStatuses(previous => ({ ...previous, [projectId]: status }))} />
          </div>;
        })}

        </div>
      <div className="mira-workspace-toolbar" role="toolbar" aria-label={uiText("ui.681465ac248e")}>
            <button type="button" className="mira-glass-button mira-glass-tree" aria-label={uiText("ui.03cb5a0bd281")} title={uiText("ui.03cb5a0bd281")}
              onClick={() => requestWindow('openAppSettings')}>
              <Settings2 size={15} aria-hidden="true" />
            </button>
          <div className="relative" ref={extensionLauncherRef}>
            <button type="button" className="mira-glass-button mira-glass-tree mira-extension-trigger" aria-label={uiText("ui.0f16f3adb50c")} title={uiText("ui.0f16f3adb50c")}
              aria-expanded={ideOverlay === 'extensions'} aria-controls={ideOverlay === 'extensions' ? 'mira-extension-launcher' : undefined}
              onClick={() => ideOverlay === 'extensions' ? setIdeOverlay(null) : showIdeOverlay('extensions')}>
              <Puzzle size={15} aria-hidden="true" />
            </button>
            {ideOverlay === 'extensions' && <section id="mira-extension-launcher" aria-label={uiText("ui.3c4b0d6b3957")}
              className="mira-popover mira-extension-launcher absolute bottom-full right-0 z-[80] mb-2 rounded-xl border border-neutral-200 bg-white text-xs"
              onKeyDown={event => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setIdeOverlay(null);
                  extensionLauncherRef.current?.querySelector('button')?.focus();
                }
              }}>
              <input ref={ideInputRef} type="search" value={ideQuery} onChange={event => setIdeQuery(event.target.value)}
                aria-label={uiText("ui.966f1ef7b4a5")} placeholder={uiText("ui.a8aeaff6e820")}
                className="mira-detail-field w-full border-b px-3 py-2" />
              <div className="max-h-[45vh] overflow-y-auto p-1">
                {filteredExtensionCommands.length ? filteredExtensionCommands.map(command => (
                  <button key={command.id} type="button"
                    className="block w-full rounded-md px-3 py-2 text-left mira-extension-command"
                    onClick={() => {
                      setIdeOverlay(null);
                      extensionLauncherRef.current?.querySelector('button')?.focus();
                      command.run();
                    }}>{command.label}</button>
                )) : <p className="px-3 py-2">{ideQuery.trim() ? uiText("ui.4cd91bb810d2") : uiText("ui.7a99201a6d1c")}</p>}
              </div>
            </section>}
          </div>
          <details ref={toolsRef} className="relative">
            <summary aria-label={uiText("ui.76389aaa7730")} title={uiText("ui.76389aaa7730")} className="mira-glass-button mira-glass-tree cursor-pointer list-none">
              <Ellipsis size={16}/>
            </summary>
            <div className="mira-popover absolute bottom-full right-0 z-[80] mb-2 max-h-[55vh] w-60 overflow-y-auto rounded-xl border border-neutral-200 bg-white p-1 text-xs shadow-lg">
              {[
                { id: 'window', label: uiText("ui.266d7ec81e3c"), run: () => requestWindow('newWindow') },
                { id: 'commands', label: uiText("ui.2bca28dbd539"), run: actionsRef.current.showCommands },
                { id: 'app-settings', label: uiText("ui.03cb5a0bd281"), run: () => requestWindow('openAppSettings') },
                { id: 'workspace-tools', label: uiText("ui.68dfb41d30ab"), run: () => togglePanel('workspace-tools') },
                ...pinnableTools.filter(tool => ['save', 'console', 'terminal', 'git'].includes(tool.id)),
                ...(guiDebug?.project === activeId && guiDebug ? [{ id:'debug-output', label:uiText('debug.gui'), run:() => setBottomPanel('gui-debug') }] : []),
                ...(runningTask?.projectId === activeId && runningTask ? [{ id: 'task-output', label: uiText("ui.05a6f4f5dfa2"), run: () => setBottomPanel('task-run') }] : []),
                ...layout.tasks.map(task => ({ id: task.id, label: uiText("ui.502aefd75662", [task.name]), run: () => runTask(task), disabled: !activeId })),
                { id: 'extensions', label: uiText("ui.7bdf6560e7c1"), run: () => togglePanel('extensions') },
              ].map(tool => (
                <button key={tool.id} type="button" disabled={tool.disabled} onClick={() => { toolsRef.current.open = false; tool.run(); }}
                  className="block w-full rounded-md px-2 py-2 text-left hover:bg-neutral-100 disabled:opacity-40">{tool.label}</button>
              ))}
            </div>
          </details>
      </div>

      </main>

      </div>

      {/* Bottom status bar: project, save state, errors and tools */}
      <footer className="mira-statusbar flex h-9 shrink-0 items-center justify-between gap-2 px-3 text-[10px] text-neutral-500" style={{ WebkitAppRegion: 'no-drag' }}>
        <div className="flex min-w-0 items-center gap-2">
          <FolderGit2 size={12} className="shrink-0" />
          <span className="max-w-[100px] truncate" title={activeProject?.name || ''}>{activeProject?.name || uiText("ui.08aaed68ec0d")}</span>
          <span className="shrink-0 text-neutral-400">{dirty ? uiText("ui.6a1be012c99c") : activeFile ? uiText("ui.62eb40ecbddc") : ''}</span>
        </div>
        <div className="flex min-w-0 items-center gap-1">
          <div className="flex max-w-[45vw] min-w-0 items-center gap-0.5 overflow-x-auto mira-status-scroll">
            {pinnableTools.filter(tool => layout.pins.includes(tool.id)).map(({ id, label, run, icon: Icon, disabled }) =>
              <button key={id} type="button" onClick={run} disabled={disabled}
                aria-label={id === 'console' ? `${label} · ${diagnosticLabel}` : label}
                title={id === 'console' ? `${label} · ${diagnosticLabel}` : label}
                data-severity={id === 'console' ? diagnosticState : undefined}
                aria-pressed={id === 'git' ? gitEditorOpen : ['console', 'terminal'].includes(id) ? bottomPanel === id : undefined}
                className="mira-status-action">
                <Icon size={15} aria-hidden="true" />
              </button>)}
          </div>
          {declaredExtensions.some(extension => extension.contributes.statusItems.length) &&
            <div className="flex max-w-[25vw] min-w-0 gap-1 overflow-x-auto">
              {declaredExtensions.flatMap(extension => extension.contributes.statusItems.map((item, index) =>
                <button key={`${extension.id}:${index}`} title={item.label} type="button"
                  className="mira-status-action"
                  onClick={() => openDeclaredPanel(extension.id, item.panel)}>{item.label}</button>))}
            </div>}
        </div>
      </footer>

      {/* IDE command palette / project search: only appears when requested */}
      {(ideOverlay === 'search' || ideOverlay === 'commands') && (
        <div className="fixed inset-0 z-[90] flex justify-center bg-black/15 pt-[70px]" onMouseDown={event => { if (event.target === event.currentTarget) setIdeOverlay(null); }}>
          <div className="mira-popover h-fit max-h-[65vh] w-[min(470px,calc(100vw-32px))] overflow-hidden rounded-[16px] border border-neutral-200 bg-white/95 shadow-xl backdrop-blur-xl">
            <input ref={ideInputRef} value={ideQuery} onChange={e => setIdeQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') { e.preventDefault(); setIdeOverlay(null); }
                if (ideOverlay === 'commands' && !e.nativeEvent.isComposing && e.key === 'Enter') {
                  e.preventDefault();
                  runPaletteCommand(paletteCommands[0]);
                }
              }}
              aria-label={uiText(ideOverlay === 'commands' ? "ui.2bca28dbd539" : "ui.1b6b1a6f8931")}
              placeholder={uiText(ideOverlay === 'commands' ? "ui.c935b220a2ab" : "ui.c7d2840a50b5")}
              className="w-full border-b border-neutral-100 bg-transparent px-4 py-3 text-[12px] outline-none" />
            <div className="max-h-[52vh] overflow-y-auto p-1">
              {ideOverlay === 'commands' ? (
                paletteCommands.length ? paletteCommands.map(command => <button key={command.id} type="button"
                  className="mira-command-result block w-full rounded-md px-3 py-2 text-left text-[11px]"
                  onClick={() => runPaletteCommand(command)}>{command.label}</button>)
                  : <p className="p-3 text-[11px]">{uiText('commands.empty')}</p>
              ) : (
                searchBusy ? <p className="p-3 text-[11px] text-neutral-400">{uiText("ui.fae1b098d092")}</p> :
                searchResults.length === 0 ? <p className="p-3 text-[11px] text-neutral-400">{ideQuery ? uiText("ui.f03bc04ec1fd") : uiText("ui.1cf9218cc119")}</p> :
                searchResults.map((result, index) => (
                  <button key={`${result.path}:${result.line}:${index}`} type="button" className="block w-full rounded-md px-3 py-2 text-left hover:bg-neutral-100"
                    onClick={async () => {
                      setIdeOverlay(null);
                      await openFile({ name: result.name, path: result.path, type: 'file' });
                      setJumpToLine({ line: result.line || 1, id: Date.now() });
                    }}>
                    <span className="block truncate text-[11px] text-neutral-800">{result.path}{result.line ? `:${result.line}` : ''}</span>
                    <span className="block truncate text-[10px] text-neutral-400">{result.excerpt}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Temporary name/path input: existing app layout is unchanged */}
      {promptState && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/20" onMouseDown={(event) => { if (event.target === event.currentTarget) finishPrompt(null); }}>
          <form onSubmit={(event) => { event.preventDefault(); finishPrompt(promptValue); }} className="w-[min(350px,calc(100vw-40px))] rounded-[18px] border border-white/70 bg-white/95 p-4 shadow-xl backdrop-blur-xl">
            <p className="mb-3 break-words text-[12px] text-neutral-700">{promptState.title}</p>
            <input ref={promptInputRef} value={promptValue} onChange={(event) => setPromptValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); finishPrompt(null); } }} className="w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-[12px] outline-none focus:border-neutral-400" />
            <div className="mt-3 flex justify-end gap-2 text-[12px]">
              <button type="button" onClick={() => finishPrompt(null)} className="rounded-lg px-3 py-2 text-neutral-500">{uiText("ui.bca84ea5c65f")}</button>
              <button type="submit" className="rounded-lg bg-neutral-900 px-3 py-2 text-white">OK</button>
            </div>
          </form>
        </div>
      )}

      {/* Error */}
      </>}

      {error && (
        <div
          role="alert"
          className="
            fixed bottom-12 left-4 right-4
            z-50 rounded-xl
            border border-neutral-200
            bg-white/90 p-3
            text-[12px] text-red-600
            shadow-lg backdrop-blur-xl
          "
        >
          {error}

          <button
            type="button"
            onClick={() => setError("")}
            className="ml-3 text-neutral-400"
          >{uiText("ui.f6c244f98893")}</button>
        </div>
      )}
    </div>
  );
}
