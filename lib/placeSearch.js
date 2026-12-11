const USER_AGENT = 'JapanMapCodeWeb/2.0 (https://japan-mapcode-web.vercel.app)';
const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-TW,zh;q=0.9,ja;q=0.8,en;q=0.7',
};

function isInJapanBounds(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 20 &&
    lat <= 46 &&
    lng >= 122 &&
    lng <= 154
  );
}

function formatJapaneseAddress(addr = {}, fallback = '') {
  const parts = [
    addr.province || addr.state || addr.region,
    addr.city || addr.town || addr.village || addr.county,
    addr.suburb || addr.quarter || addr.neighbourhood || addr.borough,
    addr.road,
  ].filter(Boolean);
  const unique = [...new Set(parts)];
  if (unique.length > 0) return unique.join(' ');
  return fallback;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function distanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function searchGoogleSuggest(query, limit = 8) {
  const url =
    'https://www.google.com/s?tbm=map&gs_ri=maps&suggest=p&hl=zh-TW&gl=jp&q=' +
    encodeURIComponent(query) +
    '&pb=!2i8!4m12!1m3!1d500000!2d138.2!3d36.2!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!7i10';

  const res = await fetchWithTimeout(
    url,
    { headers: { ...BROWSER_HEADERS, Referer: 'https://www.google.com/' } },
    4000
  );
  if (!res.ok) return [];

  const raw = (await res.text()).replace(/^\)\]\}'\s*/, '');
  const data = JSON.parse(raw);
  const items = (data && data[0] && data[0][1]) || [];

  const results = [];
  const seen = new Set();
  for (const it of items) {
    if (results.length >= limit) break;
    const info = it && it[22];
    if (!info) continue;
    const coords = info[11];
    if (!Array.isArray(coords) || coords.length < 4) continue;
    const lat = Number(coords[2]);
    const lng = Number(coords[3]);
    if (!isInJapanBounds(lat, lng)) continue;

    const name = (info[1] && info[1][0] && String(info[1][0]).trim()) || '';
    if (!name || /^(展望台|觀景台|停車場|駐車場)$/.test(name)) continue;
    const addr = (info[2] && info[2][0] && String(info[2][0]).trim()) || '日本';
    const key = `${name}|${lat.toFixed(4)},${lng.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      name,
      address: addr,
      latitude: lat,
      longitude: lng,
      type: 'google-suggest',
    });
  }
  return results;
}

function collectGooglePlaces(node, out, seen, limit, depth = 0) {
  if (!Array.isArray(node) || depth > 12 || out.length >= limit) return;

  if (
    node.length > 11 &&
    Array.isArray(node[9]) &&
    node[9].length >= 4 &&
    node[9][0] === null &&
    node[9][1] === null &&
    typeof node[9][2] === 'number' &&
    typeof node[9][3] === 'number' &&
    typeof node[11] === 'string' &&
    node[11].trim().length > 0
  ) {
    const lat = node[9][2];
    const lng = node[9][3];
    if (isInJapanBounds(lat, lng)) {
      const name = node[11].trim();
      const key = `${name}|${lat.toFixed(4)},${lng.toFixed(4)}`;
      if (!seen.has(key)) {
        seen.add(key);
        const addr =
          (typeof node[39] === 'string' && node[39].trim()) ||
          (typeof node[18] === 'string' && node[18].trim()) ||
          (Array.isArray(node[2]) ? node[2].filter((s) => typeof s === 'string').join(' ') : '') ||
          '日本';
        out.push({
          name,
          address: addr,
          latitude: lat,
          longitude: lng,
          type: 'google',
        });
      }
      return;
    }
  }

  for (let i = 0; i < node.length; i++) {
    if (out.length >= limit) break;
    if (Array.isArray(node[i])) {
      collectGooglePlaces(node[i], out, seen, limit, depth + 1);
    }
  }
}

async function searchGoogleMaps(query, limit = 6) {
  const searchUrl =
    'https://www.google.com/maps/search/' +
    encodeURIComponent(query) +
    '/@35.68,139.76,6z?hl=zh-TW';

  const pageRes = await fetchWithTimeout(
    searchUrl,
    { redirect: 'follow', headers: BROWSER_HEADERS },
    5000
  );
  if (!pageRes.ok) return [];
  const html = await pageRes.text();

  const linkMatch = html.match(
    /<link[^>]+href=["'](\/(?:search\?tbm=map|maps\/preview\/(?:place|search)\?)[^"']+)["']/i
  );
  if (!linkMatch) return [];

  const apiUrl = 'https://www.google.com' + linkMatch[1].replace(/&amp;/g, '&');
  const apiRes = await fetchWithTimeout(
    apiUrl,
    {
      redirect: 'follow',
      headers: {
        ...BROWSER_HEADERS,
        Referer: 'https://www.google.com/',
      },
    },
    5000
  );
  if (!apiRes.ok) return [];

  const raw = (await apiRes.text()).replace(/^\)\]\}'\s*/, '');
  const outer = JSON.parse(raw);
  const inner =
    outer && typeof outer.d === 'string'
      ? JSON.parse(outer.d.replace(/^\)\]\}'\s*/, ''))
      : outer;

  const results = [];
  const seen = new Set();
  collectGooglePlaces(inner, results, seen, limit);
  return results;
}

async function searchNominatim(query, limit = 6) {
  const url =
    'https://nominatim.openstreetmap.org/search?' +
    new URLSearchParams({
      format: 'jsonv2',
      addressdetails: '1',
      countrycodes: 'jp',
      limit: String(limit),
      'accept-language': 'zh-Hant-TW,ja,en',
      q: query,
    }).toString();

  const res = await fetchWithTimeout(url, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept-Language': 'zh-TW,zh;q=0.9,ja;q=0.8,en;q=0.7',
    },
  });
  if (!res.ok) return [];
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];

  return rows
    .map((item) => {
      const lat = parseFloat(item.lat);
      const lng = parseFloat(item.lon);
      if (!isInJapanBounds(lat, lng)) return null;
      const addr = item.address || {};
      const title =
        (item.name && item.name.trim()) ||
        (item.display_name ? item.display_name.split(',')[0].trim() : '') ||
        query;
      const subtitle = formatJapaneseAddress(addr, item.display_name || '');
      return {
        name: title,
        address: subtitle,
        latitude: lat,
        longitude: lng,
        type: item.type || item.class || '',
      };
    })
    .filter(Boolean);
}

async function searchPhoton(query, limit = 6) {
  const url =
    'https://photon.komoot.io/api/?' +
    new URLSearchParams({
      q: query,
      limit: String(limit * 2),
      lat: '35.68',
      lon: '139.76',
    }).toString();

  const res = await fetchWithTimeout(url, {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) return [];
  const data = await res.json();
  const features = Array.isArray(data && data.features) ? data.features : [];

  return features
    .map((f) => {
      const coords = f && f.geometry && f.geometry.coordinates;
      const props = (f && f.properties) || {};
      if (!Array.isArray(coords) || coords.length < 2) return null;
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!isInJapanBounds(lat, lng)) return null;
      if (props.countrycode && props.countrycode.toUpperCase() !== 'JP') return null;

      const name = props.name || props.street || props.city || query;
      const addressParts = [props.state, props.city || props.county, props.district, props.street]
        .filter(Boolean);
      return {
        name,
        address: [...new Set(addressParts)].join(' ') || '日本',
        latitude: lat,
        longitude: lng,
        type: props.osm_value || props.type || '',
      };
    })
    .filter(Boolean)
    .slice(0, limit);
}

async function searchJapanPlaces(rawQuery, limit = 8) {
  const query = (rawQuery || '').trim();
  if (!query) return [];

  // 1. Primary: Google Maps autocomplete + nearby observatory/parking enrichment
  const hasSubKeyword = /(停車場|駐車場|展望台|觀景台|parking|入口|站|駅)/i.test(query);
  try {
    const [mainSuggest, obsSuggest, parkSuggest] = await Promise.all([
      searchGoogleSuggest(query, limit).catch(() => []),
      !hasSubKeyword ? searchGoogleSuggest(`${query} 展望台`, 4).catch(() => []) : Promise.resolve([]),
      !hasSubKeyword ? searchGoogleSuggest(`${query} 停車場`, 4).catch(() => []) : Promise.resolve([]),
    ]);

    let primary = mainSuggest;
    if (primary.length === 0) {
      primary = await searchGoogleMaps(query, limit).catch(() => []);
    }

    if (primary.length > 0) {
      const anchor = primary[0];
      const merged = [];
      const seen = new Set();

      const addItem = (item, maxDistKm = Infinity) => {
        if (!item || merged.length >= limit) return;
        if (
          Number.isFinite(maxDistKm) &&
          distanceKm(anchor.latitude, anchor.longitude, item.latitude, item.longitude) > maxDistKm
        ) {
          return;
        }
        const key = `${item.name}|${item.latitude.toFixed(4)},${item.longitude.toFixed(4)}`;
        if (seen.has(key)) return;
        seen.add(key);
        merged.push(item);
      };

      // Always keep top primary match first
      addItem(anchor);
      // Prioritize nearby observatories & parking lots (within 15 km of the main spot)
      for (const item of obsSuggest) addItem(item, 15);
      for (const item of parkSuggest) addItem(item, 15);
      // Fill remaining slots with other primary suggestions
      for (let i = 1; i < primary.length; i++) addItem(primary[i]);

      return merged.slice(0, limit);
    }
  } catch (_) {}

  // 2. Fallback: OpenStreetMap Nominatim + Photon
  let results = [];
  try {
    results = await searchNominatim(query, limit);
  } catch (_) {}

  if (results.length < 2) {
    try {
      const photonResults = await searchPhoton(query, limit);
      const seen = new Set(
        results.map((r) => `${r.latitude.toFixed(4)},${r.longitude.toFixed(4)}`)
      );
      for (const item of photonResults) {
        const key = `${item.latitude.toFixed(4)},${item.longitude.toFixed(4)}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push(item);
        }
      }
    } catch (_) {}
  }

  return results.slice(0, limit);
}

async function reverseGeocodeJapan(lat, lng) {
  if (!isInJapanBounds(lat, lng)) return null;
  try {
    const url =
      'https://nominatim.openstreetmap.org/reverse?' +
      new URLSearchParams({
        format: 'jsonv2',
        lat: String(lat),
        lon: String(lng),
        zoom: '18',
        addressdetails: '1',
        'accept-language': 'zh-Hant-TW,ja,en',
      }).toString();

    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Language': 'zh-TW,zh;q=0.9,ja;q=0.8,en;q=0.7',
        },
      },
      2800
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || data.error) return null;

    const addr = data.address || {};
    const poiName = (data.name && data.name.trim()) || '';
    const area = formatJapaneseAddress(addr, '');
    if (poiName && area && !area.includes(poiName)) {
      return `${poiName}（${area}）`;
    }
    if (poiName) return poiName;
    if (area) return area;
    if (data.display_name) {
      return data.display_name.split(',').slice(0, 2).join(' ').trim();
    }
    return null;
  } catch (_) {
    return null;
  }
}

module.exports = { searchJapanPlaces, reverseGeocodeJapan };
