// Vercel Serverless Function: api/publish-app.js
// Menerbitkan file HTML aplikasi mandiri + file .webmanifest asli ke
// repository GitHub khusus (APPS_GITHUB_REPO) agar otomatis online via
// Vercel / Cloudflare Pages / Netlify tanpa membebani kuota Firebase Spark.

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
    let html = String(body.html || '');
    const allowOverwrite = body.allowOverwrite === true;
    const appCode = String(body.appCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
    const bodyIcon = String(body.iconUrl || '').trim();

    if (!html || html.length < 100 || !/<!doctype html>|<html/i.test(html)) {
      return res.status(400).json({ ok: false, error: 'Isi HTML aplikasi tidak valid.' });
    }
    if (html.length > 1100 * 1024) {
      return res.status(413).json({ ok: false, error: 'Ukuran file aplikasi terlalu besar (maks 1.1 MB).' });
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

    const putFile = async (filePath, contentStr, message) => {
      const existing = await getExisting(filePath);
      const payload = {
        message,
        content: Buffer.from(contentStr, 'utf8').toString('base64'),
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
        throw new Error(`Gagal menyimpan ${filePath} ke GitHub (${putRes.status}): ${txt.slice(0, 220)}`);
      }
    };

    let filePath = `${slug}.html`;
    let existingHtml = await getExisting(filePath);
    if (existingHtml && !allowOverwrite) {
      slug = `${slug.slice(0, 44)}-${shortSuffix()}`;
      filePath = `${slug}.html`;
    }

    // Buat file manifest asli (.webmanifest) dengan start_url mengarah TEPAT ke file aplikasi ini
    // sehingga saat di-install di Android, ikon membuka /<slug>.html (tidak pernah 404 ke '/')
    const manifestPath = `${slug}.webmanifest`;
    const colorMatch = html.match(/--c:\s*(#[0-9a-fA-F]{3,8})/);
    const themeColor = (colorMatch && colorMatch[1]) || '#059669';
    const initial = (title.replace(/[^a-zA-Z0-9]/g, '')[0] || 'A').toUpperCase();
    const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="40" fill="${themeColor}"/><text x="50%" y="56%" dominant-baseline="middle" text-anchor="middle" fill="#fff" font-size="96" font-weight="900" font-family="sans-serif">${initial}</text></svg>`;
    const embeddedIconMatch = html.match(/window\.__TM_STANDALONE_ICON__\s*=\s*"((?:data:image\/[a-zA-Z0-9+.-]+;base64,)[^"]+)"/);
    const customLogoUrl = (bodyIcon && /^data:image\//i.test(bodyIcon)) ? bodyIcon : (embeddedIconMatch ? embeddedIconMatch[1] : '');
    const iconUrl = customLogoUrl || ('data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64'));
    const iconTypeMatch = iconUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);/);
    const iconType = iconTypeMatch ? iconTypeMatch[1] : 'image/svg+xml';

    const manifestJson = JSON.stringify({
      id: `/${filePath}`,
      name: title,
      short_name: title.slice(0, 14).trim() || 'Aplikasi',
      start_url: `./${filePath}`,
      scope: `./${filePath}`,
      display: 'standalone',
      background_color: '#0b1220',
      theme_color: themeColor,
      icons: [{ src: iconUrl, sizes: '192x192', type: iconType, purpose: 'any maskable' }]
    }, null, 2);

    // Ganti <link rel="manifest" href="data:..."> di HTML agar menunjuk ke ./<slug>.webmanifest
    const manifestTag = `<link rel="manifest" href="./${manifestPath}">`;
    if (/<link\s+rel=["']manifest["']\s+href=["'][^"']*["']\s*>/i.test(html)) {
      html = html.replace(
        /<link\s+rel=["']manifest["']\s+href=["'][^"']*["']\s*>/i,
        manifestTag
      );
    } else if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (m0) => `${m0}\n${manifestTag}`);
    } else {
      html = manifestTag + '\n' + html;
    }

    const tag = appCode ? ` [${appCode}]` : '';
    await putFile(manifestPath, manifestJson, `Manifest: ${title}${tag} (${manifestPath})`);
    await putFile(filePath, html, `${allowOverwrite ? 'Upgrade app' : 'Publish app'}: ${title}${tag} (${filePath})`);

    const publicUrl = baseUrlRaw
      ? `${baseUrlRaw}/${filePath}`
      : `https://${repo.split('/')[1] || 'app'}.vercel.app/${filePath}`;

    return res.status(200).json({
      ok: true,
      slug,
      fileName: filePath,
      manifestFile: manifestPath,
      url: publicUrl,
      title,
      appCode: appCode || '',
      upgraded: allowOverwrite,
      message: allowOverwrite
        ? 'Aplikasi berhasil di-upgrade di link yang sama. Tunggu sekitar 15–45 detik lalu muat ulang aplikasi.'
        : 'Aplikasi berhasil diterbitkan online. Tunggu sekitar 15–45 detik sampai link aktif sepenuhnya.'
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  }
};
