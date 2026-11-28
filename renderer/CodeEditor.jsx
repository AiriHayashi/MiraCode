import { createPortal } from "react-dom";
import { useLocale } from "./i18n";

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import Editor from "@monaco-editor/react";
import { contributedLanguage, registerEditorLanguages } from "./editorLanguages";

const noEditorLanguages = [];
import { isMarkdownPath } from "./markdownPreview";
import { formatCode, canFormat } from "./formatCode";

// ----------------------------------
// Language Detection
// ----------------------------------

function getLanguage(filename = "") {
  const ext = filename.split(".").pop()?.toLowerCase();

  const languages = {
    js: "javascript",
    jsx: "javascript",
    mjs: "javascript",
    cjs: "javascript",

    ts: "typescript",
    tsx: "typescript",
    mts: "typescript",
    cts: "typescript",

    json: "json",
    jsonc: "json",
    mira: "mirascript",
    

    html: "html",
    htm: "html",
    css: "css",
    scss: "scss",
    less: "less",

    md: "markdown",
    markdown: "markdown",
    yaml: "yaml",
    yml: "yaml",

    py: "python",
    java: "java",
    c: "c",
    cpp: "cpp",
    h: "cpp",
    rs: "rust",
    go: "go",
    sql: "sql",
    xml: "xml",
    sh: "shell",
    swift: "swift",
  };

  return languages[ext] || "plaintext";
}

// ----------------------------------
// Mira Light Theme
// ----------------------------------

function setupTheme(monaco) {
  if (!monaco.languages.getLanguages().some(language => language.id === "mirascript")) {
    monaco.languages.register({ id: "mirascript", extensions: [".mira"], aliases: ["MiraScript"] });
    monaco.languages.setMonarchTokensProvider("mirascript", {
      tokenizer: {
        root: [
          [/\/\/.*$/, "comment"],
          [/#(?:[a-fA-F0-9]{6})\b/, "number"],
          [/#.*$/, "comment"],
          [/"(?:\\.|[^"\\])*"/, "string"],
          [/\b(?:true|false)\b/, "keyword"],
          [/\b\d+(?:\.\d+)?\b/, "number"],
          [/[A-Za-z_][\w-]*(?=\s*\{)/, "keyword"],
          [/[A-Za-z_][\w-]*(?=\s*:)/, "property"],
          [/[{}\[\]:;,]/, "delimiter"],
        ],
      },
    });
  }
  monaco.editor.defineTheme("mira-light", {
    base: "vs",
    inherit: true,

    rules: [
      {
        token: "comment",
        foreground: "789078",
        fontStyle: "italic",
      },

      {
        token: "keyword",
        foreground: "9A4D91",
      },

      {
        token: "keyword.control",
        foreground: "9A4D91",
      },

      {
        token: "storage",
        foreground: "9A4D91",
      },

      {
        token: "string",
        foreground: "B34A43",
      },

      {
        token: "string.escape",
        foreground: "B34A43",
      },

      {
        token: "number",
        foreground: "6454A4",
      },

      {
        token: "constant",
        foreground: "6454A4",
      },

      {
        token: "type",
        foreground: "3C777B",
      },

      {
        token: "type.identifier",
        foreground: "3C777B",
      },

      {
        token: "function",
        foreground: "366D9A",
      },

      {
        token: "identifier",
        foreground: "252525",
      },

      {
        token: "tag",
        foreground: "9A4D91",
      },

      {
        token: "attribute.name",
        foreground: "366D9A",
      },

      {
        token: "delimiter",
        foreground: "626262",
      },
    ],

    colors: {
      "editor.background": "#FFFFFF",
      "editor.foreground": "#252525",

      "editorGutter.background": "#FFFFFF",

      "editorLineNumber.foreground": "#B8B8B8",
      "editorLineNumber.activeForeground": "#666666",

      "editor.lineHighlightBackground": "#F7F8FA",
      "editor.lineHighlightBorder": "#00000000",

      "editor.selectionBackground": "#DCEBFA",
      "editor.inactiveSelectionBackground": "#EDF3FA",

      "editorCursor.foreground": "#007AFF",

      "editorIndentGuide.background1": "#ECECEC",
      "editorIndentGuide.activeBackground1": "#D0D0D0",

      "editorBracketMatch.background": "#EAF2FB",
      "editorBracketMatch.border": "#B5CDE8",

      "editorWhitespace.foreground": "#DDDDDD",

      "editorWidget.background": "#FFFFFF",
      "editorWidget.border": "#E8E8E8",

      "editorSuggestWidget.background": "#FFFFFF",
      "editorSuggestWidget.selectedBackground": "#EEF4FC",

      "editorHoverWidget.background": "#FFFFFF",
      "editorHoverWidget.border": "#E8E8E8",

      "scrollbarSlider.background": "#99999922",
      "scrollbarSlider.hoverBackground": "#99999944",
      "scrollbarSlider.activeBackground": "#99999966",
    },
  });
}

// ----------------------------------
// Code Editor
// ----------------------------------

export default function CodeEditor({
  value = "",
  readOnly = false,
  onChange,
  filename = "",
  modelPath,
  editorLanguages = noEditorLanguages,
  decorations = [],
  breakpoints,
  onToggleBreakpoint,
  inlineViews = [],
  onCursorLine,
  onSave,
  jumpToLine,
  editorTheme = "light",
  editorFontSize = 13,
  editorSettings = {},
  syntaxSettings = {},
}) {
  const { t: uiText } = useLocale();
  const monacoRef = useRef(null);
  const [monacoReady, setMonacoReady] = useState(0);
  const syntaxThemeName = "mira-custom-syntax";
  // Re-register on each settings change; Monaco updates mounted editors immediately.
  useEffect(() => {
    const monaco = monacoRef.current;
    if (!monaco) return;
    const defaults = editorTheme === 'dark' ? {
      comment:'#718A78',keyword:'#C792EA',string:'#ECC48D',number:'#F78C6C',type:'#82AAFF',function:'#82AAFF',variable:'#D6DEEB',operator:'#89DDFF',tag:'#F07178',attribute:'#C792EA',delimiter:'#89DDFF',regexp:'#ECC48D',class:'#FFCB6B',constant:'#F78C6C',parameter:'#D6DEEB',property:'#D6DEEB',cursor:'#FFE16B',lineNumber:'#6B7C93',activeLineNumber:'#B5C7E3',lineHighlight:'#172135',selection:'#284F75',gutter:'#0B1220',bracket:'#46627F'
    } : {
      comment:'#789078',keyword:'#9A4D91',string:'#B34A43',number:'#6454A4',type:'#3C777B',function:'#366D9A',variable:'#252525',operator:'#626262',tag:'#9A4D91',attribute:'#366D9A',delimiter:'#626262',regexp:'#B34A43',class:'#3C777B',constant:'#6454A4',parameter:'#252525',property:'#252525',cursor:'#007AFF',lineNumber:'#B8B8B8',activeLineNumber:'#666666',lineHighlight:'#F7F8FA',selection:'#DCEBFA',gutter:'#FFFFFF',bracket:'#B5CDE8'
    };
    const c = { ...defaults, ...syntaxSettings };
    const valid = color => typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color);
    const hex = key => (valid(c[key]) ? c[key] : defaults[key]).slice(1);
    const tokenMap = {
      comment:'comment',keyword:'keyword',string:'string',number:'number',type:'type',function:'function',variable:'identifier',operator:'operator',tag:'tag',attribute:'attribute.name',delimiter:'delimiter',regexp:'regexp',class:'class',constant:'constant',parameter:'parameter',property:'property'
    };
    const rules = Object.entries(tokenMap).map(([key,token])=>({token,foreground:hex(key)}));
    rules.push({token:'comment',foreground:hex('comment'),fontStyle:'italic'});
    monaco.editor.defineTheme(syntaxThemeName, {
      base: editorTheme === 'dark' ? 'vs-dark' : 'vs', inherit:true, rules,
      colors: {
        'editor.background': editorSettings.background || (editorTheme === 'dark' ? '#181818' : '#FFFFFF'),
        'editor.foreground': editorSettings.foreground || (editorTheme === 'dark' ? '#e5e5e5' : '#171717'),
        'editorCursor.foreground': `#${hex('cursor')}`,
        'editorLineNumber.foreground': `#${hex('lineNumber')}`,
        'editorLineNumber.activeForeground': `#${hex('activeLineNumber')}`,
        'editor.lineHighlightBackground': `#${hex('lineHighlight')}`,
        'editor.selectionBackground': `#${hex('selection')}`,
        'editorGutter.background': `#${hex('gutter')}`,
        'editorBracketMatch.border': `#${hex('bracket')}`,
      }
    });
    monaco.editor.setTheme(syntaxThemeName);
  }, [editorTheme, editorSettings.background, editorSettings.foreground, syntaxSettings, monacoReady]);
  const editorRef = useRef(null);
  const language = contributedLanguage(filename, editorLanguages) || getLanguage(filename);
  useEffect(() => {
    const monaco = monacoRef.current;
    const model = editorRef.current?.getModel();
    if (!monaco || !model) return;
    registerEditorLanguages(monaco, editorLanguages);
    if (model.getLanguageId() !== language) monaco.editor.setModelLanguage(model, language);
  }, [editorLanguages, language, modelPath, monacoReady]);
  const [inlineContainers, setInlineContainers] = useState(new Map());
  const inlineSpec = JSON.stringify(inlineViews.map(({id,line}) => [id,line]));
  useEffect(() => {
    const editor = editorRef.current;
    const views = JSON.parse(inlineSpec);
    if (!editor || !views.length) return;
    const zones = [];
    const containers = new Map();
    editor.changeViewZones(access => {
      for (const [id, line] of views) {
        const container = document.createElement('div');
        container.className = 'mira-inline-extension';
        zones.push(access.addZone({
          afterLineNumber: Math.min(editor.getModel()?.getLineCount() || 1, Math.max(1, Number(line) || 1)),
          heightInPx:205,
          domNode:container,
        }));
        containers.set(id, container);
      }
    });
    setInlineContainers(containers);
    return () => {
      if (editorRef.current === editor) editor.changeViewZones(access => zones.forEach(zone => access.removeZone(zone)));
      setInlineContainers(new Map());
    };
  }, [inlineSpec, modelPath, monacoReady]);
  const cursorRef = useRef(onCursorLine);
  cursorRef.current = onCursorLine;
  const toggleBreakpointRef = useRef(onToggleBreakpoint);
  toggleBreakpointRef.current = onToggleBreakpoint;
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !breakpoints?.length) return;
    const marks = editor.createDecorationsCollection(breakpoints.map(line => ({
      range: new monacoRef.current.Range(line, 1, line, 1),
      options: {glyphMarginClassName:'mira-breakpoint-glyph', isWholeLine:true},
    })));
    return () => marks.clear();
  }, [breakpoints, modelPath, monacoReady]);
  const diagnosticsRef = useRef([]);
  const markerListenerRef = useRef(null);

  const filenameRef = useRef(filename);
  const saveRef = useRef(onSave);

  const formattedFileRef = useRef(null);
  const formatRequestRef = useRef(0);

  filenameRef.current = filename;
  saveRef.current = onSave;

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;
    const model = editor.getModel();
    if (!model) return;
    const collection = editor.createDecorationsCollection(decorations
      .filter(item => filename.toLowerCase().endsWith(item.suffix) && item.line <= model.getLineCount())
      .map(item => ({
        range: new monaco.Range(item.line, 1, item.line, 1),
        options: {
          isWholeLine: true,
          className: item.style === 'warning' ? 'mira-extension-warning' : 'mira-extension-note',
          hoverMessage: { value: item.label.replace(/[\\`*_{}\[\]()#+.!<>|-]/g, '\\$&'), isTrusted: false, supportHtml: false },
        },
      })));
    return () => collection.clear();
  }, [decorations, filename, monacoReady, value]);

  useEffect(() => {
    if (!jumpToLine?.line || !editorRef.current) return;
    const editor = editorRef.current;
    const line = Math.min(Math.max(1, jumpToLine.line), editor.getModel()?.getLineCount() || 1);
    editor.revealLineInCenter(line);
    editor.setPosition({ lineNumber: line, column: 1 });
    editor.focus();
  }, [jumpToLine]);

  // ----------------------------------
  // Format Current Document
  // ----------------------------------

  const formatCurrentDocument = useCallback(
    async () => {
      const editor = editorRef.current;

      if (!editor) return;

      const model = editor.getModel();
      const currentFilename = filenameRef.current;

      if (!model || !canFormat(currentFilename)) {
        return;
      }

      const original = model.getValue();
      const version = model.getVersionId();
      const requestId = ++formatRequestRef.current;

      try {
        const formatted = await formatCode(
          original,
          currentFilename
        );

        if (requestId !== formatRequestRef.current) {
          return;
        }

        if (editor.getModel() !== model) return;
        if (model.isDisposed()) return;

        if (model.getVersionId() !== version) {
          return;
        }

        if (filenameRef.current !== currentFilename) {
          return;
        }

        if (formatted === original) return;

        editor.pushUndoStop();

        editor.executeEdits("mira-format", [
          {
            range: model.getFullModelRange(),
            text: formatted,
            forceMoveMarkers: true,
          },
        ]);

        editor.pushUndoStop();
      } catch (error) {
        console.error("Format error:", error);
      }
    },
    []
  );

  // ----------------------------------
  // Format When File Opens
  // ----------------------------------

  useEffect(() => {
    if (!filename || /\.(?:md|markdown|mdown|mkd)$/i.test(filename)) return;

    // 同じファイルを何度も整形しない
    if (formattedFileRef.current === filename) {
      return;
    }

    formattedFileRef.current = filename;

    const timer = setTimeout(() => {
      formatCurrentDocument();
    }, 150);

    return () => {
      clearTimeout(timer);
      formatRequestRef.current++;
    };
  }, [filename, formatCurrentDocument]);

  // ----------------------------------
  // Monaco Mount
  // ----------------------------------

  function handleMount(editor, monaco) {
    editorRef.current = editor;
    monacoRef.current = monaco;
    setMonacoReady(v => v + 1);
    monaco.editor.defineTheme(syntaxThemeName, { base: editorTheme === "dark" ? "vs-dark" : "vs", inherit: true, rules: [], colors: {} });
    // Monaco syntax diagnostics: mark the entire error line and underline the precise range.
    // Only Monaco-reported diagnostics are highlighted; terminal logs are not guessed.
    const updateDiagnostics = () => {
      const model = editor.getModel();
      if (!model) return;
      const markers = monaco.editor.getModelMarkers({ resource: model.uri });
      const next = markers.filter(m => m.severity === monaco.MarkerSeverity.Error).flatMap(m => [
        { range: new monaco.Range(m.startLineNumber, 1, m.startLineNumber, 1),
          options: { isWholeLine: true, className: "mira-error-line", linesDecorationsClassName: "mira-error-gutter" } },
        { range: new monaco.Range(m.startLineNumber, m.startColumn, m.endLineNumber, m.endColumn),
          options: { inlineClassName: "mira-error-inline", hoverMessage: { value: m.message } } },
      ]);
      diagnosticsRef.current = editor.deltaDecorations(diagnosticsRef.current, next);
    };
    markerListenerRef.current?.dispose();
    markerListenerRef.current = monaco.editor.onDidChangeMarkers(() => updateDiagnostics());
    editor.onDidChangeModel(() => updateDiagnostics());
    updateDiagnostics();

    editor.onDidChangeCursorSelection(event => cursorRef.current?.(event.selection.endLineNumber));
    editor.onMouseDown(event => {
      if (event.event.leftButton && event.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN && event.target.position) {
        toggleBreakpointRef.current?.(event.target.position.lineNumber);
      }
    });

    // Save
    editor.addCommand(
      monaco.KeyMod.CtrlCmd |
        monaco.KeyCode.KeyS,
      () => saveRef.current?.()
    );

    // Manual Format
    editor.addAction({
      id: "mira-format-document",
      label: uiText("ui.c263fd898e4e"),
      keybindings: [
        monaco.KeyMod.Shift |
          monaco.KeyMod.Alt |
          monaco.KeyCode.KeyF,
      ],
      run: () => formatCurrentDocument(),
    });

    editor.onDidDispose(() => {
      formatRequestRef.current++;
      markerListenerRef.current?.dispose();
      markerListenerRef.current = null;
      diagnosticsRef.current = [];
      editorRef.current = null;
    });
  }

  // ----------------------------------
  // Render
  // ----------------------------------

  return (
    <div className="mira-code-editor h-full w-full overflow-hidden" style={{ backgroundColor: editorSettings.background || "#ffffff" }}>
      <style>{`
        .monaco-editor, .monaco-editor .margin, .monaco-editor-background { background-color: ${editorSettings.background || "#ffffff"} !important; }
        .mira-error-line { background: rgba(220, 38, 38, 0.095); }
        .mira-error-inline { background: rgba(220, 38, 38, 0.20); border-bottom: 2px solid #c62828; border-radius: 2px; }
        .mira-error-gutter { border-left: 3px solid #c62828; margin-left: 1px; }
      `}</style>
      {inlineViews.map(view => {
        const container = inlineContainers.get(view.id);
        return container && createPortal(view.content, container, view.id);
      })}
      <Editor
        loading={isMarkdownPath(filename) ? <textarea aria-label={uiText('markdown.source')}
          className="h-full w-full resize-none bg-transparent p-3 font-mono"
          readOnly={readOnly} value={value} spellCheck={false}
          onChange={event => onChange?.(event.target.value)} /> : undefined}
        height="100%"
        width="100%"
        path={modelPath || filename || undefined}
        language={language}
        value={value}
        onChange={(next) => {
          onChange?.(next ?? "");
        }}
        beforeMount={monaco => {
          setupTheme(monaco);
          registerEditorLanguages(monaco, editorLanguages);
        }}
        onMount={handleMount}
        theme={syntaxThemeName}
        options={{
          readOnly,
          contextmenu: false,
          glyphMargin: Boolean(onToggleBreakpoint),
          // Typography
          fontFamily:
            editorSettings.fontFamily || "SFMono-Regular, SF Mono, Menlo, Monaco, monospace",
          fontSize: editorFontSize,
          lineHeight: editorSettings.lineHeight || 24,
          letterSpacing: 0,
          fontLigatures: false,

          // Word Wrap
          wordWrap: editorSettings.wordWrap === false ? "off" : "on",
          wrappingIndent: "indent",
          wrappingStrategy: "advanced",

          // Minimap
          minimap: {
            enabled: editorSettings.minimap !== false,
            side: "right",
            size: "fit",
            showSlider: "always",
            renderCharacters: false,
            maxColumn: 80,
            scale: 1,
          },

          // Line Numbers
          lineNumbers: "on",
          lineNumbersMinChars: 2,
          lineDecorationsWidth: 6,

          // Cursor
          cursorBlinking: "smooth",
          cursorSmoothCaretAnimation: "on",
          cursorWidth: 2,

          // Current Line
          renderLineHighlight: "line",
          renderLineHighlightOnlyWhenFocus: false,

          // Indentation
          tabSize: 2,
          insertSpaces: true,
          detectIndentation: true,
          autoIndent: "full",

          // Code Structure
          folding: true,
          showFoldingControls: "mouseover",

          guides: {
            indentation: true,
            highlightActiveIndentation: true,
            bracketPairs: true,
          },

          bracketPairColorization: {
            enabled: editorSettings.minimap !== false,
          },

          // Completion
          quickSuggestions: true,
          suggestOnTriggerCharacters: true,
          autoClosingBrackets: "always",
          autoClosingQuotes: "always",

          // Scrolling
          automaticLayout: true,
          smoothScrolling: true,
          scrollBeyondLastLine: false,

          scrollbar: {
            verticalScrollbarSize: 5,
            horizontalScrollbarSize: 5,
          },

          // Spacing
          padding: {
            top: 18,
            bottom: 18,
          },

          // Minimal Appearance
          glyphMargin: false,
          overviewRulerBorder: false,
          renderWhitespace: "none",

          stickyScroll: {
            enabled: false,
          },

          // Reduce visual noise
          occurrencesHighlight: "off",
          selectionHighlight: false,
          renderControlCharacters: false,
        }}
      />
    </div>
  );
}
