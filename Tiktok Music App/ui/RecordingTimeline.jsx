import React, { useEffect, useRef, useState } from 'react';
import { formatFixedMark, formatTime, roundMark } from './shared.jsx';

const api = window.tiktok;

let sharedAudioCtx = null;
const audioNodeCache = new WeakMap();

function getAudioAnalyser(el) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !el) return null;
  const src = el.currentSrc || el.src || '';
  if (/^https?:\/\//i.test(src)) return null;
  if (!sharedAudioCtx) sharedAudioCtx = new AC();
  let bundle = audioNodeCache.get(el);
  if (!bundle) {
    const source = sharedAudioCtx.createMediaElementSource(el);
    const analyser = sharedAudioCtx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.82;
    source.connect(analyser);
    analyser.connect(sharedAudioCtx.destination);
    bundle = { audioCtx: sharedAudioCtx, analyser, data: new Uint8Array(analyser.frequencyBinCount) };
    audioNodeCache.set(el, bundle);
  }
  return bundle;
}

export function NeonRibbonWaveCanvas({ audioRef, active }) {
  const canvasRef = useRef(null);
  const energyRef = useRef({ bass: 0, mid: 0, high: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let bundle = null;
    if (active && audioRef?.current) {
      try {
        bundle = getAudioAnalyser(audioRef.current);
        if (bundle?.audioCtx.state === 'suspended') {
          bundle.audioCtx.resume().catch(() => {});
        }
      } catch {}
    }

    let phase = 0;
    const strands = [
      { freq: 1.8, speed: 1.35, amp: 0.95, offset: 0.0, width: 2.2, alpha: 0.92 },
      { freq: 2.4, speed: -1.05, amp: 0.78, offset: 1.1, width: 1.8, alpha: 0.80 },
      { freq: 3.1, speed: 1.65, amp: 0.64, offset: 2.3, width: 1.5, alpha: 0.72 },
      { freq: 1.4, speed: -0.85, amp: 0.85, offset: 3.6, width: 1.6, alpha: 0.65 },
      { freq: 3.8, speed: 1.20, amp: 0.48, offset: 4.7, width: 1.2, alpha: 0.58 },
      { freq: 2.8, speed: -1.45, amp: 0.56, offset: 5.4, width: 1.2, alpha: 0.50 },
      { freq: 4.5, speed: 0.95, amp: 0.36, offset: 0.7, width: 1.0, alpha: 0.42 }
    ];

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 800;
      const h = canvas.clientHeight || 76;
      const cw = Math.round(w * dpr);
      const ch = Math.round(h * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const midY = h / 2;
      let targetBass = 0.06;
      let targetMid = 0.05;
      let targetHigh = 0.04;

      if (active) {
        let gotFFT = false;
        if (bundle) {
          bundle.analyser.getByteFrequencyData(bundle.data);
          let bSum = 0, mSum = 0, hSum = 0;
          for (let i = 1; i <= 10; i++) bSum += bundle.data[i];
          for (let i = 11; i <= 42; i++) mSum += bundle.data[i];
          for (let i = 43; i <= 96; i++) hSum += bundle.data[i];
          if (bSum + mSum + hSum > 25) {
            gotFFT = true;
            targetBass = Math.min(1, (bSum / (10 * 255)) * 1.25);
            targetMid = Math.min(1, (mSum / (32 * 255)) * 1.35);
            targetHigh = Math.min(1, (hSum / (54 * 255)) * 1.45);
          }
        }
        if (!gotFFT) {
          targetBass = 0.48 + 0.32 * Math.abs(Math.sin(phase * 1.7));
          targetMid = 0.42 + 0.30 * Math.abs(Math.cos(phase * 2.3 + 0.8));
          targetHigh = 0.35 + 0.28 * Math.abs(Math.sin(phase * 3.1 + 1.9));
        }
      }

      const e = energyRef.current;
      e.bass += (targetBass - e.bass) * (active ? 0.28 : 0.12);
      e.mid += (targetMid - e.mid) * (active ? 0.26 : 0.12);
      e.high += (targetHigh - e.high) * (active ? 0.24 : 0.12);

      phase += active ? (0.042 + e.bass * 0.045) : 0.012;

      const prevComp = ctx.globalCompositeOperation;
      ctx.globalCompositeOperation = 'lighter';

      const strokeGrad = ctx.createLinearGradient(0, 0, w, 0);
      strokeGrad.addColorStop(0.0, 'rgba(37, 99, 235, 0.15)');
      strokeGrad.addColorStop(0.15, 'rgba(56, 189, 248, 0.95)');
      strokeGrad.addColorStop(0.38, 'rgba(139, 92, 246, 0.95)');
      strokeGrad.addColorStop(0.52, 'rgba(244, 114, 182, 0.98)');
      strokeGrad.addColorStop(0.68, 'rgba(167, 139, 250, 0.95)');
      strokeGrad.addColorStop(0.85, 'rgba(56, 189, 248, 0.95)');
      strokeGrad.addColorStop(1.0, 'rgba(37, 99, 235, 0.15)');

      const glowH = Math.max(6, (e.bass * 0.65 + e.mid * 0.35) * (h * 0.65));
      const bgGlow = ctx.createRadialGradient(w * 0.5, midY, 2, w * 0.5, midY, w * 0.46);
      bgGlow.addColorStop(0, `rgba(192, 132, 252, ${active ? 0.22 : 0.07})`);
      bgGlow.addColorStop(0.5, `rgba(56, 189, 248, ${active ? 0.12 : 0.04})`);
      bgGlow.addColorStop(1, 'rgba(14, 11, 28, 0)');
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, midY - glowH, w, glowH * 2);

      const maxAmp = (h * 0.44) * Math.min(1.08, 0.16 + e.bass * 0.55 + e.mid * 0.38);
      const stepX = Math.max(4, Math.floor(w / 150));

      for (let s = 0; s < strands.length; s++) {
        const st = strands[s];
        ctx.beginPath();
        ctx.lineWidth = st.width;
        ctx.strokeStyle = strokeGrad;
        ctx.globalAlpha = active ? st.alpha : st.alpha * 0.42;

        for (let x = 0; x <= w; x += stepX) {
          const u = x / w;
          const windowEnv = Math.pow(Math.sin(Math.PI * u), 1.35);
          const w1 = Math.sin(u * Math.PI * 2 * st.freq + phase * st.speed + st.offset);
          const w2 = 0.52 * Math.sin(u * Math.PI * 2 * (st.freq * 2.15) - phase * st.speed * 0.72 + s * 0.9);
          const w3 = (0.28 * e.high) * Math.cos(u * Math.PI * 2 * (st.freq * 3.7) + phase * 1.9);
          const y = midY + (w1 + w2 + w3) * (maxAmp * st.amp * 0.62) * windowEnv;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = prevComp;

      rafId = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(rafId);
  }, [active, audioRef]);

  return <canvas ref={canvasRef} className={'neon-ribbon-canvas' + (active ? ' is-active' : '')} aria-hidden="true" />;
}

export function RecordingTimeline({ demoUrl = '', start, end, duration, onDuration, onCommit, onDragging, recording, onRecording, disabled, unavailable, player, onClock, requestedSongTime, speed, visualizerAudio, visualizerPlaying, fullPlaying, onFullPlaying, onPlayWhole, volume, onVolume, clipControls, children }) {
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [draft, setDraft] = useState(null);
  const rail = useRef();
  const cursorRef = useRef();
  const drag = useRef(null);

  useEffect(() => {
    if (unavailable || demoUrl || recording?.url) return;
    let current = true;
    setError('');
    api.timeline().then(data => {
      if (!current) return;
      onDuration(data.duration);
      onRecording(data);
    }).catch(err => {
      if (current) setError(err.message.replace(/^Error invoking remote method '[^']+': Error: /, ''));
    });
    return () => { current = false; };
  }, [attempt, unavailable, demoUrl, recording?.url, onDuration, onRecording]);

  useEffect(() => () => onDragging(false), [onDragging]);
  useEffect(() => { if (player.current) player.current.playbackRate = speed; }, [recording, demoUrl, player, speed]);

  useEffect(() => {
    if (!visualizerPlaying || !duration || !visualizerAudio?.current) return;
    let rafId = 0;
    const syncCursor = () => {
      const el = visualizerAudio.current;
      if (el && cursorRef.current) {
        const t = Math.max(0, Math.min(duration, el.currentTime || 0));
        cursorRef.current.style.left = (t / duration * 100) + '%';
      }
      rafId = requestAnimationFrame(syncCursor);
    };
    syncCursor();
    return () => cancelAnimationFrame(rafId);
  }, [visualizerPlaying, visualizerAudio, duration]);

  const activeMediaUrl = recording?.url || demoUrl;
  const hasAudioReady = Boolean(activeMediaUrl);
  const sourceHandoff = useRef(null);

  useEffect(() => {
    const audio = player.current;
    if (!audio || !activeMediaUrl || audio.getAttribute('src') === activeMediaUrl) return;
    const previous = sourceHandoff.current ?? { time: audio.currentTime, resume: !audio.paused };
    sourceHandoff.current = previous;
    const restore = () => {
      const target = requestedSongTime?.current ?? previous.time;
      sourceHandoff.current = null;
      if (target > 0) audio.currentTime = Math.min(target, audio.duration || target);
      if (previous.resume) audio.play().catch(() => setError('Không tiếp tục được bản thu. Bấm phát để thử lại.'));
    };
    audio.addEventListener('loadedmetadata', restore, { once: true });
    audio.src = activeMediaUrl;
    return () => audio.removeEventListener('loadedmetadata', restore);
  }, [activeMediaUrl, player, requestedSongTime]);

  const clamp = (time, min, max) => roundMark(Math.max(min, Math.min(max, time)));
  const effDuration = duration || recording?.duration || 0;
  const first = draft?.[0] ?? clamp(Number(start) || 0, 0, Math.max(0, effDuration - 1));
  const last = draft?.[1] ?? clamp(Number(end) || first + 1, Math.min(effDuration, first + 1), effDuration);
  const percent = time => effDuration ? (time / effDuration * 100) + '%' : '0%';

  function bounds(index, range) {
    return index === 0 ? [0, range[1] - 1] : [range[0] + 1, effDuration];
  }

  function begin(event, index) {
    if (disabled || event.button !== 0 || drag.current || effDuration < 1) return;
    drag.current = {
      id: event.pointerId, x: event.clientX, width: rail.current.clientWidth,
      index, initial: [first, last], range: [first, last]
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    onDragging(true);
  }

  function move(event, index) {
    const active = drag.current;
    if (active?.id !== event.pointerId) return;
    const range = [...active.initial];
    const pixels = event.clientX - active.x;
    if (index === 2) {
      if (!active.moved && Math.abs(pixels) < 4) return;
      active.moved = true;
      const offset = clamp(pixels / active.width * effDuration, -range[0], effDuration - range[1]);
      range[0] = roundMark(range[0] + offset);
      range[1] = roundMark(range[1] + offset);
    } else {
      const [min, max] = bounds(index, range);
      range[index] = clamp(range[index] + pixels / active.width * effDuration, min, max);
    }
    active.range = range;
    setDraft(range);
  }

  function finish(event, commit) {
    const active = drag.current;
    if (active?.id !== event.pointerId) return;
    drag.current = null;
    setDraft(null);
    onDragging(false);
    if (!commit) return;
    if (active.index === 2 && !active.moved) {
      const rect = rail.current.getBoundingClientRect();
      seek(clamp((event.clientX - rect.left) / rect.width * effDuration, 0, effDuration), true);
    } else if (active.range.some((value, index) => value !== active.initial[index])) {
      onCommit(...active.range);
    }
  }

  function keyMove(event, index) {
    const range = [first, last];
    const [min, max] = bounds(index, range);
    const delta = event.shiftKey ? 5 : 0.5;
    const values = {
      ArrowLeft: range[index] - delta, ArrowDown: range[index] - delta,
      ArrowRight: range[index] + delta, ArrowUp: range[index] + delta, Home: min, End: max
    };
    if (!Object.hasOwn(values, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    range[index] = clamp(values[event.key], min, max);
    onCommit(...range);
  }

  function seek(time, play) {
    const audio = player.current;
    if (!audio) return;
    audio.currentTime = time;
    setCursor(time);
    onClock(time);
    if (play) audio.play().catch(() => setError('Không phát được bản thu toàn bài.'));
  }

  return <section className="timeline-panel" aria-labelledby="timeline-heading">
    <div className="timeline-head">
      <div className="timeline-title-row">
        <h2 id="timeline-heading">Cắt đoạn nhạc</h2>
        {!unavailable && !hasAudioReady && !error && <span className="instant-stream-pill" role="status">Đang chuẩn bị bản thu…</span>}
      </div>
      {effDuration > 0 && <div className="timeline-marks" aria-label="Đoạn đang chọn">
        <span><small>Bắt đầu</small>{formatFixedMark(first)}</span>
        <span><small>Kết thúc</small>{formatFixedMark(last)}</span>
        <span><small>Độ dài</small>{formatFixedMark(last - first)}</span>
      </div>}
    </div>
    <div className="timeline-rail unified-neon-rail" ref={rail}>
      <NeonRibbonWaveCanvas audioRef={visualizerAudio} active={visualizerPlaying} />
      {(hasAudioReady || effDuration > 0) && <>
        <div className="timeline-cursor" ref={cursorRef} style={{ left: percent(cursor) }} aria-hidden="true" />
        <input className="timeline-seek" type="range" aria-label="Tua bản thu"
          aria-valuetext={formatFixedMark(cursor)} min="0" max={effDuration || 1} step="0.001" value={Math.min(cursor, effDuration || 1)}
          onChange={event => seek(Number(event.target.value), false)}
          onPointerUp={event => {
            const { left, width } = rail.current.getBoundingClientRect();
            if (width && effDuration) seek(clamp((event.clientX - left) / width * effDuration, 0, effDuration), true);
          }} />
        <div className="timeline-selection" style={{ left: percent(first), width: percent(last - first),
          pointerEvents: disabled ? 'none' : undefined }} aria-hidden="true"
          onPointerDown={event => begin(event, 2)} onPointerMove={event => move(event, 2)}
          onPointerUp={event => { move(event, 2); finish(event, true); }}
          onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)} />
        {[first, last].map((value, index) => {
          const [min, max] = bounds(index, [first, last]);
          return <button type="button" key={index} className={'timeline-handle ' + (index ? 'end' : 'start')}
            role="slider" aria-label={index ? 'Mốc kết thúc' : 'Mốc bắt đầu'}
            aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={formatFixedMark(value)}
            aria-orientation="horizontal"
            disabled={disabled || effDuration < 1} style={{ left: percent(value) }}
            onKeyDown={event => keyMove(event, index)}
            onPointerDown={event => begin(event, index)}
            onPointerMove={event => move(event, index)}
            onPointerUp={event => { move(event, index); finish(event, true); }}
            onPointerCancel={event => finish(event, false)}
            onLostPointerCapture={event => finish(event, false)} />;
        })}
      </>}
      {(unavailable || (error && !hasAudioReady)) && <span className="timeline-empty" role="status">
        {unavailable ? 'Chọn lại tệp nhạc để hiện sóng nhạc.' : error}
      </span>}
    </div>
    {effDuration > 0 && <div className="timeline-scale" aria-label="Thời lượng toàn bài">
      {[0, .25, .5, .75, 1].map(point => <span key={point}>{point === 1 ? formatFixedMark(effDuration) : formatTime(Math.floor(point * effDuration))}</span>)}
    </div>}
    <div className="timeline-actions">
      {clipControls}
      {hasAudioReady && <>
        <audio ref={player} className="sr" preload="auto"
          aria-label="Nghe toàn bản thu"
          onPlay={event => { onFullPlaying?.(true); onClock(event.currentTarget.currentTime); }}
          onPause={() => onFullPlaying?.(false)}
          onEnded={() => onFullPlaying?.(false)}
          onSeeking={event => { if (!sourceHandoff.current) onClock(event.currentTarget.currentTime, false); }}
          onTimeUpdate={event => {
            if (sourceHandoff.current) return;
            const time = Math.min(effDuration || Infinity, event.currentTarget.currentTime);
            setCursor(time);
            onClock(time, false);
          }}
          onError={() => {
            sourceHandoff.current = null;
            if (recording) setError('Không phát được bản thu toàn bài.');
          }} />
        <span className="timeline-sep" aria-hidden="true" />
        <button type="button" className={'action mini full-play-btn' + (fullPlaying ? ' primary' : '')}
          onClick={() => {
            const audio = player.current;
            if (!audio) return;
            if (!audio.paused) audio.pause();
            else {
              onPlayWhole?.();
              audio.play().catch(() => setError('Không phát được bản thu toàn bài.'));
            }
          }}>
          {fullPlaying ? '⏸ Toàn bài' : '▶ Nghe cả bài'}
        </button>
        <span className="full-clock">{formatFixedMark(cursor)} / {formatFixedMark(effDuration)}</span>
        <label className="vol-control" title="Âm lượng nghe thử">
          <span aria-hidden="true">{volume === 0 ? '🔇' : '🔊'}</span>
          <input type="range" min="0" max="1" step="0.05" value={volume}
            aria-label="Âm lượng nghe thử"
            onChange={e => onVolume?.(Number(e.target.value))} />
        </label>
        <button type="button" className="action mini" disabled={disabled || Boolean(draft) || effDuration < 1}
          onClick={() => {
            const length = Math.max(1, Math.min(last - first, effDuration));
            const nextStart = clamp(player.current?.currentTime ?? cursor, 0, effDuration - length);
            onCommit(nextStart, roundMark(nextStart + length));
          }}>Lấy mốc cắt tại đây</button>
      </>}
      {error && <button type="button" className="action mini" disabled={disabled}
        onClick={() => { onRecording(null); setCursor(0); setAttempt(value => value + 1); }}>Thử tải lại sóng</button>}
      <div className="timeline-right-tools">
        <span className="shortcut-pill" title="Phím tắt biên tập">[ ] Đặt đầu/cuối · Phím cách: Nghe · M: Chốt mốc</span>
        {children}
      </div>
    </div>
  </section>;
}
