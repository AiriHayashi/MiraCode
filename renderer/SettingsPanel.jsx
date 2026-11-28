import LocalIntegrationSettings from './LocalIntegrationSettings';
import SettingsLayout from './SettingsLayout';
import { useLocale } from "./i18n";
import miraIcon from "./miracode-icon.png";
import React, { useEffect, useState } from 'react';
import GitPanel from './GitPanel';
import CatalogPanel from './CatalogPanel';

const COLOR_FIELDS = ["background", "surface", "text", "muted", "border", "accent", "button", "selection", "error"];
const SYNTAX_FIELDS = ["comment", "keyword", "string", "number", "type", "function", "variable", "operator", "tag", "attribute", "delimiter", "regexp", "class", "constant", "parameter", "property", "cursor", "lineNumber", "activeLineNumber", "lineHighlight", "selection", "gutter", "bracket"];
const LIGHT_SYNTAX = {comment:'#789078',keyword:'#9A4D91',string:'#B34A43',number:'#6454A4',type:'#3C777B',function:'#366D9A',variable:'#252525',operator:'#626262',tag:'#9A4D91',attribute:'#366D9A',delimiter:'#626262',regexp:'#B34A43',class:'#3C777B',constant:'#6454A4',parameter:'#252525',property:'#252525',cursor:'#007AFF',lineNumber:'#B8B8B8',activeLineNumber:'#666666',lineHighlight:'#F7F8FA',selection:'#DCEBFA',gutter:'#FFFFFF',bracket:'#B5CDE8'};
const DARK_SYNTAX = {comment:'#718A78',keyword:'#C792EA',string:'#ECC48D',number:'#F78C6C',type:'#82AAFF',function:'#82AAFF',variable:'#D6DEEB',operator:'#89DDFF',tag:'#F07178',attribute:'#C792EA',delimiter:'#89DDFF',regexp:'#ECC48D',class:'#FFCB6B',constant:'#F78C6C',parameter:'#D6DEEB',property:'#D6DEEB',cursor:'#FFE16B',lineNumber:'#6B7C93',activeLineNumber:'#B5C7E3',lineHighlight:'#172135',selection:'#284F75',gutter:'#0B1220',bracket:'#46627F'};
const tabs = ['appearance', 'language', 'themes', 'extensions', 'catalog'];

export default function SettingsPanel({ languagePacks = [], localeId = '', chooseLocale, headerAction, initialTab = 'appearance', appWide = false, fullHeight = false, canEdit = true, settings, updateSettings,
  installedExtensions = [], reloadExtensions, extensionError, setExtensionError, onClose }) {
  const { t: uiText } = useLocale();
  const editable = canEdit && appWide;
  const [tab, setTab] = useState(initialTab);
  const [themes, setThemes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const reloadThemes = async () => setThemes(await window.mira.listThemes());
  useEffect(() => {
    const refresh = () => reloadThemes().catch(err => setMessage(err.message));
    refresh();
    return window.mira.onCatalogChanged?.(refresh);
  }, []);
  async function run(fn) {
    setBusy(true); setMessage('');
    try { await fn(); } catch (err) { setMessage(err.message || String(err)); }
    finally { setBusy(false); }
  }
  // Replace the entire theme palette, rather than merging a few keys into the previous theme.
  const builtin = {
    light: {
      theme: 'light', opacity: 1, surfaceOpacity: 1,
      colors: { background:'#ffffff',surface:'#ffffff',text:'#171717',muted:'#737373',border:'#e5e5e5',accent:'#2563eb',button:'#f5f5f5',selection:'#e5e7eb',error:'#dc2626' },
      editor: { fontSize:13,lineHeight:24,fontFamily:'SFMono-Regular, SF Mono, Menlo, Monaco, monospace',minimap:true,wordWrap:true,background:'#ffffff',foreground:'#171717' }, syntax: LIGHT_SYNTAX
    },
    dark: {
      theme: 'dark', opacity: 1, surfaceOpacity: 1,
      colors: { background:'#181818',surface:'#222222',text:'#e5e5e5',muted:'#a3a3a3',border:'#444444',accent:'#60a5fa',button:'#333333',selection:'#374151',error:'#f87171' },
      editor: { fontSize:13,lineHeight:24,fontFamily:'SFMono-Regular, SF Mono, Menlo, Monaco, monospace',minimap:true,wordWrap:true,background:'#181818',foreground:'#e5e5e5' }, syntax: DARK_SYNTAX
    }
  };
  const matchesTheme = (candidate) => candidate &&
    candidate.colors?.background?.toLowerCase() === settings.colors?.background?.toLowerCase() &&
    candidate.colors?.text?.toLowerCase() === settings.colors?.text?.toLowerCase() &&
    candidate.editor?.background?.toLowerCase() === settings.editor?.background?.toLowerCase();
  const selectedTheme = matchesTheme(builtin.light) ? 'light' : matchesTheme(builtin.dark) ? 'dark' :
    themes.find(t => t.colors?.background?.toLowerCase() === settings.colors?.background?.toLowerCase())?.id || 'custom';

  async function chooseTheme(id) {
    if (!editable) return;
    const nextTheme = Object.hasOwn(builtin, id) ? builtin[id] : await window.mira.readTheme(id);
    await updateSettings({
      theme: nextTheme.theme,
      opacity: nextTheme.opacity,
      surfaceOpacity: nextTheme.surfaceOpacity,
      colors: { ...nextTheme.colors },
      editor: { ...nextTheme.editor },
      syntax: { ...nextTheme.syntax },
      terminal: { ...nextTheme.terminal },
    }, { replaceAppearance: true });
    setMessage(uiText("ui.d9d2a7a68455"));
  }
  const field = (label, value, onChange, min, max) => (
    <label className="flex items-center justify-between gap-3 py-1"><span>{label}</span>
      <input className="w-20 rounded-md border border-neutral-200 bg-transparent px-2 py-1" type="number" min={min} max={max} value={value} onChange={e => onChange(Number(e.target.value))}/>
    </label>
  );
  const slots = {
    title: <>{appWide && <img src={miraIcon} alt="" className="h-5 w-5" />}{appWide ? uiText("ui.03cb5a0bd281") : uiText("ui.7bdf6560e7c1")}</>,
    'window-actions': <>{headerAction}<button type="button" onClick={onClose}>{uiText("ui.f6c244f98893")}</button></>,
    status: message,
    language: <label className="mira-language-row flex items-center justify-between gap-2">
      {uiText("settings.language")}
      <select aria-label={uiText("settings.language")} value={languagePacks.some(pack => pack.id === localeId) ? localeId : ''}
        onChange={event => chooseLocale?.(event.target.value)}>
        <option value="">{uiText("ui.77710aedc74e")}</option>
        {languagePacks.map(pack => <option key={pack.id} value={pack.id}>{pack.name}</option>)}
      </select>
    </label>,
    theme: <label className="flex items-center justify-between">{uiText("ui.e94d83648592")}<select className="rounded-md border border-neutral-200 bg-transparent p-1" value={selectedTheme} onChange={e => { if (e.target.value !== "custom") run(()=>chooseTheme(e.target.value)); }}>
          <option value="light">{uiText("ui.dbcd5e7bb7a0")}</option><option value="dark">{uiText("ui.60acc53f13a5")}</option>{themes.map(theme => <option key={theme.id} value={theme.id}>{theme.name}</option>)}{selectedTheme === "custom" && <option value="custom">{uiText("ui.6454e44010fc")}</option>}
        </select>
      </label>,
    opacity: [[uiText("ui.7e910062dfce"),"opacity",30],[uiText("ui.98ed6aa6ba4d"),"surfaceOpacity",10]].map(([label,key,min]) =>
        <label key={key} className="flex items-center justify-between gap-3">{label} {Math.round(settings[key]*100)}%
          <input className="w-1/2" type="range" min={min} max="100" value={Math.round(settings[key]*100)} onChange={e=>updateSettings({[key]:Number(e.target.value)/100})}/>
        </label>),
    colors: COLOR_FIELDS.map(key=><label key={key} className="flex items-center justify-between gap-1">{uiText('settings.color.' + key.toLowerCase())}<input aria-label={uiText('settings.color.' + key.toLowerCase())} type="color" value={settings.colors[key]} onChange={e=>updateSettings({colors:{[key]:e.target.value}})}/></label>),
    'editor-colors-title': uiText("ui.468040906cff"),
    'editor-colors': [['background',uiText("ui.f4b669c55756")],['foreground',uiText("ui.14b69bd6eeb0")]].map(([key,label])=><label key={key} className="flex items-center justify-between">{label}<input type="color" value={settings.editor[key]} onChange={e=>updateSettings({editor:{[key]:e.target.value}})}/></label>),
    'syntax-title': uiText("ui.6c014269a9a7"),
    syntax: SYNTAX_FIELDS.map(key=><label key={key} className="flex items-center justify-between gap-1">{uiText('settings.syntax.' + key.toLowerCase())}<input aria-label={uiText('settings.syntax.' + key.toLowerCase())} type="color" value={settings.syntax?.[key] || (settings.theme === 'dark' ? DARK_SYNTAX : LIGHT_SYNTAX)[key]} onChange={e=>updateSettings({syntax:{[key]:e.target.value}})}/></label>),
    'editor-numbers': <>
      {field(uiText("ui.5b7f26f90dfc"),settings.editor.fontSize,v=>updateSettings({editor:{fontSize:v}}),10,36)}
      {field(uiText("ui.dbd071733967"),settings.editor.lineHeight,v=>updateSettings({editor:{lineHeight:v}}),14,64)}
    </>,
    'editor-font': <label className="flex items-center gap-2">{uiText("ui.b1cf3610bbea")}<input className="min-w-0 flex-1 rounded border border-neutral-200 bg-transparent p-1" value={settings.editor.fontFamily} onChange={e=>updateSettings({editor:{fontFamily:e.target.value}})}/></label>,
    'editor-toggles': [["minimap",uiText("ui.1dbfe39b560c")],["wordWrap",uiText("ui.d3eca11714b3")]].map(([key,label])=><label key={key} className="flex items-center gap-2"><input type="checkbox" checked={settings.editor[key]} onChange={e=>updateSettings({editor:{[key]:e.target.checked}})}/>{label}</label>),
    'appearance-hint': uiText("ui.292d089ec24f"),
    themes: <div className="space-y-2">
      <p className="text-neutral-500">{uiText("ui.35cc9ac3b705")}</p>
      <div className="grid grid-cols-2 gap-2">{[['light','Light','#ffffff','#171717'],['dark','Dark','#181818','#eeeeee']].map(([id,name,bg,fg])=><button key={id} type="button" disabled={busy||!editable} onClick={()=>run(()=>chooseTheme(id))} className="rounded-lg border border-neutral-200 p-2 text-left disabled:opacity-50"><div className="mb-1 h-9 rounded-md border border-neutral-200 p-2" style={{background:bg,color:fg}}>Aa · {name}</div>{name}</button>)}</div>
      <div className="flex items-center justify-between pt-2"><strong>{uiText("ui.17ff9179aba7")}</strong><button type="button" disabled={busy} onClick={()=>run(async()=>{const result=await window.mira.importTheme();if(result){await reloadThemes();setMessage(uiText("ui.23b525d79c57"));}})} className="rounded-md border border-neutral-200 px-2 py-1 disabled:opacity-50">{uiText("ui.4e2f31ee26be")}</button></div>
      {themes.length===0 && <p className="text-neutral-400">{uiText("ui.d20a592073c6")}</p>}
      {themes.map(theme=><div key={theme.id} className="flex items-center gap-2 border-b border-neutral-100 py-2">
        <div className="h-6 w-6 shrink-0 rounded-md border border-neutral-200" style={{background:theme.colors.background}}/>
        <span className="min-w-0 flex-1 truncate" title={theme.id}>{theme.name}</span>
        <button disabled={busy||!editable} onClick={()=>run(()=>chooseTheme(theme.id))} className="rounded-md border border-neutral-200 px-2 py-1 disabled:opacity-50">{uiText("ui.52ac6fb621ac")}</button>
        <button disabled={busy} onClick={()=>run(async()=>{await window.mira.removeTheme(theme.id);await reloadThemes();})} className="px-1 text-neutral-500">{uiText("ui.e9653dc3edcb")}</button>
      </div>)}
      <p className="text-neutral-400">{uiText("ui.b80cc3cc9af3")}</p>
    </div>,
    catalog: <CatalogPanel onInstalled={kind => kind === 'theme' ? reloadThemes() : reloadExtensions()} />,
    integration: <LocalIntegrationSettings />,
    github: <GitPanel accountOnly settings={settings} />,
    extensions: <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{uiText("ui.cad14aa323ed")}</strong>
        <div className="flex gap-1">
          <button type="button" disabled={busy} onClick={() => run(async () => {
            try { await window.mira.openExtensionMarket(); }
            catch { setMessage(uiText("ui.2219907166b2")); }
          })}
            className="mira-primary rounded-md px-2 py-1">{uiText("ui.a5bc8741be36")}</button>
          <button type="button" disabled={busy} onClick={() => run(async () => {
            setExtensionError(''); await window.mira.installExtension(); await reloadExtensions();
          })} className="rounded-md border border-neutral-200 px-2 py-1">{uiText("ui.b7453c7931b0")}</button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} className="rounded-md border border-neutral-200 px-2 py-1"
          onClick={() => run(async () => {
            await window.mira.copyExtensionMarketUrl();
            setMessage(uiText("ui.40064e59d1bc"));
          })}>{uiText("ui.5d23ce8319f2")}</button>
      </div>
      <button type="button" disabled={busy} className="rounded-md border border-neutral-200 px-2 py-1" onClick={() => run(async () => {
        const fingerprint = await window.mira.trustExtensionKey();
        if (fingerprint) setMessage('公開鍵を登録しました: ' + fingerprint);
      })}>{uiText("ui.ed3e7a7e7c63")}</button>
      {installedExtensions.length===0 && <p className="text-neutral-400">{uiText("ui.eedb0fcc4f91")}</p>}
      {installedExtensions.map(ext=><div key={ext.id} className="flex items-center justify-between gap-2 border-b border-neutral-100 py-2"><span className="min-w-0 flex-1 truncate">{ext.name} · {ext.version}{ext.signer ? uiText("ui.b4e35c2adc8f") : ''} · {ext.enabled ? uiText("ui.3ac909bffc99") : uiText("ui.383bbb5e8490")}</span><button disabled={busy} onClick={()=>run(async()=>{await window.mira.setExtensionEnabled(ext.id,!ext.enabled);await reloadExtensions();})} className="rounded-md border border-neutral-200 px-2 py-1">{ext.enabled ? uiText("ui.7c6a6d4cefd2") : uiText("ui.59210026a8b0")}</button><button disabled={busy} onClick={()=>run(async()=>{await window.mira.removeExtension(ext.id);await reloadExtensions();})}>{uiText("ui.e9653dc3edcb")}</button></div>)}
      {extensionError && <p className="text-red-500">{extensionError}</p>}
      <p className="text-neutral-400">{uiText("ui.7d74afea7b86")}</p>
    </div>,
  };
  return <SettingsLayout slots={slots} editable={editable} tab={tab}
    tabs={appWide ? [...tabs, 'github', 'integration'] : ['extensions','catalog']}
    onSelect={key => { setTab(key); setMessage(''); }} translate={uiText} label={uiText("ui.1a78948cedcb")}
    className={`mira-settings ${appWide ? 'mira-app-settings' : ''} overflow-y-auto bg-white p-3 text-[11px] ${appWide || fullHeight ? 'min-h-0 flex-1 text-xs' : 'h-[300px] shrink-0 border-t border-neutral-200'}`} />;
}
