const { lookupFromInput } = require('../lib/mapcodeLookup');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  try {
    let input = '';
    let placeName = '';
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      input = body.input || '';
      placeName = body.placeName || '';
    } else if (req.method === 'GET') {
      input = (req.query && req.query.input) || '';
      placeName = (req.query && req.query.placeName) || '';
    } else {
      res.status(405).json({ ok: false, error: 'Method Not Allowed' });
      return;
    }

    const data = await lookupFromInput(input, { placeName });
    res.status(200).json({ ok: true, data });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || '查詢失敗' });
  }
};
