function soundCloudRecording(url) {
  if (typeof url !== 'string' || url.length > 2048) return '';
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol === 'https:' &&
      ['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'].includes(parsed.host) &&
      !parsed.username && !parsed.password &&
      /^\/[\w-]+\/[\w-]+\/?$/.test(parsed.pathname)
    ) {
      return 'https://soundcloud.com' + parsed.pathname.replace(/\/$/, '');
    }
  } catch {}
  return '';
}

async function fetchDiscovery(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
  if (!response.ok) throw new Error('Không tải được danh sách bài hát.');
  return response;
}

async function discoverItunes() {
  const charts = [
    { id: 'itunes-us', name: 'iTunes', market: 'US', period: 'Hiện tại', url: 'https://itunes.apple.com/us/rss/topsongs/limit=50/json', sourceUrl: 'https://www.apple.com/itunes/charts/songs/' },
    { id: 'itunes-vn', name: 'iTunes', market: 'VN', period: 'Hiện tại', url: 'https://itunes.apple.com/vn/rss/topsongs/limit=50/json', sourceUrl: 'https://www.apple.com/itunes/charts/songs/' }
  ];
  const markets = await Promise.all(charts.map(async chart => {
    try {
      const { feed } = await (await fetchDiscovery(chart.url)).json();
      const tracks = new Map();
      for (const entry of feed?.entry ?? []) {
        const title = entry['im:name']?.label?.trim();
        const artist = entry['im:artist']?.label?.trim();
        const catalogId = Number(entry.id?.attributes?.['im:id']);
        if (!title || !artist || !Number.isSafeInteger(catalogId) || catalogId <= 0) continue;
        const key = JSON.stringify([title.toLowerCase(), artist.toLowerCase()]);
        if (!tracks.has(key)) {
          tracks.set(key, {
            title, artist, catalogId, cover: entry['im:image']?.at(-1)?.label,
            chart: { source: chart.name + ' Top Songs', market: chart.market, period: chart.period,
              rank: tracks.size + 1, updatedAt: new Date().toISOString(), sourceUrl: chart.sourceUrl }
          });
        }
      }
      return [...tracks.values()];
    } catch { return []; }
  }));
  return markets.flat();
}

async function discoverSpotify() {
  const playlist = '37i9dQZEVXbLdGSmz6xilI';
  const sourceUrl = 'https://open.spotify.com/playlist/' + playlist;
  const html = await (await fetchDiscovery('https://open.spotify.com/embed/playlist/' + playlist)).text();
  const pageData = JSON.parse(html.match(/<script[^>]+id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)?.[1] || '{}');
  const entity = pageData.props?.pageProps?.state?.data?.entity;
  return (entity?.trackList ?? []).flatMap((track, index) => {
    const id = track.uri?.match(/^spotify:track:([a-zA-Z0-9]{22})$/)?.[1];
    if (!id || !track.title || !track.subtitle) return [];
    const duration = Number.isFinite(track.duration) && track.duration >= 1000 && track.duration <= 86400000
      ? track.duration / 1000 : undefined;
    return [{ title: track.title, artist: track.subtitle, duration, lookupUrl: 'https://open.spotify.com/track/' + id,
      chart: { source: 'Spotify Top 50 - Vietnam', market: 'VN', period: 'Danh sách Spotify cập nhật hằng ngày',
        rank: index + 1, updatedAt: new Date().toISOString(), sourceUrl } }];
  });
}

async function discoverSoundCloud() {
  const sourceUrl = 'https://soundcloud.com/soundcloud/sets/creator-radio';
  const html = await (await fetchDiscovery(sourceUrl)).text();
  const hydration = JSON.parse(html.match(/window\.__sc_hydration\s*=\s*(\[.*?\]);/s)?.[1] || '[]');
  const playlist = hydration.find(item => item.hydratable === 'playlist')?.data;
  return (playlist?.tracks ?? []).flatMap(track => {
    const url = soundCloudRecording(track.permalink_url);
    if (!url || !track.title || !track.user?.username || !track.streamable || track.policy !== 'ALLOW' ||
        !Number.isFinite(track.duration) || track.duration < 1000 || track.duration > 86400000) return [];
    return [{ title: track.title.slice(0, 300), artist: track.user.username.slice(0, 300),
      duration: track.duration / 1000, source: 'soundcloud', audioSource: 'soundcloud', url,
      chart: { source: 'SoundCloud Creator Radio', period: 'Playlist tuyển chọn',
        updatedAt: new Date().toISOString(), sourceUrl } }];
  });
}

async function discoverBillboard() {
  const sourceUrl = 'https://www.billboard.com/charts/hot-100/';
  const html = await (await fetchDiscovery(sourceUrl)).text();
  const period = html.match(/Week of ([^<\r\n]+)/)?.[1]?.trim();
  if (!period) return [];
  const decode = value => value.replace(/<[^>]+>/g, '').replace(/&(?:#(\d+)|(amp|quot|apos|lt|gt|nbsp));/g,
    (match, decimal, name) => decimal ? String.fromCodePoint(Math.min(Number(decimal), 0x10ffff)) :
      { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }[name]).trim();
  const rows = html.split(/<div class="o-chart-results-list-row-container\b/).slice(1);
  return rows.flatMap((row, index) => {
    const fields = row.match(/<h3 id="title-of-a-story"[^>]*>(.*?)<\/h3>\s*<span[^>]*>(.*?)<\/span>/s);
    if (!fields) return [];
    const [, rawTitle, rawArtist] = fields;
    const title = decode(rawTitle), artist = decode(rawArtist);
    if (!title || !artist) return [];
    return [{ title, artist, chart: { source: 'Billboard Hot 100', market: 'US',
      period: 'Tuần ' + period, rank: index + 1, updatedAt: new Date().toISOString(), sourceUrl } }];
  });
}

module.exports = { fetchDiscovery, soundCloudRecording, discoverItunes, discoverSpotify, discoverSoundCloud, discoverBillboard };
