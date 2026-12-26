// Vercel Serverless Function: api/tool-manifest.js
// Serves a real HTTPS manifest.json with PNG icons (192x192 & 512x512)
// so Android Chrome recognizes 1 selected Studio Digital tool as an installable standalone app.

module.exports = async (req, res) => {
  try {
    const q = req.query || {};
    const toolId = String(q.tool || 'studio').replace(/[^a-zA-Z0-9_-]/g, '') || 'studio';
    const name = String(q.name || 'Studio Digital').slice(0, 60);
    const shortName = name.slice(0, 14).trim() || 'Aplikasi';
    const ico = String(q.ico || '🧰').slice(0, 6);


    // Optional SVG icon endpoint (kept for favicon/backward compatibility)
    if (q.icon === '1') {
      const safeIco = ico.replace(/[<>&"']/g, '');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="108" fill="#0f172a"/><rect x="28" y="28" width="456" height="456" rx="88" fill="none" stroke="#f59e0b" stroke-width="24"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-size="240">${safeIco}</text></svg>`;
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(svg);
    }

    const customTitle = String(q.title || '').trim().slice(0, 60);
    const params = new URLSearchParams();
    params.set('tool', toolId);
    params.set('solo', '1');
    if (customTitle) params.set('title', customTitle);
    const finalName = customTitle || name;
    const finalShort = finalName.slice(0, 14).trim() || 'Aplikasi';

    const manifest = {
      id: '/studio-digital.html?' + params.toString(),
      name: finalName,
      short_name: finalShort,
      description: finalName,
      start_url: '/studio-digital.html?' + params.toString(),
      scope: '/',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#060c1f',
      theme_color: '#0f172a',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
      ]
    };

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).send(JSON.stringify(manifest));
  } catch (err) {
    return res.status(500).json({ error: String(err && err.message ? err.message : err) });
  }
};
