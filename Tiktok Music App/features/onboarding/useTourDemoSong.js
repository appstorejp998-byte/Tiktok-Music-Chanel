import { useEffect, useRef } from 'react';
const api = window.tiktok;

function resolveBundledDemoAudio(relAsset) {
  try {
    const fileUrl = new URL(relAsset, window.location.href).href;
    let winPath = decodeURIComponent(new URL(fileUrl).pathname);
    if (/^\/[A-Za-z]:/.test(winPath)) winPath = winPath.slice(1);
    winPath = winPath.replace(/\//g, '\\').replace(/\\app\.asar\\/i, '\\app.asar.unpacked\\');
    const unpackedUrl = fileUrl.replace(/\/app\.asar\//i, '/app.asar.unpacked/');
    return { fileUrl: unpackedUrl, winPath };
  } catch {
    return { fileUrl: relAsset, winPath: relAsset };
  }
}

function createDemoExportResult(demoTitle, demoArtist) {
  const baseDir = 'Videos\\Tiktok Music';
  const vocalMp4 = baseDir + '\\' + demoTitle + ' - ' + demoArtist + ' - co nhac.mp4';
  const muteMp4 = baseDir + '\\' + demoTitle + ' - ' + demoArtist + ' - Tiktok.mp4';
  const tsTxt = baseDir + '\\' + demoTitle + ' - ' + demoArtist + ' - moc giay.txt';
  const desc = demoTitle + ' - ' + demoArtist + '\n#AThousandYears #ChristinaPerri #nhac #lyrics';
  const fileItems = [
    { id: 'demo-f1', name: demoTitle + ' - co nhac.mp4', label: 'Bản có nhạc (.mp4)', title: demoTitle + ' (Có nhạc)', path: vocalMp4, filePath: vocalMp4, file: vocalMp4, outputPath: vocalMp4, kind: 'vocal', type: 'audio', status: 'done', duration: 26.5 },
    { id: 'demo-f2', name: demoTitle + ' - Tiktok.mp4', label: 'Bản không tiếng ghép nhạc TikTok (.mp4)', title: demoTitle + ' (Ghép âm thanh gốc TikTok)', path: muteMp4, filePath: muteMp4, file: muteMp4, outputPath: muteMp4, kind: 'tiktok', type: 'muted', status: 'done', duration: 26.5 }
  ];
  const obj = {
    isTourDemo: true,
    ok: true,
    status: 'done',
    title: demoTitle,
    artist: demoArtist,
    start: 48.0,
    end: 74.5,
    duration: 26.5,
    clipStart: '0:48.0',
    clipEnd: '1:14.5',
    outputDir: baseDir,
    folder: baseDir,
    dir: baseDir,
    videoPath: vocalMp4,
    vocalPath: vocalMp4,
    vocalVideo: vocalMp4,
    withAudioPath: vocalMp4,
    audioVideoPath: vocalMp4,
    mp4Path: vocalMp4,
    outputPath: vocalMp4,
    path: vocalMp4,
    mutePath: muteMp4,
    mutedPath: muteMp4,
    muteVideo: muteMp4,
    silentPath: muteMp4,
    tiktokPath: muteMp4,
    tiktokVideo: muteMp4,
    noAudioPath: muteMp4,
    timestampsPath: tsTxt,
    timestampPath: tsTxt,
    timestampFile: tsTxt,
    txtPath: tsTxt,
    timestampsText: 'Bắt đầu đoạn nhạc trên TikTok: 0:48.0 -> 1:14.5 (Độ dài: 26.5 giây)',
    description: desc,
    caption: desc, hashtags: ['#AThousandYears', '#ChristinaPerri', '#nhac'], tags: ['#AThousandYears', '#ChristinaPerri', '#nhac'],
    files: fileItems,
    outputs: fileItems,
    videos: fileItems,
    items: fileItems
  };
  for (const k of []) {
    if (!(k in obj)) obj[k] = fileItems;
  }
  for (const k of []) {
    if (!(k in obj)) obj[k] = 26.5;
  }
  for (const k of ["artist", "backgroundImage", "name", "theme", "tiktokCaption", "title"]) { if (!(k in obj)) obj[k] = vocalMp4; }
  return obj;
}

export function useTourDemoSong(ctx, nativeChooseSong) {
  const demoLoadingRef = useRef(false);
  const activeStageRef = useRef(-1);

  useEffect(() => {
    const {
      segment, recording, result, setResult, queue, setQueue, exportQueue, setExportQueue,
      setLibraryView, setStep, setTrack, setRecordings, setRecording,
      setDisplayTitle, setDisplayArtist, setStart, setEnd, setSegment, setFullLyrics,
      setCustomLines, setCaptions, setCaptionError, setCaptionStatus, setStatus,
      translationMemory, normalizeKey, extraAudioSetters, demoObjSetters, demoArrSetters, demoBoolSetters
    } = ctx || {};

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
      { time: 77.0, text: 'Time stands still', translation: 'Thời gian như ngừng trôi' }
    ];

    function ensureDemoSongSeeded() {
      const alreadySeededOrReal = Boolean(
        segment && (segment.id === 'tour-demo-a-thousand-years' || recording?.audioPath || recording?.path || recording?.audioUrl || segment?.audioPath || segment?.audioUrl)
      );
      if (alreadySeededOrReal) return true;

      const { fileUrl, winPath } = resolveBundledDemoAudio("./assets/demo-aty.mp3");
      const demoTitle = 'A Thousand Years';
      const demoArtist = 'Christina Perri';
      const demoStart = 48.0;
      const demoEnd = 74.5;
      const demoDuration = 84;

      const seededLines = DEMO_LYRICS.map((row, idx) => ({
        id: 'demo-aty-' + idx,
        time: row.time,
        text: row.text,
        translation: row.translation,
        manualTranslation: true
      }));

      if (typeof normalizeKey === 'function' && typeof translationMemory?.current?.set === 'function') {
        for (const row of DEMO_LYRICS) {
          const nk = normalizeKey(row.text);
          if (nk) translationMemory.current.set(nk, { tr: row.translation, manual: true });
        }
      }

      const demoRec = {
        id: 'demo-rec-aty',
        title: 'A Thousand Years — Christina Perri (Bản mẫu)',
        artist: demoArtist,
        duration: demoDuration,
        audioPath: winPath,
        filePath: winPath,
        path: winPath,
        audioUrl: fileUrl,
        previewUrl: fileUrl,
        fileUrl: fileUrl,
        url: fileUrl,
        src: fileUrl
      };

      setTrack?.({ id: 'tour-track-aty', title: demoTitle, artist: demoArtist, duration: demoDuration });
      setRecordings?.([demoRec]);
      setRecording?.(demoRec);
      if (Array.isArray(extraAudioSetters)) {
        for (const fn of extraAudioSetters) {
          try { fn?.(fileUrl); } catch {}
        }
      }
      setDisplayTitle?.(demoTitle);
      setDisplayArtist?.(demoArtist);
      setStart?.(String(demoStart));
      setEnd?.(String(demoEnd));
      setSegment?.({
        id: 'tour-demo-a-thousand-years',
        title: demoTitle,
        artist: demoArtist,
        duration: demoDuration,
        audioPath: winPath,
        filePath: winPath,
        path: winPath,
        audioUrl: fileUrl,
        previewUrl: fileUrl,
        fileUrl: fileUrl,
        recommendedStart: demoStart,
        recommendedEnd: demoEnd,
        originalVietnamese: false,
        lines: DEMO_LYRICS
      });
      setFullLyrics?.({ lines: DEMO_LYRICS, originalVietnamese: false });
      setCustomLines?.(seededLines);
      setCaptions?.({ lines: seededLines, originalVietnamese: false, captionRange: [demoStart, demoEnd], needsTranslation: false });
      setCaptionError?.(false);
      setCaptionStatus?.('🎵 Bài mẫu minh họa: A Thousand Years — bấm Phím cách (Space) nghe thử hoặc kéo 2 đầu thanh xanh để cắt đoạn');
      setStatus?.('🎵 Đang minh họa trên bài mẫu: A Thousand Years — Christina Perri');
      return false;
    }

    function clearDemoExportState() {
      window.__TT_TOUR_STAGE3__ = false;
      for (const b of document.querySelectorAll('[data-tt-tour-forced-active]')) {
        b.removeAttribute('data-tt-tour-forced-active');
        b.classList.remove('active');
      }
      for (const b of document.querySelectorAll('[data-tt-tour-suppressed-active]')) {
        b.removeAttribute('data-tt-tour-suppressed-active');
      }
      if (Array.isArray(demoObjSetters)) {
        for (const fn of demoObjSetters) { try { fn?.(prev => prev?.isTourDemo ? null : prev); } catch {} }
      }
      if (Array.isArray(demoArrSetters)) {
        for (const fn of demoArrSetters) { try { fn?.(prev => Array.isArray(prev) ? prev.filter(x => !x?.isTourDemo) : prev); } catch {} }
      }
      if (Array.isArray(demoBoolSetters)) {
        for (const fn of demoBoolSetters) { try { fn?.(false); } catch {} }
      }
    }

    function activateStage3ExportNow() {
      if (activeStageRef.current !== 2) return;
      window.__TT_TOUR_STAGE3__ = true; setTimeout(() => { window.__TT_TOUR_STAGE3__ = false; }, 500);
      const _demoRes = createDemoExportResult('A Thousand Years', 'Christina Perri');
      if (Array.isArray(demoObjSetters)) {
        for (const fn of demoObjSetters) { try { fn?.(_demoRes); } catch {} }
      }
      if (Array.isArray(demoArrSetters)) {
        for (const fn of demoArrSetters) { try { fn?.(prev => (Array.isArray(prev) && prev.length) ? prev : [_demoRes]); } catch {} }
      }
      if (Array.isArray(demoBoolSetters)) {
        for (const fn of demoBoolSetters) { try { fn?.(true); } catch {} }
      }
      setStatus?.('🎬 Màn hình 3 · Xuất video (Minh họa kết quả 2 tệp MP4 & Mốc giây TikTok)');
      setStep?.(2);

      setTimeout(() => {
        if (activeStageRef.current !== 2) return;
        setStep?.(2);
        const stepBtns = [...document.querySelectorAll('header button, .steps button')];
        const btn3 = stepBtns.find(b => /^3\b|xuất video/i.test((b.textContent || '').trim()));
        if (btn3 && !btn3.classList.contains('active')) {
          if (!btn3.disabled) {
            try { btn3.click(); } catch {}
          }
        }
        setTimeout(() => {
          if (activeStageRef.current !== 2) return;
          const b3 = [...document.querySelectorAll('header button, .steps button')].find(b => /^3\b|xuất video/i.test((b.textContent || '').trim()));
          if (b3 && !b3.classList.contains('active')) {
            for (const b2 of document.querySelectorAll('header button.active, .steps button.active')) {
              if (/^2\b|chỉnh sửa/i.test((b2.textContent || '').trim())) {
                b2.classList.remove('active');
                b2.setAttribute('data-tt-tour-suppressed-active', '1');
              }
            }
            b3.classList.add('active');
            b3.setAttribute('data-tt-tour-forced-active', '1');
          }
        }, 55);
      }, 65);
    }

    const onTourStageSync = async ev => {
      try {
        const targetStage = Number(ev?.detail?.stageIdx ?? -1);
        activeStageRef.current = targetStage;

        if (targetStage === 0) {
          clearDemoExportState();
          setLibraryView?.(false);
          setStep?.(0);
          return;
        }

        if (targetStage === 1) {
          clearDemoExportState();
          setLibraryView?.(false);
          const alreadyLoaded = ensureDemoSongSeeded();
          setStep?.(1);

          if (!alreadyLoaded && !demoLoadingRef.current && !window.__TIKTOK_SMOKE_TEST__) {
            demoLoadingRef.current = true;
            try {
              const found = await api?.search?.('A Thousand Years Christina Perri');
              const list = Array.isArray(found?.tracks) ? found.tracks : (Array.isArray(found) ? found : []);
              const bestTrack = list.find(t => /thousand\s+years/i.test(t?.title || '')) || list[0];
              if (bestTrack && typeof nativeChooseSong === 'function' && activeStageRef.current === 1) {
                await nativeChooseSong(bestTrack);
                if (activeStageRef.current === 2) activateStage3ExportNow();
                else if (activeStageRef.current === 0) setStep?.(0);
              }
            } catch {} finally {
              demoLoadingRef.current = false;
            }
          }
          return;
        }

        if (targetStage === 2) {
          setLibraryView?.(false);
          const wasAlreadyLoaded = ensureDemoSongSeeded();
          if (wasAlreadyLoaded) {
            activateStage3ExportNow();
          } else {
            // Let renderer.jsx finish its initial segment-change effect first, then jump to Step 3!
            setTimeout(activateStage3ExportNow, 130);
          }
        }
      } catch (err) {
        console.warn('[tour-sync-safe]', err);
      }
    };

    window.addEventListener('tiktok-tour-sync-stage', onTourStageSync);
    return () => window.removeEventListener('tiktok-tour-sync-stage', onTourStageSync);
  }, [ctx?.segment, ctx?.recording, ctx?.result]);
}
