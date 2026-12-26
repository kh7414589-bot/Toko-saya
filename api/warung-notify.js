// Vercel Serverless Function: api/warung-notify.js
// Auto-send WhatsApp notifications via Fonnte for Warung Online orders
// Uses process.env.FONNTE_TOKEN (recommended) with optional request body fallback.

function normalizeWa(phone) {
  let s = String(phone || '').replace(/[^\d]/g, '');
  if (!s) return '';
  if (s.startsWith('0')) s = '62' + s.slice(1);
  else if (s.startsWith('8')) s = '62' + s;
  return s;
}

async function sendFonnte(token, target, message) {
  const num = normalizeWa(target);
  if (!token || !num || !message) return { ok: false, skipped: true };
  try {
    const body = new URLSearchParams();
    body.append('target', num);
    body.append('message', message);
    body.append('countryCode', '62');

    const res = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: { Authorization: token },
      body
    });
    const data = await res.json().catch(() => ({}));
    return { ok: !!(res.ok && data && data.status !== false), target: num, data };
  } catch (err) {
    return { ok: false, target: num, error: err && err.message ? err.message : String(err) };
  }
}

function fmtRp(n) {
  return 'Rp ' + Number(n || 0).toLocaleString('id-ID');
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });

  try {
    const payload = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const token = String(process.env.FONNTE_TOKEN || payload.fonnteToken || '').trim();
    if (!token) {
      return res.status(200).json({ ok: false, reason: 'FONNTE_TOKEN belum diatur di Vercel / settings.' });
    }

    const eventType = payload.event || 'new_order';
    const order = payload.order || {};
    const baseUrl = String(payload.baseUrl || 'https://tokomodern.vercel.app').replace(/\/+$/, '');
    const orderCode = String(order.orderCode || order.id || '-');

    const itemLines = Array.isArray(order.items)
      ? order.items.map((it, idx) => `${idx + 1}. ${it.name} (${it.qty} pcs)`).join('\n')
      : '-';

    const producerLink = `${baseUrl}/warung-online.html?tab=produsen&order=${encodeURIComponent(orderCode)}`;
    const buyerLink = `${baseUrl}/warung-online.html?tab=pesanan&order=${encodeURIComponent(orderCode)}`;
    const results = {};

    if (eventType === 'new_order') {
      // 1. WhatsApp Otomatis ke Produsen (nomor produsen TIDAK pernah tampil di layar pembeli)
      if (payload.producerWa) {
        const msgProd =
          `*PESANAN BARU WARUNG ONLINE*\n` +
          `No. Pesanan: *${orderCode}*\n\n` +
          `*Daftar Produk:*\n${itemLines}\n\n` +
          `*Total Berat:* ${order.totalWeightKg || 1} kg\n` +
          `*Hak Produsen (Modal + Ongkir):* ${fmtRp((order.modalTotal || 0) + (order.shippingFee || 0))}\n` +
          `_(Modal ${fmtRp(order.modalTotal || 0)} + Ongkir ${fmtRp(order.shippingFee || 0)})_\n\n` +
          `*Alamat Pengiriman:*\n` +
          `Penerima: ${order.buyerName || '-'}\n` +
          `No. HP: ${order.buyerPhone || '-'}\n` +
          `Zona: ${order.shippingZoneLabel || '-'}\n` +
          `Alamat: ${order.buyerAddress || '-'}\n` +
          (order.note ? `Catatan: ${order.note}\n` : '') +
          `\nPembayaran sudah lunas via Saldo Utama (ditahan escrow).\n` +
          `Klik link berikut untuk langsung membuka & memproses pesanan:\n${producerLink}`;
        results.producer = await sendFonnte(token, payload.producerWa, msgProd);
      }

      // 2. WhatsApp Auto-Reply ke Pembeli
      if (payload.buyerWa) {
        const msgBuyer =
          `*TOKO MODERN — WARUNG ONLINE*\n` +
          `Terima kasih ${order.buyerName || ''}! Pesanan *${orderCode}* *sedang diproses*.\n\n` +
          `*Ringkasan Pesanan:*\n${itemLines}\n` +
          `Total Bayar (Saldo Utama): *${fmtRp(order.totalBayar || 0)}*\n` +
          `_(Produk ${fmtRp(order.sellTotal || 0)} + Ongkir ${fmtRp(order.shippingFee || 0)})_\n\n` +
          `Pantau status & konfirmasi penerimaan barang di sini:\n${buyerLink}`;
        results.buyer = await sendFonnte(token, payload.buyerWa, msgBuyer);
      }

      // 3. WhatsApp Notifikasi ke Admin
      if (payload.adminWa) {
        const msgAdm =
          `*ADMIN — ORDER WARUNG ONLINE BARU*\n` +
          `Kode: *${orderCode}*\n` +
          `Pembeli: ${order.buyerName || '-'} (${order.buyerPhone || '-'})\n` +
          `Produsen: ${order.produsenTokoName || '-'}\n` +
          `Total Bayar: ${fmtRp(order.totalBayar || 0)}\n` +
          `Est. Laba Toko Modern: *${fmtRp(order.labaTokoModern || 0)}*\n` +
          `Status: Menunggu Diproses Produsen`;
        results.admin = await sendFonnte(token, payload.adminWa, msgAdm);
      }
    } else if (eventType === 'shipped') {
      if (payload.buyerWa) {
        const msgShip =
          `*PESANAN DIKIRIM — WARUNG ONLINE*\n` +
          `No. Pesanan: *${orderCode}*\n` +
          `Kurir / Resi: *${order.courierInfo || '-'}*\n\n` +
          `Jika barang sudah sampai, silakan klik *Pesanan Diterima* di link berikut:\n${buyerLink}`;
        results.buyer = await sendFonnte(token, payload.buyerWa, msgShip);
      }
    } else if (eventType === 'cancelled') {
      if (payload.buyerWa) {
        const msgCancel =
          `*PESANAN DIBATALKAN — REFUND 100%*\n` +
          `No. Pesanan: *${orderCode}*\n` +
          `Alasan: ${order.cancelReason || 'Stok habis / dibatalkan'}\n` +
          `Dana sebesar *${fmtRp(order.totalBayar || 0)}* telah dikembalikan ke Saldo Utama Anda.\n` +
          `Lihat riwayat: ${buyerLink}`;
        results.buyer = await sendFonnte(token, payload.buyerWa, msgCancel);
      }
    } else if (eventType === 'chat_message') {
      const chat = payload.chat || {};
      const chatId = String(chat.chatId || '');
      const chatLink = `${baseUrl}/warung-online.html?tab=produsen&chat=${encodeURIComponent(chatId)}`;
      if (payload.producerWa) {
        const msgChat =
          `*💬 CHAT BARU — WARUNG ONLINE*\n` +
          `Dari: *${chat.senderName || 'Pembeli'}*\n` +
          `Produk: *${chat.productName || 'Diskusi Warung Online'}*\n` +
          `Pesan: _"${chat.text || '-'}"_\n\n` +
          `Balas langsung di dalam Warung Online:\n${chatLink}`;
        results.producer = await sendFonnte(token, payload.producerWa, msgChat);
      }
    } else if (eventType === 'product_submission') {
      const sub = payload.submission || {};
      const ownerWa = payload.ownerWa || sub.ownerPhone || '';
      const prodName = sub.productName || sub.name || '-';
      const ownerName = sub.ownerName || 'Pemilik Warung';
      // 1. WhatsApp Auto-Reply ke Pengaju Produk
      if (ownerWa) {
        const msgOwner =
          `*TOKO MODERN — WARUNG ONLINE*\n` +
          `Halo ${ownerName}, terima kasih telah mengajukan produk *${prodName}*.\n\n` +
          `Saat ini pengajuan Anda *sedang diproses* dan harap menunggu verifikasi dari pihak *Admin Warung Online Toko Modern*.\n\n` +
          `Kami akan segera mengabari setelah proses verifikasi selesai.`;
        results.owner = await sendFonnte(token, ownerWa, msgOwner);
      }
      // 2. WhatsApp Notifikasi ke Admin
      if (payload.adminWa) {
        const msgAdm =
          `*ADMIN — PENGAJUAN PRODUK WARUNG ONLINE BARU*\n` +
          `Produk: *${prodName}*\n` +
          `Pengaju: ${ownerName}` + (ownerWa ? ` (${ownerWa})` : '') + `\n` +
          `Status: Menunggu Verifikasi Admin\n` +
          `Buka Panel Verifikasi Admin di:\n${baseUrl}`;
        results.admin = await sendFonnte(token, payload.adminWa, msgAdm);
      }
    } else if (eventType === 'completed') {
      if (payload.producerWa) {
        const msgDone =
          `*DANA CAIR — WARUNG ONLINE*\n` +
          `Pesanan *${orderCode}* sudah dikonfirmasi selesai.\n` +
          `Dana sebesar *${fmtRp((order.modalTotal || 0) + (order.shippingFee || 0))}* telah masuk ke Saldo Utama Anda.`;
        results.producer = await sendFonnte(token, payload.producerWa, msgDone);
      }
    }

    return res.status(200).json({ ok: true, results });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}
