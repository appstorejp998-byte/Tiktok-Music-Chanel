import { clipClock, toSongTime, toMediaTime, coversRange } from './lib/playback_clock.mjs';
import './features/nle_studio/nleChromeAndStep1.js';
import './features/nle_studio/nleStep2Editor.js';
import { ExportHub } from './features/nle_studio/ExportHub.jsx';
import { useTourDemoSong } from './features/onboarding/useTourDemoSong.js';
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CLAUSE_HEAD_WORDS, Cover, DANGLING_TAIL_WORDS, DEFAULTS_KEY, INSEPARABLE_VI_PAIRS, SettingTip, StatusLeadIcon, classifyStatusTone, cleanSongTitle, discoveryPreviewCount, discoverySources, exportModes, fallbackTracks, fontFamilies, fontSizes, formatFixedMark, formatMark, formatTime, isLineTooLong, libraryFilters, makeLines, makeTikTokCaption, normalizeKey, platformLabels, readDefaults, readFontFamily, readFontSize, roundMark, speedOptions, splitTextMid, steps, subtitleModes, subtitlePositions, themes, wrapTwoLinesSmart } from './ui/shared.jsx';
import { Settings } from './ui/SettingsDialog.jsx';
import { HeaderUpdateButton, HelpGuide, WelcomeTipBanner } from './ui/HelpGuideDialog.jsx';
import { DiscoveryPanel } from './ui/DiscoveryPanel.jsx';
import { RecordingTimeline } from './ui/RecordingTimeline.jsx';

const _TT_MARKET_NAMES = { VN: 'Việt Nam', US: 'Âu Mỹ', KR: 'Hàn Quốc', JP: 'Nhật Bản', GB: 'Anh Quốc', UK: 'Anh Quốc', CN: 'Trung Quốc', TW: 'Đài Loan', TH: 'Thái Lan', GLOBAL: 'Toàn cầu' };
const api = window.tiktok;

function App() {
  const [step, setStep] = useState(0);
  const [query, setQuery] = useState('');
  const [recentQueries, setRecentQueries] = useState(() => {
    try { return JSON.parse(localStorage.getItem('tiktok_recent_queries') || '[]').filter(Boolean).slice(0, 8); }
    catch { return []; }
  });
  const [searchFocused, setSearchFocused] = useState(false);
  const [composingQuery, setComposingQuery] = useState(false);
  const [suggestions, setSuggestions] = useState(null);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const suggestionTerm = query.trim();
  const canSuggest = suggestionTerm.length >= 2 && suggestionTerm.length <= 160 &&
    !/^(?:[a-z][a-z\d+.-]*:\/\/|\/\/|(?:[\w-]+\.)+(?:com|be|link)\/)/i.test(suggestionTerm);
  const [discoveryBySource, setDiscoveryBySource] = useState({});
  const [searchResults, setSearchResults] = useState(null);
  const [searchNotice, setSearchNotice] = useState('');
  const [chartPlatform, setChartPlatform] = useState('all');
  const [chartMarket, setChartMarket] = useState('VN');
  const searched = searchResults !== null;
  const discoveryPending = discoverySources.some(source => !Object.hasOwn(discoveryBySource, source));
  const visibleSources = chartPlatform === 'all' ? discoverySources : [chartPlatform];
  const chartTracks = discoverySources.flatMap(source => discoveryBySource[source] ?? []);
  const discovery = chartTracks.length ? chartTracks : fallbackTracks;
  const tracks = searchResults ?? [];
  const typedSuggestions = suggestions?.term === suggestionTerm ? suggestions.items : [];

  const [track, setTrack] = useState(null);
  const [spotifyRetry, setSpotifyRetry] = useState(null);
  const [segment, setSegment] = useState(null);
  const reopenedDraftSegment = useRef(null);
  const [captions, setCaptions] = useState(null);
  const [manualRange, setManualRange] = useState(false);
  const [fullDuration, setFullDuration] = useState(0);
  const [fullLyrics, setFullLyrics] = useState(null);
  const [fullPosition, setFullPosition] = useState(null);
  const [posterBackground, setPosterBackground] = useState('');
  const [timelineVersion, setTimelineVersion] = useState(0);
  const [draggingRange, setDraggingRange] = useState(false);
  const [captionTask, setCaptionTask] = useState(false);
  const [captionError, setCaptionError] = useState(false);
  const [rangeTouched, setRangeTouched] = useState(false);
  const [recordingMissing, setRecordingMissing] = useState(false);
  const [customLines, setCustomLines] = useState([]);
  const [lineUndo, setLineUndo] = useState([]);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [lyricOffset, setLyricOffset] = useState(0);
  const [displayTitle, setDisplayTitle] = useState('');
  const [editedTikTokCaption, setEditedTikTokCaption] = useState(null);
  const [showTikTokPreview, setShowTikTokPreview] = useState(false);
  const [displayArtist, setDisplayArtist] = useState('');
  const [initialDefaults] = useState(readDefaults);
  const [showSubtitleProgress, setShowSubtitleProgress] = useState(initialDefaults.showSubtitleProgress !== false);
  const [subtitleMode, setSubtitleMode] = useState(initialDefaults.subtitleMode || 'bilingual');
  const [fontSize, setFontSize] = useState(() => readFontSize(initialDefaults));
  const [fontFamily, setFontFamily] = useState(() => readFontFamily(initialDefaults));
  const [subtitlePosition, setSubtitlePosition] = useState(initialDefaults.subtitlePosition || 'bottom');
  const [fadeAudio, setFadeAudio] = useState(initialDefaults.fadeAudio !== false);
  const [exportMode, setExportMode] = useState(initialDefaults.exportMode || 'both');
  const [playbackSpeed, setPlaybackSpeed] = useState([0.85, 1, 1.15].includes(Number(initialDefaults.playbackSpeed)) ? Number(initialDefaults.playbackSpeed) : 1);
  const [theme, setTheme] = useState(initialDefaults.theme || 'classic');
  const [backgroundImage, setBackgroundImage] = useState('');
  const [backgroundPreviewUrl, setBackgroundPreviewUrl] = useState('');
  const [saveSrt, setSaveSrt] = useState(Boolean(initialDefaults.saveSrt));
  const [pasteText, setPasteText] = useState('');
  const pasteDialog = useRef();
  const [pasteTransText, setPasteTransText] = useState('');
  const pasteTransDialog = useRef();
  const lastUntranslatedSigRef = useRef('');
  const [queue, setQueue] = useState([]);
  const [completedExports, setCompletedExports] = useState([]);
  const [activeExport, setActiveExport] = useState(null);
  const [queuePaused, setQueuePaused] = useState(false);
  const pauseAfterExport = useRef(false);
  const exportJob = useRef(null);

  useEffect(() => api.onExportProgress?.(({ id, stage, percent }) => {
    if (exportJob.current?.requestId !== id || !Number.isFinite(percent)) return;
    setActiveExport(job => job?.requestId === id
      ? { ...job, stage, percent: Math.max(job.percent, Math.min(99, Math.max(0, percent))) } : job);
  }), []);
  const queueLoaded = useRef(false);
  const [postedMap, setPostedMap] = useState({});
  const [doneItems, setDoneItems] = useState([]);
  const [localBases, setLocalBases] = useState([]);
  const [driveSynced, setDriveSynced] = useState(false);
  const [searchSourceFilter, setSearchSourceFilter] = useState('all');
  const [hideLongRemix, setHideLongRemix] = useState(true);
  const [dedupeResults, setDedupeResults] = useState(true);
  const [showDoneSearch, setShowDoneSearch] = useState(true);
  const [hideDoneDiscovery, setHideDoneDiscovery] = useState(false);
  const [loopCut, setLoopCut] = useState(false);
  const [fullPlaying, setFullPlaying] = useState(false);
  const [previewVolume, setPreviewVolume] = useState(0.9);
  const [selectedLineIndex, setSelectedLineIndex] = useState(0);
  const [libQuery, setLibQuery] = useState('');
  const [libFilter, setLibFilter] = useState('all');
  const [recording, setRecording] = useState('');
  const [clip, setClip] = useState(null);
  const [fullRecording, setFullRecording] = useState(null);
  const [cutPlaying, setCutPlaying] = useState(false);
  const [cutError, setCutError] = useState(false);
  const [position, setPosition] = useState(0);
  const [busy, setBusy] = useState(false);
  const showSuggestions = searchFocused && canSuggest && !composingQuery && !busy && typedSuggestions.length > 0;
  const [status, setStatus] = useState('');
  const [captionStatus, setCaptionStatus] = useState('');
  const [library, setLibrary] = useState([]);
  const [libraryView, setLibraryView] = useState(false);
  const [playing, setPlaying] = useState(null);
  const [result, setResult] = useState(null);
  const player = useRef();
  const fullPlayer = useRef();
  const activePlayer = useRef('clip');
  const playPreparation = useRef(null);
  const playWhenLoaded = useRef(null);
  const failedFullPlayback = useRef(null);
  const requestedSongTime = useRef(null);
  const fullCutPlayback = useRef(false);
  const sweepBar = useRef();
  const heading = useRef();
  const pending = useRef(false);
  const captionRequest = useRef(null);
  const searchRevision = useRef(0);
  const automaticRange = useRef(null);
  const rangeRevision = useRef(0);
  const editedRanges = useRef(new Map());
  const translationMemory = useRef(new Map());
  const coveredAudioSpans = useRef([]);
  const lyricsEdited = useRef(false);
  const manualTimePinnedRef = useRef(false);
  const timingEditRevision = useRef(0);
  const gpuSyncInFlightRef = useRef(null);
  const lineSeq = useRef(1);
  const nextLineId = () => 'l' + (lineSeq.current++);
  const captionsMatch = captions?.captionRange?.[0] === Number(start) &&
    captions?.captionRange?.[1] === Number(end);
  const captionsStale = (Boolean(captions) && !captionsMatch) ||
    (manualRange && !captionsMatch);
  const isViTextUi = text => {
    const s = String(text || '').trim();
    if (!s) return false;
    if (/[ăđơưảãạằẳẵắặầẩẫấậẻẽẹềểễếệỉĩịỏõọồổỗốộờởỡớợủũụừửữứựỳỷỹỵ]/i.test(s)) return true;
    return /[àáâêôòóùúìíý]/i.test(s) && /\b(?:anh|em|tình|yêu|không|buông|tìm|đêm|ngày|mùa|đông|xuân|thu|hạ|nắng|mưa|gió|mây|trời|đời|lòng|tim|nhớ|thương|buồn|vui|khóc|cười|mãi|xa|gần|bên|cùng|cho|của|với|những|một|người|ta|mình|nhau)\b/i.test(s);
  };
  const nonEmptyCustomLines = customLines.filter(l => l?.text?.trim());
  const detectedViFromLines = nonEmptyCustomLines.length > 0
    ? (nonEmptyCustomLines.filter(l => isViTextUi(l.text)).length >= Math.max(1, Math.ceil(nonEmptyCustomLines.length / 3)))
    : undefined;
  const originalVietnamese = detectedViFromLines
    ?? (captionsMatch ? captions.originalVietnamese : undefined)
    ?? segment?.originalVietnamese
    ?? isViTextUi(segment?.title);
  const rangeBusy = busy && !captionTask;
  const rangeLength = Math.round((Number(end) - Number(start)) * 1000) / 1000;
  const validRange = Boolean(start.trim() && end.trim() && Number(start) >= 0 && Number(end) <= Math.min(fullDuration || 86400, 86400) &&
    rangeLength >= 1);
  const invalidRange = rangeTouched && !validRange;
  const rangeMessage = 'Chọn đoạn dài ít nhất 1 giây trong bản thu.';

  function refreshSyncState() {
    api.loadSyncState?.().then(data => {
      if (!data) return;
      setPostedMap(data.posted || {});
      setDoneItems(Array.isArray(data.doneItems) ? data.doneItems : []);
      setLocalBases(Array.isArray(data.localBases) ? data.localBases : []);
      setDriveSynced(Boolean(data.driveSynced));
    }).catch(() => {});
  }
  useEffect(() => {
    api.library().then(setLibrary).catch(error => setStatus(error.message));
    refreshSyncState();
    api.loadQueue?.().then(data => {
      if (data?.items?.length) setQueue(data.items);
      if (data?.driveSynced) setDriveSynced(true);
      queueLoaded.current = true;
    }).catch(() => { queueLoaded.current = true; });
  }, []);
  useEffect(() => {
    if (!queueLoaded.current) return;
    api.saveQueue?.(queue).then(res => {
      if (res && typeof res.driveSynced === 'boolean') setDriveSynced(res.driveSynced);
    }).catch(() => {});
  }, [queue]);
  useEffect(() => {
    let current = true;
    for (const source of discoverySources) {
      api.discover(source).catch(() => []).then(results => {
        if (current) setDiscoveryBySource(previous => ({ ...previous, [source]: results }));
      });
    }
    return () => { current = false; };
  }, []);
  useEffect(() => { heading.current?.focus(); }, [step, libraryView]);
  useEffect(() => {
    const report = event => setStatus(String(event.detail || '').replace(/^Error invoking remote method '[^']+': Error: /, ''));
    window.addEventListener('nle-output-error', report);
    return () => window.removeEventListener('nle-output-error', report);
  }, []);
  useEffect(() => {
    if (step !== 1 || !fullDuration || fullDuration < 1 || draggingRange) return;
    const s = Number(start);
    const e = Number(end);
    if (Number.isFinite(e) && e > fullDuration) {
      const clampedEnd = roundMark(fullDuration);
      const clampedStart = Number.isFinite(s) ? roundMark(Math.min(s, Math.max(0, clampedEnd - 1))) : 0;
      setStart(String(clampedStart));
      setEnd(String(clampedEnd));
      setCaptions(prev => prev?.captionRange ? { ...prev, captionRange: [clampedStart, clampedEnd] } : prev);
    }
  }, [step, fullDuration, draggingRange]);
  useEffect(() => {
    if (!searchFocused || !canSuggest || composingQuery || busy) return;
    let current = true;
    const timer = setTimeout(async () => {
      const items = await api.suggestMusic(suggestionTerm).catch(() => []);
      if (current) setSuggestions({ term: suggestionTerm, items });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [searchFocused, canSuggest, composingQuery, busy, suggestionTerm]);

  const actSeq = useRef(0);

  function abortActiveWork(keepCompleted = false) {
    const captionPending = Boolean(captionRequest.current);
    const alignmentPending = Boolean(gpuSyncInFlightRef.current);
    captionRequest.current = null;
    actSeq.current++;
    rangeRevision.current++;
    searchRevision.current++;
    if (keepCompleted || pending.current || busy || captionTask || alignmentPending) {
      api.cancelTask?.(keepCompleted).catch(() => {});
    }
    pending.current = false;
    gpuSyncInFlightRef.current = null;
    if (!keepCompleted || alignmentPending) {
      gpuSyncRef.current = '';
      setGpuSyncState({ key: '', status: 'idle', detail: '' });
    }
    if (keepCompleted && captionPending) automaticRange.current = null;
    setBusy(false);
    setCaptionTask(false);
  }

  async function act(message, action, report = setStatus) {
    if (pending.current) return;
    const mySeq = ++actSeq.current;
    pending.current = true;
    setBusy(true);
    report(message);
    try { await action(); }
    catch (error) {
      if (mySeq === actSeq.current) {
        const msg = (error?.message || '').replace(/^Error invoking remote method '[^']+': Error: /, '');
        report(/đã hủy/i.test(msg) ? '' : msg);
      }
    }
    finally {
      if (mySeq === actSeq.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  useLayoutEffect(() => {
    window.dispatchEvent(new Event('nle-workspace-changed'));
  }, [step, libraryView, searched, searchResults]);

  function navigate(next) {
    setStatus('');
    setCaptionStatus('');
    setLibraryView(false);
    setStep(next);
  }

  function goToWorkspaceStep(next) {
    if (next === step && !libraryView) return;
    if (next === 0) {
      abortActiveWork(true);
      playPreparation.current = null;
      playWhenLoaded.current = null;
      player.current?.pause();
      fullPlayer.current?.pause();
      setCutPlaying(false);
      setFullPlaying(false);
    } else if (captionTask) {
      abortActiveWork();
    }
    navigate(next);
  }

  function rememberQuery(value) {
    const next = [value, ...recentQueries.filter(item => item.toLowerCase() !== value.toLowerCase())].slice(0, 8);
    setRecentQueries(next);
    try { localStorage.setItem('tiktok_recent_queries', JSON.stringify(next)); } catch {}
  }

  function clearRecentQueries() {
    setRecentQueries([]);
    try { localStorage.removeItem('tiktok_recent_queries'); } catch {}
  }

  function changeQuery(event) {
    const value = event.target.value;
    setActiveSuggestion(-1);
    setSuggestions(null);
    setSearchFocused(true);
    setQuery(value);
    searchRevision.current++;
    if (value.trim()) return;
    setSearchResults(null);
    setSearchNotice('');
    if (step === 0 && !libraryView) setStatus('');
  }

  function search(value) {
    const term = value.trim();
    if (!term || pending.current) return;
    setSearchFocused(false);
    setActiveSuggestion(-1);
    const revision = ++searchRevision.current;
    rememberQuery(term);
    setSpotifyRetry(null);
    setSearchNotice('');
    setSearchSourceFilter('all');
    setSearchResults([]);
    navigate(0);
    setStatus('Đang tìm bài hát…');
    let quickResults = [];
    const stopProgress = api.onSearchProgress?.(({ id, results }) => {
      if (id !== revision || revision !== searchRevision.current || !results?.length) return;
      quickResults = [...quickResults, ...results];
      setSearchResults(quickResults);
      setStatus('Đang tìm thêm từ các nguồn khác…');
    });
    api.search(term, revision).then(found => {
      if (revision !== searchRevision.current) return;
      const { results, unavailableSources, spotifyUnconfigured, spotifyUnmatched } = found;
      const merged = new Map();
      for (const song of [...results, ...quickResults]) {
        const key = song.source === 'spotify' ? song.sourceUrl : (song.youtubeId || song.url);
        if (!merged.has(song.source + ':' + key)) merged.set(song.source + ':' + key, song);
      }
      const displayedResults = [...merged.values()];
      setSearchResults(displayedResults);
      setSearchNotice([
        spotifyUnconfigured && 'Spotify chưa được cấu hình. Bạn vẫn có thể tìm trên SoundCloud và YouTube.',
        spotifyUnmatched && 'Chưa tìm thấy bản thu khớp với bài Spotify này.',
        unavailableSources.length > 0 && 'Chưa lấy được kết quả từ ' + unavailableSources.map(source => platformLabels[source]).join(', ') + '.'
      ].filter(Boolean).join(' '));
      setStatus(displayedResults.length ? displayedResults.length + ' kết quả' : 'Chưa tìm thấy bài phù hợp.');
    }).catch(error => {
      if (revision !== searchRevision.current) return;
      setStatus(quickResults.length ? 'Đã có kết quả. Chưa tải xong các nguồn còn lại.' :
        (error?.message || 'Chưa tìm được bài hát.').replace(/^Error invoking remote method '[^']+': Error: /, ''));
    }).finally(() => stopProgress?.());
  }

  function chooseSuggestion(song) {
    const term = song.title + ' - ' + song.artist;
    setQuery(term);
    setSuggestions(null);
    search(term);
  }

  function handleSearchKey(event) {
    if (composingQuery || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' && searchFocused) {
      event.preventDefault();
      setSearchFocused(false);
      setActiveSuggestion(-1);
    } else if (showSuggestions && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const count = typedSuggestions.length;
      setActiveSuggestion(index => event.key === 'ArrowDown' ? (index + 1) % count :
        index <= 0 ? count - 1 : index - 1);
    } else if (event.key === 'Enter' && showSuggestions && typedSuggestions[activeSuggestion]) {
      event.preventDefault();
      chooseSuggestion(typedSuggestions[activeSuggestion]);
    } else if (event.key === 'ArrowDown' && canSuggest && !searchFocused) {
      event.preventDefault();
      setSearchFocused(true);
    }
  }

  function applySavedDefaults() {
    const d = readDefaults();
    setSubtitleMode(d.subtitleMode || 'bilingual');
    setFontSize(readFontSize(d));
    setFontFamily(readFontFamily(d));
    setSubtitlePosition(d.subtitlePosition || 'bottom');
    setTheme(d.theme || 'classic');
    setFadeAudio(d.fadeAudio !== false);
    setExportMode(d.exportMode || 'both');
    setSaveSrt(Boolean(d.saveSrt));
    setPlaybackSpeed([0.85, 1, 1.15].includes(Number(d.playbackSpeed)) ? Number(d.playbackSpeed) : 1);
  }

  function saveChannelDefaults() {
    try {
      localStorage.setItem(DEFAULTS_KEY, JSON.stringify({
        subtitleMode, fontSize, fontFamily, subtitlePosition, theme, fadeAudio, exportMode, saveSrt, playbackSpeed,
        showSubtitleProgress
      }));
      setStatus('Đã lưu cài đặt mặc định của kênh.');
    } catch {
      setStatus('Không lưu được cài đặt mặc định.');
    }
  }

  function changeSubtitleProgress(event) {
    const enabled = event.target.checked;
    setShowSubtitleProgress(enabled);
    try {
      localStorage.setItem(DEFAULTS_KEY, JSON.stringify({ ...readDefaults(), showSubtitleProgress: enabled }));
    } catch {
      setStatus('Không lưu được tùy chọn thanh tiến độ phụ đề.');
    }
  }

  function select(song) {
    searchRevision.current++;
    const sourceId = song.sourceUrl || song.lookupUrl || song.url || song.youtubeId || song.catalogId;
    const previousSourceId = track?.sourceUrl || track?.lookupUrl || track?.url || track?.youtubeId || track?.catalogId;
    const sameTrack = track && song.source === track.source &&
      (sourceId ? sourceId === previousSourceId :
        !previousSourceId && song.chart?.source && song.chart.source === track.chart?.source &&
        song.title === track.title && song.artist === track.artist);
    if (segment && (song === track || sameTrack)) {
      fullCutPlayback.current = false;
      navigate(1);
      return;
    }
    const openingRevision = rangeRevision.current;
    const spotify = song.lookupUrl || song.source === 'spotify';
    act(spotify ? 'Đang tìm và kiểm tra bản thu cho bài Spotify…' : 'Đang lấy lời và mốc thời gian…', async () => {
      setSpotifyRetry(null);
      const data = await api.segment(song).catch(error => {
        if (openingRevision !== rangeRevision.current) return null;
        if (spotify) {
          const message = error.message.replace(/^Error invoking remote method '[^']+': Error: /, '');
          setSpotifyRetry({ song, message });
          setStatus('');
          return null;
        }
        throw error;
      });
      if (!data || openingRevision !== rangeRevision.current) return;
      player.current?.pause();
      clearClip();
      setSegment(null);
      resetRangeMode();
      setTrack(song);
      if (Array.isArray(data.lines) && data.lines.some(l => l?.text?.trim())) {
        coveredAudioSpans.current = [[0, Math.max(data.duration || 0, 86400)]];
      }
      setCustomLines(makeLines(data.lines, nextLineId));
      setDisplayTitle(cleanSongTitle(data.title || '', data.artist || ''));
      setEditedTikTokCaption(null);
      setDisplayArtist(data.artist || '');
      setLyricOffset(0);
      applySavedDefaults();
      setSelectedLineIndex(0);
      setBackgroundImage('');
      setBackgroundPreviewUrl('');
      setRecording('');
      setSegment(data);
      if (data.duration > 0) setFullDuration(data.duration);
      const first = data.savedPreview?.start ?? Math.round(data.start * 1000) / 1000;
      const last = data.savedPreview?.end ?? Math.round(data.end * 1000) / 1000;
      if (data.savedPreview?.url) setClip(data.savedPreview);
      setStart(String(first));
      setEnd(String(last));
      fullCutPlayback.current = false;
      navigate(1);
      setPlaying(null);
    });
  }

  function openLocalAudio() {
    searchRevision.current++;
    act('Đang đọc thông tin tệp nhạc…', async () => {
      const picked = await api.openLocalAudio();
      if (!picked) { setStatus(''); return; }
      setSpotifyRetry(null);
      player.current?.pause();
      clearClip();
      resetRangeMode();
      const seg = picked.segment;
      setTrack({ title: seg.title, artist: seg.artist });
      setSegment(seg);
      setCustomLines([]);
      setDisplayTitle(seg.title || '');
      setEditedTikTokCaption(null);
      setDisplayArtist(seg.artist || '');
      setLyricOffset(0);
      applySavedDefaults();
      setSelectedLineIndex(0);
      setBackgroundImage('');
      setBackgroundPreviewUrl('');
      setRecording(picked.name);
      setFullDuration(Number(seg.duration) || 0);
      setStart(String(seg.start));
      setEnd(String(seg.end));
      navigate(1);
    });
  }

  function clearClip() { playPreparation.current = null; playWhenLoaded.current = null; requestedSongTime.current = null; player.current?.pause(); setClip(null); setPosition(0); setCutPlaying(false); setCutError(false); }
  function resetTimeline() {
    fullPlayer.current?.pause();
    setFullPlaying(false);
    setFullRecording(null);
    activePlayer.current = 'clip';
    setFullPosition(null);
    setFullLyrics(null);
    setFullDuration(0);
    setTimelineVersion(version => version + 1);
    setDraggingRange(false);
  }

  function resetRangeMode() {
    rangeRevision.current++;
    gpuSyncRef.current = '';
    manualTimePinnedRef.current = false; lastUntranslatedSigRef.current = '';
    setGpuSyncState({ key: '', status: 'idle', detail: '' });
    editedRanges.current.clear();
    translationMemory.current.clear();
    coveredAudioSpans.current = [];
    manualTimePinnedRef.current = false; lastUntranslatedSigRef.current = '';
    lyricsEdited.current = false;
    setLineUndo([]);
    automaticRange.current = null;
    resetTimeline();
    setCaptions(null);
    setManualRange(false);
    setCaptionError(false);
    setRangeTouched(false);
    setRecordingMissing(false);
  }

  function hydrateLinesWithMemory(rawRows) {
    return (rawRows || []).map(row => {
      const nk = normalizeKey(row.text);
      const mem = nk ? translationMemory.current.get(nk) : null;
      const tr = row.translation?.trim() ? row.translation : (mem?.tr || '');
      const manual = Boolean(row.manualTranslation || (tr && mem?.manual));
      return {
        id: row.id || nextLineId(),
        time: Number(row.time) || 0,
        text: row.text ?? '',
        translation: tr,
        manualTranslation: manual,
        timingPinned: row.timingPinned === true,
        ...(row.isUserAdded ? { isUserAdded: true } : {})
      };
    });
  }

  function isSpanCovered(a, b) {
    if (!(b > a)) return false;
    const spans = [...coveredAudioSpans.current].sort((x, y) => x[0] - y[0]);
    let cur = a;
    for (const [s, e] of spans) {
      if (s <= cur + 0.65 && e > cur) cur = e;
      if (cur >= b - 0.65) return true;
    }
    return false;
  }

  function recordCoveredSpan(a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return;
    const next = [...coveredAudioSpans.current, [a, b]].sort((x, y) => x[0] - y[0]);
    const merged = [];
    for (const [s, e] of next) {
      if (!merged.length || s > merged.at(-1)[1] + 0.5) merged.push([s, e]);
      else merged.at(-1)[1] = Math.max(merged.at(-1)[1], e);
    }
    coveredAudioSpans.current = merged;
  }

  function changeRange(first, last) {
    if (first === start && last === end) return;
    for (const item of customLines) {
      const nk = normalizeKey(item.text);
      if (nk && item.translation?.trim()) {
        translationMemory.current.set(nk, { tr: item.translation, manual: Boolean(item.manualTranslation) });
      }
    }
    if (validRange && customLines.some(l => l.text?.trim())) {
      recordCoveredSpan(Number(start), Number(end));
    }

    setLineUndo([]);
    rangeRevision.current++;
    playPreparation.current = null;
    playWhenLoaded.current = null;
    automaticRange.current = null;
    gpuSyncRef.current = '';
    setGpuSyncState({ key: '', status: 'idle', detail: '' });
    setStart(first);
    setEnd(last);
    setRangeTouched(false);
    setCaptionStatus('');
    setCaptionError(false);

    const nFirst = Number(first);
    const nLast = Number(last);
    const maxAllowed = Math.min(fullDuration || 86400, 86400);
    const nextValid = Boolean(String(first).trim() && String(last).trim() && nFirst >= 0 && nLast <= maxAllowed + 0.5 && nLast - nFirst >= 1);

    if (lyricsEdited.current && validRange && (captionsMatch || (!captions && manualRange))) {
      editedRanges.current.set(JSON.stringify([Number(start), Number(end)]), {
        lines: customLines, offset: lyricOffset,
        captions: captions || { captionRange: [Number(start), Number(end)], originalVietnamese }
      });
    }
    const saved = editedRanges.current.get(JSON.stringify([nFirst, nLast]));
    if (saved) {
      setCaptions({ ...(saved.captions || {}), captionRange: [nFirst, nLast] });
      setCustomLines(hydrateLinesWithMemory(saved.lines));
      setLyricOffset(saved.offset);
      setSelectedLineIndex(0);
      lyricsEdited.current = true;
      return;
    }

    // ZERO-RELOAD FAST PATH 1: Full-song timed lyrics available (`segment.lines` or `fullLyrics.lines`)
    const masterCatalog = (Array.isArray(segment?.lines) && segment.lines.some(l => l?.text?.trim()))
      ? segment.lines
      : ((Array.isArray(fullLyrics?.lines) && fullLyrics.lines.some(l => l?.text?.trim())) ? fullLyrics.lines : null);

    const keepsEditedTimings = lyricsEdited.current && customLines.some((line, index, rows) =>
      line.text?.trim() && shiftTime(line.time) < nLast &&
      (rows[index + 1] ? shiftTime(rows[index + 1].time) : Infinity) > nFirst);
    if (nextValid && masterCatalog && !keepsEditedTimings) {
      const prevStart = Number(start);
      const prevEnd = Number(end);
      const hasPrevOverlap = Number.isFinite(prevStart) && Number.isFinite(prevEnd) && prevEnd > prevStart &&
        customLines.some(l => l?.text?.trim()) && Math.max(prevStart, nFirst) < Math.min(prevEnd, nLast);

      let mergedRows;
      if (hasPrevOverlap) {
        const kept = customLines.filter(l => {
          const t = shiftTime(l.time);
          return t >= prevStart - 0.4 && t <= prevEnd + 0.4 && (Boolean(l.text?.trim()) || t < prevEnd - 0.15);
        });
        const outside = masterCatalog.filter(l => {
          const t = Number(l.time) || 0;
          return t < prevStart - 0.35 || t > prevEnd - 0.1;
        });
        mergedRows = hydrateLinesWithMemory([...kept, ...makeLines(outside, nextLineId)]).sort((a, b) => a.time - b.time);
      } else {
        mergedRows = hydrateLinesWithMemory(makeLines(masterCatalog, nextLineId)).sort((a, b) => a.time - b.time);
      }

      const origVi = captions?.originalVietnamese ?? Boolean(segment?.originalVietnamese ?? fullLyrics?.originalVietnamese);
      const inNewRange = mergedRows.filter((line, idx, arr) =>
        Boolean(line.text?.trim()) &&
        shiftTime(line.time) < nLast &&
        (arr[idx + 1] ? shiftTime(arr[idx + 1].time) : Infinity) > nFirst
      );
      const needMoreTr = !origVi && inNewRange.some(l => !l.manualTranslation && !l.translation?.trim());

      recordCoveredSpan(0, Math.max(fullDuration || 0, 86400));
      setCustomLines(mergedRows);
      setCaptions(prev => ({
        ...(prev || {}),
        captionSource: prev?.captionSource || 'recording',
        captionRange: [nFirst, nLast],
        originalVietnamese: origVi,
        needsTranslation: needMoreTr
      }));
      if (!needMoreTr) {
        automaticRange.current = JSON.stringify([nFirst, nLast]);
      }
      lyricsEdited.current = false;
      return;
    }

    // ZERO-RELOAD FAST PATH 2: Trimming or adjusting within already-transcribed audio span
    if (nextValid && (keepsEditedTimings || isSpanCovered(nFirst, nLast)) && customLines.some(l => l.text?.trim())) {
      const hydrated = hydrateLinesWithMemory(customLines);
      const origVi = captions?.originalVietnamese ?? Boolean(segment?.originalVietnamese);
      const inNewRange = hydrated.filter((line, idx, arr) =>
        Boolean(line.text?.trim()) &&
        shiftTime(line.time) < nLast &&
        (arr[idx + 1] ? shiftTime(arr[idx + 1].time) : Infinity) > nFirst
      );
      const needMoreTr = !origVi && inNewRange.some(l => !l.manualTranslation && !l.translation?.trim());
      setCustomLines(hydrated);
      setCaptions(prev => ({
        ...(prev || {}),
        captionSource: prev?.captionSource || 'auto',
        captionRange: [nFirst, nLast],
        originalVietnamese: origVi,
        needsTranslation: needMoreTr
      }));
      if (!needMoreTr) {
        automaticRange.current = JSON.stringify([nFirst, nLast]);
      }
      return;
    }

    if (captions || manualRange) lyricsEdited.current = Boolean(saved);
  }

  function commitManualRange(first, last) {
    const nextStart = String(first);
    const nextEnd = String(last);
    if (nextStart === start && nextEnd === end) return;
    setManualRange(true);
    changeRange(nextStart, nextEnd);
  }

  function adjustRange(which, nextVal) {
    const first = Number(start);
    const last = Number(end);
    if (!Number.isFinite(first) || !Number.isFinite(last) || !Number.isFinite(nextVal)) return;
    if (which === 'start') {
      if (last < 1) return;
      const clamped = roundMark(Math.max(0, Math.min(last - 1, nextVal)));
      commitManualRange(clamped, end);
    } else {
      const clamped = roundMark(Math.max(first + 1, Math.min(fullDuration || 86400, 86400, nextVal)));
      commitManualRange(start, clamped);
    }
  }
  function cut(report = setStatus) {
    const first = Number(start);
    const last = Number(end);
    if (!validRange) {
      setRangeTouched(true);
      report(rangeMessage);
      return null;
    }
    return [first, last];
  }

  function chooseRecording() {
    act('', async () => {
      const picked = await api.pickAudio();
      if (!picked) return;
      rangeRevision.current++;
      automaticRange.current = null;
      resetTimeline();
      if (!recordingMissing) {
        editedRanges.current.clear();
        lyricsEdited.current = false;
        setCaptions({ captionRange: null });
        setCustomLines([]);
        setLyricOffset(0);
      }
      setCaptionError(false);
      setCaptionStatus('');
      setRecordingMissing(false);
      setSegment(picked.segment);
      setRecording(picked.name);
      clearClip();
    });
  }

  const shiftTime = time => Math.max(0, Math.round((time + lyricOffset) * 1000) / 1000);
  const toPayloadLines = (lines = customLines) => {
    const payload = [];
    for (const item of lines) {
      const row = {
        time: shiftTime(item.time),
        text: item.text,
        translation: item.translation,
        manualTranslation: item.manualTranslation
      };
      // Offset can move several earlier cue events to zero. Only the last one is still in effect.
      if (row.time === 0 && payload.at(-1)?.time === 0) payload[payload.length - 1] = row;
      else payload.push(row);
    }
    return payload;
  };

  function editLine(id, field, value) {
    if (field === 'text') timingEditRevision.current++;
    lyricsEdited.current = true;
    setCustomLines(previous => previous.map(item => {
      if (item.id !== id) return item;
      const updated = {
        ...item,
        isUserAdded: true,
        [field]: value,
        ...(field === 'translation' && { translationUntranslated: false }),
        ...(field === 'translation' && { manualTranslation: true })
      };
      const nk = normalizeKey(updated.text);
      if (nk && updated.translation?.trim()) {
        translationMemory.current.set(nk, { tr: updated.translation, manual: Boolean(updated.manualTranslation) });
      }
      return updated;
    }));
    if (field === 'translation') {
      const hasUntranslatedLine = customLines.some(item => item.text?.trim() &&
        (item.id === id ? !String(value || '').trim() : !item.translation?.trim()));
      setCaptions(previous => previous ? { ...previous, needsTranslation: hasUntranslatedLine } : previous);
    }
  }

  function shiftSingleLine(id, nextTime) {
    const safeTime = Math.max(-lyricOffset, roundMark(nextTime));
    const line = customLines.find(item => item.id === id);
    if (!line || line.time === safeTime) return;
    timingEditRevision.current++;
    setLineUndo(previous => [...previous, { line, timeOnly: true }]);
    lyricsEdited.current = true;
    setCustomLines(previous => previous
      .map(item => item.id === id ? { ...item, time: safeTime, timingPinned: true } : item)
      .sort((a, b) => a.time - b.time));
  }

  function removeLine(id) {
    const index = customLines.findIndex(item => item.id === id);
    if (index < 0) return;
    timingEditRevision.current++;
    setLineUndo(previous => [...previous, { line: customLines[index], index }]);
    lyricsEdited.current = true;
    setCustomLines(previous => previous.filter(item => item.id !== id));
  }

  function undoLineEdit() {
    const edit = lineUndo.at(-1);
    if (!edit) return;
    timingEditRevision.current++;
    setLineUndo(previous => previous.slice(0, -1));
    lyricsEdited.current = true;
    if (edit.snapshot) {
      setCustomLines(edit.snapshot);
      if (Number.isFinite(edit.offset)) {
        manualTimePinnedRef.current = true;
        setLyricOffset(edit.offset);
      }
      return;
    }
    setCustomLines(previous => {
      if (edit.index !== undefined) {
        const restored = [...previous];
        restored.splice(edit.index, 0, edit.line);
        return restored.sort((a, b) => a.time - b.time);
      }
      return previous.filter(item => item.id !== edit.secondId).map(item => {
        if (item.id !== edit.line.id) return item;
        return edit.timeOnly ? { ...item, time: edit.line.time, timingPinned: edit.line.timingPinned } : edit.line;
      }).sort((a, b) => a.time - b.time);
    });
  }

  function mergeWithNextLine(line) {
    const idx = customLines.findIndex(l => l.id === line.id);
    if (idx < 0) return;
    let nextIdx = idx + 1;
    while (nextIdx < customLines.length && !customLines[nextIdx].text?.trim() && !customLines[nextIdx].translation?.trim() && !customLines[nextIdx].isUserAdded) {
      nextIdx++;
    }
    if (nextIdx >= customLines.length) {
      setCaptionStatus('Không có dòng kế tiếp để gộp.');
      return;
    }
    const nextRow = customLines[nextIdx];
    const joinClean = (a, b) => [String(a || '').replace(/\s*\r?\n\s*/g, ' ').trim(), String(b || '').replace(/\s*\r?\n\s*/g, ' ').trim()].filter(Boolean).join(' ');
    const mergedOrig = wrapTwoLinesSmart(joinClean(line.text, nextRow.text), 44);
    const mergedTrans = wrapTwoLinesSmart(joinClean(line.translation, nextRow.translation), 42);
    setLineUndo(prev => [...prev, { snapshot: customLines }]);
    lyricsEdited.current = true;
    setCustomLines(prev => prev
      .filter((_, i) => i !== nextIdx && !(i > idx && i < nextIdx))
      .map(item => item.id === line.id ? {
        ...item,
        text: mergedOrig,
        translation: mergedTrans,
        manualTranslation: item.manualTranslation || nextRow.manualTranslation
      } : item));
    setCaptionStatus('Đã gộp liền 2 dòng bị đứt câu (Ctrl+Z để hoàn tác).');
  }

  function addLineAtCurrent() {
    if (!acceptManualLyrics()) return;
    lyricsEdited.current = true;
    const rawTime = Math.max(0, roundMark(currentMark() - lyricOffset));
    const id = nextLineId();
    setCustomLines(previous => [
      ...previous,
      { id, time: rawTime, text: '', translation: '', manualTranslation: false, isUserAdded: true }
    ].sort((a, b) => a.time - b.time));
  }

  function splitLine(line) {
    const idx = customLines.findIndex(l => l.id === line.id);
    if (idx < 0) return;
    const next = customLines[idx + 1];
    const [orig1, orig2] = splitTextMid(line.text);
    const [tr1, tr2] = splitTextMid(line.translation);
    const totalLen = Math.max(1, orig1.length + orig2.length);
    const ratio = Math.min(0.72, Math.max(0.28, orig1.length / totalLen));
    const span = next ? Math.max(0.6, next.time - line.time) : 2.6;
    const nextTime = Math.round((line.time + span * ratio) * 1000) / 1000;
    if (!orig2 || nextTime <= line.time || (next && nextTime >= next.time) ||
        shiftTime(nextTime) <= shiftTime(line.time) || shiftTime(nextTime) >= Number(end)) {
      setCaptionStatus('Cần ít nhất hai cụm từ và đủ thời gian để tách câu.');
      return;
    }
    const second = { id: nextLineId(), time: nextTime, text: orig2, translation: tr2, manualTranslation: line.manualTranslation };
    setLineUndo(previous => [...previous, { line, secondId: second.id }]);
    lyricsEdited.current = true;
    setCustomLines(previous => previous
      .flatMap(item => item.id === line.id ? [{ ...item, text: orig1, translation: tr1 }, second] : [item])
      .sort((a, b) => a.time - b.time));
  }

  function splitAllLongLines() {
    let wrappedCount = 0;
    let splitCount = 0;
    const snapshot = customLines;
    const next = [];
    for (let i = 0; i < customLines.length; i++) {
      const line = customLines[i];
      const inRange = shiftTime(line.time) < Number(end) &&
        (customLines[i + 1] ? shiftTime(customLines[i + 1].time) : Infinity) > Number(start);
      const longOrig = isLineTooLong(line.text);
      const longTrans = !originalVietnamese && isLineTooLong(line.translation);
      if (inRange && (longOrig || longTrans)) {
        const plainOrig = String(line.text || '').replace(/\s*\r?\n\s*/g, ' ').trim();
        const plainTrans = String(line.translation || '').replace(/\s*\r?\n\s*/g, ' ').trim();
        if (plainOrig.length <= 88 && plainTrans.length <= 88) {
          const wOrig = plainOrig.length > 44 ? wrapTwoLinesSmart(plainOrig, 44) : plainOrig;
          const wTrans = !originalVietnamese && plainTrans.length > 40 ? wrapTwoLinesSmart(plainTrans, 40) : plainTrans;
          if (wOrig !== line.text || wTrans !== line.translation) {
            wrappedCount++;
            next.push({ ...line, text: wOrig, translation: wTrans });
            continue;
          }
        }
        const nextRow = customLines[i + 1];
        const [orig1, orig2] = splitTextMid(plainOrig);
        const [tr1, tr2] = splitTextMid(plainTrans);
        const ratio = Math.min(0.72, Math.max(0.28, orig1.length / Math.max(1, orig1.length + orig2.length)));
        const span = nextRow ? Math.max(0.6, nextRow.time - line.time) : 2.8;
        const nextTime = Math.round((line.time + span * ratio) * 1000) / 1000;
        if (orig2 && nextTime > line.time && (!nextRow || nextTime < nextRow.time) && shiftTime(nextTime) < Number(end)) {
          splitCount++;
          next.push({ ...line, text: wrapTwoLinesSmart(orig1, 44), translation: wrapTwoLinesSmart(tr1, 40) });
          next.push({ id: nextLineId(), time: nextTime, text: wrapTwoLinesSmart(orig2, 44), translation: wrapTwoLinesSmart(tr2, 40), manualTranslation: line.manualTranslation });
          continue;
        }
      }
      next.push(line);
    }
    if (!wrappedCount && !splitCount) {
      setCaptionStatus('Các câu đã vừa khung 2 dòng, không cần tách thêm.');
      return;
    }
    setLineUndo(prev => [...prev, { snapshot }]);
    lyricsEdited.current = true;
    setCustomLines(next.sort((a, b) => a.time - b.time));
    setCaptionStatus(`Đã căn gọn ${wrappedCount + splitCount} câu dài (Ctrl+Z nếu muốn hoàn tác).`);
  }

  function copyClipTimestamps() {
    const title = displayTitle.trim() || segment?.title || '';
    const artist = displayArtist.trim() || segment?.artist || '';
    const first = Number(start);
    const last = Number(end);
    const dur = Number.isFinite(first) && Number.isFinite(last) ? Math.max(0, last - first) : 0;
    const text = [
      [title, artist].filter(Boolean).join(' - '),
      `Mốc giây: ${formatMark(first)} → ${formatMark(last)} (Độ dài: ${formatMark(dur)})`
    ].filter(Boolean).join('\n');
    navigator.clipboard.writeText(text)
      .then(() => setStatus('Đã chép mốc giây (.txt).'))
      .catch(() => setStatus('Không chép được vào bộ nhớ tạm.'));
  }

  const doneKeySet = React.useMemo(() => {
    const set = new Set();
    const add = value => { const k = normalizeKey(value); if (k.length >= 3) set.add(k); };
    for (const base of localBases) add(base);
    for (const file of library) add(file.name.replace(/(?: - (?:VHS|Tiktok Music|Tiktok))?(?: - co nhac)?\.mp4$/i, ''));
    for (const item of doneItems) {
      if (item?.base) add(item.base);
      if (item?.title) add(item.title + ' ' + (item.artist || ''));
    }
    return set;
  }, [localBases, library, doneItems]);

  function isSongDone(song) {
    if (!song) return false;
    const rawTitle = cleanSongTitle(song.source === 'youtube' ? (song.videoTitle || song.title) : song.title, song.artist);
    const kFull = normalizeKey(rawTitle + ' ' + (song.artist || ''));
    const kTitle = normalizeKey(rawTitle);
    if (!kTitle || kTitle.length < 3) return false;
    if (doneKeySet.has(kFull) || doneKeySet.has(kTitle)) return true;
    for (const key of doneKeySet) {
      if (key.includes(kTitle) && (!song.artist || key.includes(normalizeKey(String(song.artist).split(',')[0])))) return true;
    }
    return false;
  }

  function togglePosted(file) {
    const base = file.name.replace(/(?: - co nhac)?\.mp4$/i, '');
    const nextVal = !postedMap[base];
    api.setPosted?.(file.name, nextVal).then(res => {
      if (res?.posted) setPostedMap(res.posted);
      if (typeof res?.driveSynced === 'boolean') setDriveSynced(res.driveSynced);
      setStatus(nextVal ? 'Đã đánh dấu video là Đã đăng.' : 'Đã chuyển video về Chưa đăng.');
    }).catch(err => setStatus(err.message));
  }

  function copyOriginalExcerpt() {
    const src = excerpt.map(l => String(l.text || '').replace(/\s*\r?\n\s*/g, ' ').trim()).filter(Boolean);
    if (!src.length) {
      setStatus('Chưa có lời gốc trong đoạn này để chép.');
      return;
    }
    navigator.clipboard.writeText(src.join('\n'))
      .then(() => setStatus(`Đã chép ${src.length} dòng lời gốc vào bộ nhớ tạm.`))
      .catch(() => setStatus('Không chép được vào bộ nhớ tạm.'));
  }

  function applyPastedTranslations(event) {
    event.preventDefault();
    const rows = pasteTransText.split(/\r?\n/).map(r => r.replace(/^\s*(?:\[?\d+\]?[.):\-]\s*)/, '').trim()).filter(Boolean);
    if (!rows.length || !excerpt.length) return;
    setLineUndo(prev => [...prev, { snapshot: customLines }]);
    lyricsEdited.current = true;
    const idToTr = new Map();
    excerpt.forEach((line, idx) => {
      if (rows[idx]) {
        const wrapped = rows[idx].length > 42 ? wrapTwoLinesSmart(rows[idx], 42) : rows[idx];
        idToTr.set(line.id, wrapped);
        const nk = normalizeKey(line.text);
        if (nk) translationMemory.current.set(nk, { tr: wrapped, manual: true });
      }
    });
    setCustomLines(prev => prev.map(item => idToTr.has(item.id)
      ? { ...item, translation: idToTr.get(item.id), manualTranslation: true }
      : item));
    setCaptionError(false);
    setCaptions(prev => prev?.needsTranslation ? { ...prev, needsTranslation: false } : prev);
    setPasteTransText('');
    pasteTransDialog.current?.close();
    const msg = `✓ Đã áp dụng ${Math.min(rows.length, excerpt.length)} dòng bản dịch tiếng Việt.`;
    setCaptionStatus(msg);
    setStatus(msg);
  }

  function applyPastedLyrics(event) {
    event.preventDefault();
    const rows = pasteText.split(/\r?\n/).map(r => r.trim()).filter(Boolean);
    if (!rows.length) return;
    if (!acceptManualLyrics()) return;
    lyricsEdited.current = true;
    const first = Number(start) || 0;
    const last = Number(end) || (first + rows.length * 2);
    const stepSec = rows.length > 1 ? Math.max(0.5, (last - first) / rows.length) : 2;
    const nextLines = rows.map((text, i) => ({
      id: nextLineId(),
      time: Math.round((first + i * stepSec) * 1000) / 1000,
      text,
      translation: '',
      manualTranslation: false
    }));
    setLineUndo([]);
    setCustomLines(nextLines);
    setLyricOffset(0);
    setSelectedLineIndex(0);
    manualTimePinnedRef.current = false; lastUntranslatedSigRef.current = '';
    gpuSyncRef.current = '';
    setPasteText('');
    pasteDialog.current?.close();
    setStatus(`Đã tách ${nextLines.length} câu hát. Bấm phím M khi nghe thử để gán nhịp nhanh.`);
  }

  function acceptManualLyrics() {
    const range = cut(setCaptionStatus);
    if (!range) return false;
    if (!captionsStale && !captionError && !captions?.needsTranslation) return true;
    automaticRange.current = JSON.stringify(range);
    if (captionsStale) setCustomLines([]);
    setCaptions({ captionRange: range, originalVietnamese: captionsStale ? false : originalVietnamese });
    setCaptionError(false);
    setCaptionStatus('Đang dùng lời bạn nhập cho đoạn này.');
    return true;
  }

  function showLine(time) {
    if (player.current?.paused !== false && fullPlayer.current?.paused !== false) seekPreview(time);
  }

  async function translateRange(first, last, linesSource, report = setStatus, replaceAutomatic = false,
    captionData = captionsMatch ? captions : null, offset = lyricOffset) {
    const revision = rangeRevision.current;
    const timeFor = time => Math.max(0, Math.round((time + offset) * 1000) / 1000);
    report('Đang dịch lời sang tiếng Việt…');
    const payload = linesSource.map(item => ({ ...item, time: timeFor(item.time) }));
    const sentById = new Map(payload.map(item => [item.id, item]));
    const translated = await api.translate(first, last, replaceAutomatic ? { forceRefresh: true } : {}, false, offset, payload, captionData);
    if (revision !== rangeRevision.current || !Array.isArray(translated) || !translated.length) return false;
    const usedFallback = Array.isArray(translated) && translated.some(item => item?.fallback);
    const untranslatedCount = translated.filter(item => item?.untranslated).length;
    const exactTransMap = new Map(translated.map(item => [Number(item.time), item.text]));
    setCustomLines(previous => revision !== rangeRevision.current ? previous : previous.map(item => {
      const sent = sentById.get(item.id);
      if (!sent || sent.text !== item.text) return item;
      const matched = exactTransMap.get(sent.time);
      const needsReview = translated.some(entry => Number(entry.time) === sent.time && entry.untranslated);
      const nk = normalizeKey(item.text);
      if (matched && nk && !item.manualTranslation) {
        if (!usedFallback || !translationMemory.current.has(nk)) {
          translationMemory.current.set(nk, { tr: matched, manual: false, fallback: usedFallback });
        }
      }
      if (matched && !item.manualTranslation && (replaceAutomatic || !item.translation.trim())) {
        return { ...item, translation: matched, translationUntranslated: needsReview };
      }
      return item;
    }));
    const engineName = Array.isArray(translated) ? translated.find(it => it?.engine)?.engine : '';
    report(untranslatedCount
      ? 'Dịch xong nhưng còn ' + untranslatedCount + ' câu giữ nguyên lời gốc vì chưa dịch được. Hãy rà các dòng có nhãn “Chưa dịch được”.'
      : usedFallback
      ? 'Đã dùng dịch vụ dịch dự phòng. Hãy rà lại sắc thái và cách xưng hô trước khi xuất.'
      : (engineName && !/^gemini-/i.test(engineName) ? `✓ Đã dịch xong qua ${engineName}.` : '✓ Đã cập nhật bản dịch tiếng Việt.'));
    return untranslatedCount === 0;
  }

  async function runDirectTranslateNow(forceRefreshAll = true) {
    if (window.__NLE_TRANSLATING__) return false;
    const revision = rangeRevision.current;
    const first = Number(start);
    const last = Number(end);
    if (!Number.isFinite(first) || !Number.isFinite(last) || last - first < 1) return false;
    if (!customLines.some(l => l?.text?.trim())) return false;

    const linesForTranslation = customLines.map(item =>
      (item.manualTranslation || (!forceRefreshAll && item.translation?.trim()))
        ? item
        : { ...item, translation: '' }
    );
    const reportBoth = msg => { setCaptionStatus(msg); setStatus(msg); };
    setCaptionError(false);
    setCaptionTask(true);
    window.__NLE_TRANSLATING__ = true;
    window.dispatchEvent(new CustomEvent('nle-translate-state', { detail: { busy: true } }));
    reportBoth('Đang dịch lời sang tiếng Việt…');
    try {
      if (!await translateRange(first, last, linesForTranslation, reportBoth, forceRefreshAll) ||
          revision !== rangeRevision.current) return false;
      setCaptionError(false);
      setCaptions(previous => ({
        ...(previous || { originalVietnamese: false }),
        captionRange: [first, last],
        needsTranslation: false
      }));
      return true;
    } catch (err) {
      if (revision !== rangeRevision.current) return false;
      const msg = (err?.message || 'Chưa dịch được đoạn này.').replace(/^Error invoking remote method '[^']+': Error: /, '');
      reportBoth(msg);
      return false;
    } finally {
      window.__NLE_TRANSLATING__ = false;
      setCaptionTask(false);
      window.dispatchEvent(new CustomEvent('nle-translate-state', { detail: { busy: false } }));
    }
  }

  // === NLE v66: 100% RELIABLE PLAYBACK, INSTANT "+ THEM DONG" & VISUAL "TU DONG KHOP AI" ===
  window.__nleTriggerTranslateNow = () => runDirectTranslateNow(true);
  window.__nleEnqueueExport = () => enqueueExport();
  window.__nleGetQueueCount = () => queue.length;
  window.__nleGetLyricOffset = () => lyricOffset;
  window.__nleAdjustLyricOffset = (delta, reset = false) => {
    const next = reset ? 0 : roundMark(lyricOffset + Number(delta));
    if (!Number.isFinite(next) || next === lyricOffset) return;
    timingEditRevision.current++;
    manualTimePinnedRef.current = true;
    lyricsEdited.current = true;
    setLineUndo(previous => [...previous, { snapshot: customLines, offset: lyricOffset }]);
    setLyricOffset(next);
  };
  window.__nleAlignOffsetToSelectedLine = () => {
    const line = excerpt[selectedLineIndex];
    if (!line?.text?.trim()) {
      setStatus('Hãy chọn câu phụ đề cần gán trước.');
      return;
    }
    const delta = roundMark(currentMark() - line.time - lyricOffset);
    window.__nleAdjustLyricOffset(delta);
    setStatus('Đã gán câu vào mốc phát. Độ lệch mới áp dụng cho toàn bài.');
  };
  window.__nleSetVolume = vol01 => {
    const v = Math.max(0, Math.min(1, Number(vol01)));
    if (Number.isFinite(v)) setPreviewVolume(v);
  };
  window.__nleGetVolume = () => previewVolume;
  window.__nleGetLoopCut = () => loopCut;
  window.__nlePinLineToTime = (lineId, exactSec) => {
    if (!lineId || !Number.isFinite(exactSec)) return;
    shiftSingleLine(lineId, exactSec - lyricOffset);
  };

  // 1. "+ Thêm dòng" hoạt động TỨC THÌ mọi lúc (kể cả khi nền đang bận), tự cuộn & focus gõ ngay!
  window.__nleAddSubtitleLineNow = () => {
    const cStart = Number(start) || 0;
    const cEnd = Number(end) || (cStart + 28);
    let targetSec = currentMark();
    if (!Number.isFinite(targetSec) || targetSec < cStart || targetSec >= cEnd - 0.15) {
      const lastInClip = [...excerpt].reverse().find(l => shiftTime(l.time) >= cStart && shiftTime(l.time) < cEnd - 0.6);
      targetSec = lastInClip ? Math.min(cEnd - 0.4, shiftTime(lastInClip.time) + 2.2) : cStart + 0.3;
    }
    const rawTime = Math.max(0, roundMark(targetSec - lyricOffset));
    const newId = nextLineId();
    lyricsEdited.current = true;
    automaticRange.current = JSON.stringify([cStart, cEnd]);
    setCaptionError(false);
    setCaptions(prev => prev || { captionRange: [cStart, cEnd], originalVietnamese });
    setCustomLines(previous => [
      ...previous,
      { id: newId, time: rawTime, text: '', translation: '', manualTranslation: false, isUserAdded: true }
    ].sort((a, b) => a.time - b.time));
    setStatus(`✓ Đã thêm dòng phụ đề mới tại ${formatFixedMark(targetSec)} — hãy nhập lời câu hát.`);
    setTimeout(() => {
      const rowEl = document.querySelector(`[data-line-id="${newId}"]`);
      if (rowEl) {
        rowEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
        const inp = rowEl.querySelector('textarea, input');
        if (inp) {
          inp.placeholder = 'Nhập lời câu hát tại đây...';
          inp.focus();
        }
      }
    }, 45);
  };

  // 2. "🪄 Tự động khớp AI": Nếu chưa có lời -> tự chép lời AI (LRCLIB/YouTube/Whisper/Gemini Audio); nếu có lời -> khớp nhịp giọng hát!
  window.__nleRunAiAlignOrTranscribe = async () => {
    const first = Number(start);
    const last = Number(end);
    if (!Number.isFinite(first) || !Number.isFinite(last) || last - first < 1) {
      setStatus('Hãy chọn đoạn cắt dài ít nhất 1 giây.');
      return;
    }
    const hasWords = excerpt.some(l => l?.text?.trim());
    const revision = rangeRevision.current;
    if (!hasWords || hasHallucinationSpam(excerpt)) {
      window.dispatchEvent(new CustomEvent('nle-align-state', {
        detail: { busy: true, label: 'Đang tìm lời có mốc…' }
      }));
      try {
        const found = await loadCaptions('auto');
        if (revision === rangeRevision.current) {
          window.dispatchEvent(new CustomEvent('nle-align-state', {
            detail: { busy: false, done: Boolean(found), label: '✓ Đã lấy lời' }
          }));
        }
      } finally {
        if (revision !== rangeRevision.current) {
          window.dispatchEvent(new CustomEvent('nle-align-state', { detail: { busy: false } }));
        }
      }
      return;
    }
    window.dispatchEvent(new CustomEvent('nle-align-state', {
      detail: { busy: true, label: hasWords ? 'Đang khớp AI...' : 'Đang chép lời AI...' }
    }));
    try {
      const aligned = await runGpuSync(true);
      window.dispatchEvent(new CustomEvent('nle-align-state', {
        detail: { busy: false, done: aligned, label: '✓ Đã khớp AI' }
      }));
    } catch (err) {
      const msg = (err?.message || 'Chưa khớp được phụ đề AI.').replace(/^Error invoking remote method '[^']+': Error: /, '');
      setStatus(msg);
      window.dispatchEvent(new CustomEvent('nle-align-state', { detail: { busy: false } }));
    }
  };

  async function playAt(audio, mediaTime, rate) {
    if (!audio || !(audio.currentSrc || audio.src) || audio.error) return false;
    try {
      if (Number.isFinite(audio.duration) && mediaTime >= audio.duration) return false;
      audio.playbackRate = rate;
      if (audio.readyState === 0 || Math.abs(audio.currentTime - mediaTime) > 0.05) {
        audio.currentTime = mediaTime;
      }
      let timer;
      try {
        await Promise.race([
          audio.play(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Không thể bắt đầu phát âm thanh.')), 5000);
          })
        ]);
        return true;
      } catch {
        audio.pause();
        return false;
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return false;
    }
  }

  window.__nleTogglePlayback = async () => {
    if (playPreparation.current || playWhenLoaded.current || !validRange || recordingMissing) return false;
    const cutAudio = player.current;
    const fullAudio = fullPlayer.current;
    if ((cutAudio && !cutAudio.paused) || (fullAudio && !fullAudio.paused)) {
      cutAudio?.pause();
      fullAudio?.pause();
      return false;
    }
    const first = Number(start);
    const last = Number(end);
    const mark = currentMark();
    const playWhole = Boolean(fullAudio?.src && activePlayer.current === 'full' && !fullCutPlayback.current);
    const target = playWhole
      ? (Number.isFinite(fullAudio.duration) && mark >= fullAudio.duration - 0.02 ? 0 : mark)
      : (mark >= first && mark < last - 0.02 ? mark : first);
    const attempt = {};
    const revision = rangeRevision.current;
    const isCurrent = () => playPreparation.current === attempt && revision === rangeRevision.current;
    playPreparation.current = attempt;
    requestedSongTime.current = target;
    try {
      fullCutPlayback.current = false;
      const hasSavedCut = Boolean(!playWhole && cutAudio && clip && coversRange(mediaClock, first, last));
      if (hasSavedCut && cutAudio.error) cutAudio.load();
      if (hasSavedCut && await playAt(cutAudio, toMediaTime(mediaClock, target), playbackSpeed / mediaClock.rate)) {
        if (!isCurrent()) cutAudio.pause();
        else {
          setCutError(false);
          setStatus('');
        }
        return isCurrent();
      }
      if (!isCurrent()) return false;

      const fullSource = fullAudio?.src;
      const failed = failedFullPlayback.current;
      if (fullSource && !(failed?.audio === fullAudio && failed.source === fullSource)) {
        fullCutPlayback.current = !playWhole;
        const started = await playAt(fullAudio, target, playbackSpeed);
        if (!isCurrent()) {
          if (started) fullAudio.pause();
          return false;
        }
        if (started) {
          failedFullPlayback.current = null;
          setStatus('');
          return true;
        }
        fullCutPlayback.current = false;
        failedFullPlayback.current = { audio: fullAudio, source: fullSource };
      }

      if (playWhole) {
        failedFullPlayback.current = null;
        throw new Error('Không phát được bản thu tại vị trí này. Bấm Phát để thử lại.');
      }
      if (hasSavedCut) throw new Error('Không phát được đoạn cắt. Hãy thử lại hoặc chọn bản thu khác.');
      setStatus('Đang chuẩn bị âm thanh đoạn cắt…');
      // Generate at native speed so changing playback speed can reuse the same excerpt.
      const prepared = await api.preview(first, last, 1);
      if (!isCurrent()) return false;
      if (!prepared?.url) throw new Error('Không nhận được âm thanh đoạn cắt.');
      const source = { ...prepared, start: first, end: last, playbackSpeed: 1 };
      if (source.url === clip?.url && cutAudio) {
        if (cutAudio.error) cutAudio.load();
        setCutError(false);
        if (!await playAt(cutAudio, toMediaTime(clipClock(source), target), playbackSpeed)) {
          throw new Error('Không phát được đoạn cắt. Hãy thử lại hoặc chọn bản thu khác.');
        }
        if (!isCurrent()) {
          cutAudio.pause();
          return false;
        }
        setStatus('');
        return true;
      }
      playWhenLoaded.current = { url: source.url, revision };
      setCutError(false);
      setClip(source);
      return true;
    } catch (error) {
      if (isCurrent()) {
        const message = (error?.message || 'Không phát được âm thanh.').replace(/^Error invoking remote method '[^']+': Error: /, '');
        setCutError(true);
        setStatus(message);
      }
      return false;
    } finally {
      if (playPreparation.current === attempt) playPreparation.current = null;
    }
  };

  useEffect(() => {
    const queued = playWhenLoaded.current;
    if (!queued || queued.url !== clip?.url) return;
    const timer = setTimeout(() => {
      if (playWhenLoaded.current !== queued) return;
      playWhenLoaded.current = null;
      if (queued.revision !== rangeRevision.current) return;
      setCutError(true);
      setStatus('Mất quá nhiều thời gian để mở đoạn nhạc. Bấm phát để thử lại.');
    }, 10000);
    return () => clearTimeout(timer);
  }, [clip?.url]);

  function seekPreview(targetSec, playWhole = false) {
    const time = Number(targetSec);
    if (!Number.isFinite(time)) return;
    const fullAudio = fullPlayer.current;
    const cutAudio = player.current;
    const duration = Number.isFinite(fullAudio?.duration) ? fullAudio.duration : fullDuration;
    const maxTime = duration > 0 ? Math.max(0, duration - (playWhole ? 0.02 : 0)) : Infinity;
    const absolute = Math.max(0, Math.min(time, maxTime));
    const resume = playWhole || cutAudio?.paused === false;
    const useCut = cutReady && absolute >= cutStart && absolute < cutEnd &&
      (!fullAudio?.src || (!playWhole && activePlayer.current === 'clip'));
    const audio = useCut ? cutAudio : fullAudio;
    requestedSongTime.current = absolute;
    activePlayer.current = useCut ? 'clip' : 'full';
    if (useCut) {
      setFullPosition(null);
      setPosition((absolute - cutStart) / playbackSpeed);
    } else {
      cutAudio?.pause();
      if (playWhole || absolute < cutStart || absolute >= cutEnd) fullCutPlayback.current = false;
      setFullPosition(absolute);
    }
    if (audio?.src) {
      const mediaTime = useCut ? toMediaTime(mediaClock, absolute) : absolute;
      if (Math.abs(audio.currentTime - mediaTime) > 0.01 || audio.readyState === 0) audio.currentTime = mediaTime;
      if (resume && audio.paused && !audio.error) {
        audio.play().catch(error => {
          if (error.name !== 'AbortError' && audio.isConnected) setStatus('Không phát được tại vị trí này. Bấm Phát để thử lại.');
        });
      }
    } else if (playWhole && !recordingMissing) {
      setStatus('Bản thu chưa sẵn sàng để phát.');
    }
  }
  window.__nleSeekSeconds = seekPreview;
  window.__nleStepCue = dir => {
    const cStart = Number(start) || 0;
    const cEnd = Number(end) || (cStart + 30);
    const curSec = currentMark();
    const list = excerpt.length ? excerpt : customLines.filter(l => l?.text?.trim());
    if (!list.length) {
      const dest = dir < 0 ? cStart : cEnd;
      window.__nleSeekSeconds(dest);
      return dest;
    }
    if (dir < 0) {
      let prevIdx = -1;
      for (let i = list.length - 1; i >= 0; i--) {
        if (shiftTime(list[i].time) < curSec - 0.35) { prevIdx = i; break; }
      }
      const idx = prevIdx >= 0 ? prevIdx : 0;
      setSelectedLineIndex(idx);
      const dest = prevIdx >= 0 ? shiftTime(list[idx].time) : cStart;
      window.__nleSeekSeconds(dest);
      return dest;
    } else {
      let nextIdx = list.findIndex(l => shiftTime(l.time) > curSec + 0.25);
      if (nextIdx < 0) {
        window.__nleSeekSeconds(cEnd);
        return cEnd;
      }
      setSelectedLineIndex(nextIdx);
      const dest = shiftTime(list[nextIdx].time);
      window.__nleSeekSeconds(dest);
      return dest;
    }
  };
  function snapChorusToPhrases(cStart, cEnd) {
    const valid = customLines
      .filter(l => l?.text?.trim())
      .map(l => ({ time: shiftTime(l.time), text: l.text.trim() }))
      .sort((a, b) => a.time - b.time);
    if (!valid.length) return [cStart, cEnd];
    let ns = cStart;
    let ne = cEnd;
    const nearFirst = valid.filter(r => cStart - 0.8 <= r.time && r.time <= cStart + 2.4);
    if (nearFirst.length) ns = Math.max(0, Math.round((nearFirst[0].time - 0.25) * 100) / 100);
    const inClip = valid.filter(r => ns <= r.time && r.time <= cEnd - 0.3);
    if (inClip.length) {
      const lastRow = inClip[inClip.length - 1];
      const wordsN = Math.max(2, lastRow.text.split(/\s+/).length);
      let tail = lastRow.time + Math.min(4.0, Math.max(1.35, wordsN * 0.33)) + 0.40;
      const afterRows = valid.filter(r => r.time > lastRow.time + 0.2);
      if (afterRows.length) tail = Math.min(tail, Math.max(lastRow.time + 0.9, afterRows[0].time - 0.14));
      if (fullDuration > 5) tail = Math.min(fullDuration, tail);
      if (tail > ns + 4) ne = Math.round(tail * 100) / 100;
    }
    return ne - ns >= 1 ? [ns, ne] : [cStart, cEnd];
  }

  window.__nleSnapChorusToPhrases = () => {
    const [ns, ne] = snapChorusToPhrases(Number(start), Number(end));
    if (!validRange) return;
    commitManualRange(ns, ne);
    setStatus(`✓ Đã căn khít mốc đầu/cuối câu hát (${ns.toFixed(2)}s → ${ne.toFixed(2)}s).`);
  };
  window.__nleSmartChorusSuggest = peaksArr => {
    if (!segment || rangeBusy || draggingRange) return;
    const applySnap = window.__NLE_STATE__?.prefs?.phraseSnap !== '0.00s / 0.00s';
    const dur = Math.min(86400, fullDuration || Number(segment.duration) || 0);
    const apply = (first, last) => {
      const boundedEnd = Math.min(last, dur);
      const [ns, ne] = applySnap ? snapChorusToPhrases(first, boundedEnd) : [first, boundedEnd];
      const nextStart = roundMark(ns);
      const nextEnd = Math.min(roundMark(dur), roundMark(ne));
      if (nextEnd - nextStart < 1) return false;
      const unchanged = Number(start) === nextStart && Number(end) === nextEnd;
      commitManualRange(nextStart, nextEnd);
      seekPreview(nextStart);
      setStatus(unchanged
        ? 'Bạn đang ở đoạn điệp khúc gợi ý.'
        : `Đã chọn điệp khúc gợi ý ${formatFixedMark(nextStart)}–${formatFixedMark(nextEnd)}.`);
      return true;
    };
    if (segment.suggested && Number.isFinite(segment.start) && segment.start >= 0 &&
        Number.isFinite(segment.end) && apply(segment.start, segment.end)) return;

    const valid = customLines
      .filter(l => l?.text?.trim())
      .map(l => ({ time: shiftTime(l.time), text: l.text.trim() }))
      .filter(line => line.time < dur)
      .sort((a, b) => a.time - b.time);
    const hasPeaks = peaksArr?.length > 16;
    if (dur < 1 || (!hasPeaks && valid.length < 3)) {
      setStatus(fullRecording?.url
        ? 'Chưa đủ dữ liệu để gợi ý điệp khúc. Bạn có thể chọn đoạn trên dòng thời gian.'
        : 'Đang chờ bản thu hoặc phụ đề để gợi ý điệp khúc.');
      return;
    }
    const targetLen = Math.min(dur, 30, Math.max(15, dur * 0.28));

    let bestS = Math.min(Math.max(0, dur * 0.25), Math.max(0, dur - targetLen));
    let bestScore = -1;
    const maxSearch = dur - targetLen;
    const minSearch = dur > 45 ? Math.min(maxSearch, 12, dur * 0.12) : 0;

    for (let t = minSearch; t <= maxSearch; t += 1.5) {
      let score = 0;
      if (valid.length >= 3) {
        const linesInWin = valid.filter(r => r.time >= t && r.time <= t + targetLen);
        const wordsCount = linesInWin.reduce((acc, r) => acc + r.text.split(/\s+/).length, 0);
        score += linesInWin.length * 3.2 + wordsCount * 0.55;
      }
      if (hasPeaks && dur > 5) {
        const i0 = Math.max(0, Math.floor((t / dur) * peaksArr.length));
        const i1 = Math.min(peaksArr.length, Math.ceil(((t + targetLen) / dur) * peaksArr.length));
        if (i1 > i0) {
          let eSum = 0;
          for (let k = i0; k < i1; k++) eSum += peaksArr[k];
          score += (eSum / (i1 - i0)) * 28;
        }
      }
      if (t >= dur * 0.22 && t <= dur * 0.65) score += 4.5;
      if (score > bestScore) {
        bestScore = score;
        bestS = t;
      }
    }
    apply(bestS, bestS + targetLen);
  };

  function translate() {
    runDirectTranslateNow(true);
  }

  const [gpuSyncState, setGpuSyncState] = useState({ key: '', status: 'idle', detail: '' });
  const gpuSyncRef = useRef('');

  const hasHallucinationSpam = rows => Array.isArray(rows) && rows.some(l =>
    /ghiền\s*mì\s*gõ|subscribe\s*cho\s*kênh|bỏ\s*lỡ\s*những\s*video|amara\.org/i.test(String(l?.text || ''))
  );

  async function runGpuSync(manual = false) {
    const range = cut(manual ? setCaptionStatus : () => {});
    if (!range || recordingMissing ||
        gpuSyncInFlightRef.current?.rangeRevision === rangeRevision.current) return false;
    const [first, last] = range;
    const poisoned = hasHallucinationSpam(excerpt);
    if (poisoned || (manual && !excerpt.length)) {
      loadCaptions('auto');
      return;
    }
    if (!manual && manualTimePinnedRef.current) return;

    const rangeKey = `${first}-${last}`;
    const hasLocalClip = Boolean(fullRecording?.url || clip?.url);
    const revision = rangeRevision.current;
    const editRevision = timingEditRevision.current;
    const job = { rangeRevision: revision, id: crypto.randomUUID() };
    const isCurrent = () => gpuSyncInFlightRef.current === job && revision === rangeRevision.current;
    gpuSyncRef.current = rangeKey;
    gpuSyncInFlightRef.current = job;
    setGpuSyncState({ key: rangeKey, status: 'syncing', detail: 'Đang căn lời theo giọng hát…' });
    if (manual) setCaptionStatus('⚡ Đang tự căn chữ khớp theo giọng hát…');

    try {
      const snapshot = customLines;
      const payloadLines = customLines.map(item => ({ ...item, time: shiftTime(item.time) }));
      let res = await api.alignCaptions(first, last, payloadLines, job.id);
      const deadline = Date.now() + 135000;
      let stage;
      while (res?.alignmentPending && Date.now() < deadline && isCurrent()) {
        if (res.stage !== stage) {
          stage = res.stage;
          const detail = stage === 'cpu' ? 'Đang căn lời theo giọng hát bằng CPU…' : 'Đang đối chiếu lời với giọng hát…';
          setGpuSyncState({ key: rangeKey, status: 'syncing', detail });
          setCaptionStatus(detail);
        }
        await new Promise(resolve => setTimeout(resolve, 1500));
        if (!isCurrent() || editRevision !== timingEditRevision.current) break;
        res = await api.captionSyncStatus(job.id);
      }
      if (!isCurrent()) return false;
      if (res?.alignmentPending) {
        res = { aligned: false, timedOut: true, reason: 'Khớp phụ đề quá thời gian. Hãy chọn đoạn ngắn hơn rồi thử lại.' };
      }

      if (res?.pendingAudio) {
        gpuSyncRef.current = '';
        const message = res.reason || 'Đang tải bản thu để căn phụ đề. Hãy thử lại khi nhạc tải xong.';
        setGpuSyncState({ key: '', status: 'idle', detail: message });
        if (manual) setStatus(message);
        return false;
      }
      if (editRevision !== timingEditRevision.current || (!manual && manualTimePinnedRef.current)) {
        const message = 'Giữ nguyên mốc bạn vừa chỉnh tay.';
        setGpuSyncState({ key: rangeKey, status: 'idle', detail: message });
        if (manual) setStatus(message);
        return false;
      }
      if (!res?.aligned || !Array.isArray(res.lines) || !res.lines.length) {
        // If local audio wasn't ready yet when this attempt started, clear gpuSyncRef so it auto-retries when timeline.wav lands!
        if (!hasLocalClip && !manual) {
          gpuSyncRef.current = '';
        }
        const msg = res?.reason || 'Giữ nguyên mốc phụ đề hiện tại.';
        setGpuSyncState({ key: (hasLocalClip || res?.timedOut) ? rangeKey : '', status: 'idle', detail: msg });
        setCaptionStatus(msg);
        if (manual) setStatus(msg);
        return;
      }

      const timeById = new Map(res.lines.filter(r => r.id && Number.isFinite(Number(r.time))).map(r => [r.id, Number(r.time)]));
      if (!res.transcribed && !snapshot.some(item => timeById.has(item.id))) {
        const message = 'Kết quả căn mốc không khớp với các dòng đang mở. Hãy bấm Tự động khớp AI để tính lại.';
        setGpuSyncState({ key: rangeKey, status: 'idle', detail: message });
        if (manual) setStatus(message);
        return false;
      }
      if (manual) manualTimePinnedRef.current = false;
      lastUntranslatedSigRef.current = '';
      lyricsEdited.current = true;
      setLineUndo(prev => [...prev, { snapshot, offset: lyricOffset }]);

      if (!res.transcribed) {
        setCustomLines(prev => prev
          .map(item => {
            const nextT = item.timingPinned ? shiftTime(item.time) : timeById.get(item.id) ?? shiftTime(item.time);
            const nk = normalizeKey(item.text);
            const mem = nk ? translationMemory.current.get(nk) : null;
            const tr = item.translation?.trim() ? item.translation : (mem?.tr || '');
            return {
              ...item,
              time: Number.isFinite(nextT) ? nextT : item.time,
              translation: tr,
              manualTranslation: Boolean(item.manualTranslation || (tr && mem?.manual))
            };
          })
          .sort((a, b) => a.time - b.time));
        setLyricOffset(0);
      } else {
        let builtLines = [];
        setCustomLines(prev => {
          const prevTrans = new Map();
          for (const item of prev) {
            const k = normalizeKey(item.text);
            if (k && item.translation?.trim()) prevTrans.set(k, { tr: item.translation, manual: item.manualTranslation });
          }
          builtLines = res.lines.map(row => {
            const nk = normalizeKey(row.text);
            const hit = prevTrans.get(nk) || (nk ? translationMemory.current.get(nk) : null);
            return {
              id: nextLineId(),
              time: Number(row.time) || 0,
              text: row.text ?? '',
              translation: row.translation || hit?.tr || '',
              manualTranslation: Boolean(row.manualTranslation || hit?.manual)
            };
          }).sort((a, b) => a.time - b.time);
          return builtLines;
        });
        setLyricOffset(0);
        if (res.originalVietnamese) {
          setCaptions(prev => ({ ...(prev || {}), captionRange: [first, last], originalVietnamese: true }));
        } else if (!originalVietnamese) {
          const needTr = builtLines.some(l => l.text.trim() && !l.translation.trim() && l.time < last);
          if (needTr) {
            automaticRange.current = null;
          }
        }
      }

      const off = Number(res.offset) || 0;
      const offText = Math.abs(off) >= 0.05 ? ` (bù ${off > 0 ? '+' : ''}${off.toFixed(2)}s)` : '';
      const devText = res.device ? ` · ${res.device}` : '';
      const matched = Number(res.matchedCount) || 0;
      const summary = res.alignmentMode === 'per-line' && matched
        ? `Đã căn phụ đề theo ${matched} câu khớp giọng hát`
        : `Đã căn mốc phụ đề${offText}`;
      setGpuSyncState({ key: rangeKey, status: 'synced', detail: summary + devText });
      setCaptionError(false);
      setCaptionStatus(summary + '.');
      if (manual) setStatus(summary + '.');
      return true;
    } catch (err) {
      if (!isCurrent()) return;
      if (!hasLocalClip && !manual) {
        gpuSyncRef.current = '';
      }
      const cleanMsg = (err?.message || '').replace(/^Error invoking remote method '[^']+': Error: /, '');
      setGpuSyncState({ key: '', status: 'idle', detail: cleanMsg });
      if (manual) {
        const message = cleanMsg || 'Chưa căn khớp được bằng GPU.';
        setCaptionStatus(message);
        setStatus(message);
      }
      return false;
    } finally {
      if (gpuSyncInFlightRef.current === job) gpuSyncInFlightRef.current = null;
    }
  }

  function loadCaptions(source, translationOnly = false) {
    const range = cut(setCaptionStatus);
    if (!range || recordingMissing) return;
    const requestKey = JSON.stringify([rangeRevision.current, range, source, translationOnly]);
    if (captionRequest.current?.key === requestKey) return captionRequest.current.promise;
    if (pending.current) {
      setStatus('Đang có tác vụ khác. Hãy đợi tác vụ đó hoàn tất để lấy lời.');
      return;
    }
    const revision = rangeRevision.current;
    const current = () => revision === rangeRevision.current;
    const report = message => { if (current()) { setCaptionStatus(message); setStatus(message); } };
    automaticRange.current = JSON.stringify(range);
    setCaptionTask(true);
    setCaptionError(false);
    const progress = {
      auto: 'Đang lấy lời cho đoạn đã chọn…',
      youtube: 'Đang lấy phụ đề YouTube…',
      whisper: '⚡ Đang tách giọng hát & khớp mốc từng từ bằng GPU (faster-whisper)…',
      audio: 'Đang chuẩn bị âm thanh và chép lời bằng Gemini…',
      video: 'Đang tải video và đọc chữ trong hình bằng Gemini…'
    };
    let found = false;
    const promise = act(translationOnly ? 'Đang thử dịch lại…' : progress[source], async () => {
      try {
        let data = captions;
        let lines = customLines;
        if (!translationOnly) {
          let fetchRange = range;
          let mergeMode = 'replace';
          let boundarySec = 0;
          if (source === 'auto' && customLines.some(l => l.text?.trim()) && coveredAudioSpans.current.length > 0) {
            const ov = coveredAudioSpans.current.find(([cs, ce]) => Math.max(cs, range[0]) < Math.min(ce, range[1]) - 0.5);
            if (ov) {
              const [cs, ce] = ov;
              if (range[0] >= cs - 0.5 && range[1] > ce + 0.5) {
                boundarySec = ce;
                fetchRange = [roundMark(Math.max(0, Math.min(ce - 0.15, range[1] - 1.2))), range[1]];
                mergeMode = 'append_tail';
              } else if (range[1] <= ce + 0.5 && range[0] < cs - 0.5) {
                boundarySec = cs;
                fetchRange = [range[0], roundMark(Math.max(cs + 0.15, range[0] + 1.2))];
                mergeMode = 'prepend_head';
              }
            }
          }

          const response = await api.captions(...fetchRange, source);
          if (!current()) return;
          const { lines: fetched, ...metadata } = response;
          if (metadata.captionRange && (Math.abs(metadata.captionRange[0] - fetchRange[0]) > 1.0 || Math.abs(metadata.captionRange[1] - fetchRange[1]) > 3.0)) {
            throw new Error('Phụ đề trả về sai mốc. Hãy thử lại.');
          }

          const freshRows = hydrateLinesWithMemory(makeLines(fetched, nextLineId));
          const previousRows = hydrateLinesWithMemory(customLines).map(line => ({ ...line, time: shiftTime(line.time) }));

          if (mergeMode === 'append_tail') {
            const keptHead = previousRows.filter(l => {
              const t = l.time;
              return t < fetchRange[0] + 0.05 && (Boolean(l.text?.trim()) || t < boundarySec - 0.25);
            });
            lines = [...keptHead, ...freshRows].sort((a, b) => a.time - b.time);
          } else if (mergeMode === 'prepend_head') {
            const trimmedHead = freshRows.filter(l => l.time < boundarySec - 0.05);
            const keptTail = previousRows.filter(l => l.time >= boundarySec - 0.05);
            lines = [...trimmedHead, ...keptTail].sort((a, b) => a.time - b.time);
          } else {
            const preservedOutside = previousRows.filter(l => {
              const t = l.time;
              return t < range[0] - 0.35 || t > range[1] + 0.35;
            });
            lines = [...preservedOutside, ...freshRows].sort((a, b) => a.time - b.time);
          }

          if (freshRows.some(line => line.text.trim())) recordCoveredSpan(fetchRange[0], fetchRange[1]);
          const activeInClip = lines.filter((l, idx, arr) =>
            Boolean(l.text?.trim()) && l.time < range[1] &&
            (arr[idx + 1] ? arr[idx + 1].time : Infinity) > range[0]
          );
          data = {
            ...metadata,
            captionRange: range,
            needsTranslation: !metadata.originalVietnamese && activeInClip.some(line => !line.translation.trim())
          };
          lyricsEdited.current = false;
          editedRanges.current.delete(JSON.stringify(range));
          setCaptions(data);
          setLineUndo([]);
          setCustomLines(lines);
          if (metadata.gpuAligned) {
            const rKey = `${range[0]}-${range[1]}`;
            const off = Number(metadata.gpuOffset) || 0;
            const offTxt = Math.abs(off) >= 0.05 ? ` (bù ${off > 0 ? '+' : ''}${off.toFixed(2)}s)` : ' (chuẩn từng câu)';
            gpuSyncRef.current = rKey;
            setGpuSyncState({ key: rKey, status: 'synced', detail: `⚡ Đã tự khớp giọng GPU${offTxt}` });
          }
          setLyricOffset(0);
          setSelectedLineIndex(0);
        }
        const count = lines.filter(line => line.text.trim()).length;
        const offset = translationOnly ? lyricOffset : 0;
        const needsTranslation = !data?.originalVietnamese && lines.some((line, index) =>
          line.text.trim() && !line.translation.trim() && line.time + offset < range[1] &&
          (lines[index + 1]?.time ?? Infinity) + offset > range[0]);
        const translated = !needsTranslation || await translateRange(...range, lines, report, false, data, offset);
        if (!current()) return;
        setCaptions(previous => ({ ...previous, needsTranslation: !translated }));
        found = count > 0;
        if (!needsTranslation) {
          report(found ? `✓ Đã cập nhật ${count} dòng phụ đề cho đoạn này.` : 'Chưa tìm thấy lời có mốc cho đoạn đã chọn. Bạn có thể đổi đoạn hoặc dán lời.');
        }
      } catch (error) {
        if (current()) setCaptionError(true);
        throw error;
      } finally {
        if (current()) setCaptionTask(false);
      }
    }, report).then(() => found).finally(() => {
      if (captionRequest.current?.key === requestKey) {
        captionRequest.current = null;
        setCaptionTask(false);
      }
    });
    captionRequest.current = { key: requestKey, promise };
    return promise;
  }

  function swapPronouns() {
    const range = cut();
    if (!range) return;
    act('Đang đối chiếu cách xưng hô…', async () => {
      const changed = await api.translate(...range, {}, true, lyricOffset, toPayloadLines(), captionsMatch ? captions : null);
      if (!changed.length) {
        setStatus('Chưa tìm thấy chỗ xưng hô anh hoặc em đủ rõ để đổi.');
        return;
      }
      setCustomLines(previous => previous.map(item => {
        const hit = changed.find(c => c.time === shiftTime(item.time));
        return hit ? { ...item, translation: hit.text, manualTranslation: true } : item;
      }));
      setStatus(`Đã đổi đại từ ở ${changed.length} dòng phụ đề.`);
    });
  }

  function buildExportOptions(includeSnapshot = false) {
    const title = displayTitle.trim() || segment.title;
    const artist = displayArtist.trim() || segment.artist;
    const customVideoInp = document.getElementById('nle-f-title');
    const outputBaseName = (customVideoInp?.value || '').trim();
    const payload = audioOnly ? [] : toPayloadLines();
    return {
      title,
      artist,
      outputBaseName,
      subtitleMode: originalVietnamese ? 'vi_only' : subtitleMode,
      originalVietnamese,
      fontSize,
      fontFamily,
      subtitlePosition,
      showSubtitleProgress,
      fadeAudio,
      exportMode,
      playbackSpeed,
      theme,
      backgroundImage,
      saveSrt,
      customLines: payload,
      captionRecording: payload.some(line => line.text?.trim())
        ? { youtubeId: segment.youtubeId || '', recordingUrl: segment.recordingUrl || '' }
        : null,
      allowEmptyCaptions: audioOnly,
      captions: !audioOnly && captionsMatch ? { ...captions, originalVietnamese } : (originalVietnamese ? { originalVietnamese: true } : null),
      draft: {
        track,
        segment,
        start,
        end,
        lyricOffset,
        displayTitle: title,
        displayArtist: artist,
        tiktokCaption,
        subtitleMode,
        fontSize,
        fontFamily,
        subtitlePosition,
        showSubtitleProgress,
        theme,
        backgroundImage,
        fadeAudio,
        exportMode,
        playbackSpeed,
        saveSrt,
        customLines,
        captions,
        manualRange
      },
      ...(includeSnapshot && {
        segmentSnapshot: {
          title: segment.title,
          artist: segment.artist,
          lines: segment.lines,
          source: segment.source,
          audioSource: segment.audioSource,
          duration: segment.duration,
          youtubeId: segment.youtubeId,
          recordingUrl: segment.recordingUrl,
          sourceUrl: segment.sourceUrl || track?.sourceUrl,
          lookupUrl: segment.lookupUrl || track?.lookupUrl,
          originalVietnamese: segment.originalVietnamese
        }
      })
    };
  }

  function exportResult(output, item) {
    const { options } = item;
    const source = options.segmentSnapshot || {};
    const sourceLabel = source.source === 'local'
      ? 'Tệp trên máy'
      : source.audioSource === 'soundcloud' || source.recordingUrl
        ? 'SoundCloud'
        : source.youtubeId
          ? 'YouTube'
          : output.sourceLabel || '';
    return { ...output, start: item.start, end: item.end, title: item.title, artist: item.artist,
      theme: options.theme, backgroundImage: options.backgroundImage,
      sourceLabel,
      tiktokCaption: options.draft?.tiktokCaption ?? makeTikTokCaption(item.title, item.artist) };
  }

  async function renderExport(item, offset) {
    const job = { ...item, requestId: crypto.randomUUID(), percent: 0, stage: 'prepare' };
    exportJob.current = job;
    setActiveExport(job);
    try {
      return await api.export(item.start, item.end, {}, offset, { ...item.options, exportRequestId: job.requestId });
    } catch (error) {
      if (!job.cancellation || !(await job.cancellation)) throw error;
      return null;
    } finally {
      exportJob.current = null;
      setActiveExport(null);
    }
  }

  function cancelExport() {
    const job = exportJob.current;
    if (!job || job.cancellation) return;
    job.cancellation = api.cancelTask(true).then(() => true, () => {
      job.cancellation = null;
      setStatus('Không hủy được mục đang xuất.');
      return false;
    });
  }

  function toggleExportPause() {
    pauseAfterExport.current = !pauseAfterExport.current;
    setQueuePaused(pauseAfterExport.current);
  }

  function exportVideo() {
    if (exportBlockedReason) {
      setStatus(exportBlockedReason);
      return;
    }
    const range = cut();
    if (!range || (!canExportRemoteDraft && !audioOnly && !excerpt.some(line => line.text.trim()))) {
      if (range) setStatus('Đoạn xuất cần có lời kèm mốc.');
      return;
    }
    const options = buildExportOptions(false);
    player.current?.pause();
    clearClip();
    setResult(null);
    const message = canExportRemoteDraft && !recording ? 'Đang tìm bản thu…' :
      audioOnly || originalVietnamese ? 'Đang dựng MP4…' : 'Đang rà bản dịch và dựng MP4…';
    navigate(2);
    act(message, async () => {
      const item = { id: crypto.randomUUID(), title: options.title, artist: options.artist,
        start: range[0], end: range[1], options, single: true };
      const output = await renderExport(item, lyricOffset);
      if (!output) {
        setStatus('Đã hủy xuất video.');
        return;
      }
      if (output.reviewedTranslations?.length) {
        setCustomLines(previous => previous.map(item => {
          if (item.manualTranslation) return item;
          const hit = output.reviewedTranslations.find(r => r.time === shiftTime(item.time));
          return hit ? { ...item, translation: hit.text } : item;
        }));
      }
      setResult(exportResult(output, item));
      setCompletedExports(prev => [...prev, { ...item, done: true, name: output.name }]);
      setStatus(output.warning || (output.reviewedTranslations?.length
        ? 'Đã xuất video và cập nhật bản dịch sau khi rà.' : 'Đã xuất video.'));
      setLibrary(await api.library());
      refreshSyncState();
    });
  }

  function enqueueExport() {
    if (exportBlocked) return;
    const range = cut();
    if (!range || (!audioOnly && !excerpt.some(line => line.text.trim()))) {
      if (range) setStatus('Đoạn xuất cần có lời kèm mốc.');
      return;
    }
    const options = buildExportOptions(true);
    act('', async () => {
      options.recordingToken = await api.queueRecording();
      const id = crypto.randomUUID();
      setQueue(prev => [...prev, { id, title: options.title, artist: options.artist, start: range[0], end: range[1], options }]);
      setStatus(`Đã đưa "${options.title}" vào danh sách chờ (${queue.length + 1} bài).`);
    });
  }

  function relinkQueueRecording(item) {
    act('Chọn lại tệp nhạc cho mục chờ…', async () => {
      const token = await api.queueRecording(true);
      if (token) {
        setQueue(prev => prev.map(row => row.id === item.id
          ? { ...row, recordingMissing: false, options: { ...row.options, recordingToken: token } } : row));
        setStatus('Đã liên kết lại tệp nhạc.');
      } else setStatus('');
    });
  }

  function runQueue() {
    const items = queue.filter(item => !item.recordingMissing);
    if (!items.length || pending.current) return;
    pauseAfterExport.current = false;
    setQueuePaused(false);
    navigate(2);
    act(`Đang xuất danh sách chờ (1/${items.length}): ${items[0].title}…`, async () => {
      const sequence = actSeq.current;
      const failed = [];
      const warnings = [];
      let succeeded = 0;
      let canceled = 0;
      let i = 0;
      while (i < items.length && !pauseAfterExport.current) {
        const item = items[i];
        setStatus(`Đang xuất danh sách chờ (${i + 1}/${items.length}): ${item.title}…`);
        try {
          const output = await renderExport(item, 0);
          if (sequence !== actSeq.current) return;
          if (output) {
            setQueue(prev => prev.filter(q => q.id !== item.id));
            succeeded++;
            setResult(exportResult(output, item));
            setCompletedExports(prev => [...prev, { ...item, done: true, name: output.name }]);
            if (output.warning) warnings.push(`${item.title} — ${output.warning}`);
          } else {
            canceled++;
            break;
          }
        } catch (err) {
          if (sequence !== actSeq.current) return;
          const error = (err?.message || 'Không xuất được video.').replace(/^Error invoking remote method '[^']+': Error: /, '');
          const missingRecording = /Chọn lại tệp nhạc/.test(error);
          setQueue(prev => prev.map(row => row.id === item.id
            ? { ...row, error, recordingMissing: missingRecording } : row));
          if (missingRecording) break;
          failed.push(item.title);
          console.error('[queue] failed:', item.title, err);
        }
        if (sequence !== actSeq.current) return;
        i++;
      }
      const summary = `Đã xuất ${succeeded}/${items.length} video.`;
      setStatus([summary, pauseAfterExport.current ? 'Đã tạm dừng hàng đợi.' : '',
        canceled ? `Đã hủy ${canceled} mục.` : '', failed.length ? `Lỗi: ${failed.join(', ')}.` : '', ...warnings].filter(Boolean).join(' '));
      if (succeeded) {
        setLibrary(await api.library());
        refreshSyncState();
      }
    });
  }

  const canAutoResolveRecording = Boolean(
    recordingMissing && segment?.source !== 'local' &&
    (segment?.lookupUrl || segment?.sourceUrl || track?.lookupUrl || track?.sourceUrl ||
      (segment?.title && segment?.artist) || (track?.title && track?.artist))
  );
  const audioOnly = Boolean(segment?.youtubeId || segment?.recordingUrl || (segment?.source === 'local' && !recordingMissing)) &&
    !customLines.some(line => line.text.trim());
  const syncingExportRange = !audioOnly && gpuSyncState.status === 'syncing' &&
    gpuSyncState.key === `${Number(start)}-${Number(end)}`;
  const exportBlocked = Boolean(segment?.isTourDemo) || busy || draggingRange || !validRange || syncingExportRange ||
    (!audioOnly && (captionsStale || captionError || captions?.needsTranslation)) ||
    (recordingMissing && !canAutoResolveRecording);
  const canExportRemoteDraft = Boolean(segment && reopenedDraftSegment.current === segment &&
    segment.source !== 'local' && segment.title?.trim() && segment.artist?.trim());
  let exportBlockedReason = '';
  if (segment?.isTourDemo) exportBlockedReason = 'Đang tải nguồn nhạc thật cho bài mẫu A Thousand Years (hoặc hãy chọn 1 bài hát bất kỳ)…';
  else if (busy) exportBlockedReason = 'Đang xử lý tác vụ khác.';
  else if (draggingRange) exportBlockedReason = 'Thả tay kéo để chốt đoạn xuất.';
  else if (!validRange) exportBlockedReason = rangeMessage;
  else if (syncingExportRange) exportBlockedReason = 'Đang căn phụ đề cho đoạn xuất…';
  else if (!canExportRemoteDraft && exportBlocked) {
    exportBlockedReason = recordingMissing && !canAutoResolveRecording
      ? 'Cần bản thu để xuất video.' : 'Phụ đề hoặc bản dịch của đoạn này chưa sẵn sàng.';
  }
  const excerpt = useMemo(() => customLines.filter((line, index, lines) =>
    (Boolean(line.text?.trim()) || Boolean(line.translation?.trim()) || Boolean(line.isUserAdded)) &&
    shiftTime(line.time) < Number(end) &&
    (lines[index + 1] ? shiftTime(lines[index + 1].time) : Infinity) > Number(start)), [customLines, start, end, lyricOffset]);

  const subtitleCatalog = useMemo(() => {
    const rawCatalog = customLines.some(l => l?.text?.trim() || l?.translation?.trim() || l?.isUserAdded)
      ? customLines
      : ((Array.isArray(fullLyrics?.lines) && fullLyrics.lines.length)
          ? fullLyrics.lines
          : (Array.isArray(segment?.lines) ? segment.lines : []));
    return rawCatalog
      .map(l => ({
        id: l.id || '',
        time: Math.max(0, Math.round(((Number(l.time) || 0) + (Number(lyricOffset) || 0)) * 1000) / 1000),
        text: String(l.text || '').trim(),
        translation: String(l.translation || '').trim(),
      }))
      .sort((a, b) => a.time - b.time);
  }, [customLines, fullLyrics, segment, lyricOffset]);

  useLayoutEffect(() => {
    if (step !== 1 || libraryView) return;
    window.__NLE_FULL_SUBS__ = subtitleCatalog;
    window.__nleEnhanceStep2?.();
  }, [step, libraryView, subtitleCatalog, start, end, busy, queue.length, exportBlocked, exportBlockedReason, displayTitle, displayArtist]);

  useEffect(() => {
    if (step !== 1 || libraryView || busy || draggingRange || !segment || segment.isTourDemo || recordingMissing) return;
    const first = Number(start);
    const last = Number(end);
    if (!validRange) return;
    const range = JSON.stringify([first, last]);
    const masterCatalog = (Array.isArray(segment?.lines) && segment.lines.some(l => l?.text?.trim()))
      ? segment.lines
      : ((Array.isArray(fullLyrics?.lines) && fullLyrics.lines.some(l => l?.text?.trim())) ? fullLyrics.lines : null);
    const hasMasterLyrics = Boolean(masterCatalog);

    if (hasMasterLyrics && !customLines.some(l => l?.text?.trim())) {
      setCustomLines(hydrateLinesWithMemory(makeLines(masterCatalog, nextLineId)));
      return;
    }

    const needsCaptions = !isSpanCovered(first, last) && !excerpt.some(line => line.text.trim());
    const untranslatedRows = originalVietnamese
      ? []
      : excerpt.filter(line => line.text.trim() && !line.manualTranslation && !line.translation.trim());
    const hasUntranslatedInClip = untranslatedRows.length > 0;
    const untranslatedSig = `${range}|${untranslatedRows.map(l => l.text.trim()).join('||')}`;

    if (needsCaptions) {
      if (automaticRange.current === range) return;
    } else if (hasUntranslatedInClip) {
      if (captionError || lastUntranslatedSigRef.current === untranslatedSig) return;
    } else {
      return;
    }

    const revision = rangeRevision.current;
    const delayMs = hasUntranslatedInClip ? 35 : (automaticRange.current === null ? 55 : 260);
    const timer = setTimeout(() => {
      if (pending.current || captionRequest.current || window.__NLE_TRANSLATING__ ||
          gpuSyncInFlightRef.current || revision !== rangeRevision.current) return;
      if (needsCaptions) {
        loadCaptions('auto', false);
      } else {
        automaticRange.current = range;
        lastUntranslatedSigRef.current = untranslatedSig;
        const reportBoth = msg => { setCaptionStatus(msg); setStatus(msg); };
        window.__NLE_TRANSLATING__ = true;
        window.dispatchEvent(new CustomEvent('nle-translate-state', { detail: { busy: true } }));
        translateRange(first, last, customLines, reportBoth, false, captions)
          .then(applied => {
            if (!applied || revision !== rangeRevision.current) return;
            setCaptionError(false);
            setCaptions(prev => ({
              ...(prev || { originalVietnamese: false }),
              captionRange: [first, last],
              needsTranslation: false
            }));
          })
          .catch(err => {
            if (revision !== rangeRevision.current) return;
            lastUntranslatedSigRef.current = '';
            setCaptionError(true);
            const msg = (err?.message || '').replace(/^Error invoking remote method '[^']+': Error: /, '');
            if (msg) reportBoth(msg);
          })
          .finally(() => {
            window.__NLE_TRANSLATING__ = false;
            window.dispatchEvent(new CustomEvent('nle-translate-state', { detail: { busy: false } }));
          });
      }
    }, delayMs);
    return () => clearTimeout(timer);
  }, [step, libraryView, busy, draggingRange, segment, fullLyrics, fullRecording?.url, customLines, excerpt.length, captionError, start, end, captions, manualRange, recordingMissing, validRange]);

  useEffect(() => {
    if (step !== 1 || libraryView || busy || segment?.isTourDemo || segment?.preparedLyrics ||
        !fullRecording?.url || !validRange || captionTask || draggingRange || recordingMissing) return;
    if (!excerpt.length || captions?.captionSource === 'whisper') return;
    if (hasHallucinationSpam(excerpt)) {
      automaticRange.current = null;
      setCustomLines([]);
      setCaptions(null);
      return;
    }
    if (manualTimePinnedRef.current) return;
    const words = excerpt.filter(line => line.text.trim());
    if (!words.length || (captionsMatch && captions?.gpuAligned)) return;
    const rangeKey = `${Number(start)}-${Number(end)}`;
    if (gpuSyncRef.current === rangeKey) return;
    const waitMs = 650;
    const timer = setTimeout(() => {
      if (gpuSyncRef.current !== rangeKey && !manualTimePinnedRef.current &&
          !pending.current && !captionRequest.current && !window.__NLE_TRANSLATING__) {
        runGpuSync(false);
      }
    }, waitMs);
    return () => clearTimeout(timer);
  }, [step, libraryView, busy, segment?.preparedLyrics, fullRecording?.url, validRange, start, end, excerpt, captionsMatch, captions?.captionSource, captions?.gpuAligned, captionTask, draggingRange, recordingMissing]);

  useEffect(() => {
    if (step !== 1) return;
    let current = true;
    api.posterBackground(theme, backgroundImage).then(url => {
      if (current) setPosterBackground(url);
    }).catch(() => {
      if (current) setPosterBackground('');
    });
    return () => { current = false; };
  }, [step, theme, backgroundImage]);

  function readFullClock(time, activate = true) {
    if (activate) {
      activePlayer.current = 'full';
      player.current?.pause();
    }
    if (activePlayer.current === 'full') {
      const audio = fullPlayer.current;
      const last = Number(end);
      if (fullCutPlayback.current && audio && !audio.paused && time >= last) {
        time = loopCut ? Number(start) : last;
        if (!loopCut) audio.pause();
        audio.currentTime = time;
      }
      requestedSongTime.current = time;
      setFullPosition(time);
    }
  }

  const mediaClock = useMemo(() => clipClock(clip), [clip]);
  const songPosition = position * playbackSpeed;
  const currentMark = () => {
    const useFull = activePlayer.current === 'full';
    const audio = useFull ? fullPlayer.current : player.current;
    if (audio?.readyState > 0 && !audio.seeking && !audio.paused) {
      return useFull ? audio.currentTime : toSongTime(mediaClock, audio.currentTime);
    }
    return requestedSongTime.current ?? fullPosition ?? (Number(start) + songPosition);
  };
  const cutStart = Number(start);
  const cutEnd = Number(end);
  const clipDuration = Math.max((cutEnd - cutStart) / playbackSpeed, 0);
  const cutReady = Boolean(clip && validRange && !cutError && coversRange(mediaClock, cutStart, cutEnd));

  function readCutClock(audio) {
    if (!cutReady || activePlayer.current !== 'clip') return;
    const absolute = Math.max(cutStart, Math.min(cutEnd, toSongTime(mediaClock, audio.currentTime)));
    requestedSongTime.current = absolute;
    setPosition((absolute - cutStart) / playbackSpeed);
  }

  function finishCut(audio) {
    if (loopCut) {
      audio.currentTime = toMediaTime(mediaClock, cutStart);
      if (audio.paused) audio.play().catch(() => setCutError(true));
    } else {
      audio.pause();
      audio.currentTime = toMediaTime(mediaClock, cutEnd);
    }
    readCutClock(audio);
  }

  function watchCut(audio) {
    if (!cutReady || activePlayer.current !== 'clip') return;
    if (!audio.paused && toSongTime(mediaClock, audio.currentTime) >= cutEnd) finishCut(audio);
    else readCutClock(audio);
  }

  useEffect(() => {
    if (player.current) {
      player.current.volume = previewVolume;
      player.current.playbackRate = playbackSpeed / mediaClock.rate;
      if (!cutReady) player.current.pause();
    }
    if (fullPlayer.current) fullPlayer.current.volume = previewVolume;
  }, [previewVolume, clip, fullDuration, playbackSpeed, mediaClock, cutReady]);

  useEffect(() => {
    if (step !== 1 || libraryView || busy) return;
    function onKeyDown(event) {
      if (event.target?.closest?.('input, textarea, select, dialog, audio, .timeline-panel')) return;
      if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
        if (!player.current && !fullPlayer.current) return;
        event.preventDefault();
        const delta = event.code === 'ArrowRight' ? 1 : -1;
        seekPreview(currentMark() + delta * playbackSpeed);
      } else if (event.key?.toLowerCase() === 'm') {
        if ((!player.current && !fullPlayer.current) || !excerpt.length) return;
        event.preventDefault();
        const target = excerpt[selectedLineIndex] || excerpt[0];
        if (!target) return;
        const rawTime = Math.max(0, Math.round((currentMark() - lyricOffset) * 1000) / 1000);
        shiftSingleLine(target.id, rawTime);
        setSelectedLineIndex(prev => Math.min(excerpt.length - 1, prev + 1));
      } else if (event.key === '[') {
        event.preventDefault();
        adjustRange('start', currentMark());
      } else if (event.key === ']') {
        event.preventDefault();
        adjustRange('end', currentMark());
      } else if ((event.ctrlKey || event.metaKey) && event.key?.toLowerCase() === 'z') {
        if (lineUndo.length) {
          event.preventDefault();
          undoLineEdit();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step, libraryView, busy, clip, cutReady, mediaClock, excerpt, selectedLineIndex, start, end, position, fullPosition, playbackSpeed, lyricOffset, lineUndo.length]);

  const playTime = fullPosition ?? (Number(start) + songPosition);
  const inSelection = playTime >= Number(start) && playTime < Number(end);
  const useFullLyrics = (!inSelection || !customLines.length) && Boolean(fullLyrics?.lines?.length);
  const playingLines = useFullLyrics ? fullLyrics.lines : customLines;
  const lineTime = shiftTime;
  const currentIdx = playingLines.findLastIndex(line => lineTime(line.time) <= playTime + 0.000001);
  const playingLine = playingLines[currentIdx];
  const currentLine = playingLine?.text.trim() ? playingLine : null;
  window.__nlePreviewClock = () => ({
    time: playTime, duration: fullDuration,
    lineId: currentLine?.id || '', cueTime: currentLine ? lineTime(currentLine.time) : null
  });
  const nextLine = playingLines[currentIdx + 1];
  const lineStart = currentLine ? lineTime(currentLine.time) : 0;
  const limit = useFullLyrics ? fullDuration : Number(end);
  const lineEnd = nextLine ? Math.min(limit, lineTime(nextLine.time)) : limit;
  const usingFullPlayer = fullPosition !== null;
  const clockLower = Math.max(playingLine ? lineTime(playingLine.time) : 0, inSelection ? cutStart : playTime >= cutEnd ? cutEnd : 0);
  const clockUpper = Math.min(nextLine ? lineTime(nextLine.time) : Infinity, inSelection ? cutEnd : playTime < cutStart ? cutStart : Infinity);

  useLayoutEffect(() => {
    if (step !== 1 || libraryView) return;
    const audio = usingFullPlayer ? fullPlayer.current : player.current;
    const bar = showSubtitleProgress ? sweepBar.current : null;
    let frame;
    let crossedBoundary = false;
    let waiting = false;
    const events = ['playing', 'pause', 'seeking', 'seeked', 'ratechange', 'ended', 'waiting', 'timeupdate'];

    function paint() {
      const time = audio && audio.readyState > 0
        ? (usingFullPlayer ? audio.currentTime : toSongTime(mediaClock, audio.currentTime)) : currentMark();
      if (bar) {
        const fill = Math.max(0, Math.min(1, (time - lineStart) / Math.max(.001, lineEnd - lineStart)));
        bar.style.transform = 'scaleX(' + fill + ')';
      }
      const outsideCue = time < clockLower || time >= clockUpper;
      if (!outsideCue) crossedBoundary = false;
      if (audio && outsideCue && !crossedBoundary && activePlayer.current === (usingFullPlayer ? 'full' : 'clip')) {
        crossedBoundary = true;
        if (usingFullPlayer) readFullClock(time, false);
        else watchCut(audio);
      }
    }

    function tick() {
      paint();
      if (audio && !audio.paused && !audio.ended && !audio.seeking && !waiting) {
        frame = requestAnimationFrame(tick);
      }
    }

    function sync(event) {
      if (event?.type === 'waiting') waiting = true;
      if (event?.type === 'playing' || event?.type === 'seeked') waiting = false;
      cancelAnimationFrame(frame);
      tick();
    }

    sync();
    events.forEach(event => audio?.addEventListener(event, sync));
    return () => {
      cancelAnimationFrame(frame);
      events.forEach(event => audio?.removeEventListener(event, sync));
    };
  }, [showSubtitleProgress, step, libraryView, clip, fullRecording?.url, usingFullPlayer, currentLine, lineStart, lineEnd,
    clockLower, clockUpper, cutStart, cutEnd, clipDuration, playbackSpeed, mediaClock, loopCut, cutReady]);
  useEffect(() => {
    const source = fullRecording?.recordingSource;
    if (!source || !segment) return;
    if ((segment.youtubeId || '') === source.youtubeId && (segment.recordingUrl || '') === source.recordingUrl) return;
    rangeRevision.current++;
    const preserveEditedLyrics = lyricsEdited.current && customLines.some(line => line.isUserAdded) ||
      manualTimePinnedRef.current || lyricOffset !== 0;
    coveredAudioSpans.current = [];
    automaticRange.current = null;
    gpuSyncRef.current = '';
    clearClip();
    setFullLyrics(null);
    setCaptions(null);
    setCaptionError(preserveEditedLyrics);
    if (!preserveEditedLyrics) {
      setCustomLines([]);
      setLyricOffset(0);
      setLineUndo([]);
    }
    setGpuSyncState({ key: '', status: 'idle', detail: '' });
    setSegment(previous => ({ ...previous, ...source, lines: [], preparedLyrics: false }));
    setStatus(preserveEditedLyrics
      ? 'Đã chuyển bản thu và giữ lời bạn sửa. Hãy bấm Tự động khớp AI để căn lại mốc.'
      : 'Đã chuyển bản thu. Đang nạp lời đúng với âm thanh hiện tại…');
  }, [fullRecording, segment]);

  const showOriginal = useFullLyrics || subtitleMode === 'bilingual' || originalVietnamese;

  const videoTitle = file => file.name.replace(/(?: - (?:VHS|Tiktok Music|Tiktok))?(?: - co nhac)?\.mp4$/i, '');
  const isFilePosted = file => Boolean(postedMap[file.name.replace(/(?: - co nhac)?\.mp4$/i, '')]);
  const filteredLibrary = library.filter(file => {
    const matchesText = !libQuery.trim() || file.name.toLowerCase().includes(libQuery.trim().toLowerCase());
    if (!matchesText) return false;
    if (libFilter === 'posted') return isFilePosted(file);
    if (libFilter === 'unposted') return !isFilePosted(file);
    if (libFilter === 'audio') return /co nhac/i.test(file.name);
    if (libFilter === 'silent') return !/co nhac/i.test(file.name);
    if (libFilter === 'draft') return Boolean(file.hasDraft);
    return true;
  });

  const filteredSearchTracks = React.useMemo(() => {
    const order = { spotify: 0, youtube: 1, soundcloud: 2 };
    let list = [...tracks].sort((a, b) => (order[a.source] ?? 9) - (order[b.source] ?? 9));
    if (searchSourceFilter !== 'all') list = list.filter(s => s.source === searchSourceFilter);
    if (hideLongRemix) list = list.filter(s => !(s.duration > 480));
    if (!showDoneSearch) list = list.filter(s => !isSongDone(s));
    if (dedupeResults) {
      const seen = new Set();
      list = list.filter(s => {
        const key = normalizeKey(cleanSongTitle(s.source === 'youtube' ? (s.videoTitle || s.title) : s.title, s.artist) + ' ' + (s.artist || ''));
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    return list;
  }, [tracks, searchSourceFilter, hideLongRemix, showDoneSearch, dedupeResults, doneKeySet]);

  const itunesMarkets = [...new Set((discoveryBySource.itunes || []).map(s => s.chart?.market).filter(Boolean))];
  const longLineCount = excerpt.filter(l => isLineTooLong(l.text) || (!originalVietnamese && isLineTooLong(l.translation))).length;
  const rangeStatusText = recordingMissing
    ? (canAutoResolveRecording ? 'Bản nháp sẽ tự tìm lại bản thu khi xuất.' : 'Chọn lại tệp nhạc của bản nháp.')
    : invalidRange ? rangeMessage
    : captionStatus || (captionsStale && validRange ? 'Đang chờ phụ đề khớp với hai mốc mới.' : '');
  const rangeStatusTone = classifyStatusTone(rangeStatusText, {
    forceError: invalidRange || captionError || (recordingMissing && !canAutoResolveRecording),
    isBusy: busy || captionTask
  });
  const isTranslatingNow = Boolean((busy || captionTask) && !originalVietnamese && /đang\s+(?:dịch|thử\s+dịch)/i.test(captionStatus || status));
  const subtitleLiveMsg = captionStatus || (isTranslatingNow ? status : '') || (invalidRange ? rangeMessage : '');
  const subtitleLiveTone = classifyStatusTone(subtitleLiveMsg, {
    forceError: invalidRange || captionError,
    isBusy: busy || captionTask
  });
  const saveCover = payload => act('Đang xuất ảnh bìa 9:16…', async () => {
    const res = await api.exportCover(payload);
    setStatus('Đã lưu ảnh bìa: ' + (res.name || 'PNG'));
  });
  const exportCoverForFile = file => act('Đang xuất ảnh bìa 9:16…', async () => {
    const raw = videoTitle(file);
    const sep = raw.lastIndexOf(' - ');
    const fallbackTitle = sep > 0 ? raw.slice(0, sep).trim() : raw;
    const fallbackArtist = sep > 0 ? raw.slice(sep + 3).trim() : '';
    let payload = { title: fallbackTitle, artist: fallbackArtist, theme: 'classic', outputName: raw + ' - Bia.png' };
    if (file.hasDraft) {
      try {
        const d = await api.loadDraft(file.name);
        payload = {
          title: d.displayTitle || d.segment?.title || fallbackTitle,
          artist: d.displayArtist || d.segment?.artist || fallbackArtist,
          theme: d.theme || 'classic',
          backgroundImage: d.backgroundImage || '',
          outputName: (d.displayTitle || raw) + ' - Bia.png'
        };
      } catch {}
    }
    const res = await api.exportCover(payload);
    setStatus('Đã lưu ảnh bìa: ' + (res.name || 'PNG'));
  });
  const tiktokCaption = editedTikTokCaption ?? makeTikTokCaption(displayTitle.trim() || segment?.title || '', displayArtist.trim() || segment?.artist || '');
  const copyExportText = (text, message) =>
    navigator.clipboard.writeText(text)
      .then(() => setStatus(message))
      .catch(() => setStatus('Không chép được vào bộ nhớ tạm.'));
  const copyTikTokCaption = caption => copyExportText(caption, 'Đã chép mô tả TikTok.');
  const runOutputAction = async action => {
    try { await action(); }
    catch (error) { setStatus((error?.message || 'Không mở được tệp.').replace(/^Error invoking remote method '[^']+': Error: /, '')); }
  };
  const copyCaptionForFile = async file => {
    const raw = videoTitle(file);
    const sep = raw.lastIndexOf(' - ');
    if (file.hasDraft) {
      try {
        const d = await api.loadDraft(file.name);
        return copyTikTokCaption(d.tiktokCaption ?? makeTikTokCaption(d.displayTitle || d.segment?.title || raw, d.displayArtist || d.segment?.artist || ''));
      } catch {}
    }
    copyTikTokCaption(makeTikTokCaption(sep > 0 ? raw.slice(0, sep) : raw, sep > 0 ? raw.slice(sep + 3) : ''));
  };
  const openDraft = file => act('Đang nạp bản nháp…', async () => {
    const d = await api.resumeDraft(file.name);
    player.current?.pause();
    clearClip();
    resetRangeMode();
    const savedCaptionsMatch = d.captions?.captionRange?.[0] === Number(d.start) &&
      d.captions?.captionRange?.[1] === Number(d.end);
    const draftLines = Array.isArray(d.customLines) ? d.customLines : d.segment?.lines || [];
    const draftStart = Number(d.start);
    const draftEnd = Number(d.end);
    const draftHasLyrics = draftLines.some((line, index) => line.text?.trim() &&
      line.time + (Number(d.lyricOffset) || 0) < draftEnd &&
      (draftLines[index + 1]?.time ?? Infinity) + (Number(d.lyricOffset) || 0) > draftStart);
    if (draftHasLyrics && (savedCaptionsMatch || !d.captions)) {
      recordCoveredSpan(draftStart, draftEnd);
      automaticRange.current = JSON.stringify([draftStart, draftEnd]);
    }
    setCaptions(d.captions || null);
    setManualRange(d.manualRange === true);
    setRecording(d.recording);
    setRecordingMissing(d.recordingMissing);
    setTrack(d.track || null);
    reopenedDraftSegment.current = d.segment;
    setSegment(d.segment);
    setStart(String(d.start ?? ''));
    setEnd(String(d.end ?? ''));
    setLyricOffset(Number(d.lyricOffset) || 0);
    setDisplayTitle(d.displayTitle || d.segment?.title || '');
    setEditedTikTokCaption(typeof d.tiktokCaption === 'string' ? d.tiktokCaption : null);
    setDisplayArtist(d.displayArtist || d.segment?.artist || '');
    setSubtitleMode(d.subtitleMode || 'bilingual');
    setFontSize(readFontSize(d));
    setFontFamily(readFontFamily(d));
    setSubtitlePosition(d.subtitlePosition || 'bottom');
    setTheme(d.theme || 'classic');
    setBackgroundImage(d.backgroundImage || '');
    setShowSubtitleProgress(d.showSubtitleProgress !== false);
    setBackgroundPreviewUrl(d.backgroundPreviewUrl || '');
    setFadeAudio(d.fadeAudio !== false);
    setExportMode(d.exportMode || 'both');
    setPlaybackSpeed([0.85, 1, 1.15].includes(Number(d.playbackSpeed)) ? Number(d.playbackSpeed) : 1);
    setSaveSrt(Boolean(d.saveSrt));
    setSelectedLineIndex(0);
    lyricsEdited.current = Array.isArray(d.customLines);
    setCustomLines(draftLines.map(line => ({
      ...line, id: nextLineId(), text: line.text ?? '', translation: line.translation ?? ''
    })));
    navigate(1);
    setStatus('Đã mở lại bản nháp để chỉnh sửa.');
  });
  const playVideo = file => act('Đang mở video xem thử…', async () => {
    setPlaying({ name: file.name, url: await api.videoUrl(file.name), title: videoTitle(file) });
    setStatus('');
  });
  const deleteVideo = file => {
    if (!window.confirm(`Bạn có chắc muốn xóa video "${videoTitle(file)}"?`)) return;
    act('Đang xóa video…', async () => {
      const updated = await api.deleteVideo(file.name);
      setLibrary(updated);
      if (playing?.name === file.name) setPlaying(null);
      setStatus('Đã xóa video.');
    });
  };

  // === Interactive Tour Stage Sync & Instant Playable Demo Song ("A Thousand Years - Christina Perri") ===
  const demoLoadingRef = useRef(false);
  const demoBlobUrlRef = useRef('');
  const segmentRef = useRef(null);
  segmentRef.current = segment;

  useTourDemoSong({ segment: typeof segment !== 'undefined' ? segment : undefined, recording: typeof recording !== 'undefined' ? recording : undefined, setLibraryView: typeof setLibraryView !== 'undefined' ? setLibraryView : undefined, setStep: typeof setStep !== 'undefined' ? setStep : undefined, setTrack: typeof setTrack !== 'undefined' ? setTrack : undefined, setRecordings: typeof setRecordings !== 'undefined' ? setRecordings : undefined, setRecording: typeof setRecording !== 'undefined' ? setRecording : undefined, setDisplayTitle: typeof setDisplayTitle !== 'undefined' ? setDisplayTitle : undefined, setDisplayArtist: typeof setDisplayArtist !== 'undefined' ? setDisplayArtist : undefined, setStart: typeof setStart !== 'undefined' ? setStart : undefined, setEnd: typeof setEnd !== 'undefined' ? setEnd : undefined, setSegment: typeof setSegment !== 'undefined' ? setSegment : undefined, setFullLyrics: typeof setFullLyrics !== 'undefined' ? setFullLyrics : undefined, setCustomLines: typeof setCustomLines !== 'undefined' ? setCustomLines : undefined, setCaptions: typeof setCaptions !== 'undefined' ? setCaptions : undefined, setCaptionError: typeof setCaptionError !== 'undefined' ? setCaptionError : undefined, setCaptionStatus: typeof setCaptionStatus !== 'undefined' ? setCaptionStatus : undefined, setStatus: typeof setStatus !== 'undefined' ? setStatus : undefined, translationMemory: typeof translationMemory !== 'undefined' ? translationMemory : undefined, normalizeKey: typeof normalizeKey !== 'undefined' ? normalizeKey : undefined, extraAudioSetters: [], demoObjSetters: [typeof setBackgroundImage !== 'undefined' ? setBackgroundImage : undefined, typeof setResult !== 'undefined' ? setResult : undefined], demoArrSetters: [], demoBoolSetters: [typeof setCaptionTask !== 'undefined' ? setCaptionTask : undefined] }, typeof chooseSong === 'function' ? chooseSong : undefined);
  useEffect(() => {
    function getInstantDemoWavUrl() {
      if (demoBlobUrlRef.current) return demoBlobUrlRef.current;
      const sampleRate = 8000;
      const durationSec = 96;
      const numSamples = sampleRate * durationSec;
      const buffer = new ArrayBuffer(44 + numSamples * 2);
      const view = new DataView(buffer);
      const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + numSamples * 2, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, 'data');
      view.setUint32(40, numSamples * 2, true);

      const chordRoots = [233.08, 174.61, 196.00, 311.13];
      const beatDur = 0.65;
      for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const beatIdx = Math.floor(t / beatDur);
        const beatPhase = (t % beatDur) / beatDur;
        const chordIdx = Math.floor(beatIdx / 6) % chordRoots.length;
        const root = chordRoots[chordIdx];
        const arpMult = [1, 1.25, 1.5, 2, 1.5, 1.25][beatIdx % 6];
        const freq = root * arpMult;

        const noteEnv = Math.exp(-3.4 * beatPhase) * (1 - Math.exp(-65 * beatPhase));
        const isChorus = (t >= 47.5 && t <= 75.5);
        const sectionGain = isChorus ? 0.78 : (t < 8 ? 0.25 + 0.05 * t : 0.44);
        const phraseMod = 0.62 + 0.38 * Math.abs(Math.sin(t * 1.85) * Math.cos(t * 0.73));

        const sig = (
          0.68 * Math.sin(2 * Math.PI * freq * t) +
          0.22 * Math.sin(4 * Math.PI * freq * t) +
          0.10 * Math.sin(2 * Math.PI * (root * 0.5) * t)
        ) * noteEnv * sectionGain * phraseMod;

        const pcm = Math.max(-32767, Math.min(32767, Math.round(sig * 26000)));
        view.setInt16(44 + i * 2, pcm, true);
      }

      const blob = new Blob([buffer], { type: 'audio/wav' });
      demoBlobUrlRef.current = URL.createObjectURL(blob);
      return demoBlobUrlRef.current;
    }

    const DEMO_LYRICS = [
      { time: 21.5, text: 'Heart beats fast', translation: 'Tim đập thật nhanh' },
      { time: 25.2, text: 'Colors and promises', translation: 'Sắc màu và những lời hứa' },
      { time: 29.4, text: 'How to be brave?', translation: 'Làm sao để đủ can đảm đây?' },
      { time: 33.0, text: 'How can I love when I am afraid to fall?', translation: 'Sao có thể yêu khi lòng còn sợ vấp ngã?' },
      { time: 40.5, text: 'But watching you stand alone', translation: 'Nhưng khi nhìn anh đứng lẻ loi một mình' },
      { time: 44.6, text: 'All of my doubt suddenly goes away somehow', translation: 'Mọi hoài nghi trong em bỗng tan biến tự lúc nào' },
      { time: 48.5, text: 'One step closer', translation: 'Tiến thêm một bước gần hơn' },
      { time: 52.3, text: 'I have died every day waiting for you', translation: 'Em như lặng chết từng ngày để chờ đợi anh' },
      { time: 58.6, text: "Darling, don't be afraid, I have loved you", translation: 'Người yêu ơi đừng sợ nhé, em đã yêu anh' },
      { time: 64.2, text: 'For a thousand years', translation: 'Suốt một ngàn năm qua' },
      { time: 68.5, text: "I'll love you for a thousand more", translation: 'Và sẽ còn yêu anh thêm ngàn năm sau nữa' },
      { time: 77.0, text: 'Time stands still', translation: 'Thời gian như ngừng trôi' },
      { time: 80.8, text: 'Beauty in all she is', translation: 'Vẻ đẹp trong từng khoảnh khắc' }
    ];

    const onTourStageSync = async ev => {
      const targetStage = Number(ev?.detail?.stageIdx ?? -1);
      if (targetStage === 0) {
        setLibraryView(false);
        setStep(0);
        return;
      }
      if (targetStage === 1 || targetStage === 2) {
        setLibraryView(false);
        const curSeg = segmentRef.current;
        const hasRealLoadedSong = Boolean(
          curSeg && !curSeg.isTourDemo &&
          (clip?.url || curSeg.youtubeId || curSeg.recordingUrl || (curSeg.source === 'local' && recording))
        );
        if (hasRealLoadedSong) {
          (window.__TT_TOUR_STAGE3__ ? undefined : setStep(1));
          return;
        }
        if (curSeg?.isTourDemo && clip?.url) {
          (window.__TT_TOUR_STAGE3__ ? undefined : setStep(1));
        } else {
          const wavUrl = getInstantDemoWavUrl();
          const demoTitle = 'A Thousand Years';
          const demoArtist = 'Christina Perri';
          const demoStart = 48.0;
          const demoEnd = 74.5;
          const demoDuration = 96;

          player.current?.pause();
          clearClip();
          resetRangeMode();

          const seededLines = DEMO_LYRICS.map((row, idx) => ({
            id: 'demo-aty-' + idx,
            time: row.time,
            text: row.text,
            translation: row.translation,
            manualTranslation: true
          }));
          for (const row of DEMO_LYRICS) {
            const nk = normalizeKey(row.text);
            if (nk) translationMemory.current.set(nk, { tr: row.translation, manual: true });
          }
          coveredAudioSpans.current = [[0, 86400]];
          automaticRange.current = JSON.stringify([demoStart, demoEnd]);

          const demoSeg = {
            id: 'tour-demo-a-thousand-years',
            isTourDemo: true,
            title: demoTitle,
            artist: demoArtist,
            duration: demoDuration,
            start: demoStart,
            end: demoEnd,
            suggested: true,
            originalVietnamese: false,
            source: 'tour-demo',
            lines: DEMO_LYRICS
          };
          segmentRef.current = demoSeg;

          setTrack({ title: demoTitle, artist: demoArtist, duration: demoDuration });
          setRecording('');
          setDisplayTitle(demoTitle);
          setEditedTikTokCaption(null);
          setDisplayArtist(demoArtist);
          setStart(String(demoStart));
          setEnd(String(demoEnd));
          setFullDuration(demoDuration);
          setClip({ url: wavUrl, duration: demoDuration, wave: '', streaming: false, isDemoSynth: true });
          setSegment(demoSeg);
          setFullLyrics({ lines: DEMO_LYRICS, originalVietnamese: false });
          setCustomLines(seededLines);
          setCaptions({ originalVietnamese: false, captionRange: [demoStart, demoEnd], needsTranslation: false });
          setCaptionError(false);
          setCaptionStatus('🎵 Bài mẫu A Thousand Years (kéo 2 đầu thanh xanh hoặc bấm Phím cách (Space) nghe thử — đang tải bản hát thật ở nền…)');
          setStatus('🎵 Đã mở bài mẫu A Thousand Years — đang tải nguồn nhạc giọng hát thật ở nền…');
          (window.__TT_TOUR_STAGE3__ ? undefined : setStep(1));
        }

        if (demoLoadingRef.current || pending.current) return;
        demoLoadingRef.current = true;
        try {
          const found = await api.search('A Thousand Years Christina Perri');
          if (!segmentRef.current?.isTourDemo || pending.current) return;

          const list = Array.isArray(found?.results) ? found.results
            : (Array.isArray(found?.tracks) ? found.tracks : (Array.isArray(found) ? found : []));
          const matching = list.filter(t => /thousand\s+years/i.test(t?.title || t?.videoTitle || ''));
          const pool = matching.length ? matching : list;
          const bestTrack =
            pool.find(t => (t?.youtubeId || t?.audioSource === 'soundcloud') && /perri/i.test(t?.artist || '') && (!t?.duration || (t.duration >= 240 && t.duration <= 340))) ||
            pool.find(t => t?.youtubeId || t?.audioSource === 'soundcloud') ||
            pool[0];
          if (!bestTrack || pending.current || !segmentRef.current?.isTourDemo) return;

          const realSeg = await api.segment(bestTrack);
          if (!realSeg || !segmentRef.current?.isTourDemo) return;

          const demoTitle = 'A Thousand Years';
          const demoArtist = 'Christina Perri';
          const demoStart = 48.0;
          const demoEnd = 74.5;

          player.current?.pause();
          clearClip();
          resetRangeMode();

          for (const row of DEMO_LYRICS) {
            const nk = normalizeKey(row.text);
            if (nk) translationMemory.current.set(nk, { tr: row.translation, manual: false });
          }

          segmentRef.current = realSeg;
          setTrack(bestTrack);
          if (Array.isArray(realSeg.lines) && realSeg.lines.some(l => l?.text?.trim())) {
            coveredAudioSpans.current = [[0, Math.max(realSeg.duration || 0, 86400)]];
            setCustomLines(hydrateLinesWithMemory(makeLines(realSeg.lines, nextLineId)));
          } else {
            setCustomLines(hydrateLinesWithMemory(makeLines(DEMO_LYRICS, nextLineId)));
          }
          setDisplayTitle(cleanSongTitle(realSeg.title || demoTitle, realSeg.artist || demoArtist));
          setEditedTikTokCaption(null);
          setDisplayArtist(realSeg.artist || demoArtist);
          setLyricOffset(0);
          setSelectedLineIndex(0);
          setRecording('');
          setSegment(realSeg);
          if (realSeg.duration > 0) setFullDuration(realSeg.duration);

          const first = realSeg.savedPreview?.start ??
            ((Number.isFinite(realSeg.start) && Number.isFinite(realSeg.end) && realSeg.end > realSeg.start + 4)
              ? roundMark(realSeg.start) : demoStart);
          const last = realSeg.savedPreview?.end ??
            ((Number.isFinite(realSeg.end) && realSeg.end > first + 4)
              ? roundMark(realSeg.end) : Math.min(realSeg.duration || demoEnd, demoEnd));
          setStart(String(first));
          setEnd(String(last));
          setCaptionStatus('✓ Đã nạp bản thu thật A Thousand Years — Christina Perri!');
          setStatus('✓ Đã sẵn sàng bản thu thật A Thousand Years — Christina Perri.');
        } catch {
          if (segmentRef.current?.isTourDemo) {
            setCaptionStatus('🎵 Bài mẫu minh họa: A Thousand Years — bấm Phím cách (Space) nghe thử hoặc kéo 2 đầu thanh xanh để cắt đoạn');
          }
        } finally {
          demoLoadingRef.current = false;
        }
      }
    };

    window.addEventListener('tiktok-tour-sync-stage-legacy-off', onTourStageSync);
    return () => window.removeEventListener('tiktok-tour-sync-stage-legacy-off', onTourStageSync);
  }, [segment, recording, clip]);
  return <main className="app" data-workspace-step={step} data-workspace-library={libraryView ? '1' : '0'}>
    <search className="search-row unified-header glass">
      <button type="button" className="brand-badge brand-btn" onClick={() => { abortActiveWork(); clearClip(); setSearchResults(null); setSearchNotice(''); setQuery(''); navigate(0); }}>♫ Tiktok Music</button>
      <form className="search compact-search" onSubmit={event => {
        event.preventDefault();
        if (!composingQuery) search(query);
      }} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setSearchFocused(false);
          setActiveSuggestion(-1);
        }
      }}>
        <label htmlFor="query" className="sr">Tên bài hát, nghệ sĩ hoặc link SoundCloud, Spotify, YouTube</label>
        <input id="query" name="query" type="search" spellCheck={false} placeholder="Tìm bài hát, ca sĩ hoặc dán đường dẫn..." required maxLength={2048}
          role="combobox" aria-autocomplete="list" aria-expanded={showSuggestions}
          aria-controls={showSuggestions ? 'music-suggestions' : undefined}
          aria-activedescendant={showSuggestions && typedSuggestions[activeSuggestion] ? 'music-suggestion-' + activeSuggestion : undefined}
          value={query} onFocus={() => setSearchFocused(true)} onChange={changeQuery} onKeyDown={handleSearchKey}
          onCompositionStart={() => { setComposingQuery(true); setActiveSuggestion(-1); }}
          onCompositionEnd={() => setComposingQuery(false)} autoComplete="off" enterKeyHint="search" />
        {query && <button className="search-clear" type="button" aria-label="Xóa từ khóa" onClick={() => {
          setQuery(''); setSearchResults(null); setSearchNotice(''); setSuggestions(null);
        }}>×</button>}
        <button className="icon search-submit" type="submit" aria-label="Tìm bài hát" title="Tìm bài hát" disabled={busy}/>
        {showSuggestions && <div className="search-suggestions">
          <div className="suggestion-head" aria-hidden="true"><strong>Gợi ý từ iTunes</strong></div>
          <div id="music-suggestions" role="listbox" aria-label="Bài hát gợi ý">
            {typedSuggestions.map((song, index) => <div className="suggestion-item" key={song.title + ' · ' + song.artist}
              id={'music-suggestion-' + index} role="option" aria-selected={index === activeSuggestion}
              onMouseDown={event => event.preventDefault()} onClick={() => chooseSuggestion(song)}>
              {song.title}<small>{song.artist}</small>
            </div>)}
          </div>
        </div>}
        {searchFocused && !query.trim() && (recentQueries.length > 0 || discovery?.length > 0) && <div className="search-suggestions">
          {recentQueries.length > 0 && <section><div className="suggestion-head"><strong>Tìm gần đây</strong><button type="button" onMouseDown={event => event.preventDefault()} onClick={clearRecentQueries}>Xóa</button></div>
            {recentQueries.map(item => <button className="suggestion-item" type="button" key={item} onMouseDown={event => event.preventDefault()} onClick={() => { setQuery(item); setSuggestions(null); setSearchFocused(false); search(item); }}>{item}</button>)}</section>}
          {discovery?.length > 0 && <section><div className="suggestion-head"><strong>Bài hát gợi ý</strong></div>
            {discovery.slice(0, 25).map(item => <button className="suggestion-item" type="button" key={item.catalogId || item.title} onMouseDown={event => event.preventDefault()} onClick={() => { const term = `${item.title} - ${item.artist}`; setQuery(term); setSuggestions(null); setSearchFocused(false); search(term); }}>{item.title}<small>{item.artist}</small></button>)}</section>}
        </div>}
      </form>
      <nav className="inline-steps" aria-label="Các bước tạo video">
        {steps.map((label, index) => {
          const canJump = index !== 1 || Boolean(segment);
          const pillDisabled = index === 0 ? (busy && step === 2) : ((busy && !captionTask) || !canJump);
          return <button key={label} type="button" className="step-pill" data-workspace-goto={index}
            aria-current={!libraryView && index === step ? 'step' : undefined}
            disabled={pillDisabled}
            onClick={() => goToWorkspaceStep(index)}>
            {index + 1} · {label}
          </button>;
        })}
      </nav>
      <div className="header-right-actions">
        <button className={'action nav-lib-btn' + (libraryView ? ' is-active' : '')} type="button" disabled={busy && !captionTask}
          onClick={() => { if (captionTask) abortActiveWork(); setLibraryView(v => !v); setStatus(''); refreshSyncState(); }}>▤ Video đã xuất</button>
        <button className="action" type="button" disabled={busy} onClick={() => openLocalAudio()}>Mở tệp nhạc</button>
        <HeaderUpdateButton busy={busy} />
        <HelpGuide busy={busy} />
        <Settings busy={busy} onModelChange={nextModel => {
          if (step === 1 && segment && !originalVietnamese) {
            automaticRange.current = null;
            setCaptionError(false);
            const first = Number(start), last = Number(end);
            if (validRange && !pending.current && customLines.some(l => l.text.trim() && !l.manualTranslation)) {
              const linesForTr = customLines.map(item => item.manualTranslation ? item : { ...item, translation: '' });
              automaticRange.current = JSON.stringify([first, last]);
              const reportModelTr = msg => { setCaptionStatus(msg); setStatus(msg); };
              act(`Đang dịch lời sang tiếng Việt (${nextModel})…`, async () => {
                try {
                  await translateRange(first, last, linesForTr, reportModelTr, true);
                  setCaptionError(false);
                  setCaptions(prev => prev?.needsTranslation ? { ...prev, needsTranslation: false } : prev);
                } catch (err) {
                  setCaptionError(true);
                  throw err;
                }
              }, reportModelTr);
            }
          }
        }} onPickFolder={() => act('', async () => {
          const directory = await api.pickClipCache();
          if (directory) { setStatus('Thư mục lưu đoạn nhạc đã chọn · ' + directory); refreshSyncState(); }
        })}/>
      </div>
    </search>
    <section className="workspace glass">
      <h1 className="sr" tabIndex={-1} ref={heading}>{libraryView ? 'Video đã xuất' : step === 0 ? searched ? 'Kết quả tìm kiếm' : 'Khám phá bài hát' : steps[step]}</h1>
      {!libraryView && step === 0 && <>
        <WelcomeTipBanner />
        {!searched && <div className="chart-filters unified-filter-bar">
          <div className="chart-tabs" role="group" aria-label="Nền tảng">
            <button type="button" className={chartPlatform === 'all' ? 'active' : ''} aria-pressed={chartPlatform === 'all'} onClick={() => setChartPlatform('all')}>Tất cả</button>
            {discoverySources.map(source => <button type="button" key={source} className={chartPlatform === source ? 'active' : ''}
              aria-pressed={chartPlatform === source} onClick={() => setChartPlatform(source)}>{platformLabels[source]}</button>)}
          </div>
          <div className="filter-bar-right">
            {itunesMarkets.length > 1 && <label className="market-select">Khu vực nhạc:
              <select value={chartMarket} onChange={e => setChartMarket(e.target.value)}>
                {itunesMarkets.map(opt => <option key={opt} value={opt}>{_TT_MARKET_NAMES[opt] || opt}</option>)}
              </select>
            </label>}
            <label className="switch-label">
              <input type="checkbox" checked={hideDoneDiscovery} onChange={e => setHideDoneDiscovery(e.target.checked)} />
              <span>Ẩn bài đã dựng</span>
            </label>
          </div>
        </div>}
        {searched && <div className="unified-filter-bar search-filter-bar">
          <div className="chart-tabs">
            <button type="button" className="back-discover-btn" onClick={() => { setSearchResults(null); setSearchNotice(''); setQuery(''); }}>← Khám phá</button>
            {[['all', 'Tất cả'], ['spotify', 'Spotify'], ['youtube', 'YouTube'], ['soundcloud', 'SoundCloud']].map(([id, label]) =>
              <button key={id} type="button" className={searchSourceFilter === id ? 'active' : ''} onClick={() => setSearchSourceFilter(id)}>{label}</button>
            )}
          </div>
          <div className="filter-bar-right">
            <label className="switch-label"><input type="checkbox" checked={hideLongRemix} onChange={e => setHideLongRemix(e.target.checked)} /><span>Ẩn remix &gt; 8 phút</span></label>
            <label className="switch-label"><input type="checkbox" checked={dedupeResults} onChange={e => setDedupeResults(e.target.checked)} /><span>Gộp bài trùng</span></label>
            <label className="switch-label"><input type="checkbox" checked={showDoneSearch} onChange={e => setShowDoneSearch(e.target.checked)} /><span>Hiện bài đã làm</span></label>
          </div>
        </div>}
        <div role="status">{searched && searchNotice && <p className="secondary">{searchNotice}</p>}
          {spotifyRetry && <p className="secondary">{spotifyRetry.message}</p>}
        </div>
        {spotifyRetry && <button className="action" type="button" disabled={busy}
          onClick={() => select(spotifyRetry.song)}>Thử lại</button>}
        {searched && filteredSearchTracks.length > 0 && <div className="search-results-list">
          {filteredSearchTracks.map((song, index) => {
            const done = isSongDone(song);
            return <button className="chart-row" type="button" key={song.source + ':' + (song.source === 'spotify' ? song.sourceUrl : song.url || song.sourceUrl || index)} disabled={busy} onClick={() => select(song)}>
              <Cover track={song}/><span><strong>{song.source === 'youtube' ? song.videoTitle || song.title : song.title}</strong><small>{song.artist}{song.duration > 0 && ' · ' + formatTime(song.duration)}</small><em>{platformLabels[song.source]}</em></span>
              <div className="row-right-meta">
                {done && <span className="done-badge">✓ Đã dựng</span>}
                <i>{song.source === 'spotify' ? 'Chọn bài' : 'Chọn'}</i>
              </div>
            </button>;
          })}
        </div>}
        {searched && !filteredSearchTracks.length && <div className="empty-search">
          <strong>{tracks.length > 0 ? `Tìm thấy ${tracks.length} bài nhưng đang ẩn bởi bộ lọc` : (searchNotice ? 'Chưa có kết quả để chọn' : 'Chưa tìm thấy bài phù hợp')}</strong>
          <p>{tracks.length > 0 ? 'Bấm nút bên dưới để hiện toàn bộ kết quả vừa tìm được.' : 'Thử tìm tên bài kèm nghệ sĩ hoặc dán đường dẫn YouTube / Spotify / SoundCloud.'}</p>
          {tracks.length > 0 && <div className="controls"><button type="button" className="action mini primary" onClick={() => { setSearchSourceFilter('all'); setHideLongRemix(false); setShowDoneSearch(true); }}>Hiện tất cả {tracks.length} kết quả</button></div>}
        </div>}
        {!searched && <div className="discovery-layout">
          <div className={'chart-sections three-col' + (chartPlatform === 'all' ? '' : ' single-source')}>
            {visibleSources.map(source => <DiscoveryPanel key={source} source={source} songs={discoveryBySource[source]}
              market={chartMarket} expanded={chartPlatform !== 'all'} hideDone={hideDoneDiscovery} isDone={isSongDone}
              onExpand={() => setChartPlatform(chartPlatform === 'all' ? source : 'all')} busy={busy} onSelect={select}/>)}
          </div>
        </div>}
        {!searched && chartPlatform === 'all' && !discoveryPending && !chartTracks.length && <section className="discovery-fallback">
          <h2>Bài hát gợi ý</h2>
          <div className="search-results-list">
            {fallbackTracks.map(song => <button className="chart-row" type="button" key={song.title + song.artist} disabled={busy} onClick={() => select(song)}>
              <Cover track={song}/><span><strong>{song.title}</strong><small>{song.artist}</small></span><i>Chọn</i>
            </button>)}
          </div>
        </section>}
        <div className="home-footer">
          <div className="home-recent">
            <strong>Video gần đây</strong>
            {library.slice(0, 3).map(file => <div key={file.name} className="recent-chip">
              <span>{videoTitle(file)}</span>
              <button className="action mini" type="button" disabled={busy} onClick={() => playVideo(file)}>Xem</button>
              {file.hasDraft && <button className="action mini" type="button" disabled={busy} onClick={() => openDraft(file)}>Sửa</button>}
            </div>)}
            {!library.length && <span className="secondary">Chưa có video nào.</span>}
          </div>
          <div className="home-queue-summary">
            <span className="sync-badge">{driveSynced ? '☁ Sao lưu Google Drive' : 'Lưu cục bộ'}</span>
            {queue.length > 0 && <>
              <span className="queue-count-pill">Danh sách chờ ({queue.length} bài)</span>
              <button className="action mini primary" type="button" disabled={busy || queue.every(item => item.recordingMissing)} onClick={runQueue}>Xuất tất cả</button>
            </>}
          </div>
        </div>
      </>}
      {libraryView && <section aria-label="Thư viện video">
        <div className="lib-toolbar">
          <input type="search" placeholder="Tìm tên video…" value={libQuery} onChange={e => setLibQuery(e.target.value)} />
          <div className="option-group">
            {libraryFilters.map(([id, label]) => <button key={id} type="button"
              className={'action mini' + (libFilter === id ? ' active-pill' : '')}
              onClick={() => setLibFilter(id)}>{label}</button>)}
          </div>
          <div className="lib-toolbar-right">
            <span className="sync-badge">{driveSynced ? '☁ Sao lưu Google Drive' : 'Lưu cục bộ'}</span>
            <button className="action mini" type="button" disabled={busy} onClick={() => act('', api.openOutputFolder)}>Mở thư mục video</button>
          </div>
        </div>
        {!filteredLibrary.length && <p className="secondary">Chưa có video phù hợp.</p>}
        {filteredLibrary.map(file => {
          const posted = isFilePosted(file);
          return <div key={file.name} className="output">
            <img src="TiktokPoster.png" alt=""/>
            <div className="output-info">
              <strong>{videoTitle(file)}</strong>
              <span className="output-tag">{/co nhac/i.test(file.name) ? 'Có nhạc' : 'Không tiếng'}</span>
            </div>
            <button type="button" className={'posted-pill ' + (posted ? 'is-posted' : 'is-unposted')}
              onClick={() => togglePosted(file)} title="Bấm để đổi trạng thái đăng TikTok">
              {posted ? '✓ Đã đăng' : '● Chưa đăng'}
            </button>
            <div className="output-actions">
              <button className="action mini" type="button" disabled={busy} onClick={() => playVideo(file)}>Xem thử</button>
              {file.hasDraft && <button className="action mini" type="button" disabled={busy} onClick={() => openDraft(file)}>Sửa lại</button>}
              <button className="action mini" type="button" disabled={busy} onClick={() => copyCaptionForFile(file)}>Chép lời đăng</button>
              {file.hasNotes && <button className="action mini" type="button" disabled={busy} onClick={() => act('', () => api.openNotes(file.name))}>Mở mốc (.txt)</button>}
              <button className="action mini" type="button" disabled={busy} onClick={() => exportCoverForFile(file)}>Ảnh bìa</button>
              <button className="action mini" type="button" disabled={busy} onClick={() => act('', () => api.openVideo(file.name))}>Mở ngoài</button>
              <button className="action mini danger" type="button" disabled={busy} onClick={() => deleteVideo(file)}>Xóa</button>
            </div>
          </div>;
        })}
      </section>}
      {!libraryView && step === 1 && <div className="detail preview">
        {clip && <audio key={clip.url} ref={player} className="sr" preload="auto" src={clip.url}
          onLoadedMetadata={event => {
            const audio = event.currentTarget;
            const queued = playWhenLoaded.current;
            setCutError(false);
            if (queued?.url !== clip.url) return;
            if (queued.revision !== rangeRevision.current) {
              playWhenLoaded.current = null;
              return;
            }
            const target = currentMark();
            const time = target >= cutStart && target < cutEnd ? target : cutStart;
            playAt(audio, toMediaTime(mediaClock, time), playbackSpeed / mediaClock.rate).then(playing => {
              if (!audio.isConnected || playWhenLoaded.current !== queued) return;
              playWhenLoaded.current = null;
              if (queued.revision !== rangeRevision.current) return;
              setStatus(playing ? '' : 'Không phát được đoạn cắt. Hãy thử lại hoặc chọn bản thu khác.');
              setCutError(!playing);
            });
          }}
          onPlay={() => {
            setCutPlaying(true);
            activePlayer.current = 'clip';
            setFullPosition(null);
            fullPlayer.current?.pause();
          }}
          onPause={() => setCutPlaying(false)}
          onEnded={event => {
            setCutPlaying(false);
            if (cutReady && activePlayer.current === 'clip') finishCut(event.currentTarget);
          }}
          onTimeUpdate={event => watchCut(event.currentTarget)}
          onError={() => {
            setCutError(true);
            if (playWhenLoaded.current?.url === clip.url) {
              playWhenLoaded.current = null;
              setStatus('Không mở được đoạn âm thanh. Hãy thử lại hoặc chọn bản thu khác.');
            }
          }} />}
        <RecordingTimeline key={timelineVersion} demoUrl={segment?.isTourDemo ? (clip?.url || '') : ''} start={start} end={end} duration={fullDuration}
          onDuration={setFullDuration} recording={fullRecording} onRecording={setFullRecording} onCommit={commitManualRange} onDragging={setDraggingRange}
          disabled={rangeBusy} unavailable={recordingMissing} player={fullPlayer}
          onClock={readFullClock} requestedSongTime={requestedSongTime} speed={playbackSpeed}
          visualizerAudio={cutPlaying ? player : fullPlayer}
          visualizerPlaying={cutPlaying || fullPlaying}
          fullPlaying={fullPlaying}
          onFullPlaying={setFullPlaying} onPlayWhole={() => { fullCutPlayback.current = false; }}
          volume={previewVolume}
          onVolume={setPreviewVolume}
          clipControls={<div className="clip-bar-controls">
            <button type="button" className={'action mini clip-play-btn' + (cutPlaying ? ' primary' : '')} disabled={recordingMissing || !validRange} onClick={() => window.__nleTogglePlayback()}>
              {cutPlaying ? '⏸ Tạm dừng' : '▶ Nghe đoạn cắt'}
            </button>
            <span className="clip-clock">{formatFixedMark(position)} / {formatFixedMark(clipDuration)}</span>
            <button type="button" className={'action mini loop-btn' + (loopCut ? ' is-on' : '')} onClick={() => setLoopCut(v => !v)} title="Tự phát lặp lại đoạn đang chọn">
              ⟳ Phát lặp lại
            </button>
            {cutError && clip && <button type="button" className="action mini danger" onClick={() => { player.current?.load(); setCutError(false); setStatus('Đang thử phát lại đoạn nhạc…'); }}>Thử lại</button>}
            {cutError && <button type="button" className="action mini" disabled={busy || draggingRange} onClick={chooseRecording}>Đổi nguồn nhạc…</button>}
          </div>}>
          <button className="action mini" disabled={busy || draggingRange} onClick={chooseRecording}>Đổi nguồn nhạc…</button>
          {segment.suggested && <button className="action mini" disabled={rangeBusy || draggingRange} onClick={() => window.__nleSmartChorusSuggest()}>
            Đoạn hay gợi ý · {formatTime(segment.start)}→{formatTime(segment.end)}
          </button>}
          {captionError && <button className="action mini warn-btn" disabled={busy || recordingMissing || draggingRange}
            onClick={() => loadCaptions('auto', captionsMatch && captions.needsTranslation)}>
            {captionsMatch && captions.needsTranslation ? 'Dịch lại lời' : 'Tải lời lại'}
          </button>}
        </RecordingTimeline>
        <div className="preview-art">
          <figure className={'poster theme-' + theme + (cutReady ? ' poster-clickable' : '')} data-sub-pos={subtitlePosition}
            onClick={() => window.__nleTogglePlayback()} title="Bấm để Phát / Tạm dừng đoạn đang chọn"
            style={{ '--caption-font': fontFamilies.find(([id]) => id === fontFamily)?.[1] || 'Segoe UI',
              '--caption-size': (fontSize / 10.8) + 'cqi',
              '--original-size': (Math.round(fontSize * 46 / 61) / 10.8) + 'cqi' }}>
            {(posterBackground || backgroundPreviewUrl) && <img src={posterBackground || backgroundPreviewUrl} alt=""/>}
            {cutReady && <div className={'poster-play-badge' + (cutPlaying ? ' is-playing' : '')} aria-hidden="true">
              <span>{cutPlaying ? '⏸' : '▶'}</span>
              <small>{formatFixedMark(position)}</small>
            </div>}
            <div className="poster-meta">
              <strong>{displayTitle.trim() || segment.title}</strong>
              <span>{displayArtist.trim() || segment.artist}</span>
            </div>
            {(() => {
              const activePreviewLine = currentLine;
              if (!activePreviewLine || !activePreviewLine.text?.trim()) return null;
              return <figcaption>
                {showOriginal && <span className={originalVietnamese && !useFullLyrics ? 'caption-vi' : 'caption-original'}>{activePreviewLine.text}</span>}
                {!useFullLyrics && !originalVietnamese && activePreviewLine.translation && <span className="caption-vi" lang="vi">{activePreviewLine.translation}</span>}
                {showSubtitleProgress && <i className="sweep-bar" ref={sweepBar} aria-hidden="true"/>}
              </figcaption>;
            })()}
            {showTikTokPreview && <div className="tiktok-preview" aria-label="Mô phỏng giao diện TikTok 9:16">
              <div className="tiktok-top-tabs" aria-hidden="true">
                <span>Đang theo dõi</span><b className="tt-active-tab">Đề xuất</b>
              </div>
              <div className="tiktok-bottom-scrim" aria-hidden="true" />
              <div className="tiktok-preview-caption">
                <strong className="tiktok-handle">@tiktok.music</strong>
                <div className="tiktok-caption-body">{tiktokCaption}</div>
                <div className="tiktok-music-ticker">♫ Nhạc nền — {displayTitle.trim() || segment.title}</div>
              </div>
              <div className="tiktok-preview-actions" aria-hidden="true">
                <div className="tt-avatar"><span>♫</span><i>+</i></div>
                <span><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg><small>12.4K</small></span>
                <span><svg viewBox="0 0 24 24" fill="currentColor"><path d="M20 2H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4l4 3 4-3h4a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z"/></svg><small>328</small></span>
                <span><svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/></svg><small>1.9K</small></span>
                <span><svg viewBox="0 0 24 24" fill="currentColor"><path d="M14 9V5l7 7-7 7v-4.1c-5 0-8.5 1.6-11 5.1 1-5 4-10 11-11z"/></svg><small>412</small></span>
                <div className="tt-disc"><span>♫</span></div>
              </div>
              <div className="tiktok-bottom-bar" aria-hidden="true" />
            </div>}
          </figure>
          <label className="check tiktok-preview-toggle"><input type="checkbox" checked={showTikTokPreview}
            onChange={e => setShowTikTokPreview(e.target.checked)} /> Xem thử khi đăng TikTok</label>
          <div className="theme-picker" aria-label="Mẫu nền Tiktok Music">
            <label className="theme-choice">Mẫu nền
              <select value={theme} disabled={busy} onChange={event => setTheme(event.target.value)}>
                {themes.map(([id, label]) => <option key={id} value={id}>{_TT_MARKET_NAMES[label] || label}</option>)}
              </select>
            </label>
            <button className="action mini" type="button" disabled={busy} onClick={() => act('', async () => {
              const picked = await api.pickBackground();
              if (picked) { setBackgroundImage(picked.path); setBackgroundPreviewUrl(picked.url); }
            })}>Chọn ảnh riêng…</button>
            {backgroundImage && <button className="action mini danger" type="button" disabled={busy}
              onClick={() => { setBackgroundImage(''); setBackgroundPreviewUrl(''); }}>Bỏ ảnh</button>}
          </div>
        </div>
        <section className="subtitle-editor">
          <dialog id="nle-subtitle-settings" className="nle-subtitle-settings" aria-labelledby="nle-subtitle-settings-title">
            <header className="nle-sub-settings-header">
              <h2 id="nle-subtitle-settings-title">Cài đặt phụ đề</h2>
              <button type="button" className="nle-hdr-btn" onClick={event => event.currentTarget.closest('dialog').close()}>Đóng</button>
            </header>
            <div className="nle-sub-settings-body">
          <div className="meta-edit compact-meta-edit">
            <label>Tên bài hiển thị<input type="text" maxLength={120} disabled={busy} value={displayTitle}
              onChange={e => setDisplayTitle(e.target.value)} /></label>
            <label>Tên ca sĩ hiển thị<input type="text" maxLength={120} disabled={busy} value={displayArtist}
              onChange={e => setDisplayArtist(e.target.value)} /></label>
            <button className="action mini meta-restore-btn" type="button"
              disabled={busy || (displayTitle === (segment.title || '') && displayArtist === (segment.artist || ''))}
              title="Khôi phục tên bài và ca sĩ ban đầu"
              onClick={() => { setDisplayTitle(segment.title || ''); setDisplayArtist(segment.artist || ''); }}>↺</button>
          </div>
          <section className="nle-sub-settings-section" aria-labelledby="nle-sub-appearance">
            <h3 id="nle-sub-appearance">Kiểu chữ và bố cục</h3>
            <div className="style-options">
              <div className="subtitle-options-row">
              {!originalVietnamese && <div className="option-group">
                <span className="secondary">Kiểu chữ:</span>
                {subtitleModes.map(([id, label]) => <button key={id} type="button" disabled={busy}
                  className={'action mini' + (subtitleMode === id ? ' active-pill' : '')}
                  onClick={() => setSubtitleMode(id)}>{label}</button>)}
              </div>}
              <label>Cỡ chữ
                <select value={fontSize} disabled={busy} onChange={event => setFontSize(Number(event.target.value))}>
                  {[...new Set([...fontSizes, fontSize])].sort((a, b) => a - b).map(size =>
                    <option value={size} key={size}>{size} px</option>)}
                </select>
              </label>
              <label>Phông chữ
                <select value={fontFamily} disabled={busy} onChange={event => setFontFamily(event.target.value)}>
                  {fontFamilies.map(([id, label]) => <option key={id} value={id}>{_TT_MARKET_NAMES[label] || label}</option>)}
                </select>
              </label>
              </div>
              <div className="subtitle-options-row">
              <div className="option-group">
                <span className="secondary">Vị trí chữ:</span>
                {subtitlePositions.map(([id, label]) => <button key={id} type="button" disabled={busy}
                  className={'action mini' + (subtitlePosition === id ? ' active-pill' : '')}
                  onClick={() => setSubtitlePosition(id)}>{label}</button>)}
              </div>
              <label className="check">
                <input type="checkbox" checked={showSubtitleProgress} onChange={changeSubtitleProgress} />
                Thanh tiến độ phụ đề
              </label>
              </div>
            </div>
          </section>
          <div className="lyrics-top">
            <div className="lyrics-title-wrap">
              <h3>Phụ đề</h3>
              <span className="help-tip" title="−/+ 0,1s dời từng dòng. Bấm M khi nghe để gán mốc nhanh. Ctrl+Z để hoàn tác.">?</span>
              {subtitleLiveTone !== 'empty' && <span className={'sub-live-badge tone-' + subtitleLiveTone} role="status" title={subtitleLiveMsg}>
                <StatusLeadIcon tone={subtitleLiveTone} />
                <span className="sub-live-text">{subtitleLiveMsg.replace(/^[✓⚠⚡]\s*/, '')}</span>
              </span>}
            </div>
            <div className="lyrics-head-actions">
              <button
                className={'action mini gpu-sync-btn' + (gpuSyncState.status === 'synced' && gpuSyncState.key === `${Number(start)}-${Number(end)}` ? ' is-synced' : '') + (gpuSyncState.status === 'syncing' ? ' is-syncing' : '')}
                type="button"
                disabled={gpuSyncState.status === 'syncing' || recordingMissing}
                title={gpuSyncState.detail || 'Tự động khớp mốc phụ đề theo giọng hát bằng AI theo giọng hát thật (bấm nếu muốn khớp lại sau khi chỉnh tay)'}
                onClick={() => runGpuSync(true)}>
                {gpuSyncState.status === 'syncing' ? '⚡ Tự khớp giọng hát…' :
                  (gpuSyncState.status === 'synced' && gpuSyncState.key === `${Number(start)}-${Number(end)}` ? '✓ Đã khớp giọng hát' : '⚡ Tự khớp giọng hát')}
              </button>
              {longLineCount > 0 && <button className="action mini warn-btn" type="button" disabled={busy}
                title="Căn ngắt 2 dòng tự nhiên không đứt ý (đoạn quá dài >88 ký tự mới tách mốc)" onClick={splitAllLongLines}>Căn câu dài ({longLineCount})</button>}
              <button className="action mini" type="button" disabled={busy || !lineUndo.length}
                title="Hoàn tác (Ctrl+Z)" onClick={undoLineEdit}>Hoàn tác</button>
              <button className="action mini" type="button" disabled={busy} onClick={addLineAtCurrent}>+ Thêm câu</button>
            </div>
            <details className="lyrics-tools"><summary>Công cụ phụ đề</summary>
              <div className="lyrics-sync" aria-label="Đồng bộ toàn bộ lời">
                <strong>Đồng bộ toàn bộ lời</strong>
                <button className="action mini" type="button" disabled={busy}
                  onClick={() => window.__nleAdjustLyricOffset(-0.5)}>-0.5s</button>
                <span className="secondary">Lệch: {lyricOffset > 0 ? '+' : ''}{lyricOffset}s</span>
                <button className="action mini" type="button" disabled={busy}
                  onClick={() => window.__nleAdjustLyricOffset(0.5)}>+0.5s</button>
                <button className="action mini" type="button" disabled={busy || lyricOffset === 0}
                  onClick={() => window.__nleAdjustLyricOffset(0, true)}>Đặt lại</button>
              </div>
              <div className="lyrics-content-tools" role="group" aria-label="Nội dung phụ đề">
              <button className="action mini" type="button" disabled={busy} onClick={() => { setPasteText(''); pasteDialog.current?.showModal(); }}>Dán lời…</button>
              {!originalVietnamese && <button className="action mini" type="button" disabled={busy || !excerpt.length} onClick={copyOriginalExcerpt} title="Chép toàn bộ lời gốc của đoạn đang chọn">Chép lời gốc</button>}
              {!originalVietnamese && <button className="action mini" type="button" disabled={busy || !excerpt.length} onClick={() => { setPasteTransText(excerpt.map(l => l.translation || '').join('\n').trim()); pasteTransDialog.current?.showModal(); }} title="Dán nhanh bản dịch tiếng Việt cho toàn bộ các dòng trong đoạn">Dán bản dịch…</button>}
              {!originalVietnamese && <>
                <button className="action mini" disabled={busy || !excerpt.some(line => line.text.trim())} onClick={translate}>Dịch lại</button>
                <button className="action mini" disabled={busy || !excerpt.some(line =>
                  !line.manualTranslation && /\b(?:anh|em)\b/iu.test(line.translation ?? ''))}
                  onClick={swapPronouns}>Đổi anh/em</button>
              </>}
            </div></details>
          </div>
            </div>
            <footer className="nle-sub-settings-footer">
              <button className="nle-hdr-btn" type="button" disabled={busy} onClick={saveChannelDefaults}>Lưu làm mặc định</button>
            </footer>
          </dialog>
          {excerpt.length > 0 && <div className={'lyrics-col-heads' + (originalVietnamese ? ' single-col' : '')}>
            <span>{originalVietnamese ? 'Tiếng Việt (lời gốc)' : 'Lời gốc'}</span>
            {!originalVietnamese && <span>Tiếng Việt{isTranslatingNow && <em className="col-translating-tag"><span className="status-spin-ring" aria-hidden="true" />Đang dịch…</em>}</span>}
          </div>}
          <div className="lyrics compact-lyrics" data-nle-sub-list="1">{excerpt.map((line, index) => {
            const origLong = isLineTooLong(line.text);
            const transLong = !originalVietnamese && isLineTooLong(line.translation);
            return <div key={line.id}
              data-nle-lyric-row="1"
              data-line-id={line.id}
              data-exact-sec={Math.max(0, Math.round(shiftTime(line.time) * 1000) / 1000)}
              onClick={event => {
                setSelectedLineIndex(index);
                if (!event.target.closest('button, input, textarea')) seekPreview(shiftTime(line.time));
              }}
              className={'lyric-row compact-row' + (line === currentLine ? ' active' : '') + (index === selectedLineIndex ? ' selected' : '')}>
              <div className="lyric-time-col">
                <span className="lyric-time">{formatTime(Math.max(shiftTime(line.time), Number(start)))}</span>
                <div className="line-tools">
                  <button className="action mini" type="button" disabled={busy} title="Sớm hơn 0,1 giây" aria-label="Sớm hơn 0,1 giây" onClick={() => shiftSingleLine(line.id, Math.max(0, Math.round((line.time - 0.1) * 100) / 100))}>-0.1s</button>
                  <button className="action mini" type="button" disabled={busy} title="Muộn hơn 0,1 giây" aria-label="Muộn hơn 0,1 giây" onClick={() => shiftSingleLine(line.id, Math.round((line.time + 0.1) * 100) / 100)}>+0.1s</button>
                  <button className="action mini" type="button" disabled={busy || (!clip && !fullRecording && fullPosition === null)} title="Đặt thời điểm bắt đầu dòng theo vị trí đang phát" aria-label="Gán mốc đang phát"
                    onClick={() => shiftSingleLine(line.id, currentMark() - lyricOffset)}>Chốt mốc</button>
                  <button className={'action mini' + (origLong || transLong ? ' warn-btn' : '')} type="button" disabled={busy}
                    title="Tách thành 2 câu theo ranh giới mệnh đề" aria-label="Tách câu" onClick={() => splitLine(line)}>Tách câu</button>
                  {index + 1 < excerpt.length && <button className="action mini" type="button" disabled={busy}
                    title="Gộp liền với dòng kế tiếp (dùng khi phụ đề gốc bị cắt lửng câu)" aria-label="Gộp với dòng dưới"
                    onClick={() => mergeWithNextLine(line)}>Gộp xuống ↓</button>}
                  <button className="action mini danger" type="button" disabled={busy} title="Xóa dòng phụ đề" aria-label="Xóa dòng phụ đề"
                    onClick={() => removeLine(line.id)}>Xóa</button>
                </div>
              </div>
              <div className="lyric-field">
                <textarea spellCheck={false} aria-label={originalVietnamese ? 'Tiếng Việt (lời gốc)' : 'Lời gốc'} lang={originalVietnamese ? 'vi' : undefined} rows={1} maxLength={1000} disabled={busy}
                  className={origLong ? 'too-long' : undefined}
                  value={line.text}
                  onFocus={() => { setSelectedLineIndex(index); showLine(shiftTime(line.time)); }}
                  onChange={event => editLine(line.id, 'text', event.target.value)} />
                {origLong && <span className="line-warn">Câu dài ({line.text.length})</span>}
              </div>
              {!originalVietnamese && <div className="lyric-field">
                <textarea spellCheck={false} aria-label="Tiếng Việt" lang="vi" rows={1} maxLength={1000} disabled={busy}
                  placeholder={!line.translation && isTranslatingNow ? 'Đang dịch sang tiếng Việt…' : undefined}
                  className={[transLong && 'too-long', (!line.translation && isTranslatingNow) && 'translating-box'].filter(Boolean).join(' ') || undefined}
                  value={line.translation}
                  onFocus={() => { setSelectedLineIndex(index); showLine(shiftTime(line.time)); }}
                  onChange={event => editLine(line.id, 'translation', event.target.value)} />
                {line.translationUntranslated && <span className="line-warn">Chưa dịch được · cần rà lại</span>}
                {transLong && <span className="line-warn">Câu dài ({line.translation.length})</span>}
              </div>}
            </div>;
          })}
          {!excerpt.length && <p className="secondary" role="status">
              {captionTask ? 'Đang tải phụ đề…' : 'Đoạn này chưa có lời kèm mốc.'}
            </p>}
          </div>
          <details>
            <summary>Tìm hoặc dán lời khác</summary>
            <div className="controls">
            <button className="action primary" type="button" disabled={busy} onClick={() => loadCaptions('whisper')}>⚡ Chép lời &amp; khớp mốc · AI Khớp mốc</button>
            {segment.youtubeId && !recording && <button className="action" disabled={busy}
              onClick={() => loadCaptions('youtube')}>Lấy phụ đề YouTube</button>}
            <button className="action" disabled={busy} onClick={() => loadCaptions('audio')}>Chép lời từ nhạc · Gemini</button>
            {segment.youtubeId && !recording && <button className="action" disabled={busy}
              onClick={() => loadCaptions('video')}>Đọc chữ trong video · Gemini</button>}
            </div>
            <p className="secondary">Tiktok Music tự lấy phụ đề và dịch. Khi cần nhận dạng, Gemini nhận đoạn đã chọn và có thể tính phí API.</p>
          </details>
        </section>
        <section className="export-panel"><h2>Dựng video</h2>
          <label className="tiktok-caption-editor">Lời đăng & Thẻ xu hướng (#)
            <textarea spellCheck={false} rows={4} value={tiktokCaption} disabled={busy} onChange={e => setEditedTikTokCaption(e.target.value)} />
          </label>
          <div className="caption-copy-row">
            <button className="action mini" type="button" onClick={() => copyTikTokCaption(tiktokCaption)}>Chép lời đăng</button>
            <button className="action mini" type="button" onClick={copyClipTimestamps}>Chép mốc giây ghép nhạc</button>
          </div>
          <details className="export-accordion"><summary>Chỉnh giây bắt đầu / kết thúc</summary>
          <div className="timing">
            <div className="timing-field">
              <label>Bắt đầu (giây)<input type="number" min="0" max={fullDuration || undefined} step="0.001" value={start} disabled={rangeBusy}
                aria-invalid={invalidRange || undefined} aria-describedby={invalidRange ? 'range-status' : undefined}
                onBlur={() => setRangeTouched(true)}
                onChange={event => commitManualRange(event.target.value, end)}/></label>
              <div className="mini-controls">
                <button className="action mini" type="button" disabled={rangeBusy} onClick={() => adjustRange('start', Number(start) - 0.5)}>-0.5s</button>
                <button className="action mini" type="button" disabled={rangeBusy} onClick={() => adjustRange('start', Number(start) + 0.5)}>+0.5s</button>
                <button className="action mini" type="button" disabled={rangeBusy || (!clip && fullPosition === null)} onClick={() => adjustRange('start', currentMark())}>Lấy thời điểm hiện tại</button>
              </div>
            </div>
            <div className="timing-field">
              <label>Kết thúc (giây)<input type="number" min="0" max={fullDuration || undefined} step="0.001" value={end} disabled={rangeBusy}
                aria-invalid={invalidRange || undefined} aria-describedby={invalidRange ? 'range-status' : undefined}
                onBlur={() => setRangeTouched(true)}
                onChange={event => commitManualRange(start, event.target.value)}/></label>
              <div className="mini-controls">
                <button className="action mini" type="button" disabled={rangeBusy} onClick={() => adjustRange('end', Number(end) - 0.5)}>-0.5s</button>
                <button className="action mini" type="button" disabled={rangeBusy} onClick={() => adjustRange('end', Number(end) + 0.5)}>+0.5s</button>
                <button className="action mini" type="button" disabled={rangeBusy || (!clip && fullPosition === null)} onClick={() => adjustRange('end', currentMark())}>Lấy thời điểm hiện tại</button>
              </div>
            </div>
          </div>
          </details>
          <p id="range-status" className={'range-status ' + (rangeStatusTone === 'empty' ? 'is-empty' : 'has-tone tone-' + rangeStatusTone)} role="status">
            {rangeStatusTone !== 'empty' && <>
              <StatusLeadIcon tone={rangeStatusTone} />
              <span className="range-status-text">{rangeStatusText.replace(/^[✓⚠]\s*/, '')}</span>
            </>}
          </p>
          <details className="export-accordion">
            <summary>Tùy chọn xuất: {exportMode === 'both' ? '2 bản' : exportMode === 'audio_only' ? 'Có nhạc' : 'Không tiếng'} · {playbackSpeed}x · {fadeAudio ? 'Êm đầu/cuối' : 'Không làm êm'} · {saveSrt ? 'Kèm phụ đề rời' : 'Không phụ đề rời'}</summary>
            <div className="export-opts">
              <label>Video xuất ra
                <select value={exportMode} disabled={busy} onChange={e => setExportMode(e.target.value)}>
                  {exportModes.map(([value, label]) => <option key={value} value={value}>{_TT_MARKET_NAMES[label] || label}</option>)}
                </select>
              </label>
              <label>Tốc độ phát
                <select value={playbackSpeed} disabled={busy} onChange={e => setPlaybackSpeed(Number(e.target.value))}>
                  {speedOptions.map(([value, label]) => <option key={value} value={value}>{_TT_MARKET_NAMES[label] || label}</option>)}
                </select>
              </label>
              <label className="check"><input type="checkbox" checked={fadeAudio} disabled={busy}
                onChange={e => setFadeAudio(e.target.checked)} /> Tăng dần âm lượng ở đầu, giảm dần ở cuối</label>
              <label className="check"><input type="checkbox" checked={saveSrt} disabled={busy}
                onChange={e => setSaveSrt(e.target.checked)} /> Lưu kèm tệp phụ đề (.srt)</label>
            </div>
          </details>
          {queue.length > 0 && <div className="queue-box">
            <div className="queue-head">
              <strong>Danh sách chờ ({queue.length}) · {driveSynced ? '☁ Drive' : 'Cục bộ'}</strong>
              <button className="action mini primary" type="button" disabled={busy || queue.every(item => item.recordingMissing)} onClick={runQueue}>Xuất tất cả</button>
            </div>
            {queue.map(item => <div key={item.id} className="queue-item">
              <span>{item.title} · {formatTime(item.start)}→{formatTime(item.end)}</span>
              {item.recordingMissing && <button className="action mini" type="button" disabled={busy}
                onClick={() => relinkQueueRecording(item)}>Chọn lại tệp nhạc</button>}
              <button className="action mini danger" type="button" disabled={busy}
                onClick={() => setQueue(prev => prev.filter(q => q.id !== item.id))}>×</button>
            </div>)}
          </div>}
          <div className="export-sticky-footer">
            <div className="controls">
              <SettingTip text="Lưu đoạn và thiết lập vào danh sách chờ đồng bộ Drive.">{id =>
                <button className="action" data-nle-queue-action aria-describedby={id} disabled={exportBlocked} onClick={enqueueExport}>Thêm vào danh sách chờ</button>}
              </SettingTip>
              <button className="action primary" data-nle-export-action disabled={Boolean(exportBlockedReason)} onClick={exportVideo}
                aria-describedby={exportBlockedReason ? 'export-blocked-reason' : undefined}>{audioOnly ? 'Xuất ngay (không sub)' : 'Xuất video ngay'}</button>
            </div>
            {exportBlockedReason && <p id="export-blocked-reason" className="secondary" role="status">{exportBlockedReason}</p>}
          </div>
        </section>
      </div>}
      <div className="status-bar">
        <p className={'status' + (busy && status ? ' is-busy-status' : '')} role="status">
          {busy && status && <span className="status-spin-ring" aria-hidden="true" />}
          <span>{status}</span>
        </p>
        {busy && <button className="action" type="button" onClick={() => {
          abortActiveWork();
          setCaptionStatus('');
          setStatus('');
        }}>Hủy</button>}
      </div>
    </section>
    {!libraryView && step === 2 && <ExportHub
          api={api} queue={queue} completed={completedExports} active={activeExport}
          paused={queuePaused} busy={busy} status={status} result={result}
          library={filteredLibrary.map(file => ({ ...file, title: videoTitle(file), hasAudio: /co nhac/i.test(file.name) }))}
          libraryCount={library.length} filters={libraryFilters} query={libQuery} setQuery={setLibQuery}
          filter={libFilter} setFilter={setLibFilter} runQueue={runQueue} togglePause={toggleExportPause}
          stopExport={cancelExport} clearCompleted={() => setCompletedExports([])} relink={relinkQueueRecording}
          remove={item => item.done
            ? setCompletedExports(prev => prev.filter(row => row.id !== item.id))
          : setQueue(prev => prev.filter(row => row.id !== item.id))}
          openFile={name => runOutputAction(() => api.openVideo(name))}
          revealFile={name => runOutputAction(() => api.revealVideo(name))}
          openFolder={() => runOutputAction(() => api.openOutputFolder())}
          openNotes={name => runOutputAction(() => api.openNotes(name))}
          openDraft={openDraft} copyText={copyExportText} onError={setStatus}
          saveCover={() => saveCover({
            title: result.title,
            artist: result.artist,
            theme: result.theme || theme,
            backgroundImage: result.backgroundImage ?? backgroundImage,
            outputName: (result.title || 'Tiktok Music') + ' - Bia.png'
          })} />}
    {playing && <section className="dock glass" aria-label="Trình phát video">
      <div className="dock-head">
        <span>{playing.title}</span>
        <button className="icon" type="button" aria-label="Đóng trình phát" onClick={() => setPlaying(null)}>✕</button>
      </div>
      <video key={playing.url} controls autoPlay src={playing.url}
        onError={() => setStatus('Không phát được tệp video này.')} />
    </section>}
    <dialog className="gemini-dialog paste-dialog" ref={pasteTransDialog} aria-labelledby="paste-trans-heading">
      <form onSubmit={applyPastedTranslations}>
        <h2 id="paste-trans-heading">Dán bản dịch Tiếng Việt ({excerpt.length} dòng)</h2>
        <p className="secondary">Mỗi dòng tiếng Việt sẽ tự động gán khớp 1-1 vào từng câu lời gốc của đoạn đang chọn (hỗ trợ Ctrl+Z hoàn tác).</p>
        <textarea spellCheck={false} rows={8} value={pasteTransText} onChange={e => setPasteTransText(e.target.value)}
          placeholder={excerpt.slice(0, 4).map((l, i) => `Dòng ${i + 1}: ${l.text.replace(/\s+/g, ' ')}`).join('\n')} />
        <div className="controls">
          <button className="action primary" type="submit" disabled={!pasteTransText.trim()}>Áp dụng bản dịch</button>
          <button className="action" type="button" onClick={() => pasteTransDialog.current?.close()}>Đóng</button>
        </div>
      </form>
    </dialog>
        <dialog className="gemini-dialog paste-dialog" ref={pasteDialog} aria-labelledby="paste-heading">
      <form onSubmit={applyPastedLyrics}>
        <h2 id="paste-heading">Dán lời cả bài hát</h2>
        <p className="secondary">Mỗi dòng sẽ tự tách thành 1 câu để bạn bấm phím M gán nhịp nhanh.</p>
        <textarea spellCheck={false} rows={8} value={pasteText} onChange={e => setPasteText(e.target.value)}
          placeholder="Dán toàn bộ lời bài hát vào đây…" />
        <div className="controls">
          <button className="action primary" type="submit">Tách thành câu</button>
          <button className="action" type="button" onClick={() => pasteDialog.current?.close()}>Đóng</button>
        </div>
      </form>
    </dialog>
  </main>;
}

class NleRootSafeBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { errMsg: '', retryKey: 0 };
  }
  static getDerivedStateFromError(err) {
    return { errMsg: String(err?.message || err || 'Lỗi hiển thị tạm thời') };
  }
  componentDidCatch(err) {
    console.error('[NLE SafeBoundary v66]', err);
  }
  render() {
    if (this.state.errMsg) {
      return (
        <main className="app">
          <section className="workspace">
            <div className="nle-crash-recover-box">
              <strong>Đã chặn lỗi giao diện tạm thời</strong>
              <p className="secondary">{this.state.errMsg}</p>
              <button
                type="button"
                className="nle-btn-flat nle-btn-blue"
                onClick={() => this.setState(s => ({ errMsg: '', retryKey: s.retryKey + 1 }))}
              >
                Khôi phục màn hình ngay
              </button>
            </div>
          </section>
        </main>
      );
    }
    return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
  }
}

createRoot(document.getElementById('root')).render(<NleRootSafeBoundary><App/></NleRootSafeBoundary>);
