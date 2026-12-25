// Vercel serverless function: summarises GitHub release download counts (cached at the edge for 5 minutes).
const OWNER = 'dechris12', REPO = 'audcut-site';
function summarize(rel) {
  const out = { ok: true, total: 0, version: '', date: '', android: { count: 0 }, windows: { count: 0 } };
  if (!Array.isArray(rel)) return { ok: false };
  for (const r of rel) {
    if (r.draft) continue;
    if (!out.version) { out.version = r.tag_name; out.date = r.published_at || r.created_at || ''; }
    for (const a of (r.assets || [])) {
      const n = a.download_count || 0; out.total += n;
      const slot = a.name === 'AudCut.apk' ? out.android : a.name === 'AudCut-Setup.exe' ? out.windows : null;
      if (slot) { slot.count += n; if (!slot.url) { slot.url = a.browser_download_url; slot.size = a.size; slot.version = r.tag_name; slot.date = r.published_at || ''; slot.exists = true; } }
    }
  }
  out.updated = new Date().toISOString();
  return out;
}
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'audcut-site' };
    if (process.env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
    const r = await fetch('https://api.github.com/repos/' + OWNER + '/' + REPO + '/releases?per_page=100', { headers });
    if (!r.ok) throw new Error('github ' + r.status);
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=3600');
    res.status(200).json(summarize(await r.json()));
  } catch (e) {
    res.setHeader('Cache-Control', 's-maxage=20');
    res.status(200).json({ ok: false, error: String(e && e.message || e) });
  }
};
module.exports.summarize = summarize;
