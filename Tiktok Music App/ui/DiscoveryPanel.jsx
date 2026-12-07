import React from 'react';
import { Cover, discoveryPreviewCount, platformLabels } from './shared.jsx';

export function DiscoveryPanel({ source, songs, market, expanded, onExpand, busy, onSelect, hideDone, isDone }) {
  const label = platformLabels[source];
  const markets = source === 'itunes' ? [...new Set(songs?.map(song => song.chart.market))] : [];
  const selectedMarket = markets.includes(market) ? market : markets[0];
  const rawItems = selectedMarket ? songs.filter(song => song.chart.market === selectedMarket) : songs;
  const items = rawItems && hideDone ? rawItems.filter(song => !isDone(song)) : rawItems;
  const chart = rawItems?.[0]?.chart;

  return <section className="chart-panel" aria-labelledby={'discover-' + source}>
    <div className="chart-panel-head">
      <div>
        <h2 id={'discover-' + source}>{label}</h2>
        {chart && <p className="secondary">{[chart.source, source !== 'itunes' && chart.market, chart.period].filter(Boolean).join(' · ')}</p>}
      </div>
      <div className="chart-panel-actions">
        {(expanded || items?.length > discoveryPreviewCount) &&
          <button className="action mini" type="button" onClick={onExpand}
            aria-label={expanded ? undefined : 'Xem tất cả bài từ ' + label}>{expanded ? 'Về tất cả nguồn' : 'Xem tất cả'}</button>}
      </div>
    </div>
    <div role="status">
      {!rawItems && <p className="secondary">Đang tải {label}…</p>}
      {rawItems?.length === 0 && <p className="secondary">Chưa tải được danh sách {label}.</p>}
      {rawItems?.length > 0 && items?.length === 0 && <p className="secondary">Tất cả bài trong danh sách này đều đã làm.</p>}
    </div>
    {items?.length > 0 && <div className="chart-list">
      {(expanded ? items : items.slice(0, discoveryPreviewCount)).map(song => {
        const done = isDone(song);
        return <button className={'chart-row' + (song.chart.rank ? '' : ' unranked')} type="button"
          key={song.lookupUrl || song.url || song.catalogId || song.chart.rank} disabled={busy} onClick={() => onSelect(song)}>
          {song.chart.rank && <b>#{song.chart.rank}</b>}
          <Cover track={song}/><span><strong>{song.title}</strong><small>{song.artist}</small></span>
          <div className="row-right-meta">
            {done && <span className="done-badge">✓ Đã làm</span>}
            <i>{song.lookupUrl ? 'Tìm bản thu' : 'Chọn'}</i>
          </div>
        </button>;
      })}
    </div>}
  </section>;
}
