import React, { useEffect, useRef, useState } from 'react';
import { formatFixedMark } from '../../ui/shared.jsx';

const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short' });

function durationLabel(seconds) {
  return Number.isFinite(seconds) && seconds > 0 ? seconds.toFixed(2) + ' giây' : '';
}

export function ExportHub({
  api, queue, completed, active, paused, busy, status, result, library,
  libraryCount, filters, setQuery, query, filter, setFilter,
  runQueue, togglePause, stopExport, remove, clearCompleted, relink,
  openFile, revealFile, openFolder, openNotes, openDraft, saveCover, copyText, onError
}) {
  const [preview, setPreview] = useState(null);
  const [url, setUrl] = useState('');
  const player = useRef(null);
  const previewName = preview || result?.audioName || result?.name;
  const selectedFile = library.find(file => file.name === previewName);
  const waitingCount = queue.filter(item => item.id !== active?.id).length;
  const totalCount = waitingCount + completed.length + (active ? 1 : 0);
  const marks = Number.isFinite(result?.start) && Number.isFinite(result?.end)
    ? formatFixedMark(result.start) + ' → ' + formatFixedMark(result.end) : '';

  useEffect(() => { setPreview(null); }, [result?.name]);
  useEffect(() => {
    let current = true;
    setUrl('');
    if (previewName) {
      api.videoUrl(previewName).then(value => { if (current) setUrl(value); })
        .catch(() => { if (current) onError('Không mở được bản xem trước.'); });
    }
    return () => { current = false; };
  }, [api, previewName, onError]);

  return <section id="nle-step3-hub" aria-label="Xuất video">
    <section className="nle-hub-col">
      <h2 className="nle-pane-hdr">Danh sách xuất ({totalCount} mục)</h2>
      <div className="nle-hub-toolbar">
        <button className="nle-btn-flat nle-btn-blue" type="button" onClick={runQueue}
          disabled={busy || !queue.some(item => !item.recordingMissing)}>▶ Xuất tất cả</button>
        <button className="nle-btn-flat" type="button" onClick={clearCompleted} disabled={!completed.length}>Xóa mục đã hoàn tất</button>
        <span className="nle-pane-hdr-meta">Đang chờ: {waitingCount} mục</span>
      </div>
      <div className="nle-hub-body">
        {[...completed, ...(active?.single ? [active] : []), ...queue].map(item => {
          const running = active?.id === item.id;
          const percent = item.done ? 100 : running ? active.percent : 0;
          const label = item.done ? '✓ Hoàn tất' : running
            ? (active.stage === 'mux' ? 'Đang ghép âm thanh' : active.stage === 'render' ? 'Đang kết xuất' : 'Đang chuẩn bị')
            : item.error || (item.recordingMissing ? 'Cần chọn lại tệp nhạc' : 'Đang chờ trong hàng đợi…');
          return <article className="nle-job-card" key={item.id}>
            <div className="nle-hub-card-heading">
              <strong>{[item.title, item.artist].filter(Boolean).join(' — ')}</strong>
              <div className="nle-hub-actions">
                {item.done && <button className="nle-nudge-btn" type="button" onClick={() => openFile(item.name)}>Mở file</button>}
                {running && !active.single && <button className="nle-nudge-btn" type="button" aria-pressed={paused}
                  title="Tạm dừng hàng đợi sau video đang xuất" onClick={togglePause}>{paused ? 'Tiếp tục' : 'Tạm dừng sau mục này'}</button>}
                {running && <button className="nle-nudge-btn" type="button" onClick={stopExport}>Hủy</button>}
                {!running && !item.done && item.recordingMissing && <button className="nle-nudge-btn" type="button"
                  disabled={busy} onClick={() => relink(item)}>Chọn tệp nhạc</button>}
                {!running && <button className="nle-nudge-btn" type="button" disabled={busy && !item.done}
                  onClick={() => remove(item)}>{item.done ? 'Gỡ khỏi theo dõi' : 'Xóa khỏi hàng đợi'}</button>}
              </div>
            </div>
            <span className="nle-pane-hdr-meta">{durationLabel((item.end - item.start) / (item.options?.playbackSpeed || 1))}</span>
            <progress className={'nle-prog' + (item.done ? ' is-green' : '')} max="100" value={percent} aria-label={label} />
            <div className={'nle-hub-job-state' + (item.done ? ' is-done' : '')}><span>{label}</span><span>{percent}%</span></div>
          </article>;
        })}
        {!totalCount && <p className="nle-hub-empty">Chưa có mục xuất. Thêm bài ở bước Chỉnh sửa video.</p>}
      </div>
      <footer className="nle-hub-footer nle-pane-hdr-meta">
        Tổng số: {totalCount} mục · Hoàn tất: {completed.length} · Đang chạy: {active ? 1 : 0} · Đang chờ: {waitingCount}
      </footer>
    </section>

    <section className="nle-hub-col">
      <h2 className="nle-pane-hdr">Kết quả xuất video &amp; Cách thêm nhạc trên TikTok</h2>
      <div className="nle-hub-body">
        <div className="nle-center-split">
          <div className="nle-step3-preview-wrap">
            <span className="nle-pane-hdr-meta">Xem trước video</span>
            {url ? <video key={url} ref={player} src={url} controls playsInline preload="metadata"
              onError={() => onError('Không phát được tệp video này.')} /> :
              <div className="nle-preview-empty">Chọn video đã xuất để xem thử</div>}
            {previewName && <span className="nle-pane-hdr-meta">{selectedFile?.title || previewName.replace(/\.mp4$/i, '')}</span>}
            {url && <button className="nle-btn-flat" type="button"
              onClick={() => player.current?.play().catch(() => onError('Không phát được video.'))}>▶ Phát thử video</button>}
          </div>
          <div className="nle-hub-result-cards">
            {!result && <p className="nle-hub-empty">Video và mốc ghép nhạc sẽ hiện ở đây sau khi xuất.</p>}
            {result?.audioName && <article className="nle-out-card">
              <strong>{result.audioName}</strong>
              <span className="nle-pane-hdr-meta">Video có âm thanh · Nguồn: {result.sourceLabel || 'Đang xác định'}</span>
              <div className="nle-hub-actions">
                <button className="nle-nudge-btn" type="button" onClick={() => openFile(result.audioName)}>Mở</button>
                <button className="nle-nudge-btn" type="button" onClick={() => setPreview(result.audioName)}>↗ Xem thử</button>
              </div>
            </article>}
            {result?.silentName && <article className="nle-out-card is-featured">
              <span className="nle-featured-badge">⚡ Bản ghép nhạc gốc</span>
              <strong>{result.silentName}</strong>
              <span className="nle-pane-hdr-meta">Bản không tiếng để ghép âm thanh gốc trên TikTok · Nguồn: {result.sourceLabel || 'Đang xác định'}</span>
              <div className="nle-hub-actions">
                <button className="nle-nudge-btn" type="button" onClick={() => openFile(result.silentName)}>Mở</button>
                <button className="nle-nudge-btn" type="button" onClick={() => setPreview(result.silentName)}>↗ Xem thử</button>
              </div>
            </article>}
            {result?.notesName && <article className="nle-out-card">
              <strong>{result.notesName}</strong>
              {marks && <span className="nle-pane-hdr-meta">Khoảng thời gian cần thêm trên TikTok: {marks}</span>}
              <div className="nle-hub-actions">
                <button className="nle-nudge-btn" type="button" onClick={() => openNotes(result.name)}>Xem mốc</button>
                {marks && <button className="nle-nudge-btn" type="button"
                  onClick={() => copyText(marks, 'Đã sao chép khoảng thời gian.')}>Sao chép thời gian</button>}
              </div>
            </article>}
            {status && <p className="nle-hub-status" role="status">{status}</p>}
          </div>
        </div>
      </div>
      <footer className="nle-hub-footer">
        <button className="nle-btn-flat" type="button" onClick={openFolder}>Mở thư mục lưu video</button>
        {marks && <button className="nle-btn-flat" type="button"
          onClick={() => copyText(marks, 'Đã sao chép khoảng thời gian.')}>Sao chép thời gian</button>}
        {result?.tiktokCaption && <button className="nle-btn-flat" type="button"
          onClick={() => copyText(result.tiktokCaption, 'Đã chép lời đăng TikTok.')}>Chép lời đăng &amp; Thẻ xu hướng</button>}
        {result && <button className="nle-btn-flat" type="button" disabled={busy} onClick={saveCover}>Lưu ảnh bìa</button>}
      </footer>
    </section>

    <section className="nle-hub-col">
      <h2 className="nle-pane-hdr">Kho video đã xuất gần đây</h2>
      <div className="nle-hub-toolbar nle-hub-library-filter">
        <input type="search" className="nle-form-ctrl" placeholder="Tìm video đã xuất…" aria-label="Tìm video đã xuất"
          value={query} onChange={event => setQuery(event.target.value)} />
        <select className="nle-form-ctrl" value={filter} onChange={event => setFilter(event.target.value)} aria-label="Lọc video">
          {filters.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      <div className="nle-hub-body">
        {library.map(file => <article className="nle-lib-card" key={file.name}>
          <strong>{file.title}</strong>
          <span className="nle-pane-hdr-meta">
            {[file.hasAudio ? 'Có nhạc' : 'Không tiếng', durationLabel(file.duration), file.modified && dateFormat.format(file.modified)].filter(Boolean).join(' · ')}
          </span>
          <div className="nle-hub-actions">
            <button className="nle-nudge-btn" type="button" onClick={() => setPreview(file.name)}>▶ Xem</button>
            <button className="nle-nudge-btn" type="button" onClick={() => revealFile(file.name)}>Thư mục</button>
            {file.hasDraft && <button className="nle-nudge-btn" type="button" disabled={busy} onClick={() => openDraft(file)}>↺ Dựng lại</button>}
          </div>
        </article>)}
        {!library.length && <p className="nle-hub-empty">{libraryCount ? 'Không tìm thấy video phù hợp.' : 'Chưa có video đã xuất.'}</p>}
      </div>
    </section>
  </section>;
}
