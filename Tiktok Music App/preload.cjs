// === NLE_PRO_DARK_PRELOAD_V59 ===
(() => {
  try {
    const { contextBridge, ipcRenderer } = require('electron');
    const origExpose = contextBridge.exposeInMainWorld.bind(contextBridge);
    contextBridge.exposeInMainWorld = (apiKey, apiObj) => {
      if (apiKey === 'tiktok' && apiObj && typeof apiObj === 'object') {
        apiObj = Object.assign({}, apiObj, {
          nleTelemetry: () => ipcRenderer.invoke('tiktok:nle-telemetry'),
          nleResolveArtworks: items => ipcRenderer.invoke('tiktok:nle-resolve-artworks', items),
          nleReadAudio: src => ipcRenderer.invoke('tiktok:nle-read-audio', src),
          nleSavePrefs: patch => ipcRenderer.invoke('tiktok:nle-save-prefs', patch),
          nlePickDir: () => ipcRenderer.invoke('tiktok:nle-pick-dir'),
          nlePickBg: () => ipcRenderer.invoke('tiktok:nle-pick-bg'),
          nleListExports: () => ipcRenderer.invoke('tiktok:nle-list-exports'),
          nleOpenPath: (p, rev) => ipcRenderer.invoke('tiktok:nle-open-path', p, rev),
        });
      }
      return origExpose(apiKey, apiObj);
    };
  } catch {}
})();
// === END_NLE_PRO_DARK_PRELOAD_V59 ===
// === TREND_PREFETCH_PRELOAD_V40 ===
(() => {
  try {
    const { contextBridge, ipcRenderer } = require('electron');
    const origExpose = contextBridge.exposeInMainWorld.bind(contextBridge);
    contextBridge.exposeInMainWorld = (apiKey, apiObj) => {
      if (apiKey === 'tiktok' && apiObj && typeof apiObj === 'object') {
        apiObj = Object.assign({}, apiObj, {
          prefetchStart: opts => ipcRenderer.invoke('tiktok:prefetch-start', opts),
          prefetchStop: () => ipcRenderer.invoke('tiktok:prefetch-stop'),
          prefetchStatus: () => ipcRenderer.invoke('tiktok:prefetch-status'),
        });
      }
      return origExpose(apiKey, apiObj);
    };
  } catch {}
})();
// === END_TREND_PREFETCH_PRELOAD_V40 ===
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('tiktok', {
  search: (query, id) => ipcRenderer.invoke('search', query, id),
  onSearchProgress: callback => {
    const listen = (_event, data) => callback(data);
    ipcRenderer.on('music-search-progress', listen);
    return () => ipcRenderer.removeListener('music-search-progress', listen);
  },
  suggestMusic: query => ipcRenderer.invoke('suggest-music', query),
  discover: source => ipcRenderer.invoke('discover', source),
  segment: track => ipcRenderer.invoke('segment', track),
  pickAudio: () => ipcRenderer.invoke('pick-audio'),
  openLocalAudio: () => ipcRenderer.invoke('open-local-audio'),
  pickBackground: () => ipcRenderer.invoke('pick-background'),
  posterBackground: (theme, background) => ipcRenderer.invoke('poster-background', theme, background),
  preview: (start, end, playbackSpeed) => ipcRenderer.invoke('preview', start, end, playbackSpeed),
  timeline: () => ipcRenderer.invoke('timeline'),
  streamUrl: () => ipcRenderer.invoke('stream-url'),
  timedLyrics: duration => ipcRenderer.invoke('timed-lyrics', duration),
  pickClipCache: () => ipcRenderer.invoke('pick-clip-cache'),
  translate: (start, end, edits, swapPronouns, lyricOffset, customLines, captions) => ipcRenderer.invoke('translate', start, end, edits, swapPronouns, lyricOffset, customLines, captions),
  captions: (start, end, source) => ipcRenderer.invoke('captions', start, end, source),
  alignCaptions: (start, end, customLines, requestId) => ipcRenderer.invoke('align-captions', start, end, customLines, requestId),
  captionSyncStatus: requestId => ipcRenderer.invoke('caption-sync-status', requestId),
  export: (start, end, edits, lyricOffset, options) => ipcRenderer.invoke('export', start, end, edits, lyricOffset, options),
  onExportProgress: callback => {
    const listen = (_event, data) => callback(data);
    ipcRenderer.on('export-progress', listen);
    return () => ipcRenderer.removeListener('export-progress', listen);
  },
  revealVideo: name => ipcRenderer.invoke('reveal-video', name),
  exportCover: payload => ipcRenderer.invoke('export-cover', payload),
  loadDraft: name => ipcRenderer.invoke('load-draft', name),
  resumeDraft: name => ipcRenderer.invoke('resume-draft', name),
  queueRecording: relink => ipcRenderer.invoke('queue-recording', relink),
  cancelTask: keepCompleted => ipcRenderer.invoke('cancel-task', keepCompleted === true),
  geminiConfigured: () => ipcRenderer.invoke('gemini-configured'),
  saveGeminiKey: key => ipcRenderer.invoke('save-gemini-key', key),
  appendGeminiKey: key => ipcRenderer.invoke('append-gemini-key', key),
  getKeySummary: () => ipcRenderer.invoke('get-key-summary'),
  removeGeminiKey: () => ipcRenderer.invoke('remove-gemini-key'),
  getGeminiModel: () => ipcRenderer.invoke('get-gemini-model'),
  saveGeminiModel: model => ipcRenderer.invoke('save-gemini-model', model),
  testGeminiConnection: () => ipcRenderer.invoke('test-gemini-connection'),
  library: () => ipcRenderer.invoke('library'),
  openVideo: name => ipcRenderer.invoke('open-video', name),
  openOutputFolder: () => ipcRenderer.invoke('open-output-folder'),
  pickOutputFolder: () => ipcRenderer.invoke('pick-output-folder'),
  systemCheck: () => ipcRenderer.invoke('system-check'),
  openHelpLink: url => ipcRenderer.invoke('open-help-link', url),
  getUpdateInfo: () => ipcRenderer.invoke('get-update-info'),
  saveUpdateUrl: url => ipcRenderer.invoke('save-update-url', url),
  checkForUpdates: url => ipcRenderer.invoke('check-for-updates', url),
  applyOnlineUpdate: () => ipcRenderer.invoke('apply-online-update'),
  applyFileUpdate: () => ipcRenderer.invoke('apply-file-update'),
  resetHotpatch: () => ipcRenderer.invoke('reset-hotpatch'),
  openNotes: name => ipcRenderer.invoke('open-notes', name),
  deleteVideo: name => ipcRenderer.invoke('delete-video', name),
  videoUrl: name => ipcRenderer.invoke('video-url', name),
  loadQueue: () => ipcRenderer.invoke('load-queue'),
  saveQueue: items => ipcRenderer.invoke('save-queue', items),
  loadSyncState: () => ipcRenderer.invoke('load-sync-state'),
  setPosted: (name, posted) => ipcRenderer.invoke('set-posted', name, posted)
});
