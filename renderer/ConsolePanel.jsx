import { useLocale } from "./i18n";
import React, { useEffect, useRef, useState } from "react";
import { X, Trash2, OctagonX, TriangleAlert, Info } from "lucide-react";

// Capture renderer logs and runtime errors, including when the panel is closed.
const subscribers = new Set();
const history = [];
const MAX_LOGS = 300;
let installed = false;

function stringify(value) {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.stack || value.message;
  try { return JSON.stringify(value, null, 2) ?? String(value); }
  catch { return String(value); }
}
function push(level, args) {
  const item = { id: ++push.nextId, level, text: args.map(stringify).join(" "), time: new Date().toLocaleTimeString() };
  history.push(item);
  if (history.length > MAX_LOGS) history.shift();
  for (const notify of subscribers) notify();
}
push.nextId = 0;

export function subscribeConsoleStatus(callback) {
  const notify = () => callback({
    errors: history.filter(entry => entry.level === 'error').length,
    warnings: history.filter(entry => entry.level === 'warn').length,
  });
  subscribers.add(notify);
  notify();
  return () => subscribers.delete(notify);
}

export function installConsoleCapture() {
  if (installed) return;
  installed = true;
  for (const level of ["log", "info", "warn", "error", "debug"]) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      original(...args);
      push(level, args);
    };
  }
  window.addEventListener("error", (event) => {
    push("error", [event.error || event.message]);
  });
  window.addEventListener("unhandledrejection", (event) => {
    push("error", ["Unhandled promise rejection:", event.reason]);
  });
}

// This is a renderer log console, not a shell or a JavaScript eval prompt.
export default function ConsolePanel({ onClose, embedded = false, appearance }) {
  const { t: uiText } = useLocale();
  const [logs, setLogs] = useState(() => [...history]);
  const [filter, setFilter] = useState("all");
  const bottomRef = useRef(null);
  useEffect(() => {
    installConsoleCapture();
    const update = () => setLogs([...history]);
    subscribers.add(update);
    update();
    return () => subscribers.delete(update);
  }, []);
  useEffect(() => { bottomRef.current?.scrollIntoView?.({ block: "end" }); }, [logs, filter]);
  const visible = filter === "all" ? logs : logs.filter((entry) => entry.level === filter);
  return (
    <section className="flex h-[220px] min-h-[120px] shrink-0 flex-col border-t border-neutral-200 bg-white text-[11px]" aria-label={uiText("ui.29a40861bafe")}>
      {!appearance?.hideHeader && <div className="flex h-9 shrink-0 items-center justify-between px-4">
        <span className="font-medium text-neutral-700">{uiText("ui.29a40861bafe")}</span>
        <div className="flex items-center gap-2">
          {!appearance?.hideFilters && <select aria-label={uiText("ui.a49457142ab2")} value={filter} onChange={(e) => setFilter(e.target.value)} className="bg-transparent text-neutral-500 outline-none">
            <option value="all">{uiText("ui.a52ace420f21")}</option><option value="log">{uiText("ui.21e49eb2b299")}</option><option value="info">{uiText("ui.170322a32f3c")}</option><option value="warn">{uiText("ui.e981ddae45d8")}</option><option value="error">{uiText("ui.54a0e8c17ebb")}</option><option value="debug">{uiText("ui.1a03bd2fd107")}</option>
          </select>}
          {!embedded && <button type="button" aria-label={uiText("ui.0703edba96fe")} title={uiText("ui.888c33cff71b")} onClick={() => { history.length = 0; for (const notify of subscribers) notify(); }} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100"><Trash2 size={14}/></button>}
          {onClose && <button type="button" aria-label={uiText("ui.80ee929a5ccc")} title={uiText("ui.1a3b6fc418c6")} onClick={onClose} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100"><X size={15}/></button>}
        </div>
      </div>}
      <div style={appearance?.content} className="min-h-0 flex-1 overflow-auto border-t border-neutral-100 px-3 py-2 font-mono leading-5" role="log" aria-live="off">
        {visible.length === 0 && <p className="px-1 text-neutral-400">{uiText("ui.a06faf2668c2")}</p>}
        {visible.map((entry) => <div key={entry.id} className={`flex gap-3 border-b border-neutral-100/60 py-1 ${entry.level === "error" ? "text-red-600" : entry.level === "warn" ? "text-amber-700" : "text-neutral-600"}`}>
          {entry.level === 'error' ? <OctagonX size={13} className="mt-1 shrink-0" role="img" aria-label={uiText("ui.8f2ead9ae16c")} />
            : entry.level === 'warn' ? <TriangleAlert size={13} className="mt-1 shrink-0" role="img" aria-label={uiText("ui.a8b7a4480407")} />
            : <Info size={13} className="mt-1 shrink-0" role="img" aria-label={uiText("ui.3790ac522141")} />}
          <span className="shrink-0 text-neutral-400">{entry.time}</span><pre className="min-w-0 whitespace-pre-wrap break-words font-inherit">{entry.text}</pre>
        </div>)}
        <div ref={bottomRef}/>
      </div>
    </section>
  );
}
