function isValidLatLng(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function extractCoordinatesFromUrl(url) {
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch (_) {}

  const pinMatches = [...decoded.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)];
  if (pinMatches.length > 0) {
    const last = pinMatches[pinMatches.length - 1];
    const lat = parseFloat(last[1]);
    const lng = parseFloat(last[2]);
    if (isValidLatLng(lat, lng)) return { latitude: lat, longitude: lng };
  }

  const queryMatch = decoded.match(
    /[?&](?:q|ll|center|query|destination)=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/i
  );
  if (queryMatch) {
    const lat = parseFloat(queryMatch[1]);
    const lng = parseFloat(queryMatch[2]);
    if (isValidLatLng(lat, lng)) return { latitude: lat, longitude: lng };
  }

  const searchMatch = decoded.match(/\/search\/(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (searchMatch) {
    const lat = parseFloat(searchMatch[1]);
    const lng = parseFloat(searchMatch[2]);
    if (isValidLatLng(lat, lng)) return { latitude: lat, longitude: lng };
  }

  const atMatch = decoded.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (atMatch) {
    const lat = parseFloat(atMatch[1]);
    const lng = parseFloat(atMatch[2]);
    if (isValidLatLng(lat, lng)) return { latitude: lat, longitude: lng };
  }

  return null;
}

function parseInput(rawText) {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return { url: null, placeName: null, directCoordinates: null };

  const directMatch = trimmed.match(
    /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,，\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/
  );
  if (directMatch) {
    const lat = parseFloat(directMatch[1]);
    const lng = parseFloat(directMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { url: null, placeName: null, directCoordinates: { latitude: lat, longitude: lng } };
    }
  }

  const urlMatch = trimmed.match(/https?:\/\/[^\s\u3000]+/);
  if (urlMatch) {
    const foundUrl = urlMatch[0].replace(/[.,)\]」」。]+$/, '');
    const beforeUrl = trimmed
      .slice(0, urlMatch.index)
      .trim()
      .replace(/[-—:：\n\r]+$/, '')
      .trim();
    return {
      url: foundUrl,
      placeName: beforeUrl || null,
      directCoordinates: extractCoordinatesFromUrl(foundUrl),
    };
  }

  return { url: null, placeName: trimmed, directCoordinates: null };
}

function extractCoordinatesFromHtml(html) {
  const pinMatches = [...html.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)];
  if (pinMatches.length > 0) {
    const last = pinMatches[pinMatches.length - 1];
    const lat = parseFloat(last[1]);
    const lng = parseFloat(last[2]);
    if (isValidLatLng(lat, lng)) return { latitude: lat, longitude: lng };
  }

  const appInitMatch = html.match(
    /APP_INITIALIZATION_STATE=\[\[\[[\d.eE+-]+,(-?\d+\.\d+),(-?\d+\.\d+)\]/
  );
  if (appInitMatch) {
    const lng = parseFloat(appInitMatch[1]);
    const lat = parseFloat(appInitMatch[2]);
    if (isValidLatLng(lat, lng)) return { latitude: lat, longitude: lng };
  }

  const ogCenter = html.match(/center=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/i);
  if (ogCenter) {
    const lat = parseFloat(ogCenter[1]);
    const lng = parseFloat(ogCenter[2]);
    if (isValidLatLng(lat, lng)) return { latitude: lat, longitude: lng };
  }

  const atMatch = html.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (atMatch) {
    const lat = parseFloat(atMatch[1]);
    const lng = parseFloat(atMatch[2]);
    if (isValidLatLng(lat, lng)) return { latitude: lat, longitude: lng };
  }

  return null;
}

function extractPlaceNameFromHtml(html) {
  const ogTitle = html.match(
    /<meta\s+[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i
  );
  const titleTag = html.match(/<title[^>]*>(.*?)<\/title>/is);
  const raw = (ogTitle && ogTitle[1]) || (titleTag && titleTag[1]) || '';
  const cleaned = raw
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s*-\s*Google\s*(地圖|Maps)\s*$/i, '')
    .trim();
  if (!cleaned || /^Google\s*(Maps|地圖)$/i.test(cleaned)) return null;
  return cleaned;
}

async function fetchMapCode(lat, lng) {
  const body = new URLSearchParams({
    t: 'wgsdeg',
    wgs_lat: String(lat),
    wgs_lon: String(lng),
  }).toString();

  const res = await fetch('https://saibara.sakura.ne.jp/map/convgeo.cgi', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'JapanMapCodeWeb/1.0',
    },
    body,
  });

  if (!res.ok) {
    throw new Error(`MapCode 查詢伺服器回應錯誤 (${res.status})`);
  }

  const html = await res.text();
  const match = html.match(/name=["']mapcode["'][^>]*value=["']([^"']*)["']/i);
  const code = match ? match[1].trim() : '';
  return code && /\d/.test(code) ? code : null;
}

async function lookupFromInput(rawInput) {
  const parsed = parseInput(rawInput);
  let resolvedName = parsed.placeName;
  let resolvedUrl = parsed.url || '';
  let coords = parsed.directCoordinates;

  if (!coords && parsed.url) {
    const res = await fetch(parsed.url, {
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'zh-TW,zh;q=0.9,ja;q=0.8,en;q=0.7',
      },
    });
    resolvedUrl = res.url || resolvedUrl;
    coords = extractCoordinatesFromUrl(resolvedUrl);
    const html = await res.text();
    if (!coords && html) {
      coords = extractCoordinatesFromHtml(html);
    }
    if (!resolvedName && html) {
      resolvedName = extractPlaceNameFromHtml(html);
    }
  }

  if (!coords) {
    throw new Error('無法從這個連結解析出經緯度座標，請確認是否為有效的 Google 地圖連結或座標。');
  }

  const isInJapan =
    coords.latitude >= 20 &&
    coords.latitude <= 46 &&
    coords.longitude >= 122 &&
    coords.longitude <= 154;
  const mapCode = await fetchMapCode(coords.latitude, coords.longitude);

  if (!mapCode) {
    throw new Error(
      isInJapan
        ? `已解析座標 (${coords.latitude}, ${coords.longitude})，但目前無法取得對應的日本 MapCode，請稍後再試。`
        : `此座標 (${coords.latitude}, ${coords.longitude}) 不在日本範圍內，無法產生日本車用 MapCode。`
    );
  }

  return {
    placeName: resolvedName || `日本地點 (${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)})`,
    mapCode,
    latitude: coords.latitude,
    longitude: coords.longitude,
    sourceUrl:
      resolvedUrl ||
      `https://www.google.com/maps/search/?api=1&query=${coords.latitude},${coords.longitude}`,
    isInJapan,
    timestampMillis: Date.now(),
  };
}

module.exports = { lookupFromInput };
