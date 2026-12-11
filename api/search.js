const { searchJapanPlaces } = require('../lib/placeSearch');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  try {
    let q = '';
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      q = body.q || body.query || '';
    } else if (req.method === 'GET') {
      q = (req.query && (req.query.q || req.query.query)) || '';
    } else {
      res.status(405).json({ ok: false, error: 'Method Not Allowed' });
      return;
    }

    const results = await searchJapanPlaces(q, 8);
    res.status(200).json({ ok: true, results });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message || '地點搜尋失敗' });
  }
};
