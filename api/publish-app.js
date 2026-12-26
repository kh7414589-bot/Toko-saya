// Vercel Serverless Function: api/publish-app.js
// Menerbitkan file HTML aplikasi mandiri hasil Pabrik Aplikasi Online langsung
// ke repository GitHub khusus (APPS_GITHUB_REPO) agar otomatis online via
// Vercel / Cloudflare Pages / Netlify tanpa membebani kuota Firebase Spark.
//
// Environment Variables di Vercel project utama:
// - APPS_GITHUB_REPO      : contoh "kh7414589-bot/toko-modern-apps"
// - APPS_GITHUB_TOKEN     : Fine-grained PAT dengan izin "Contents: Read and write"
// - APPS_PUBLIC_BASE_URL  : contoh "https://toko-modern-apps.vercel.app"
// - APPS_GITHUB_BRANCH    : (opsional) default "main"

function sanitizeSlug(raw) {
  const cleaned = String(raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return cleaned || ('app-' + Math.random().toString(36).slice(2, 7));
}

function shortSuffix() {
  return Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 4) || String(Date.now()).slice(-4);
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (_) { return {}; }
  }
  return await new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch (_) { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method harus POST' });
  }

  const repo = String(process.env.APPS_GITHUB_REPO || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '');
  const token = String(process.env.APPS_GITHUB_TOKEN || '').trim();
  const branch = String(process.env.APPS_GITHUB_BRANCH || 'main').trim() || 'main';
  const baseUrlRaw = String(process.env.APPS_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');

  if (!repo || !token) {
    return res.status(503).json({
      ok: false,
      code: 'NOT_CONFIGURED',
      error: 'Fitur terbit online otomatis belum dihubungkan. Admin perlu menambahkan APPS_GITHUB_REPO, APPS_GITHUB_TOKEN, dan APPS_PUBLIC_BASE_URL di Vercel Environment Variables.'
    });
  }

  try {
    const body = await readBody(req);
    const title = String(body.title || 'Aplikasi Usaha').trim().slice(0, 80);
    const html = String(body.html || '');
    const allowOverwrite = body.allowOverwrite === true;

    if (!html || html.length < 100 || !/<!doctype html>|<html/i.test(html)) {
      return res.status(400).json({ ok: false, error: 'Isi HTML aplikasi tidak valid.' });
    }
    if (html.length > 900 * 1024) {
      return res.status(413).json({ ok: false, error: 'Ukuran file aplikasi terlalu besar (maks 900 KB).' });
    }

    let slug = sanitizeSlug(body.slug || title);
    const ghHeaders = {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'toko-modern-app-publisher'
    };

    const getExisting = async (filePath) => {
      const r = await fetch(
        `https://api.github.com/repos/${repo}/contents/${encodeURIComponent(filePath)}?ref=${encodeURIComponent(branch)}`,
        { method: 'GET', headers: ghHeaders }
      );
      if (r.status === 404) return null;
      if (!r.ok) {
        const txt = await r.text().catch(() => '');
        throw new Error(`GitHub cek file gagal (${r.status}): ${txt.slice(0, 180)}`);
      }
      return await r.json();
    };

    let filePath = `${slug}.html`;
    let existing = await getExisting(filePath);
    if (existing && !allowOverwrite) {
      slug = `${slug.slice(0, 44)}-${shortSuffix()}`;
      filePath = `${slug}.html`;
      existing = await getExisting(filePath);
    }

    const contentBase64 = Buffer.from(html, 'utf8').toString('base64');
    const payload = {
      message: `${existing ? 'Update' : 'Publish'} app: ${title} (${filePath})`,
      content: contentBase64,
      branch
    };
    if (existing && existing.sha) payload.sha = existing.sha;

    const putRes = await fetch(
      `https://api.github.com/repos/${repo}/contents/${encodeURIComponent(filePath)}`,
      {
        method: 'PUT',
        headers: { ...ghHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }
    );

    if (!putRes.ok) {
      const txt = await putRes.text().catch(() => '');
      return res.status(putRes.status).json({
        ok: false,
        error: `Gagal menyimpan ke GitHub (${putRes.status}): ${txt.slice(0, 220)}`
      });
    }

    const publicUrl = baseUrlRaw
      ? `${baseUrlRaw}/${filePath}`
      : `https://${repo.split('/')[1] || 'app'}.vercel.app/${filePath}`;

    return res.status(200).json({
      ok: true,
      slug,
      fileName: filePath,
      url: publicUrl,
      title,
      message: 'Aplikasi berhasil diterbitkan online. Tunggu sekitar 15–45 detik sampai link aktif sepenuhnya.'
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  }
};