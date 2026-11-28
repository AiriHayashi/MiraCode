export function isWebsite(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}

const configured = new WeakSet();

export function configureBrowserGuest(contents) {
  contents.on('will-attach-webview', (event, preferences, params) => {
    if (params.partition !== 'mira-browser' || !isWebsite(params.src)) {
      event.preventDefault();
      return;
    }
    delete preferences.preload;
    delete preferences.preloadURL;
    delete preferences.additionalArguments;
    delete preferences.enableBlinkFeatures;
    delete preferences.disableBlinkFeatures;
    Object.assign(preferences, {
      nodeIntegration:false, nodeIntegrationInSubFrames:false, nodeIntegrationInWorker:false,
      contextIsolation:true, sandbox:true, webSecurity:true, allowRunningInsecureContent:false,
      webviewTag:false, plugins:false, navigateOnDragDrop:false,
    });
  });
  contents.on('did-attach-webview', (_event, guest) => {
    guest.setWindowOpenHandler(() => ({action:'deny'}));
    for (const name of ['will-navigate','will-frame-navigate','will-redirect']) {
      guest.on(name, (event, details) => {
        if (!isWebsite(typeof details === 'string' ? details : details?.url ?? event.url)) event.preventDefault();
      });
    }
    const session = guest.session;
    if (configured.has(session)) return;
    configured.add(session);
    session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
    session.setPermissionCheckHandler(()=>false);
    session.on("will-download",event=>event.preventDefault());
  });
}
