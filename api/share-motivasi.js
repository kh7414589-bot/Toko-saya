// Vercel Serverless Function: Dynamic Open Graph Preview for Video Motivasi referral links
// Path in repo: api/share-motivasi.js
// URL: https://tokomodern.vercel.app/api/share-motivasi?ref=<uid>&motivasi=<id>

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtIdr(n) {
  return Number(n || 0).toLocaleString('id-ID');
}

function deriveVideoThumbnail(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  // Cloudinary video -> JPG frame thumbnail (1200x630 ideal for WhatsApp preview)
  if (/res\.cloudinary\.com\/.+\/video\/upload\//i.test(s)) {
    return s
      .replace('/video/upload/', '/video/upload/so_1,w_1200,h_630,c_fill,q_auto,f_jpg/')
      .replace(/\.(mp4|mov|webm|mkv|m4v)(\?.*)?$/i, '.jpg');
  }
  // YouTube video -> HQ thumbnail
  const yt = s.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i);
  if (yt && yt[1]) {
    return `https://img.youtube.com/vi/${yt[1]}/hqdefault.jpg`;
  }
  return '';
}

module.exports = async function handler(req, res) {
  const ref = String((req.query && req.query.ref) || '').trim();
  const motivasiId = String((req.query && req.query.motivasi) || '').trim();
  const host = (req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || 'tokomodern.vercel.app';
  const proto = (req.headers && req.headers['x-forwarded-proto']) || 'https';
  const baseUrl = `${proto}://${host}`;

  let title = 'Video Motivasi Spesial — Toko Modern';
  let ksd = 2000;
  let imgUrl = '';

  if (motivasiId) {
    try {
      const apiUrl = `https://firestore.googleapis.com/v1/projects/qmc-baru/databases/(default)/documents/motivasi/${encodeURIComponent(motivasiId)}`;
      const r = await fetch(apiUrl);
      if (r.ok) {
        const doc = await r.json();
        const f = doc.fields || {};
        if (f.title && f.title.stringValue) title = f.title.stringValue.trim();
        const rawKsd = (f.ksdReward && (f.ksdReward.integerValue || f.ksdReward.doubleValue)) || 2000;
        const nKsd = Math.floor(Number(rawKsd));
        if (Number.isFinite(nKsd) && nKsd >= 2000 && nKsd <= 5000) ksd = nKsd;
        else if (nKsd > 5000) ksd = 5000;

        const directThumb = (f.thumbnail && f.thumbnail.stringValue) || (f.image && f.image.stringValue) || '';
        const videoUrl = (f.videoUrl && f.videoUrl.stringValue) || (f.videoLink && f.videoLink.stringValue) || '';
        imgUrl = directThumb || deriveVideoThumbnail(videoUrl);
      }
    } catch (_) {
      // Fallback ke metadata default jika Firestore REST gagal
    }
  }

  const targetParams = new URLSearchParams();
  if (ref) targetParams.set('ref', ref);
  if (motivasiId) targetParams.set('motivasi', motivasiId);
  const targetUrl = `${baseUrl}/?${targetParams.toString()}`;

  const ogTitle = `🎬 ${title} — Dapatkan KSD Rp. ${fmtIdr(ksd)}!`;
  const ogDesc = `Daftar gratis sebagai afiliator Toko Modern, putar video motivasi ini sampai habis, dan langsung dapatkan Komisi Saldo Digital (KSD) Rp. ${fmtIdr(ksd)}!`;

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escHtml(ogTitle)}</title>
  <meta name="description" content="${escHtml(ogDesc)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Toko Modern Affiliate">
  <meta property="og:title" content="${escHtml(ogTitle)}">
  <meta property="og:description" content="${escHtml(ogDesc)}">
  <meta property="og:url" content="${escHtml(`${baseUrl}${req.url || ''}`)}">
  ${imgUrl ? `<meta property="og:image" content="${escHtml(imgUrl)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${escHtml(imgUrl)}">` : `<meta name="twitter:card" content="summary">`}
  <meta name="twitter:title" content="${escHtml(ogTitle)}">
  <meta name="twitter:description" content="${escHtml(ogDesc)}">
  <meta http-equiv="refresh" content="0;url=${escHtml(targetUrl)}">
</head>
<body style="font-family:sans-serif;background:#eef6fc;color:#132b57;text-align:center;padding:40px 20px;">
  <h2 style="margin-bottom:8px;">${escHtml(ogTitle)}</h2>
  <p style="color:#334155;max-width:420px;margin:0 auto 18px;">${escHtml(ogDesc)}</p>
  <p><a href="${escHtml(targetUrl)}" style="display:inline-block;background:#1b3b7a;color:#fff;padding:10px 20px;border-radius:10px;text-decoration:none;font-weight:700;">Buka Video Motivasi Sekarang</a></p>
  <script>location.replace(${JSON.stringify(targetUrl)});</script>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
  res.status(200).send(html);
};
