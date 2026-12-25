/* =====================================================================
 * TOKO MODERN AFFILIATE — PANEL ADMIN 1-KLIK
 * Mengelola:
 *   1. Verifikasi Transfer SeaBank (`directBankOrders`):
 *      - Status awal: "Sedang Diproses" (anggap transfer sudah masuk)
 *      - Tombol 1-klik "✅ Transfer Sudah Masuk" (Lunas)
 *      - Tombol 1-klik "❌ Batalkan (Belum Masuk)" dengan bahasa sopan
 *   2. ACC Pengajuan Produk Pemilik Warung (`warungProductSubmissions`):
 *      - Lihat foto, video, deskripsi dari pemilik warung
 *      - Admin tentukan Harga Modal & Harga Jual
 *      - Tombol 1-klik "✅ ACC & Tayangkan" atau "❌ Tolak"
 *
 * Cara pasang:
 *   1. Upload file ini ke root GitHub Toko-saya
 *   2. Tambahkan di vercel.json -> builds:
 *        { "src": "admin-panel-patch.js", "use": "@vercel/static" }
 *   3. Tambahkan 1 baris sebelum </body> di index.html & warung-online.html:
 *        <script src="./admin-panel-patch.js"></script>
 * ===================================================================== */
(function (global) {
  'use strict';

  function fmtRp(n) {
    return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
  }

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtTime(ts) {
    if (!ts) return '-';
    try {
      return new Date(ts).toLocaleString('id-ID', {
        day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
      });
    } catch (_) { return '-'; }
  }

  function getDb() {
    if (window.db) return window.db;
    try {
      if (typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length > 0 && typeof firebase.firestore === 'function') {
        const fs = firebase.firestore();
        window.db = fs;
        return fs;
      }
    } catch (_) {}
    return null;
  }

  // Hanya tampil untuk akun Admin
  function isAdminUser() {
    try {
      const u = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : (window.currentUser || null);
      if (u) {
        const role = String(u.role || '').toLowerCase();
        const id = String(u.id || '').toUpperCase();
        if (u.isAdmin === true || role === 'admin' || id === 'ADMIN') return true;
      }
      // Fallback cek localStorage (index.html menyimpan ke key 'session')
      const raw = localStorage.getItem('session') || localStorage.getItem('tm_user') || localStorage.getItem('currentUser') || '';
      if (raw) {
        const p = JSON.parse(raw);
        if (p && (p.isAdmin === true || String(p.role || '').toLowerCase() === 'admin' || String(p.id || '').toUpperCase() === 'ADMIN')) {
          return true;
        }
      }
      // Fallback deteksi halaman admin yang terbuka di index.html
      const adminTab = document.getElementById('pageAdmin') || document.getElementById('adminPanel') || document.getElementById('btnNavAdmin');
      if (adminTab && window.getComputedStyle(adminTab).display !== 'none') return true;
      // Fallback deteksi badge "👑 Admin" yang BENAR-BENAR terlihat di header warung-online.html
      const isVis = (node) => {
        let p = node;
        while (p && p !== document.body) {
          const st = window.getComputedStyle(p);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          p = p.parentElement;
        }
        return true;
      };
      const badges = document.querySelectorAll('span, div, button, a');
      for (let i = 0; i < badges.length; i++) {
        const el = badges[i];
        if (el.id === 'tmAdminFab') continue;
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if ((txt === '👑 Admin' || txt === 'Monitoring Escrow & Semua Pesanan') && isVis(el)) {
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  function makePoliteCancelReply(productName, userName) {
    const nama = userName ? `Kak ${userName}` : 'Kak';
    return `[TOKO MODERN] Halo ${nama}, mohon maaf atas ketidaknyamanannya. Pesanan *${productName || 'produk'}* sementara kami batalkan karena sampai saat ini transfer belum terdeteksi masuk di rekening kami. Apabila dana sudah terpotong di aplikasi bank Kakak, silakan balas pesan ini dengan tangkapan layar mutasi agar segera kami bantu cek ulang. Terima kasih atas pengertiannya. 🙏`;
  }

  function makeApprovedReply(productName, userName) {
    const nama = userName ? `Kak ${userName}` : 'Kak';
    return `[TOKO MODERN] Halo ${nama}, terima kasih! Transfer Anda untuk pesanan *${productName || 'produk'}* sudah kami terima dan terverifikasi. Pesanan segera kami siapkan. 😊`;
  }

  function copyTextSafe(text, doneMsg) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(() => {
        alert(doneMsg || 'Teks berhasil disalin.');
      }).catch(() => {
        prompt('Salin teks berikut:', text);
      });
    } else {
      prompt('Salin teks berikut:', text);
    }
  }

  function formatWaDigits(phone) {
    const digits = String(phone || '').replace(/[^0-9]/g, '');
    return digits.startsWith('0') ? '62' + digits.slice(1) : digits;
  }

  function isAndroidDevice() {
    return /Android/i.test(navigator.userAgent || '');
  }

  function waHref(phone) {
    const waTarget = formatWaDigits(phone);
    return isAndroidDevice()
      ? `whatsapp://send?phone=${waTarget}`
      : `https://wa.me/${waTarget}`;
  }

  function openWhatsAppDirect(phone, text) {
    const waTarget = formatWaDigits(phone);
    const msg = String(text || '');
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && msg) {
      navigator.clipboard.writeText(msg).catch(() => {});
    }
    const encoded = encodeURIComponent(msg);
    if (isAndroidDevice()) {
      window.location.href = `whatsapp://send?phone=${waTarget}&text=${encoded}`;
    } else {
      window.open(`https://wa.me/${waTarget}?text=${encoded}`, '_blank');
    }
  }

  function makeDropshipClipboardText(item) {
    return [
      '=== DATA DROPSHIP SHOPEE ===',
      `Produk: ${item.productName || '-'}`,
      `Nama Penerima: ${item.userName || '-'}`,
      `No. HP Penerima: ${item.userPhone || '-'}`,
      `Alamat Lengkap: ${item.userAddress || '-'}`,
      '',
      'Catatan untuk Penjual Shopee:',
      'Pesanan DROPSHIP — mohon tidak menyelipkan nota harga, label harga, maupun brosur toko di dalam paket. Pastikan varian & jumlah sesuai pesanan. Terima kasih.'
    ].join('\n');
  }

  function makeShippedUnboxingReply(item, courier, resi) {
    const nama = item.userName ? `Kak ${item.userName}` : 'Kak';
    const expTxt = courier ? ` melalui *${courier}*` : '';
    return `[TOKO MODERN] Halo ${nama}, pesanan *${item.productName || 'produk'}* sudah kami kirim${expTxt}! 🚚\n\nNo. Resi: *${resi}*\n\n*Penting — Ketentuan Penerimaan Paket:*\nMohon rekam *video unboxing tanpa jeda* mulai dari paket masih tersegel rapat (terlihat jelas label pengiriman) hingga seluruh isi diperiksa. Apabila ada kendala, kirimkan video tersebut ke Admin maksimal *1×24 jam setelah paket diterima* agar segera kami bantu solusinya. Terima kasih! 🙏`;
  }

  function ensureModal() {
    let m = document.getElementById('tmAdminPanelModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'tmAdminPanelModal';
    m.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(2,6,23,0.86);display:none;align-items:center;justify-content:center;padding:12px;font-family:system-ui,-apple-system,sans-serif;';
    m.innerHTML = `
      <div style="width:100%;max-width:520px;max-height:92vh;display:flex;flex-direction:column;background:#0f172a;color:#f8fafc;border:2px solid #f59e0b;border-radius:16px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.65);">
        <div style="padding:13px 16px;background:linear-gradient(90deg,#0f172a,#1e3a8a);border-bottom:1px solid #334155;display:flex;justify-content:space-between;align-items:center;">
          <div>
            <div style="font-size:15px;font-weight:900;color:#fde68a;">🛡️ Panel Verifikasi Admin</div>
            <div style="font-size:11px;color:#cbd5e1;">SeaBank, Pengajuan Produk & Dropship Shopee</div>
          </div>
          <button type="button" id="tmAdmClose" style="background:#334155;color:#fff;border:0;border-radius:8px;padding:5px 11px;font-weight:800;cursor:pointer;">✕</button>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;padding:10px 10px;background:#0b1224;border-bottom:1px solid #1e293b;">
          <button type="button" id="tmAdmTabBank" style="background:#f59e0b;color:#0f172a;border:0;border-radius:9px;padding:8px 4px;font-size:11px;font-weight:900;cursor:pointer;">🏦 SeaBank (<span id="tmAdmCntBank">0</span>)</button>
          <button type="button" id="tmAdmTabProd" style="background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:9px;padding:8px 4px;font-size:11px;font-weight:800;cursor:pointer;">📦 Produk (<span id="tmAdmCntProd">0</span>)</button>
          <button type="button" id="tmAdmTabDs" style="background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:9px;padding:8px 4px;font-size:11px;font-weight:800;cursor:pointer;">🛒 Dropship (<span id="tmAdmCntDs">0</span>)</button>
        </div>

        <div id="tmAdmBody" style="padding:12px;overflow-y:auto;flex:1;">
          <div id="tmAdmListBank"></div>
          <div id="tmAdmListProd" style="display:none;"></div>
          <div id="tmAdmListDs" style="display:none;"></div>
        </div>
      </div>
    `;
    document.body.appendChild(m);
    m.querySelector('#tmAdmClose').onclick = () => { m.style.display = 'none'; };

    const tabB = m.querySelector('#tmAdmTabBank');
    const tabP = m.querySelector('#tmAdmTabProd');
    const tabD = m.querySelector('#tmAdmTabDs');
    const lstB = m.querySelector('#tmAdmListBank');
    const lstP = m.querySelector('#tmAdmListProd');
    const lstD = m.querySelector('#tmAdmListDs');
    const resetTabs = () => {
      [tabB, tabP, tabD].forEach(t => {
        t.style.background = '#1e293b'; t.style.color = '#e2e8f0'; t.style.border = '1px solid #475569';
      });
      lstB.style.display = 'none'; lstP.style.display = 'none'; lstD.style.display = 'none';
    };
    tabB.onclick = () => {
      resetTabs(); lstB.style.display = 'block';
      tabB.style.background = '#f59e0b'; tabB.style.color = '#0f172a'; tabB.style.border = '0';
    };
    tabP.onclick = () => {
      resetTabs(); lstP.style.display = 'block';
      tabP.style.background = '#10b981'; tabP.style.color = '#052e16'; tabP.style.border = '0';
    };
    tabD.onclick = () => {
      resetTabs(); lstD.style.display = 'block';
      tabD.style.background = '#ea580c'; tabD.style.color = '#ffffff'; tabD.style.border = '0';
      renderDropshipCatalog();
    };
    return m;
  }

  function showProofLightbox(url) {
    const old = document.getElementById('tmAdmLightbox');
    if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'tmAdmLightbox';
    box.style.cssText = 'position:fixed;inset:0;z-index:100001;background:rgba(0,0,0,0.92);display:flex;align-items:center;justify-content:center;padding:16px;flex-direction:column;gap:10px;';
    box.innerHTML = `<img src="${esc(url)}" style="max-width:100%;max-height:82vh;border-radius:10px;border:2px solid #f59e0b;"><button type="button" style="background:#f59e0b;color:#0f172a;border:0;border-radius:8px;padding:8px 18px;font-weight:900;cursor:pointer;">Tutup</button>`;
    box.onclick = () => box.remove();
    document.body.appendChild(box);
  }

  let bankOrdersCache = [];
  let prodSubsCache = [];
  function isPendingProdSub(sub) {
    if (!sub || !sub.status) return true;
    const s = String(sub.status).toLowerCase();
    return s.includes('menunggu') || s.includes('pending');
  }
  let warungProductsCache = [];
  let warungOrdersCache = [];

  function updateFabBadge() {
    const pendingBank = bankOrdersCache.filter(x => x.status === 'Sedang Diproses' || x.status === 'Menunggu Verifikasi').length;
    const pendingProd = prodSubsCache.filter(x => isPendingProdSub(x)).length;
    const pendingWarung = warungOrdersCache.filter(o => o.status !== 'SELESAI' && o.status !== 'DIBATALKAN_REFUND' && !o.trackingNumber).length;
    const total = pendingBank + pendingProd + pendingWarung;

    const cb = document.getElementById('tmAdmCntBank');
    const cp = document.getElementById('tmAdmCntProd');
    const cd = document.getElementById('tmAdmCntDs');
    if (cb) cb.textContent = String(pendingBank);
    if (cp) cp.textContent = String(pendingProd);
    if (cd) cd.textContent = String(pendingWarung);

    const badge = document.getElementById('tmAdminFabBadge');
    if (badge) {
      badge.textContent = String(total);
      badge.style.display = total > 0 ? 'inline-block' : 'none';
    }
  }

  function renderBankList() {
    const wrap = document.getElementById('tmAdmListBank');
    if (!wrap) return;
    if (!bankOrdersCache.length) {
      wrap.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:24px;font-size:12.5px;">Belum ada data transfer SeaBank.</div>';
      return;
    }
    wrap.innerHTML = bankOrdersCache.map(item => {
      const pending = item.status === 'Sedang Diproses' || item.status === 'Menunggu Verifikasi';
      const isShipped = item.status === 'Dikirim' || item.status === 'Selesai';
      const isOrdered = item.status === 'Sudah Dipesan di Shopee';
      const isPaid = item.status === 'Lunas' || isOrdered || isShipped;
      const badgeCol = pending ? '#f59e0b' : (isShipped ? '#38bdf8' : (isOrdered ? '#a78bfa' : (item.status === 'Lunas' ? '#10b981' : '#ef4444')));
      const waDigits = String(item.userPhone || '').replace(/[^0-9]/g, '');
      const waLink = waDigits.startsWith('0') ? '62' + waDigits.slice(1) : waDigits;
      return `
        <div style="background:#0b1224;border:1px solid ${pending ? '#f59e0b' : '#334155'};border-radius:12px;padding:11px;margin-bottom:10px;font-size:12px;line-height:1.45;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
            <b style="color:#fde68a;font-size:13px;">${esc(item.productName || 'Pesanan')}</b>
            <span style="background:${badgeCol};color:#0f172a;font-size:10px;font-weight:900;padding:2px 7px;border-radius:99px;white-space:nowrap;">${esc(item.status || 'Sedang Diproses')}</span>
          </div>
          <div>Pembeli: <b>${esc(item.userName || '-')}</b> · WA: <a href="${esc(waHref(waLink))}" style="color:#7dd3fc;">${esc(item.userPhone || '-')}</a></div>
          ${item.baseAmount ? `<div>Nominal: <b style="color:#6ee7b7;">${fmtRp(item.baseAmount)}</b></div>` : ''}
          ${item.userAddress ? `<div style="color:#cbd5e1;">Alamat: ${esc(item.userAddress)}</div>` : ''}
          <div style="color:#94a3b8;font-size:11px;margin-bottom:4px;">Waktu: ${fmtTime(item.createdAt)}</div>
          ${item.shopeeOrderNo ? `<div style="font-size:11px;color:#ddd6fe;margin-bottom:2px;">No. Order Shopee: <b>${esc(item.shopeeOrderNo)}</b></div>` : ''}
          ${item.trackingNumber ? `<div style="font-size:11px;color:#7dd3fc;margin-bottom:4px;">Resi: <b>${esc(item.courier ? item.courier + ' — ' : '')}${esc(item.trackingNumber)}</b></div>` : ''}
          ${item.proofImageDataUrl ? `<div style="margin-bottom:8px;"><img src="${esc(item.proofImageDataUrl)}" data-proof="${esc(item.id)}" class="tm-adm-proof-img" style="width:100%;max-height:160px;object-fit:cover;border-radius:8px;border:1px solid #475569;cursor:pointer;" title="Klik untuk memperbesar"></div>` : '<div style="color:#fca5a5;font-size:11px;margin-bottom:6px;">(Tidak ada gambar bukti)</div>'}
          ${pending ? `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:6px;">
              <button type="button" class="tm-adm-approve-bank" data-id="${esc(item.id)}" style="background:#10b981;color:#052e16;border:0;border-radius:8px;padding:9px 6px;font-size:11.5px;font-weight:900;cursor:pointer;">✅ Sudah Masuk</button>
              <button type="button" class="tm-adm-cancel-bank" data-id="${esc(item.id)}" style="background:#dc2626;color:#fff;border:0;border-radius:8px;padding:9px 6px;font-size:11.5px;font-weight:900;cursor:pointer;">❌ Batalkan</button>
            </div>
          ` : ''}
          ${isPaid ? `
            <div style="margin-top:6px;padding-top:7px;border-top:1px dashed #334155;">
              <div style="font-size:10.5px;font-weight:800;color:#fde68a;margin-bottom:5px;">Jembatan Dropship Shopee (Khusus Admin)</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;">
                <button type="button" class="tm-adm-copy-ds" data-id="${esc(item.id)}" style="background:#334155;color:#f8fafc;border:1px solid #64748b;border-radius:7px;padding:7px 5px;font-size:11px;font-weight:800;cursor:pointer;">📋 Salin Data Dropship</button>
                <button type="button" class="tm-adm-open-shopee" data-id="${esc(item.id)}" style="background:#ea580c;color:#fff;border:0;border-radius:7px;padding:7px 5px;font-size:11px;font-weight:800;cursor:pointer;">${item.supplierUrl ? '🛒 Buka Link Shopee' : '🔗 Atur Link Shopee'}</button>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                <button type="button" class="tm-adm-set-order" data-id="${esc(item.id)}" style="background:#6d28d9;color:#fff;border:0;border-radius:7px;padding:7px 5px;font-size:11px;font-weight:800;cursor:pointer;">📝 No. Order Shopee</button>
                <button type="button" class="tm-adm-send-resi" data-id="${esc(item.id)}" style="background:#0284c7;color:#fff;border:0;border-radius:7px;padding:7px 5px;font-size:11px;font-weight:800;cursor:pointer;">🚚 Input Resi & WA</button>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    wrap.querySelectorAll('.tm-adm-proof-img').forEach(img => {
      img.onclick = () => showProofLightbox(img.src);
    });
    wrap.querySelectorAll('.tm-adm-approve-bank').forEach(btn => {
      btn.onclick = () => handleVerifyBank(btn.dataset.id, true, btn);
    });
    wrap.querySelectorAll('.tm-adm-cancel-bank').forEach(btn => {
      btn.onclick = () => handleVerifyBank(btn.dataset.id, false, btn);
    });
    wrap.querySelectorAll('.tm-adm-copy-ds').forEach(btn => {
      btn.onclick = () => {
        const it = bankOrdersCache.find(x => x.id === btn.dataset.id);
        if (!it) return;
        copyTextSafe(makeDropshipClipboardText(it), 'Data dropship & catatan tanpa nota berhasil disalin. Siap tempel di Shopee!');
      };
    });
    wrap.querySelectorAll('.tm-adm-open-shopee').forEach(btn => {
      btn.onclick = async () => {
        const it = bankOrdersCache.find(x => x.id === btn.dataset.id);
        if (!it) return;
        if (it.supplierUrl) {
          window.open(it.supplierUrl, '_blank');
          return;
        }
        const url = prompt('Tempel Link Produk Supplier Shopee (rahasia Admin, tidak terlihat pembeli):', '');
        if (!url || !url.trim()) return;
        const clean = url.trim();
        const db = getDb();
        if (!db) { alert('Database belum siap.'); return; }
        await db.collection('directBankOrders').doc(it.id).update({ supplierUrl: clean }).catch(() => {});
        if (it.productId) {
          await db.collection('warungProducts').doc(it.productId).update({ supplierUrl: clean }).catch(() => {});
        }
        alert('Link supplier Shopee tersimpan.');
      };
    });
    wrap.querySelectorAll('.tm-adm-set-order').forEach(btn => {
      btn.onclick = async () => {
        const it = bankOrdersCache.find(x => x.id === btn.dataset.id);
        if (!it) return;
        const no = prompt('Masukkan No. Pesanan Shopee (anti order ganda):', it.shopeeOrderNo || '');
        if (!no || !no.trim()) return;
        const db = getDb();
        if (!db) { alert('Database belum siap.'); return; }
        await db.collection('directBankOrders').doc(it.id).update({
          shopeeOrderNo: no.trim(),
          status: 'Sudah Dipesan di Shopee',
          orderedAt: Date.now()
        });
      };
    });
    wrap.querySelectorAll('.tm-adm-send-resi').forEach(btn => {
      btn.onclick = async () => {
        const it = bankOrdersCache.find(x => x.id === btn.dataset.id);
        if (!it) return;
        const courier = prompt('Nama Ekspedisi (cth: J&T / Shopee Express / SiCepat):', it.courier || '') || '';
        const resi = prompt('Masukkan Nomor Resi Pengiriman:', it.trackingNumber || '');
        if (!resi || !resi.trim()) return;
        const db = getDb();
        if (!db) { alert('Database belum siap.'); return; }
        const msg = makeShippedUnboxingReply(it, courier.trim(), resi.trim());
        await db.collection('directBankOrders').doc(it.id).update({
          courier: courier.trim(),
          trackingNumber: resi.trim(),
          status: 'Dikirim',
          shippedAt: Date.now(),
          shippedMessage: msg
        });
        if (typeof window.sendViaFonnte === 'function' && it.userPhone) {
          window.sendViaFonnte(it.userPhone, msg).catch(() => {});
          alert('Resi tersimpan & pesan WA + aturan unboxing otomatis dikirim.');
        } else if (it.userPhone) {
          if (confirm('Resi tersimpan & pesan sudah disalin.\nBuka WhatsApp untuk kirim ke pembeli sekarang?')) {
            openWhatsAppDirect(it.userPhone, msg);
          }
        }
      };
    });
  }

  async function handleVerifyBank(orderId, isApproved, btn) {
    const db = getDb();
    if (!db) { alert('Database belum siap.'); return; }
    const item = bankOrdersCache.find(x => x.id === orderId);
    if (!item) return;

    if (!isApproved) {
      const ok = confirm(`Batalkan pesanan "${item.productName}" dari ${item.userName}?\n\nPembeli akan mendapat pesan sopan bahwa transfer belum terdeteksi masuk.`);
      if (!ok) return;
    }

    btn.disabled = true;
    const origTxt = btn.textContent;
    btn.textContent = '⏳ Memproses...';
    try {
      const status = isApproved ? 'Lunas' : 'Dibatalkan - Transfer Belum Masuk';
      const reply = isApproved
        ? makeApprovedReply(item.productName, item.userName)
        : makePoliteCancelReply(item.productName, item.userName);

      await db.collection('directBankOrders').doc(orderId).update({
        status,
        replyMessage: reply,
        verifiedAt: Date.now()
      });

      if (isApproved && item.userId) {
        await db.collection('users').doc(item.userId).update({
          accountStatus: 'aktif',
          lastShoppedAt: Date.now()
        }).catch(() => {});
      }
      if (typeof window.sendViaFonnte === 'function' && item.userPhone) {
        window.sendViaFonnte(item.userPhone, reply).catch(() => {});
      }
      // Jika tidak ada Fonnte otomatis di halaman ini, tawarkan kirim WA manual
      if (typeof window.sendViaFonnte !== 'function' && item.userPhone) {
        if (confirm('Status sudah diperbarui & pesan sudah disalin.\nBuka WhatsApp untuk kirim ke pembeli sekarang?')) {
          openWhatsAppDirect(item.userPhone, reply);
        }
      }
    } catch (e) {
      alert('Gagal memproses: ' + (e.message || e));
      btn.disabled = false;
      btn.textContent = origTxt;
    }
  }

  function renderProdList() {
    const wrap = document.getElementById('tmAdmListProd');
    if (!wrap) return;
    if (!prodSubsCache.length) {
      wrap.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:24px;font-size:12.5px;">Belum ada pengajuan produk dari pemilik warung.</div>';
      return;
    }
    wrap.innerHTML = prodSubsCache.map(sub => {
      const pending = isPendingProdSub(sub);
      const badgeCol = pending ? '#f59e0b' : (sub.status === 'Disetujui' ? '#10b981' : '#ef4444');
      const vids = Array.isArray(sub.videoUrls) ? sub.videoUrls : [];
      return `
        <div style="background:#0b1224;border:1px solid ${pending ? '#10b981' : '#334155'};border-radius:12px;padding:11px;margin-bottom:10px;font-size:12px;line-height:1.45;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
            <b style="color:#fde68a;font-size:13px;">${esc(sub.name || 'Produk')}</b>
            <span style="background:${badgeCol};color:#0f172a;font-size:10px;font-weight:900;padding:2px 7px;border-radius:99px;white-space:nowrap;">${esc(sub.status || 'Menunggu ACC')}</span>
          </div>
          <div style="color:#cbd5e1;">Pemilik Warung: <b>${esc(sub.ownerName || '-')}</b></div>
          <div style="color:#94a3b8;margin:4px 0;">${esc(sub.description || '-')}</div>
          ${sub.photoUrl ? `<img src="${esc(sub.photoUrl)}" style="width:100%;max-height:150px;object-fit:cover;border-radius:8px;border:1px solid #334155;margin:6px 0;">` : ''}
          ${vids.length ? `<div style="font-size:11px;margin-bottom:6px;">Video: ${vids.map((v, i) => `<a href="${esc(v)}" target="_blank" style="color:#7dd3fc;margin-right:8px;">Video ${i + 1}</a>`).join('')}</div>` : ''}
          ${pending ? `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:6px 0 8px;">
              <div>
                <label style="font-size:10.5px;color:#cbd5e1;">Harga Modal (Rp)</label>
                <input type="number" id="tmAdmModal_${esc(sub.id)}" placeholder="cth: 35000" style="width:100%;box-sizing:border-box;padding:7px;border-radius:7px;border:1px solid #475569;background:#0f172a;color:#fff;font-size:12px;">
              </div>
              <div>
                <label style="font-size:10.5px;color:#cbd5e1;">Harga Jual (Rp)</label>
                <input type="number" id="tmAdmSell_${esc(sub.id)}" placeholder="cth: 50000" style="width:100%;box-sizing:border-box;padding:7px;border-radius:7px;border:1px solid #475569;background:#0f172a;color:#fff;font-size:12px;">
              </div>
            </div>
            <div style="margin-bottom:8px;">
              <label style="font-size:10.5px;color:#fde68a;">Link Supplier Shopee (Opsional, Rahasia Admin)</label>
              <input type="url" id="tmAdmSup_${esc(sub.id)}" placeholder="https://shopee.co.id/..." style="width:100%;box-sizing:border-box;padding:7px;border-radius:7px;border:1px solid #475569;background:#0f172a;color:#fff;font-size:11.5px;">
            </div>
            <div style="display:grid;grid-template-columns:2fr 1fr;gap:7px;">
              <button type="button" class="tm-adm-acc-prod" data-id="${esc(sub.id)}" style="background:#10b981;color:#052e16;border:0;border-radius:8px;padding:9px;font-size:11.5px;font-weight:900;cursor:pointer;">✅ ACC & Tayangkan</button>
              <button type="button" class="tm-adm-rej-prod" data-id="${esc(sub.id)}" style="background:#dc2626;color:#fff;border:0;border-radius:8px;padding:9px;font-size:11.5px;font-weight:900;cursor:pointer;">❌ Tolak</button>
            </div>
          ` : `<div style="font-size:11px;color:#6ee7b7;">Modal: ${fmtRp(sub.modalPrice || 0)} · Jual: ${fmtRp(sub.sellPrice || 0)}</div>`}
        </div>
      `;
    }).join('');

    wrap.querySelectorAll('.tm-adm-acc-prod').forEach(btn => {
      btn.onclick = () => handleApproveProd(btn.dataset.id, btn);
    });
    wrap.querySelectorAll('.tm-adm-rej-prod').forEach(btn => {
      btn.onclick = () => handleRejectProd(btn.dataset.id, btn);
    });
  }

  async function handleApproveProd(subId, btn) {
    const db = getDb();
    if (!db) { alert('Database belum siap.'); return; }
    const mp = Math.round(Number((document.getElementById('tmAdmModal_' + subId) || {}).value) || 0);
    const sp = Math.round(Number((document.getElementById('tmAdmSell_' + subId) || {}).value) || 0);
    if (mp <= 0 || sp <= mp) {
      alert('Isi Harga Modal & Harga Jual dengan benar (Harga Jual harus lebih besar dari Harga Modal).');
      return;
    }
    btn.disabled = true;
    btn.textContent = '⏳ Menayangkan...';
    try {
      const sub = prodSubsCache.find(x => x.id === subId);
      if (!sub) return;
      await db.collection('warungProducts').add({
        ownerId: sub.ownerId || '',
        produsenTokoName: sub.ownerName || 'Mitra Warung',
        name: sub.name || '',
        description: sub.description || '',
        photoUrl: sub.photoUrl || '',
        photoUrls: sub.photoUrl ? [sub.photoUrl] : [],
        videoUrl: (Array.isArray(sub.videoUrls) && sub.videoUrls[0]) || '',
        videoUrls: Array.isArray(sub.videoUrls) ? sub.videoUrls : [],
        imageUrl: sub.photoUrl || '',
        photos: sub.photoUrl ? [sub.photoUrl] : [],
        videos: Array.isArray(sub.videoUrls) ? sub.videoUrls : [],
        modalPrice: mp,
        sellPrice: sp,
        supplierUrl: ((document.getElementById('tmAdmSup_' + subId) || {}).value || '').trim(),
        stock: 10,
        active: true,
        approvedAt: Date.now(),
        createdAt: Date.now()
      });
      await db.collection('warungProductSubmissions').doc(subId).update({
        status: 'Disetujui',
        modalPrice: mp,
        sellPrice: sp,
        approvedAt: Date.now()
      });
    } catch (e) {
      alert('Gagal ACC produk: ' + (e.message || e));
      btn.disabled = false;
      btn.textContent = '✅ ACC & Tayangkan';
    }
  }

  async function handleRejectProd(subId, btn) {
    const db = getDb();
    if (!db) return;
    const reason = prompt('Alasan penolakan (opsional):', 'Foto atau deskripsi belum lengkap');
    if (reason === null) return;
    btn.disabled = true;
    try {
      await db.collection('warungProductSubmissions').doc(subId).update({
        status: 'Ditolak',
        rejectReason: reason,
        rejectedAt: Date.now()
      });
    } catch (e) {
      alert('Gagal menolak: ' + (e.message || e));
      btn.disabled = false;
    }
  }

  function getSupplierUrlForOrder(o) {
    if (o.supplierUrl) return o.supplierUrl;
    const items = Array.isArray(o.items) ? o.items : [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it || !it.productId) continue;
      const prod = warungProductsCache.find(p => p.id === it.productId);
      if (prod && prod.supplierUrl) return prod.supplierUrl;
    }
    return '';
  }

  function makeWarungDropshipText(o) {
    const items = Array.isArray(o.items) ? o.items : [];
    const prodLines = items.length
      ? items.map(it => `${it.name || 'Produk'} × ${it.qty || 1}`).join(', ')
      : (o.productName || '-');
    return [
      '=== DATA DROPSHIP SHOPEE ===',
      `Kode Order: ${o.orderCode || o.id || '-'}`,
      `Produk: ${prodLines}`,
      `Nama Penerima: ${o.buyerName || '-'}`,
      `No. HP Penerima: ${o.buyerPhone || '-'}`,
      `Alamat Lengkap: ${o.buyerAddress || '-'}`,
      o.note ? `Catatan Pembeli: ${o.note}` : '',
      '',
      'Catatan untuk Penjual Shopee:',
      'Pesanan DROPSHIP — mohon tidak menyelipkan nota harga, label harga, maupun brosur toko di dalam paket. Pastikan varian & jumlah sesuai pesanan. Terima kasih.'
    ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n');
  }

  function renderDropshipCatalog() {
    const wrap = document.getElementById('tmAdmListDs');
    if (!wrap) return;

    const ordersHtml = (() => {
      if (!warungOrdersCache.length) {
        return '<div style="text-align:center;color:#94a3b8;padding:12px;font-size:12px;background:#0b1224;border:1px solid #334155;border-radius:10px;margin-bottom:12px;">Belum ada pesanan Warung Online (Saldo Utama).</div>';
      }
      const sorted = [...warungOrdersCache].sort((a, b) => {
        const doneA = (a.status === 'SELESAI' || a.status === 'DIBATALKAN_REFUND') ? 1 : 0;
        const doneB = (b.status === 'SELESAI' || b.status === 'DIBATALKAN_REFUND') ? 1 : 0;
        if (doneA !== doneB) return doneA - doneB;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
      return sorted.map(o => {
        const isCancelled = o.status === 'DIBATALKAN_REFUND';
        const isDone = o.status === 'SELESAI';
        const isShipped = o.status === 'DIKIRIM' || !!o.trackingNumber;
        const hasOrderNo = !!o.shopeeOrderNo;
        const supUrl = getSupplierUrlForOrder(o);
        const items = Array.isArray(o.items) ? o.items : [];
        const itemsTxt = items.length
          ? items.map(it => `• ${esc(it.name || 'Produk')} × ${it.qty || 1}`).join('<br>')
          : esc(o.productName || 'Pesanan');
        const waDigits = String(o.buyerPhone || '').replace(/[^0-9]/g, '');
        const waLink = waDigits.startsWith('0') ? '62' + waDigits.slice(1) : waDigits;
        const badgeTxt = o.trackingNumber ? 'Dikirim' : (hasOrderNo ? 'Dipesan Shopee' : (o.status || 'Menunggu'));
        const badgeCol = isCancelled ? '#ef4444' : (isDone ? '#10b981' : (isShipped ? '#38bdf8' : (hasOrderNo ? '#a78bfa' : '#f59e0b')));
        return `
          <div style="background:#0b1224;border:1px solid ${isCancelled ? '#475569' : (isShipped ? '#38bdf8' : (hasOrderNo ? '#a78bfa' : '#f59e0b'))};border-radius:12px;padding:11px;margin-bottom:10px;font-size:12px;line-height:1.45;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
              <b style="color:#fde68a;font-size:12.5px;">${esc(o.orderCode || o.id)}</b>
              <span style="background:${badgeCol};color:#0f172a;font-size:9.5px;font-weight:900;padding:2px 7px;border-radius:99px;white-space:nowrap;">${esc(badgeTxt)}</span>
            </div>
            <div style="color:#f8fafc;margin-bottom:3px;">${itemsTxt}</div>
            <div>Pembeli: <b>${esc(o.buyerName || '-')}</b> · WA: <a href="${esc(waHref(waLink))}" style="color:#7dd3fc;">${esc(o.buyerPhone || '-')}</a></div>
            <div>Total: <b style="color:#6ee7b7;">${fmtRp(o.totalBayar || o.sellTotal || 0)}</b> ${o.freeShippingApplied || Number(o.shippingFee || 0) === 0 ? '<span style="color:#86efac;font-size:10.5px;">(Free Ongkir)</span>' : `<span style="color:#94a3b8;font-size:10.5px;">(Ongkir ${fmtRp(o.shippingFee)})</span>`}</div>
            ${o.buyerAddress ? `<div style="color:#cbd5e1;">Alamat: ${esc(o.buyerAddress)}</div>` : ''}
            ${o.note ? `<div style="color:#fde68a;font-size:11px;">Catatan: ${esc(o.note)}</div>` : ''}
            <div style="color:#94a3b8;font-size:10.5px;margin-bottom:4px;">Waktu: ${fmtTime(o.createdAt)} · Saldo Utama</div>
            ${o.shopeeOrderNo ? `<div style="font-size:11px;color:#ddd6fe;margin-bottom:2px;">No. Order Shopee: <b>${esc(o.shopeeOrderNo)}</b></div>` : ''}
            ${o.trackingNumber ? `<div style="font-size:11px;color:#7dd3fc;margin-bottom:4px;">Resi: <b>${esc(o.courier ? o.courier + ' — ' : '')}${esc(o.trackingNumber)}</b></div>` : ''}
            ${!isCancelled ? `
              <div style="margin-top:6px;padding-top:7px;border-top:1px dashed #334155;">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;">
                  <button type="button" class="tm-adm-wo-copy" data-id="${esc(o.id)}" style="background:#334155;color:#f8fafc;border:1px solid #64748b;border-radius:7px;padding:7px 5px;font-size:11px;font-weight:800;cursor:pointer;">📋 Salin Data Dropship</button>
                  <button type="button" class="tm-adm-wo-shopee" data-id="${esc(o.id)}" style="background:#ea580c;color:#fff;border:0;border-radius:7px;padding:7px 5px;font-size:11px;font-weight:800;cursor:pointer;">${supUrl ? '🛒 Buka Link Shopee' : '🔗 Atur Link Shopee'}</button>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                  <button type="button" class="tm-adm-wo-order" data-id="${esc(o.id)}" style="background:#6d28d9;color:#fff;border:0;border-radius:7px;padding:7px 5px;font-size:11px;font-weight:800;cursor:pointer;">📝 No. Order Shopee</button>
                  <button type="button" class="tm-adm-wo-resi" data-id="${esc(o.id)}" style="background:#0284c7;color:#fff;border:0;border-radius:7px;padding:7px 5px;font-size:11px;font-weight:800;cursor:pointer;">🚚 Input Resi & WA</button>
                </div>
                ${o.trackingNumber ? `<button type="button" class="tm-adm-wo-resend-wa" data-id="${esc(o.id)}" style="width:100%;margin-top:6px;background:#16a34a;color:#fff;border:0;border-radius:7px;padding:7px 5px;font-size:11px;font-weight:800;cursor:pointer;">📲 Buka WA &amp; Salin Pesan Resi</button>` : ''}
              </div>
            ` : ''}
          </div>
        `;
      }).join('');
    })();

    const catalogHtml = !warungProductsCache.length
      ? '<div style="text-align:center;color:#94a3b8;padding:14px;font-size:12px;">Belum ada produk di Warung Online.</div>'
      : warungProductsCache.map(p => {
          const hasLink = !!p.supplierUrl;
          return `
            <div style="background:#0b1224;border:1px solid ${hasLink ? '#ea580c' : '#334155'};border-radius:11px;padding:10px;margin-bottom:8px;font-size:12px;line-height:1.4;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:3px;">
                <b style="color:#fde68a;font-size:12.5px;">${esc(p.name || 'Produk')}</b>
                <span style="background:${hasLink ? '#ea580c' : '#475569'};color:#fff;font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:99px;white-space:nowrap;">${hasLink ? 'Link Siap' : 'Belum Ada Link'}</span>
              </div>
              <div style="color:#cbd5e1;font-size:11px;margin-bottom:6px;">Modal: ${fmtRp(p.modalPrice || 0)} · Jual: ${fmtRp(p.sellPrice || 0)}</div>
              <div style="display:grid;grid-template-columns:${hasLink ? '1fr 1fr' : '1fr'};gap:6px;">
                <button type="button" class="tm-adm-ds-edit" data-id="${esc(p.id)}" style="background:#334155;color:#f8fafc;border:1px solid #64748b;border-radius:7px;padding:7px;font-size:11px;font-weight:800;cursor:pointer;">${hasLink ? '✏️ Ubah Link Shopee' : '🔗 Simpan Link Shopee'}</button>
                ${hasLink ? `<button type="button" class="tm-adm-ds-go" data-id="${esc(p.id)}" style="background:#ea580c;color:#fff;border:0;border-radius:7px;padding:7px;font-size:11px;font-weight:800;cursor:pointer;">🛒 Buka Shopee</button>` : ''}
              </div>
            </div>
          `;
        }).join('');

    wrap.innerHTML =
      '<div style="font-size:11.5px;font-weight:900;color:#fde68a;margin-bottom:6px;">📦 Pesanan Warung Online (Saldo Utama)</div>' +
      '<div style="font-size:10.5px;color:#cbd5e1;background:#0b1224;border:1px solid #334155;border-radius:8px;padding:6px 9px;margin-bottom:8px;line-height:1.4;">Pesanan yang dibayar pakai <b>Saldo Utama</b> muncul di sini. Tempel <b>No. Order Shopee</b> & <b>No. Resi</b> langsung di kartu pesanan.</div>' +
      ordersHtml +
      '<div style="font-size:11.5px;font-weight:900;color:#fdba74;margin:14px 0 6px;padding-top:10px;border-top:1px dashed #334155;">🔗 Link Supplier Shopee (Per Produk — Rahasia Admin)</div>' +
      catalogHtml;

    wrap.querySelectorAll('.tm-adm-wo-copy').forEach(btn => {
      btn.onclick = () => {
        const o = warungOrdersCache.find(x => x.id === btn.dataset.id);
        if (!o) return;
        copyTextSafe(makeWarungDropshipText(o), 'Data dropship & catatan tanpa nota berhasil disalin. Siap tempel di Shopee!');
      };
    });
    wrap.querySelectorAll('.tm-adm-wo-shopee').forEach(btn => {
      btn.onclick = async () => {
        const o = warungOrdersCache.find(x => x.id === btn.dataset.id);
        if (!o) return;
        const existingUrl = getSupplierUrlForOrder(o);
        if (existingUrl) {
          window.open(existingUrl, '_blank');
          return;
        }
        const url = prompt('Tempel Link Produk Supplier Shopee (rahasia Admin, tidak terlihat pembeli):', '');
        if (!url || !url.trim()) return;
        const clean = url.trim();
        const db = getDb();
        if (!db) { alert('Database belum siap.'); return; }
        await db.collection('warungOrders').doc(o.id).update({ supplierUrl: clean }).catch(() => {});
        const firstPid = Array.isArray(o.items) && o.items[0] ? o.items[0].productId : '';
        if (firstPid) {
          await db.collection('warungProducts').doc(firstPid).update({ supplierUrl: clean }).catch(() => {});
        }
        alert('Link supplier Shopee tersimpan.');
      };
    });
    wrap.querySelectorAll('.tm-adm-wo-order').forEach(btn => {
      btn.onclick = async () => {
        const o = warungOrdersCache.find(x => x.id === btn.dataset.id);
        if (!o) return;
        const no = prompt('Tempel No. Pesanan Shopee (anti order ganda):', o.shopeeOrderNo || '');
        if (!no || !no.trim()) return;
        const db = getDb();
        if (!db) { alert('Database belum siap.'); return; }
        await db.collection('warungOrders').doc(o.id).update({
          shopeeOrderNo: no.trim(),
          dropshipStatus: 'Sudah Dipesan di Shopee',
          orderedAt: Date.now()
        });
      };
    });
    wrap.querySelectorAll('.tm-adm-wo-resi').forEach(btn => {
      btn.onclick = async () => {
        const o = warungOrdersCache.find(x => x.id === btn.dataset.id);
        if (!o) return;
        const courier = prompt('Nama Ekspedisi (cth: J&T / Shopee Express / SiCepat):', o.courier || '') || '';
        const resi = prompt('Tempel Nomor Resi Pengiriman:', o.trackingNumber || '');
        if (!resi || !resi.trim()) return;
        const db = getDb();
        if (!db) { alert('Database belum siap.'); return; }
        const prodName = Array.isArray(o.items) && o.items.length
          ? o.items.map(it => `${it.name || 'Produk'} × ${it.qty || 1}`).join(', ')
          : (o.productName || 'produk');
        const msg = makeShippedUnboxingReply({ userName: o.buyerName, productName: prodName }, courier.trim(), resi.trim());
        const patch = {
          courier: courier.trim(),
          trackingNumber: resi.trim(),
          courierInfo: (courier.trim() ? courier.trim() + ' — ' : '') + resi.trim(),
          dropshipStatus: 'Dikirim',
          shippedAt: Date.now(),
          shippedMessage: msg
        };
        if (o.status === 'MENUNGGU_DIPROSES' || o.status === 'DIPROSES' || !o.status) {
          patch.status = 'DIKIRIM';
        }
        await db.collection('warungOrders').doc(o.id).update(patch);
        if (typeof window.sendViaFonnte === 'function' && o.buyerPhone) {
          window.sendViaFonnte(o.buyerPhone, msg).catch(() => {});
          alert('Resi tersimpan & pesan WA + aturan unboxing otomatis dikirim.');
        } else if (o.buyerPhone) {
          if (confirm('Resi tersimpan & pesan sudah disalin.\nBuka WhatsApp untuk kirim ke pembeli sekarang?')) {
            openWhatsAppDirect(o.buyerPhone, msg);
          }
        }
      };
    });

    wrap.querySelectorAll('.tm-adm-wo-resend-wa').forEach(btn => {
      btn.onclick = () => {
        const o = warungOrdersCache.find(x => x.id === btn.dataset.id);
        if (!o || !o.buyerPhone) { alert('Nomor WA pembeli tidak ditemukan.'); return; }
        const prodName = Array.isArray(o.items) && o.items.length
          ? o.items.map(it => `${it.name || 'Produk'} × ${it.qty || 1}`).join(', ')
          : (o.productName || 'produk');
        const msg = o.shippedMessage || makeShippedUnboxingReply({ userName: o.buyerName, productName: prodName }, o.courier || '', o.trackingNumber || '');
        openWhatsAppDirect(o.buyerPhone, msg);
      };
    });

    wrap.querySelectorAll('.tm-adm-ds-edit').forEach(btn => {
      btn.onclick = async () => {
        const p = warungProductsCache.find(x => x.id === btn.dataset.id);
        if (!p) return;
        const url = prompt(`Tempel Link Produk Supplier Shopee untuk "${p.name}" (rahasia Admin):`, p.supplierUrl || '');
        if (url === null) return;
        const db = getDb();
        if (!db) { alert('Database belum siap.'); return; }
        await db.collection('warungProducts').doc(p.id).update({ supplierUrl: url.trim() });
      };
    });
    wrap.querySelectorAll('.tm-adm-ds-go').forEach(btn => {
      btn.onclick = () => {
        const p = warungProductsCache.find(x => x.id === btn.dataset.id);
        if (p && p.supplierUrl) window.open(p.supplierUrl, '_blank');
      };
    });
  }

  let listenersStarted = false;
  function startListeners() {
    if (listenersStarted) return;
    const db = getDb();
    if (!db) return;
    listenersStarted = true;

    db.collection('directBankOrders').orderBy('createdAt', 'desc').limit(50).onSnapshot(snap => {
      bankOrdersCache = snap.docs
        .map(d => ({ id: d.id, ...(d.data() || {}) }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      updateFabBadge();
      renderBankList();
    }, () => {});

    db.collection('warungProductSubmissions').orderBy('createdAt', 'desc').limit(50).onSnapshot(snap => {
      prodSubsCache = snap.docs
        .map(d => ({ id: d.id, ...(d.data() || {}) }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      updateFabBadge();
      renderProdList();
    }, (err) => {
      const wrap = document.getElementById('tmAdmListProd');
      if (wrap) wrap.innerHTML = `<div style="text-align:center;color:#fca5a5;padding:18px;font-size:12px;">Gagal memuat pengajuan produk: ${esc((err && err.message) || err)}</div>`;
    });

    db.collection('warungProducts').limit(100).onSnapshot(snap => {
      warungProductsCache = snap.docs
        .map(d => ({ id: d.id, ...(d.data() || {}) }))
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
      updateFabBadge();
      renderDropshipCatalog();
    }, () => {});

    db.collection('warungOrders').orderBy('createdAt', 'desc').limit(50).onSnapshot(snap => {
      warungOrdersCache = snap.docs
        .map(d => ({ id: d.id, ...(d.data() || {}) }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      updateFabBadge();
      renderDropshipCatalog();
    }, () => {});
  }

  function ensureFab() {
    let fab = document.getElementById('tmAdminFab');
    if (!fab) {
      fab = document.createElement('button');
      fab.type = 'button';
      fab.id = 'tmAdminFab';
      fab.style.cssText = 'display:none;position:fixed;right:12px;top:64px;z-index:9995;background:linear-gradient(135deg,#0f172a,#1e3a8a);color:#fde68a;border:1.5px solid #f59e0b;border-radius:999px;padding:8px 12px;font-size:11.5px;font-weight:900;box-shadow:0 6px 18px rgba(0,0,0,0.45);cursor:pointer;align-items:center;gap:5px;';
      fab.innerHTML = '<span>🛡️ Admin</span><span id="tmAdminFabBadge" style="display:none;background:#ef4444;color:#fff;font-size:10px;font-weight:900;padding:1px 6px;border-radius:99px;">0</span>';
      fab.onclick = () => {
        const m = ensureModal();
        m.style.display = 'flex';
        startListeners();
        renderBankList();
        renderProdList();
        renderDropshipCatalog();
      };
      document.body.appendChild(fab);
    }
    const admin = isAdminUser();
    fab.style.display = admin ? 'inline-flex' : 'none';
    if (admin) startListeners();
  }

  // Auto-buka menu Top Up Saldo Utama via QRIS saat datang dari Warung Online (?open=topup_qris)
  function checkAutoOpenTopupQris() {
    try {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get('open') === 'topup_qris') {
        try { sessionStorage.setItem('tm_auto_open_topup', '1'); } catch (_) {}
      }
      const shouldOpen = (() => {
        try { return sessionStorage.getItem('tm_auto_open_topup') === '1'; } catch (_) { return qs.get('open') === 'topup_qris'; }
      })();
      if (!shouldOpen) return;

      let attempts = 0;
      const timer = setInterval(() => {
        attempts++;
        const bodyTxt = (document.body && document.body.innerText) || '';
        // Tunggu sampai loading "Memeriksa sesi Anda..." selesai & dashboard sudah tampil
        if (bodyTxt.includes('Memeriksa sesi Anda') || !bodyTxt.includes('Saldo Utama')) {
          if (attempts >= 40) clearInterval(timer);
          return;
        }
        const loginEl = document.getElementById('pageLogin');
        if (loginEl && window.getComputedStyle(loginEl).display !== 'none') {
          if (attempts >= 40) clearInterval(timer);
          return;
        }

        let opened = false;
        const fnNames = [
          'openTopupQris', 'openTopUpQris', 'bukaTopupQris', 'showTopupQris',
          'openTopupModal', 'openTopUpModal', 'showTopupModal', 'bukaTopup',
          'openIsiSaldo', 'bukaIsiSaldo', 'openDepositModal', 'goToTopup',
          'showPageTopup', 'openTopupPage'
        ];
        for (const name of fnNames) {
          if (typeof window[name] === 'function') {
            try { window[name](); opened = true; break; } catch (_) {}
          }
        }

        const clickCandidates = Array.from(document.querySelectorAll('button, a, div[onclick], span[onclick]'));
        // Prioritas 1: onclick/id mengandung topup/isisaldo/deposit + qris
        if (!opened) {
          const hit = clickCandidates.find(el => {
            const meta = ((el.id || '') + ' ' + (el.getAttribute('onclick') || '') + ' ' + (el.textContent || '')).toLowerCase();
            return (meta.includes('topup') || meta.includes('top up') || meta.includes('isi saldo') || meta.includes('isisaldo') || meta.includes('isi ulang')) && meta.includes('qris') && meta.length < 180;
          });
          if (hit) {
            try { hit.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
            hit.click();
            opened = true;
          }
        }
        // Prioritas 2: onclick/id/text mengandung topup / isi saldo / deposit (walaupun di bawah layar)
        if (!opened) {
          const hit2 = clickCandidates.find(el => {
            const oc = (el.getAttribute('onclick') || '').toLowerCase();
            const id = (el.id || '').toLowerCase();
            const tx = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
            const isTopup =
              oc.includes('topup') || oc.includes('isisaldo') || oc.includes('deposit') ||
              id.includes('topup') || id.includes('isisaldo') ||
              ((tx.includes('top up') || tx.includes('topup') || tx.includes('isi saldo') || tx.includes('isi ulang saldo')) && tx.length < 40);
            if (!isTopup) return false;
            // Jangan klik tombol verifikasi admin
            if (tx.includes('riwayat') || tx.includes('cek') || tx.includes('verifikasi') || tx.includes('tolak') || tx.includes('approve')) return false;
            return true;
          });
          if (hit2) {
            try { hit2.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
            hit2.click();
            opened = true;
          }
        }

        if (opened || attempts >= 40) {
          clearInterval(timer);
          try { sessionStorage.removeItem('tm_auto_open_topup'); } catch (_) {}
          try {
            qs.delete('open');
            const newUrl = window.location.pathname + (qs.toString() ? '?' + qs.toString() : '') + window.location.hash;
            window.history.replaceState({}, '', newUrl);
          } catch (_) {}
        }
      }, 500);
    } catch (_) {}
  }

  function boot() {
    ensureFab();
    checkAutoOpenTopupQris();
    setInterval(ensureFab, 1500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  // ============================================================
  // RIWAYAT KOMISI KLIK-LANGSUNG (ADMIN & USER)
  // ============================================================
  function getActiveUserObj() {
    try {
      if (typeof currentUser !== 'undefined' && currentUser && typeof currentUser === 'object' && (currentUser.id || currentUser.phone || currentUser.name)) {
        return currentUser;
      }
      if (window.currentUser && typeof window.currentUser === 'object' && (window.currentUser.id || window.currentUser.phone || window.currentUser.name)) {
        return window.currentUser;
      }
      const keys = ['session', 'tm_user', 'currentUser', 'warung_user', 'toko_user'];
      for (const k of keys) {
        const raw = localStorage.getItem(k);
        if (!raw) continue;
        const u = JSON.parse(raw);
        if (u && typeof u === 'object' && (u.id || u.phone || u.name)) return u;
      }
    } catch (_) {}
    return null;
  }

  function classifyKomisiRecord(rec) {
    const t = String(rec.type || rec.kategori || '').toLowerCase();
    const k = String(rec.ket || rec.note || rec.description || '').toLowerCase();
    const blob = t + ' ' + k;
    if (blob.includes('chain') || blob.includes('1%') || blob.includes('upline') || blob.includes('level')) return 'chain';
    if (blob.includes('bersih admin') || blob.includes('net admin') || blob.includes('laba bersih') || blob.includes('profit admin')) return 'admin';
    if (blob.includes('komisi 10') || blob.includes('10%') || blob.includes('pendaftar') || blob.includes('afiliasi') || blob.includes('referral') || blob.includes('sponsor')) return 'comm10';
    if (blob.includes('komisi') || blob.includes('omzet') || blob.includes('reward') || blob.includes('ksd') || blob.includes('bagi hasil') || blob.includes('fee') || blob.includes('margin') || blob.includes('laba')) return 'other';
    return '';
  }

  function ensureKomisiModal() {
    let m = document.getElementById('tmKomisiHistoryModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'tmKomisiHistoryModal';
    m.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;width:100vw;height:100dvh;box-sizing:border-box;z-index:100005;background:rgba(2,6,23,0.88);display:none;align-items:center;justify-content:center;padding:12px;font-family:system-ui,-apple-system,sans-serif;';
    m.innerHTML = `
      <div style="width:100%;max-width:500px;max-height:90vh;display:flex;flex-direction:column;background:#0f172a;color:#f8fafc;border:2px solid #f59e0b;border-radius:16px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.68);">
        <div style="padding:13px 16px;background:linear-gradient(90deg,#0f172a,#1e3a8a);border-bottom:1px solid #334155;display:flex;justify-content:space-between;align-items:center;">
          <div>
            <div id="tmKhTitle" style="font-size:15px;font-weight:900;color:#fde68a;">📊 Riwayat Komisi</div>
            <div id="tmKhSub" style="font-size:11px;color:#cbd5e1;">Rincian sumber komisi Anda</div>
          </div>
          <button type="button" id="tmKhClose" style="background:#334155;color:#fff;border:0;border-radius:8px;padding:5px 11px;font-weight:800;cursor:pointer;">✕</button>
        </div>
        <div id="tmKhTabs" style="display:flex;gap:6px;padding:9px 12px;background:#0b1224;border-bottom:1px solid #1e293b;overflow-x:auto;"></div>
        <div id="tmKhTotalBar" style="padding:8px 14px;background:#111c36;border-bottom:1px solid #1e293b;display:flex;justify-content:space-between;align-items:center;font-size:12px;">
          <span style="color:#cbd5e1;">Total ditampilkan</span>
          <b id="tmKhTotalVal" style="color:#6ee7b7;font-size:13.5px;">Rp 0</b>
        </div>
        <div id="tmKhBody" style="padding:12px;overflow-y:auto;flex:1;"></div>
      </div>
    `;
    document.body.appendChild(m);
    m.querySelector('#tmKhClose').onclick = () => { m.style.display = 'none'; };
    m.addEventListener('click', (ev) => { if (ev.target === m) m.style.display = 'none'; });
    return m;
  }

  let khEntriesCache = [];
  let khCurrentFilter = 'all';
  let khDiagHtml = '';

  function renderKomisiList() {
    const m = ensureKomisiModal();
    const isAdmin = isAdminUser();
    const body = m.querySelector('#tmKhBody');
    const totalEl = m.querySelector('#tmKhTotalVal');
    const tabsEl = m.querySelector('#tmKhTabs');

    const tabs = [
      { key: 'all', label: 'Semua', col: '#3b82f6' },
      { key: 'saldo', label: 'Saldo Utama', col: '#38bdf8' },
      { key: 'comm10', label: 'Komisi 10%', col: '#f59e0b' },
      { key: 'chain', label: 'Komisi Chain', col: '#a855f7' },
      { key: 'ksd', label: 'KSD', col: '#eab308' }
    ];
    if (isAdmin) {
      tabs.push({ key: 'admin', label: 'Bersih Admin', col: '#10b981' });
    }
    tabs.push({ key: 'other', label: 'Lainnya', col: '#0ea5e9' });

    tabsEl.innerHTML = tabs.map(t => {
      const active = khCurrentFilter === t.key;
      const cnt = t.key === 'all' ? khEntriesCache.length : khEntriesCache.filter(e => e.kind === t.key).length;
      return `<button type="button" data-kh-tab="${t.key}" style="white-space:nowrap;border-radius:99px;padding:6px 11px;font-size:11px;font-weight:800;cursor:pointer;border:${active ? '0' : '1px solid #475569'};background:${active ? t.col : '#1e293b'};color:${active ? '#0f172a' : '#e2e8f0'};">${t.label} (${cnt})</button>`;
    }).join('');
    tabsEl.querySelectorAll('[data-kh-tab]').forEach(btn => {
      btn.onclick = () => {
        khCurrentFilter = btn.getAttribute('data-kh-tab') || 'all';
        renderKomisiList();
      };
    });

    const filtered = khCurrentFilter === 'all'
      ? khEntriesCache
      : khEntriesCache.filter(e => e.kind === khCurrentFilter);

    const sumIn = filtered.reduce((acc, e) => acc + (e.sign === '-' ? 0 : (Number(e.amount) || 0)), 0);
    const sumOut = filtered.reduce((acc, e) => acc + (e.sign === '-' ? (Number(e.amount) || 0) : 0), 0);
    if (sumOut > 0) {
      totalEl.innerHTML = `<span style="color:#6ee7b7;">+${fmtRp(sumIn)}</span> <span style="color:#94a3b8;font-weight:600;">/</span> <span style="color:#fca5a5;">-${fmtRp(sumOut)}</span> <span style="color:#94a3b8;font-weight:600;font-size:11px;">(${filtered.length})</span>`;
    } else {
      totalEl.textContent = `${fmtRp(sumIn)} (${filtered.length} tx)`;
    }

    if (!filtered.length) {
      body.innerHTML = '<div style="text-align:center;color:#94a3b8;padding:24px 14px;font-size:12.5px;">Belum ada riwayat untuk kategori ini.</div>' + (isAdmin && khDiagHtml ? khDiagHtml : '');
      return;
    }

    body.innerHTML = filtered.map(e => {
      const badgeMap = {
        saldo: { txt: 'Saldo Utama', bg: '#38bdf8', fg: '#0f172a' },
        comm10: { txt: 'Komisi 10%', bg: '#f59e0b', fg: '#0f172a' },
        chain: { txt: 'Komisi Chain', bg: '#a855f7', fg: '#ffffff' },
        ksd: { txt: 'KSD (Non-PPOB)', bg: '#eab308', fg: '#0f172a' },
        admin: { txt: 'Bersih Admin', bg: '#10b981', fg: '#052e16' },
        other: { txt: 'Lainnya', bg: '#0ea5e9', fg: '#0f172a' }
      };
      const b = badgeMap[e.kind] || badgeMap.other;
      const isOut = e.sign === '-';
      const amtColor = isOut ? '#fca5a5' : '#6ee7b7';
      const amtPrefix = isOut ? '− ' : '+ ';
      return `
        <div style="background:#0b1224;border:1px solid #334155;border-radius:11px;padding:10px 11px;margin-bottom:8px;font-size:12px;line-height:1.45;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:3px;">
            <span style="background:${b.bg};color:${b.fg};font-size:9.5px;font-weight:900;padding:2px 7px;border-radius:99px;white-space:nowrap;">${b.txt}</span>
            <b style="color:${amtColor};font-size:13px;">${amtPrefix}${fmtRp(e.amount)}</b>
          </div>
          <div style="color:#f8fafc;font-weight:700;margin-bottom:2px;">${esc(e.title || 'Transaksi')}</div>
          ${e.detail ? `<div style="color:#cbd5e1;font-size:11.5px;margin-bottom:2px;">${esc(e.detail)}</div>` : ''}
          <div style="display:flex;justify-content:space-between;gap:8px;font-size:10.5px;color:#94a3b8;margin-top:3px;">
            <span>${isAdmin && e.recipient ? 'Penerima: ' + esc(e.recipient) : esc(e.source || '')}</span>
            <span style="white-space:nowrap;">${fmtTime(e.createdAt)}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  async function openKomisiHistoryModal(filterKey) {
    const m = ensureKomisiModal();
    const isAdmin = isAdminUser();
    const user = getActiveUserObj();
    const myId = user ? String(user.id || '').trim() : '';
    const myName = user ? String(user.name || '').trim().toLowerCase() : '';

    khCurrentFilter = (filterKey && (filterKey !== 'admin' || isAdmin)) ? filterKey : 'all';
    const titleMap = {
      saldo: isAdmin ? '💰 Riwayat Saldo (Admin)' : '💰 Riwayat Saldo Utama',
      comm10: isAdmin ? '📊 Riwayat Komisi 10% (Admin)' : '📊 Riwayat Komisi 10%',
      chain: isAdmin ? '🔗 Riwayat Komisi Chain (Admin)' : '🔗 Riwayat Komisi Chain (7 Chain)',
      ksd: isAdmin ? '🎫 Riwayat KSD Non-PPOB (Admin)' : '🎫 Riwayat KSD (Non-PPOB)',
      admin: '🏆 Laba Bersih Admin',
      all: isAdmin ? '📊 Riwayat Saldo & Komisi (Admin)' : '📊 Riwayat Saldo & Komisi Saya'
    };
    m.querySelector('#tmKhTitle').textContent = titleMap[khCurrentFilter] || titleMap.all;
    m.querySelector('#tmKhSub').textContent = isAdmin
      ? 'Sumber Saldo Utama, Komisi 10%, Chain, KSD & Bersih Admin'
      : 'Rincian dari mana saja saldo dan komisi Anda berasal';
    m.querySelector('#tmKhBody').innerHTML = '<div style="text-align:center;color:#fde68a;padding:28px 14px;font-size:12.5px;">⏳ Memuat riwayat saldo & komisi...</div>';
    m.style.display = 'flex';

    const db = getDb();
    if (!db) {
      m.querySelector('#tmKhBody').innerHTML = '<div style="text-align:center;color:#fca5a5;padding:24px;font-size:12px;">Database belum siap. Coba lagi sebentar.</div>';
      return;
    }

    const entries = [];
    const seenKeys = new Set();
    const pushEntry = (key, item) => {
      if (key && seenKeys.has(key)) return;
      if (key) seenKeys.add(key);
      if ((Number(item.amount) || 0) <= 0) return;
      entries.push(item);
    };

    // 1. Peta nama user (digunakan untuk rincian penerima, downline, & reward KSD Misi Ke-1)
    const userMap = {};
    try {
      const uSnap = await db.collection('users').get();
      uSnap.docs.forEach(doc => {
        userMap[doc.id] = doc.data() || {};
      });
    } catch (_) {}
    // Fallback resolusi user aktif berdasarkan nomor HP di header (#userMeta) bila id belum terbaca
    const phoneMeta = (document.getElementById('userMeta')?.textContent || '').replace(/\D/g, '');
    const userPhone = user ? String(user.phone || '').replace(/\D/g, '') : phoneMeta;
    let resolvedMyId = myId;
    let resolvedMyName = myName;
    if (!resolvedMyId && userPhone) {
      const hitUid = Object.keys(userMap).find(k => {
        const p = String(userMap[k].phone || '').replace(/\D/g, '');
        return p && (p === userPhone || p.endsWith(userPhone.slice(-9)) || userPhone.endsWith(p.slice(-9)));
      });
      if (hitUid) {
        resolvedMyId = hitUid;
        if (!resolvedMyName && userMap[hitUid].name) resolvedMyName = String(userMap[hitUid].name).trim().toLowerCase();
      }
    }
    const userLabel = (uid) => {
      if (!uid) return '-';
      const key = String(uid).trim();
      if (key.toUpperCase() === 'ADMIN') return 'ADMIN';
      const u = userMap[key];
      return (u && (u.name || u.nama || u.tokoName)) ? String(u.name || u.nama || u.tokoName) : key;
    };
    const isMyDownline = (buyerUid, maxDepth) => {
      if (!resolvedMyId || !buyerUid) return 0;
      let cur = String(buyerUid).trim();
      const seen = new Set();
      for (let depth = 1; depth <= (maxDepth || 7); depth++) {
        if (!cur || seen.has(cur)) return 0;
        seen.add(cur);
        const u = userMap[cur];
        if (!u) return 0;
        const parent = String(u.parentId || u.sponsorId || u.registrarId || u.uplineId || '').trim();
        if (!parent) return 0;
        if (parent === resolvedMyId) return depth;
        cur = parent;
      }
      return 0;
    };

    // 2. Transfers / TopUp QRIS / Transfer Antar Afiliator / Edit Saldo Admin / Pencairan Warung
    const transferCols = ['transfers', 'transferHistory', 'commissionTransfers'];
    for (const colName of transferCols) {
      try {
        const trSnap = await db.collection(colName).get();
        trSnap.docs.forEach(doc => {
          const d = doc.data() || {};
          const rawAmt = Number(d.amount || d.nominal || d.jumlah || 0);
          if (!rawAmt) return;
          const absAmt = Math.abs(rawAmt);
          const tStr = String(d.type || d.kategori || '').trim();
          const tLow = tStr.toLowerCase();
          const kStr = String(d.ket || d.note || d.description || d.keterangan || '').trim();
          const fromId = String(d.fromUserId || d.senderId || d.pengirimId || '').trim();
          const fromName = String(d.fromUserName || d.fromName || d.senderName || '').trim();
          const toId = String(d.toUserId || d.userId || d.receiverId || d.penerimaId || d.toId || '').trim();
          const toName = String(d.toUserName || d.userName || d.penerimaName || d.toName || '').trim();
          const ts = d.createdAt || d.timestamp || d.date || 0;

          const komisiKind = classifyKomisiRecord(d);
          if (komisiKind) {
            if (!isAdmin) {
              if (komisiKind === 'admin') return;
              const matchId = resolvedMyId && toId && toId === resolvedMyId;
              const matchName = resolvedMyName && toName && toName.toLowerCase() === resolvedMyName;
              if (!matchId && !matchName) return;
            }
            pushEntry(colName + '_' + doc.id, {
              kind: komisiKind,
              sign: rawAmt < 0 ? '-' : '+',
              amount: absAmt,
              title: tStr || 'Komisi',
              detail: kStr,
              recipient: toName || (toId ? userLabel(toId) : (komisiKind === 'admin' ? 'ADMIN' : '-')),
              source: fromName ? ('Dari: ' + fromName) : (fromId ? ('Dari: ' + userLabel(fromId)) : ''),
              createdAt: ts
            });
            return;
          }

          // Mutasi Saldo Utama (Top Up QRIS, Transfer Antar Afiliator, QRIS Sesama, Edit Saldo, Pencairan/Belanja Warung)
          const isToMe = (resolvedMyId && toId === resolvedMyId) || (resolvedMyName && toName && toName.toLowerCase() === resolvedMyName);
          const isFromMe = (resolvedMyId && fromId === resolvedMyId) || (resolvedMyName && fromName && fromName.toLowerCase() === resolvedMyName);
          if (!isAdmin && !isToMe && !isFromMe) return;

          let sign = rawAmt < 0 ? '-' : '+';
          if (tLow.includes('belanja') && !toId) sign = '-';
          if (isFromMe && !isToMe) sign = '-';

          let sourceTxt = '';
          if (isFromMe && !isToMe) {
            sourceTxt = 'Ke: ' + (toName || (toId ? userLabel(toId) : 'Toko Modern'));
          } else if (fromName || fromId) {
            sourceTxt = 'Dari: ' + (fromName || userLabel(fromId));
          } else if (tLow.includes('topup') || tLow.includes('top up')) {
            sourceTxt = 'Top Up Saldo';
          } else if (tLow.includes('usersaldo') || tLow.includes('editadmin')) {
            sourceTxt = 'Admin Toko Modern';
          }

          pushEntry(colName + '_su_' + doc.id, {
            kind: 'saldo',
            sign,
            amount: absAmt,
            title: tStr === 'userSaldo' ? 'Penambahan / Edit Saldo Admin' : (tStr || 'Mutasi Saldo Utama'),
            detail: kStr,
            recipient: toName || (toId ? userLabel(toId) : '-'),
            source: sourceTxt,
            createdAt: ts
          });
        });
      } catch (_) {}
    }

    // 3. Topups manual yang sudah disetujui
    try {
      const tpSnap = await db.collection('topups').get();
      tpSnap.docs.forEach(doc => {
        const d = doc.data() || {};
        const st = String(d.status || '').toLowerCase();
        if (st && st !== 'approved' && st !== 'paid' && st !== 'selesai' && st !== 'berhasil') return;
        const uid = String(d.userId || '').trim();
        if (!isAdmin && (!resolvedMyId || uid !== resolvedMyId)) return;
        const amt = Number(d.amount || d.nominal || d.total || 0);
        if (amt <= 0) return;
        pushEntry('tp_' + doc.id, {
          kind: 'saldo',
          sign: '+',
          amount: amt,
          title: 'Top Up Saldo Utama (Disetujui)',
          detail: d.method || d.note || d.ket || 'Transfer / QRIS',
          recipient: d.userName || (uid ? userLabel(uid) : '-'),
          source: 'Top Up Resmi',
          createdAt: d.approvedAt || d.createdAt || 0
        });
      });
    } catch (_) {}

    // 4. Orders (Produk Digital / PPOB) — Komisi 10%, Komisi Chain, Bersih Admin, Pengeluaran Saldo Utama & KSD
    try {
      const ordSnap = await db.collection('orders').get();
      ordSnap.docs.forEach(doc => {
        const o = doc.data() || {};
        if (String(o.status || '').toUpperCase().includes('BATAL') || String(o.status || '').toUpperCase().includes('REJECT')) return;
        const itemsArr = Array.isArray(o.items) ? o.items : [];
        const prodName = itemsArr.length
          ? itemsArr.map(it => `${it.name || it.title || it.productName || 'Produk'} × ${it.qty || 1}`).join(', ')
          : (o.productName || o.itemName || o.produk || o.title || 'Produk Digital');
        const buyerId = String(o.userId || o.buyerId || '').trim();
        const buyer = o.userName || o.buyerName || o.nama || o.pembeli || userLabel(buyerId);
        const method = o.payMethod || o.paymentMethod || o.metode || o.payBy || '';
        const ts = o.createdAt || o.timestamp || o.approvedAt || o.completedAt || 0;
        const desc = `${prodName} • Pembeli: ${buyer}${method ? ' (' + method + ')' : ''}`;

        // 4a. Komisi 10% (pendaftar / afiliasi)
        const c10 = Number(o.komisiAfiliasiTotal || o.komisiAfiliasi || o.komisi10 || o.comm10 || o.regComm || o.regCommPaid || 0);
        const c10Admin = Number(o.adminKomisiAfiliasi || 0);
        const c10Uid = String(o.komisiAfiliasiTarget || o.registrarId || o.afiliasiId || o.sponsorId || '').trim();
        if (c10 > 0) {
          const isMine10 = resolvedMyId && (c10Uid === resolvedMyId || String(o.registrarId || '').trim() === resolvedMyId);
          if (isAdmin || isMine10) {
            pushEntry('ord_c10_' + doc.id, {
              kind: 'comm10',
              sign: '+',
              amount: c10,
              title: `Komisi 10% — ${prodName}`,
              detail: desc + (isAdmin && c10Admin > 0 ? ` • Masuk Admin: ${fmtRp(c10Admin)}` : ''),
              recipient: userLabel(c10Uid || (c10Admin > 0 ? 'ADMIN' : '')),
              source: `Pembeli: ${buyer}`,
              createdAt: ts
            });
          }
        }

        // 4b. Komisi Chain (totalReferralDistributed / referralBonusPerChain object map)
        const cChainTotal = Number(o.totalReferralDistributed || o.komisiChain || o.chainComm || o.totalChainComm || 0);
        const cChainMap = (o.referralBonusPerChain && typeof o.referralBonusPerChain === 'object' && !Array.isArray(o.referralBonusPerChain))
          ? o.referralBonusPerChain
          : null;
        const cChainPer = Number(o.komisiChainPerItem || (!cChainMap ? (o.referralBonusPerChain || 0) : 0) || 0);
        const cChainAdmin = Number(o.adminKomisiReferral || 0);
        if (cChainTotal > 0 || (isAdmin && cChainAdmin > 0) || (cChainMap && Object.keys(cChainMap).length > 0)) {
          if (isAdmin) {
            const recParts = cChainMap
              ? Object.keys(cChainMap).filter(u => Number(cChainMap[u] || 0) > 0).map(u => `${userLabel(u)}: ${fmtRp(Number(cChainMap[u] || 0))}`)
              : [];
            pushEntry('ord_ch_' + doc.id, {
              kind: 'chain',
              sign: '+',
              amount: cChainAdmin > 0 ? cChainAdmin : cChainTotal,
              title: `Komisi Chain — ${prodName}`,
              detail: desc + (cChainPer > 0 ? ` • Per chain: ${fmtRp(cChainPer)}` : '') + (cChainTotal > cChainAdmin && cChainAdmin > 0 ? ` • Total seluruh chain: ${fmtRp(cChainTotal)}` : ''),
              recipient: recParts.length ? recParts.join(', ') : (cChainTotal > 0 ? 'Rantai Afiliator (maks 7)' : 'ADMIN'),
              source: `Order: ${fmtRp(o.total || 0)}`,
              createdAt: ts
            });
          } else {
            const myChainAmt = cChainMap ? Number(cChainMap[resolvedMyId] || 0) : 0;
            const depth = isMyDownline(buyerId, 7);
            if (myChainAmt > 0) {
              pushEntry('ord_chu_' + doc.id, {
                kind: 'chain',
                sign: '+',
                amount: myChainAmt,
                title: `Komisi Chain${depth > 0 ? ' #' + depth : ''} — ${prodName}`,
                detail: desc,
                recipient: userLabel(resolvedMyId),
                source: depth > 0 ? `Chain ke-${depth}` : `Pembeli: ${buyer}`,
                createdAt: ts
              });
            } else if (!cChainMap && depth > 0 && cChainPer > 0) {
              pushEntry('ord_chu_' + doc.id, {
                kind: 'chain',
                sign: '+',
                amount: cChainPer * (Number(o.totalQty || 1) || 1),
                title: `Komisi Chain #${depth} — ${prodName}`,
                detail: desc,
                recipient: userLabel(resolvedMyId),
                source: `Chain ke-${depth}`,
                createdAt: ts
              });
            }
          }
        }

        // 4c. Bersih Admin
        const cAdm = Number(o.adminNetPenjualan || o.netAdminProfit || o.bersihAdmin || o.adminProfit || o.labaBersih || 0);
        if (cAdm > 0 && isAdmin) {
          pushEntry('ord_adm_' + doc.id, {
            kind: 'admin',
            sign: '+',
            amount: cAdm,
            title: `Bersih Admin — ${prodName}`,
            detail: desc,
            recipient: 'ADMIN',
            source: `Omzet: ${fmtRp(o.total || 0)}`,
            createdAt: ts
          });
        }

        // 4d. Pengeluaran Saldo Utama pembeli
        const cashReq = Number(o.cashRequired || 0);
        if (cashReq > 0 && (isAdmin || (resolvedMyId && buyerId === resolvedMyId))) {
          pushEntry('ord_spend_' + doc.id, {
            kind: 'saldo',
            sign: '-',
            amount: cashReq,
            title: `Belanja — ${prodName}`,
            detail: `Pembeli: ${buyer} • Bayar pakai Saldo Utama`,
            recipient: buyer,
            source: 'Pembelian Produk',
            createdAt: ts
          });
        }

        // 4e. Pengeluaran KSD pembeli
        const vUsed = Number(o.voucherUsed || 0);
        if (vUsed > 0 && (isAdmin || (resolvedMyId && buyerId === resolvedMyId))) {
          pushEntry('ord_ksd_' + doc.id, {
            kind: 'ksd',
            sign: '-',
            amount: vUsed,
            title: `Pakai KSD — ${prodName}`,
            detail: `Pembeli: ${buyer} • Bayar pakai KSD Non-PPOB`,
            recipient: buyer,
            source: 'Belanja Non-PPOB',
            createdAt: ts
          });
        }
      });
    } catch (_) {}

    // 5. Reward KSD Rp 10.000 Misi Ke-1 (dari registrasi + login pertama user baru)
    Object.keys(userMap).forEach(uid => {
      const u = userMap[uid];
      if (!u || !u.regDigitalRewardPaid) return;
      const sponsorId = String(u.registeredBy && u.registeredBy !== 'mandiri' ? u.registeredBy : (u.parentId || '')).trim();
      if (!sponsorId || sponsorId === 'ADMIN') return;
      if (!isAdmin && (!resolvedMyId || sponsorId !== resolvedMyId)) return;
      pushEntry('ksd_m1_' + uid, {
        kind: 'ksd',
        sign: '+',
        amount: 10000,
        title: `Reward KSD Misi Ke-1`,
        detail: `User baru daftar & login pertama: ${u.name || uid}`,
        recipient: userLabel(sponsorId),
        source: `Dari pendaftaran ${u.name || 'user baru'}`,
        createdAt: u.regDigitalRewardPaidAt || u.firstLoginAt || u.createdAt || 0
      });
    });

    // 6. Reward KSD Login Harian (dailyDigitalRewards)
    try {
      const drSnap = await db.collection('dailyDigitalRewards').get();
      drSnap.docs.forEach(doc => {
        const d = doc.data() || {};
        const uid = String(d.userId || '').trim();
        if (!isAdmin && (!resolvedMyId || uid !== resolvedMyId)) return;
        const amt = Number(d.amount || 0);
        if (amt <= 0) return;
        pushEntry('ksd_daily_' + doc.id, {
          kind: 'ksd',
          sign: '+',
          amount: amt,
          title: 'Bonus KSD Login Harian',
          detail: `Hadiah login harian (${d.dateWib || '-'}) • Penerima: ${d.userName || userLabel(uid)}`,
          recipient: d.userName || userLabel(uid),
          source: 'Admin Toko Modern',
          createdAt: d.claimedAt || d.createdAt || 0
        });
      });
    } catch (_) {}

    // 7. Tambahan dari pesanan Warung Online
    try {
      const woSnap = await db.collection('warungOrders').get();
      woSnap.docs.forEach(doc => {
        const o = doc.data() || {};
        const prodList = Array.isArray(o.items) && o.items.length
          ? o.items.map(i => `${i.name || 'Produk'} × ${i.qty || 1}`).join(', ')
          : (o.orderCode || doc.id);
        const ts = o.completedAt || o.createdAt || 0;
        const buyerId = String(o.buyerId || '').trim();

        // Pengeluaran belanja Warung Online (Saldo Utama)
        if (o.status !== 'DIBATALKAN_REFUND' && Number(o.totalBayar || 0) > 0 && (isAdmin || (resolvedMyId && buyerId === resolvedMyId))) {
          pushEntry('wo_buy_' + doc.id, {
            kind: 'saldo',
            sign: '-',
            amount: Number(o.totalBayar || 0),
            title: `Belanja Warung (${o.orderCode || doc.id})`,
            detail: `${prodList} • Pembeli: ${o.buyerName || '-'}`,
            recipient: o.buyerName || '-',
            source: 'Warung Online (Saldo Utama)',
            createdAt: o.createdAt || ts
          });
        }

        if (o.status !== 'SELESAI_CAIR' && o.status !== 'SELESAI') return;
        const laba = Math.max(0, Number(o.sellTotal || 0) - Number(o.modalTotal || 0));
        if (isAdmin && Number(o.netAdminProfit || 0) > 0) {
          pushEntry('wo_adm_' + doc.id, {
            kind: 'admin',
            sign: '+',
            amount: Number(o.netAdminProfit || 0),
            title: `Laba Bersih Warung (${o.orderCode || doc.id})`,
            detail: `${prodList} • Pembeli: ${o.buyerName || '-'} • Laba: ${fmtRp(laba)}`,
            recipient: 'ADMIN',
            source: 'Warung Online',
            createdAt: ts
          });
        }
        if (Number(o.regCommPaid || 0) > 0) {
          const rid = String(o.registrarUserId || o.registrarId || '');
          if (isAdmin || (resolvedMyId && rid === resolvedMyId)) {
            pushEntry('wo_reg_' + doc.id, {
              kind: 'comm10',
              sign: '+',
              amount: Number(o.regCommPaid || 0),
              title: isAdmin ? `Komisi 10% Laba Warung (${o.orderCode || doc.id})` : `Komisi Warung Online (${o.orderCode || doc.id})`,
              detail: `${prodList} • Pembeli: ${o.buyerName || '-'}${isAdmin ? ' • Laba: ' + fmtRp(laba) : ''}`,
              recipient: o.registrarName || (rid ? userLabel(rid) : '-'),
              source: isAdmin ? 'Warung Online (10% laba)' : 'Warung Online',
              createdAt: ts
            });
          }
        }
        const woChainPer = Number(o.chainPerLevelPaid || 0);
        const woChainLvls = Number(o.chainLevelsPaid || 0);
        if (isAdmin && woChainPer > 0 && woChainLvls > 0) {
          pushEntry('wo_ch_' + doc.id, {
            kind: 'chain',
            sign: '+',
            amount: woChainPer * woChainLvls,
            title: `Komisi Chain Laba Warung (${o.orderCode || doc.id})`,
            detail: `${prodList} • ${woChainLvls} chain × ${fmtRp(woChainPer)} (1% laba ${fmtRp(laba)})`,
            recipient: `Rantai Afiliator (${woChainLvls} chain)`,
            source: 'Warung Online (1% laba)',
            createdAt: ts
          });
        }
      });
    } catch (_) {}

    khDiagHtml = '';
    entries.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    khEntriesCache = entries;
    renderKomisiList();
  }

  function attachHistoryCardClick(el, key, hintColor) {
    if (!el || el.dataset.tmKomisiBound === '1') return;
    el.dataset.tmKomisiBound = '1';
    el.style.cursor = 'pointer';
    el.title = 'Ketuk untuk lihat riwayat saldo & sumbernya';
    if (!el.querySelector('.tm-kh-hint')) {
      const hint = document.createElement('div');
      hint.className = 'tm-kh-hint';
      hint.style.cssText = `font-size:9.5px;color:${hintColor || 'rgba(255,255,255,0.88)'};margin-top:4px;opacity:0.95;font-weight:700;text-decoration:underline;text-underline-offset:2px;`;
      hint.textContent = '👆 Lihat riwayat';
      el.appendChild(hint);
    }
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openKomisiHistoryModal(key);
    });
  }

  function detectKomisiCardFilter(el) {
    if (!el || el.dataset.tmKomisiBound === '1') return '';
    if (el.closest('#tmKomisiHistoryModal') || el.closest('#tmAdminPanelModal')) return '';
    if (el.children.length > 6) return '';
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim().toUpperCase();
    if (!txt || txt.length > 100 || !txt.includes('RP')) return '';
    // Prioritaskan deteksi CHAIN sebelum KOMISI AFILIASI agar "Komisi Afiliasi Admin (7 Chain)" tidak salah masuk ke Komisi 10%!
    if (txt.includes('7 CHAIN') || txt.includes('KOMISI CHAIN') || txt.includes('CHAIN')) return 'chain';
    if (txt.includes('KOMISI PENDAFTAR') || txt.includes('KOMISI 10%') || txt.includes('10%')) return 'comm10';
    if (txt.includes('BERSIH ADMIN') && isAdminUser()) return 'admin';
    if (txt.includes('TOTAL KOMISI') || txt.includes('REKAP KOMISI')) return 'all';
    if (txt.includes('KOMISI OMZET')) return 'other';
    if (txt.includes('KOMISI REFERRAL')) return 'chain';
    if (txt.includes('KOMISI AFILIASI')) return 'comm10';
    return '';
  }

  function bindKomisiCards() {
    try {
      // 1. Bind pasti ke 4+ kartu saldo utama dashboard untuk SEMUA user
      const directMap = [
        { id: 'statSaldo', key: 'saldo', col: '#e0f2fe' },
        { id: 'statKomisiAfiliasi', key: 'comm10', col: '#dcfce7' },
        { id: 'statKomisiReferral', key: 'chain', col: '#f3e8ff' },
        { id: 'statSaldoVoucherDigital', key: 'ksd', col: '#fde68a' },
        { id: 'statKomisiOmzet', key: 'other', col: '#ffedd5' }
      ];
      directMap.forEach(item => {
        const valEl = document.getElementById(item.id);
        if (!valEl) return;
        const card = valEl.closest('.stat') || valEl.parentElement;
        if (!card) return;
        attachHistoryCardClick(card, item.key, item.col);
      });

      // 2. Bind otomatis ke kartu monitoring / rekap komisi Admin
      const candidates = document.querySelectorAll('div, button, section, a');
      candidates.forEach(el => {
        const key = detectKomisiCardFilter(el);
        if (!key) return;
        const st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') return;
        if (el.querySelector('[data-tm-komisi-bound="1"]')) return;
        attachHistoryCardClick(el, key, '#93c5fd');
      });
    } catch (_) {}
  }

  setInterval(bindKomisiCards, 1200);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(bindKomisiCards, 600));
  } else {
    setTimeout(bindKomisiCards, 600);
  }

  // =========================================================================
  // RUNNING TEXT TERPADU — Semua transaksi & komisi tampil otomatis real-time
  // =========================================================================
  let rtExtraItems = [];
  let rtUnsubStarted = false;
  let rtOrdersItems = [];
  let rtWarungItems = [];
  let rtTransferItems = [];
  let rtEwalletItems = [];
  let rtUserNameMap = {};
  let rtLastMerged = '';

  function rtUserLabel(uid, fallback) {
    const key = String(uid || '').trim();
    if (!key) return fallback || 'Afiliator';
    if (key.toUpperCase() === 'ADMIN') return 'ADMIN';
    return rtUserNameMap[key] || fallback || 'Afiliator';
  }

  function rtRebuildExtra() {
    const all = []
      .concat(rtOrdersItems, rtWarungItems, rtTransferItems, rtEwalletItems)
      .filter(x => x && x.text)
      .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0))
      .slice(0, 30);
    rtExtraItems = all.map(x => x.text);
    rtApplyToBanner();
  }

  function rtApplyToBanner() {
    try {
      const el = document.getElementById('runText');
      if (!el || !rtExtraItems.length) return;
      const cur = (el.textContent || '').trim();
      const baseParts = cur
        ? cur.split(/\s+•\s+/).map(s => s.trim()).filter(s => s && !s.startsWith('🛍️') && !s.startsWith('🛒') && !s.startsWith('💸') && !s.startsWith('💰') && !s.startsWith('🔗') && !s.startsWith('📲') && !s.startsWith('🏦'))
        : [];
      const seen = new Set();
      const merged = [];
      const pushUnique = (txt) => {
        const key = txt.replace(/\s+/g, ' ').trim();
        if (!key || seen.has(key)) return;
        seen.add(key);
        merged.push(key);
      };
      // Pengumuman selalu di depan, diikuti transaksi & komisi terbaru
      baseParts.filter(s => s.includes('PENGUMUMAN')).forEach(pushUnique);
      rtExtraItems.forEach(pushUnique);
      baseParts.filter(s => !s.includes('PENGUMUMAN')).forEach(pushUnique);
      if (!merged.length) return;
      const nextText = merged.slice(0, 45).join('   •   ');
      if (nextText !== rtLastMerged && el.textContent !== nextText) {
        rtLastMerged = nextText;
        el.textContent = nextText;
        const dur = Math.max(40, Math.round(nextText.length * 0.16));
        el.style.animationDuration = `${dur}s`;
      }
    } catch (_) {}
  }

  function startUnifiedRunningText() {
    if (rtUnsubStarted) return;
    const db = getDb();
    if (!db) return;
    rtUnsubStarted = true;

    // Peta nama user (cache 15 menit supaya hemat kuota baca Firestore)
    try {
      const _now = Date.now();
      const _cacheTs = Number(localStorage.getItem('tm_rt_users_ts') || 0);
      const _cacheRaw = localStorage.getItem('tm_rt_users_map');
      if (_cacheRaw && (_now - _cacheTs) < 15 * 60 * 1000) {
        const parsed = JSON.parse(_cacheRaw);
        if (parsed && typeof parsed === 'object') Object.assign(rtUserNameMap, parsed);
      } else {
        db.collection('users').limit(150).get().then(snap => {
          snap.docs.forEach(doc => {
            const u = doc.data() || {};
            rtUserNameMap[doc.id] = u.name || u.nama || u.tokoName || 'Afiliator';
          });
          try {
            localStorage.setItem('tm_rt_users_map', JSON.stringify(rtUserNameMap));
            localStorage.setItem('tm_rt_users_ts', String(Date.now()));
          } catch (_) {}
        }).catch(() => {});
      }
    } catch (_) {}

    // Cache hasil running text 5 menit per sesi supaya refresh tidak menguras kuota Firestore
    const _rtCacheTs = Number(sessionStorage.getItem('tm_rt_feed_ts') || 0);
    const _rtCacheRaw = sessionStorage.getItem('tm_rt_feed_data');
    if (_rtCacheRaw && (Date.now() - _rtCacheTs) < 5 * 60 * 1000) {
      try {
        const c = JSON.parse(_rtCacheRaw);
        if (Array.isArray(c.o)) rtOrdersItems = c.o;
        if (Array.isArray(c.w)) rtWarungItems = c.w;
        if (Array.isArray(c.t)) rtTransferItems = c.t;
        if (Array.isArray(c.e)) rtEwalletItems = c.e;
        rtRebuildExtra();
        setInterval(rtApplyToBanner, 2500);
        return;
      } catch (_) {}
    }
    function _saveRtCache() {
      try {
        sessionStorage.setItem('tm_rt_feed_data', JSON.stringify({
          o: rtOrdersItems, w: rtWarungItems, t: rtTransferItems, e: rtEwalletItems
        }));
        sessionStorage.setItem('tm_rt_feed_ts', String(Date.now()));
      } catch (_) {}
    }

    // 1. Semua transaksi & komisi dari orders (dibatasi 15 terbaru, sekali baca)
    try {
      db.collection('orders').orderBy('createdAt', 'desc').limit(15).get().then(snap => {
        const list = snap.docs
          .map(d => ({ id: d.id, ...(d.data() || {}) }))
          .filter(o => !String(o.status || '').toUpperCase().includes('BATAL') && !String(o.status || '').toUpperCase().includes('REJECT'))
          .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
          .slice(0, 15);
        const out = [];
        list.forEach(o => {
          const ts = Number(o.createdAt) || 0;
          const buyer = o.userName || rtUserLabel(o.userId, 'Afiliator');
          const itemsArr = Array.isArray(o.items) ? o.items : [];
          const prod = itemsArr.length
            ? itemsArr.map(i => `${i.name || i.title || 'Produk'} ×${i.qty || 1}`).join(', ')
            : 'Produk Digital';
          if (Number(o.total || 0) > 0) {
            out.push({ ts, text: `🛍️ ${buyer} transaksi ${prod} (${fmtRp(o.total)})` });
          }
          const c10 = Number(o.komisiAfiliasiTotal || 0);
          const c10Uid = String(o.komisiAfiliasiTarget || o.registrarId || '').trim();
          if (c10 > 0) {
            out.push({ ts: ts - 1, text: `💰 ${rtUserLabel(c10Uid)} dapat Komisi 10% ${fmtRp(c10)} (${prod})` });
          }
          const chMap = (o.referralBonusPerChain && typeof o.referralBonusPerChain === 'object' && !Array.isArray(o.referralBonusPerChain))
            ? o.referralBonusPerChain : null;
          if (chMap) {
            Object.keys(chMap).forEach(uid => {
              const amt = Number(chMap[uid] || 0);
              if (amt > 0) {
                out.push({ ts: ts - 2, text: `🔗 ${rtUserLabel(uid)} dapat Komisi Chain ${fmtRp(amt)} (${prod})` });
              }
            });
          } else if (Number(o.totalReferralDistributed || 0) > 0) {
            out.push({ ts: ts - 2, text: `🔗 Komisi Chain terbagi ${fmtRp(o.totalReferralDistributed)} (${prod})` });
          }
        });
        rtOrdersItems = out.slice(0, 20);
        rtRebuildExtra();
        _saveRtCache();
      }).catch(() => {});
    } catch (_) {}

    // 2. Semua transaksi & komisi dari Warung Online (dibatasi 12 terbaru, sekali baca)
    try {
      db.collection('warungOrders').orderBy('createdAt', 'desc').limit(12).get().then(snap => {
        const list = snap.docs
          .map(d => ({ id: d.id, ...(d.data() || {}) }))
          .filter(o => o.status !== 'DIBATALKAN_REFUND')
          .sort((a, b) => (Number(b.completedAt || b.shippedAt || b.createdAt) || 0) - (Number(a.completedAt || a.shippedAt || a.createdAt) || 0))
          .slice(0, 12);
        const out = [];
        list.forEach(o => {
          const ts = Number(o.completedAt || o.shippedAt || o.createdAt) || 0;
          const buyer = o.buyerName || 'Pembeli';
          const itemsArr = Array.isArray(o.items) ? o.items : [];
          const prod = itemsArr.length
            ? itemsArr.map(i => `${i.name || 'Produk'} ×${i.qty || 1}`).join(', ')
            : (o.orderCode || 'Warung Online');
          if (Number(o.totalBayar || 0) > 0) {
            out.push({ ts, text: `🛒 ${buyer} belanja Warung Online: ${prod} (${fmtRp(o.totalBayar)})` });
          }
          if (o.status === 'SELESAI_CAIR' || o.status === 'SELESAI') {
            if (Number(o.regCommPaid || 0) > 0) {
              const rName = o.registrarName || rtUserLabel(o.registrarUserId || o.registrarId, 'Afiliator');
              out.push({ ts: ts - 1, text: `💰 ${rName} dapat Komisi Warung Online ${fmtRp(o.regCommPaid)}` });
            }
            const chAmt = Number(o.chainPerLevelPaid || 0) * Number(o.chainLevelsPaid || 0);
            if (chAmt > 0) {
              out.push({ ts: ts - 2, text: `🔗 Komisi Chain Warung Online terbagi ${fmtRp(chAmt)} (${o.chainLevelsPaid} chain)` });
            }
          }
        });
        rtWarungItems = out.slice(0, 16);
        rtRebuildExtra();
        _saveRtCache();
      }).catch(() => {});
    } catch (_) {}

    // 3. Semua mutasi saldo / top up QRIS / transfer sesama (dibatasi 12 terbaru, sekali baca)
    try {
      db.collection('transfers').orderBy('createdAt', 'desc').limit(12).get().then(snap => {
        const list = snap.docs
          .map(d => ({ id: d.id, ...(d.data() || {}) }))
          .filter(t => Number(t.amount || 0) > 0)
          .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
          .slice(0, 12);
        const out = [];
        list.forEach(t => {
          const ts = Number(t.createdAt) || 0;
          const tType = String(t.type || '').trim();
          const tLow = tType.toLowerCase();
          if (tLow.includes('editadmin')) return;
          const toName = t.toUserName || rtUserLabel(t.toUserId, '');
          const fromName = t.fromUserName || rtUserLabel(t.fromUserId, '');
          if (tLow.includes('top up') || tLow.includes('topup')) {
            out.push({ ts, text: `🏦 ${toName || fromName || 'Afiliator'} Top Up Saldo ${fmtRp(t.amount)}` });
          } else if (tLow.includes('pencairan warung')) {
            out.push({ ts, text: `💸 Pencairan Warung Online ${fmtRp(t.amount)} ke ${toName || 'Produsen'}` });
          } else if (tLow.includes('transfer') || tLow.includes('qris sesama')) {
            out.push({ ts, text: `💸 ${fromName || 'Afiliator'} → ${toName || 'Afiliator'} (${fmtRp(t.amount)})` });
          }
        });
        rtTransferItems = out.slice(0, 12);
        rtRebuildExtra();
        _saveRtCache();
      }).catch(() => {});
    } catch (_) {}

    // 4. Transaksi e-Wallet (dibatasi 10 terbaru, sekali baca)
    try {
      db.collection('ewalletOrders').orderBy('createdAt', 'desc').limit(10).get().then(snap => {
        const list = snap.docs
          .map(d => ({ id: d.id, ...(d.data() || {}) }))
          .filter(e => String(e.status || '').toLowerCase().includes('berhasil') || String(e.status || '').toLowerCase().includes('selesai'))
          .sort((a, b) => (Number(b.completedAt || b.createdAt) || 0) - (Number(a.completedAt || a.createdAt) || 0))
          .slice(0, 8);
        rtEwalletItems = list.map(e => ({
          ts: Number(e.completedAt || e.createdAt) || 0,
          text: `📲 ${e.userName || 'Afiliator'} transaksi ${e.productName || 'e-Wallet'} (${fmtRp(e.harga || e.amount || 0)})`
        }));
        rtRebuildExtra();
        _saveRtCache();
      }).catch(() => {});
    } catch (_) {}

    // Pastikan tetap tergabung saat renderRunningTextBanner asli jalan ulang
    setInterval(rtApplyToBanner, 2500);
  }

  setInterval(() => {
    if (!rtUnsubStarted && getDb() && document.getElementById('runText')) {
      startUnifiedRunningText();
    }
  }, 1500);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(startUnifiedRunningText, 1200));
  } else {
    setTimeout(startUnifiedRunningText, 1200);
  }

  // =========================================================================
  // RAPIKAN TOMBOL HEADER ADMIN (GRID 2 KOLOM) + SIAGA SUARA BACKGROUND PERSISTEN
  // =========================================================================
  const BG_PREF_KEY = 'tm_bg_keepalive_pref';

  function injectAdminHeaderPolishCSS() {
    if (document.getElementById('tmAdminHeaderPolishCSS')) return;
    const style = document.createElement('style');
    style.id = 'tmAdminHeaderPolishCSS';
    style.textContent = `
      #pageAdmin > .card.flex {
        display: flex !important;
        flex-direction: column !important;
        align-items: stretch !important;
        gap: 10px !important;
        padding: 14px !important;
      }
      #pageAdmin > .card.flex > div {
        width: 100% !important;
      }
      #pageAdmin .admin-sound-bar {
        display: grid !important;
        grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
        gap: 8px !important;
        width: 100% !important;
        margin-top: 10px !important;
        align-items: stretch !important;
      }
      #pageAdmin .admin-sound-bar > button {
        width: 100% !important;
        min-height: 40px !important;
        margin: 0 !important;
        padding: 8px 9px !important;
        border-radius: 10px !important;
        font-size: 11.5px !important;
        font-weight: 800 !important;
        line-height: 1.25 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
        text-align: center !important;
        box-shadow: 0 2px 6px rgba(15, 23, 42, 0.08) !important;
      }
      #pageAdmin #adminAudioUnlockStatus {
        grid-column: 1 / -1 !important;
        width: 100% !important;
        box-sizing: border-box !important;
        text-align: center !important;
        padding: 7px 10px !important;
        border-radius: 10px !important;
        font-size: 11.5px !important;
        font-weight: 800 !important;
        margin: 0 !important;
      }
      #pageAdmin > .card.flex h1 {
        padding-right: 96px !important;
        font-size: 20px !important;
        line-height: 1.25 !important;
      }
      #pageAdmin .admin-sound-bar > button[onclick*="openKalender2027Modal"],
      #pageAdmin .admin-sound-bar > button[onclick*="openKartuUcapanModal"] {
        display: none !important;
      }
      #pageAdmin > .card.flex > button.danger {
        width: 100% !important;
        min-height: 40px !important;
        border-radius: 10px !important;
        font-size: 12.5px !important;
        font-weight: 800 !important;
        margin: 0 !important;
      }
    `;
    document.head.appendChild(style);
  }

  function isBgKeepAliveDesired() {
    try {
      const v = localStorage.getItem(BG_PREF_KEY);
      if (v === null || v === undefined || v === '') {
        localStorage.setItem(BG_PREF_KEY, '1'); // Default selalu ON
        return true;
      }
      return v === '1';
    } catch (_) {
      return true;
    }
  }

  function bindBgKeepAlivePref() {
    const btn = document.getElementById('btnAdminBgKeepAlive');
    if (!btn || btn.dataset.tmBgBound === '1') return;
    btn.dataset.tmBgBound = '1';
    btn.addEventListener('click', () => {
      // Catat niat manual user sesaat setelah toggle asli berjalan
      setTimeout(() => {
        const txt = (btn.textContent || '').toUpperCase();
        try {
          if (txt.includes('ON')) localStorage.setItem(BG_PREF_KEY, '1');
          else if (txt.includes('OFF')) localStorage.setItem(BG_PREF_KEY, '0');
        } catch (_) {}
      }, 250);
    });
  }

  function ensureBgKeepAliveOn() {
    if (!isAdminUser()) return;
    if (!isBgKeepAliveDesired()) return;
    const btn = document.getElementById('btnAdminBgKeepAlive');
    if (!btn) return;
    const txt = (btn.textContent || '').toUpperCase();
    if (txt.includes('OFF') && typeof window.toggleBgAudioKeepAlive === 'function') {
      try {
        window.toggleBgAudioKeepAlive();
      } catch (_) {}
    }
  }

  function initAdminHeaderPolish() {
    injectAdminHeaderPolishCSS();
    bindBgKeepAlivePref();
    ensureBgKeepAliveOn();
  }

  // Jalankan berkala agar tetap rapi & selalu ON setelah login/logout/refresh
  setInterval(initAdminHeaderPolish, 1800);
  // Pastikan aktif ulang pada sentuhan pertama (syarat autoplay browser Android) & saat kembali ke tab
  ['pointerdown', 'touchstart', 'click'].forEach(evName => {
    document.addEventListener(evName, () => {
      setTimeout(ensureBgKeepAliveOn, 120);
    }, { passive: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) setTimeout(ensureBgKeepAliveOn, 250);
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(initAdminHeaderPolish, 500));
  } else {
    setTimeout(initAdminHeaderPolish, 500);
  }

  // =========================================================================
  // PINDAHKAN KARTU KALENDER 2027 & KARTU UCAPAN SPESIAL KE DALAM STUDIO DIGITAL
  // =========================================================================
  function movePromoCardsIntoStudio() {
    try {
      const grid = document.getElementById('studioSuiteGrid');
      if (!grid || !grid.parentElement) return;
      const box = grid.parentElement;

      // Buat wadah terpisah tepat di atas #studioSuiteGrid agar TIDAK terhapus saat renderStudioSuiteGrid() mengisi innerHTML
      let wrap = document.getElementById('tmStudioFeaturedWrap');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'tmStudioFeaturedWrap';
        wrap.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;margin-top:10px;';
        box.insertBefore(wrap, grid);
      }

      const kal = document.getElementById('kalender2027PromoCard');
      const ku = document.getElementById('kartuUcapanPromoCard');
      if (kal && kal.parentElement !== wrap) {
        kal.style.borderRadius = '12px';
        kal.style.padding = '10px';
        kal.style.marginBottom = '0';
        wrap.appendChild(kal);
      }
      if (ku && ku.parentElement !== wrap) {
        ku.style.borderRadius = '12px';
        ku.style.padding = '10px';
        ku.style.marginBottom = '0';
        wrap.appendChild(ku);
      }

      // Sinkronkan tampil/sembunyi mengikuti buka-tutup Studio Digital
      const isHidden = grid.classList.contains('hidden');
      wrap.classList.toggle('hidden', isHidden);
      wrap.style.display = isHidden ? 'none' : 'grid';
    } catch (_) {}
  }

  setInterval(movePromoCardsIntoStudio, 600);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(movePromoCardsIntoStudio, 300));
  } else {
    setTimeout(movePromoCardsIntoStudio, 300);
  }

  // =========================================================================
  // SINKRONISASI JUMLAH STUDIO DIGITAL (+2 KARTU) & REVISI BAHASA 10% DI PROMO / UI
  // =========================================================================
  let lastKnownStudioTotal = 33;

  function syncStudioCountAndCopy() {
    try {
      // 1. Update #studioSuiteHeaderTitle agar menghitung +2 kartu (Kalender 2027 & Kartu Ucapan)
      const hdr = document.getElementById('studioSuiteHeaderTitle');
      if (hdr) {
        const rawTxt = hdr.textContent || '';
        const m = rawTxt.match(/(\d+)\s+STUDIO PRODUK DIGITAL/i);
        if (m) {
          let num = parseInt(m[1], 10);
          const wrap = document.getElementById('tmStudioFeaturedWrap');
          const featCount = wrap ? wrap.children.length : 0;
          // Tandai agar tidak ditambah 2x setiap interval
          if (hdr.dataset.tmBaseNum !== String(num) && hdr.dataset.tmSyncedNum !== String(num)) {
            hdr.dataset.tmBaseNum = String(num);
            const realTotal = num + featCount;
            hdr.dataset.tmSyncedNum = String(realTotal);
            lastKnownStudioTotal = realTotal;
            hdr.textContent = rawTxt.replace(/\d+(\s+STUDIO PRODUK DIGITAL)/i, realTotal + '$1');
          } else if (hdr.dataset.tmSyncedNum) {
            lastKnownStudioTotal = parseInt(hdr.dataset.tmSyncedNum, 10) || lastKnownStudioTotal;
          }
        }
        // Revisi subjudul "(10% + 7 chain)" tepat di bawah tombol header
        const subBox = hdr.closest('button')?.nextElementSibling;
        if (subBox && /10%\s*\+\s*7\s*chain/i.test(subBox.textContent || '')) {
          subBox.innerHTML = subBox.innerHTML.replace(/10%\s*\+\s*7\s*chain/gi, 'Komisi Penjualan + 7 chain');
        }
      }

      // 2. Revisi teks kartu saldo Komisi 10% di dashboard user agar seragam tanpa menonjolkan 10%
      const stat10 = document.getElementById('statKomisiAfiliasi');
      if (stat10) {
        const lbl = stat10.parentElement?.querySelector('.l');
        if (lbl && /KOMISI\s*10%/i.test(lbl.textContent || '')) {
          lbl.textContent = 'KOMISI PENJUALAN LANGSUNG (TRANSAKSI NON-PPOB AFILIATOR YANG ANDA DAFTARKAN)';
        }
      }

      // 3. Sinkronkan teks pada modal Bagikan Flyer & Link Promosi (#tmPromoShareCaption)
      const cap = document.getElementById('tmPromoShareCaption');
      if (cap && typeof cap.value === 'string' && cap.value) {
        let nextVal = cap.value;
        nextVal = nextVal.replace(/Tersedia\s+\d+\s+Studio\s+Produk\s+Digital/gi, `Tersedia ${lastKnownStudioTotal} Studio Produk Digital`);
        nextVal = nextVal.replace(/Raih\s+Komisi\s+10%\s*&\s*Komisi\s+7\s+Chain/gi, 'Raih Komisi Penjualan & Komisi 7 Chain');
        nextVal = nextVal.replace(/per\s+user\s+baru\s+setelah\s+login/gi, 'per afiliator baru setelah login');
        if (nextVal !== cap.value && document.activeElement !== cap) {
          cap.value = nextVal;
        }
      }
    } catch (_) {}
  }

  // Sembunyikan kartu Komisi Omzet Agen (1% Laba) untuk semua user termasuk role stockist / Agen Warung Modern
  function hideOmzetCardAllUsers() {
    try {
      if (!document.getElementById('tmHideOmzetCardStyle')) {
        const st = document.createElement('style');
        st.id = 'tmHideOmzetCardStyle';
        st.textContent = '#statOmzetCard { display: none !important; }';
        (document.head || document.documentElement).appendChild(st);
      }
      const omzetCard = document.getElementById('statOmzetCard');
      if (omzetCard) {
        omzetCard.classList.add('hidden');
        omzetCard.style.setProperty('display', 'none', 'important');
      }
    } catch (_) {}
  }
  // Fix layar kosong pada browser HP / WebView lama yang tidak mendukung CSS `inset: 0`
  function ensureLegacyMobileOverlayFix() {
    try {
      if (!document.getElementById('tmLegacyInsetFixStyle')) {
        const st = document.createElement('style');
        st.id = 'tmLegacyInsetFixStyle';
        st.textContent = `
          .share-modal, .lightbox, .loading-screen, .video-modal-box,
          #installGateOverlay, #tmAppBenefitModal, #tmAppBannerModal,
          #adminUserHistoryModal, #tmPayChoiceModal, #refOnboardModal {
            top: 0 !important;
            right: 0 !important;
            bottom: 0 !important;
            left: 0 !important;
            width: 100% !important;
            height: 100% !important;
          }
          .share-modal.hidden, #installGateOverlay.hidden, #tmAppBenefitModal.hidden,
          #tmAppBannerModal.hidden, #adminUserHistoryModal.hidden {
            display: none !important;
          }
        `;
        (document.head || document.documentElement).appendChild(st);
      }
      // Helper: paksa buka beranda user (#pageUser) dengan aman
      function forceOpenUserDashboard() {
        try {
          const gate = document.getElementById('installGateOverlay');
          const pl = document.getElementById('pageLogin');
          const ls = document.getElementById('loadingScreen');
          const pa = document.getElementById('pageAdmin');
          const pu = document.getElementById('pageUser');
          if (gate) gate.classList.add('hidden');
          if (pl) pl.classList.add('hidden');
          if (ls) ls.classList.add('hidden');
          if (pa) pa.classList.add('hidden');
          if (pu) {
            pu.classList.remove('hidden');
            pu.style.display = '';
          }
          if (!window.__tmForcedLoadUserDone) {
            window.__tmForcedLoadUserDone = true;
            try { if (typeof updateInstallAppBanner === 'function') updateInstallAppBanner(); } catch (_) {}
            try { if (typeof startUserSelfListener === 'function') startUserSelfListener(); } catch (_) {}
            try { if (typeof loadUser === 'function') loadUser(); } catch (_) {}
          }
        } catch (_) {}
      }

      // Hook tombol "Lanjut di Browser (Tanpa Instal)" agar tidak pernah layar putih kosong
      if (!window.__tmBypassGateHooked) {
        window.__tmBypassGateHooked = true;
        document.addEventListener('click', function (ev) {
          const btn = ev.target && ev.target.closest && ev.target.closest('button, a');
          if (!btn) return;
          const txt = (btn.textContent || '').toLowerCase();
          if (txt.includes('lanjut di browser') || txt.includes('tanpa instal')) {
            try { localStorage.setItem('tm_bypass_install_gate', '1'); } catch (_) {}
            window.__tmForcedLoadUserDone = false;
            setTimeout(forceOpenUserDashboard, 60);
            setTimeout(forceOpenUserDashboard, 350);
          }
        }, true);
      }

      // Watchdog anti layar kosong: jika semua container halaman utama hidden sekaligus
      const ids = ['loadingScreen', 'pageLogin', 'pageUser', 'pageAdmin', 'installGateOverlay'];
      const els = ids.map(id => document.getElementById(id));
      if (els.some(Boolean) && els.every(el => !el || el.classList.contains('hidden'))) {
        const raw = localStorage.getItem('session');
        if (!raw) {
          const pl = document.getElementById('pageLogin');
          if (pl) pl.classList.remove('hidden');
        } else {
          let role = 'user';
          try { role = (JSON.parse(raw) || {}).role || 'user'; } catch (_) {}
          if (role !== 'admin') {
            forceOpenUserDashboard();
          } else {
            const pa = document.getElementById('pageAdmin');
            if (pa) pa.classList.remove('hidden');
          }
        }
      }
    } catch (_) {}
  }
  ensureLegacyMobileOverlayFix();
  setInterval(ensureLegacyMobileOverlayFix, 1200);

  // Fix bug permanent local lock: selalu verifikasi blockedDevices ke Firestore
  // Jika Admin sudah menghapus blokir di Panel Admin, otomatis hapus flag lokal tm_device_blocked
  try {
    if (typeof window.isCurrentDeviceBlocked === 'function' || typeof isCurrentDeviceBlocked === 'function') {
      const _origCheck = async function () {
        try {
          if (typeof db !== 'undefined' && typeof deviceId === 'function') {
            const bDoc = await db.collection('blockedDevices').doc(deviceId()).get();
            if (bDoc.exists) {
              try { localStorage.setItem('tm_device_blocked', '1'); } catch (_) {}
              return true;
            } else {
              try { localStorage.removeItem('tm_device_blocked'); } catch (_) {}
              return false;
            }
          }
        } catch (_) {}
        return false;
      };
      window.isCurrentDeviceBlocked = _origCheck;
      try { if (typeof isCurrentDeviceBlocked !== 'undefined') isCurrentDeviceBlocked = _origCheck; } catch (_) {}
    }
    // Sinkron awal saat halaman dibuka: kalau tidak ada di Firestore blockedDevices, bersihkan flag lokal
    setTimeout(async function () {
      try {
        if (localStorage.getItem('tm_device_blocked') === '1' && typeof db !== 'undefined' && typeof deviceId === 'function') {
          const bDoc = await db.collection('blockedDevices').doc(deviceId()).get();
          if (!bDoc.exists) {
            localStorage.removeItem('tm_device_blocked');
          }
        }
      } catch (_) {}
    }, 1500);
  } catch (_) {}

  hideOmzetCardAllUsers();
  setInterval(hideOmzetCardAllUsers, 500);

  setInterval(syncStudioCountAndCopy, 700);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(syncStudioCountAndCopy, 400));
  } else {
    setTimeout(syncStudioCountAndCopy, 400);
  }

  // Dropdown ubah Parent / Posisi Chain langsung di modal Edit / Upgrade User Admin
  function ensureAdminEditParentField() {
    const regSel = document.getElementById('admEditUserRegBy');
    if (!regSel || document.getElementById('admEditUserParentId')) return;
    const parentWrap = document.createElement('div');
    parentWrap.id = 'tmAdmEditParentWrap';
    parentWrap.style.cssText = 'margin-top:8px;margin-bottom:2px;';
    parentWrap.innerHTML = `
      <label for="admEditUserParentId" style="display:block;font-weight:700;color:#0f172a;margin-bottom:4px;">Parent / Posisi Chain (Komisi 7-Chain)</label>
      <select id="admEditUserParentId" style="width:100%;padding:8px 10px;border:1.5px solid #38bdf8;border-radius:8px;background:#f0f9ff;color:#0f172a;font-size:13px;"></select>
      <div style="font-size:11px;color:#475569;margin-top:3px;line-height:1.35;">Komisi 7-Chain PPOB mengikuti <b>Parent</b> ini. Gunakan jika user salah posisi chain.</div>
    `;
    const regLabel = regSel.previousElementSibling;
    if (regLabel && regLabel.tagName === 'LABEL') {
      regLabel.parentNode.insertBefore(parentWrap, regLabel);
    } else {
      regSel.parentNode.insertBefore(parentWrap, regSel);
    }
  }

  function populateAdminEditParentSelect(uid) {
    ensureAdminEditParentField();
    const sel = document.getElementById('admEditUserParentId');
    if (!sel || typeof userList === 'undefined' || !Array.isArray(userList)) return;
    const u = userList.find(x => x.id === uid);
    if (!u) return;
    const admId = (typeof ADMIN_ID !== 'undefined' && ADMIN_ID) ? ADMIN_ID : 'ADMIN';
    const admName = (typeof ADMIN_NAME !== 'undefined' && ADMIN_NAME) ? ADMIN_NAME : 'Admin';
    const candidates = userList
      .filter(x => x.id !== uid && x.role !== 'admin')
      .slice()
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    let opts = `<option value="${esc(admId)}">${esc(admName)} (Pusat)</option>`;
    candidates.forEach(c => {
      opts += `<option value="${esc(c.id)}">${esc(c.name || '-')} (${esc(c.phone || '-')})</option>`;
    });
    sel.innerHTML = opts;
    const curParent = String(u.parentId || admId).trim();
    if (curParent === admId || candidates.some(c => c.id === curParent)) {
      sel.value = curParent;
    } else {
      sel.value = admId;
    }
    const infoEl = document.getElementById('admEditUserChainInfo');
    if (infoEl) {
      infoEl.innerHTML = infoEl.innerHTML.replace('Posisi Chain Tetap:', 'Posisi Chain (bisa diubah di bawah):');
    }
  }

  function hasChainCycle(targetUid, candidateParentId) {
    if (typeof userList === 'undefined' || !Array.isArray(userList)) return false;
    const admId = (typeof ADMIN_ID !== 'undefined' && ADMIN_ID) ? ADMIN_ID : 'ADMIN';
    let cur = String(candidateParentId || '').trim();
    const seen = new Set();
    let steps = 0;
    while (cur && cur !== admId && steps < 50) {
      if (cur === targetUid) return true;
      if (seen.has(cur)) return true;
      seen.add(cur);
      const node = userList.find(x => x.id === cur);
      cur = node ? String(node.parentId || '').trim() : '';
      steps++;
    }
    return false;
  }

  let _admParentPatchBound = false;
  function initAdminEditParentPatch() {
    ensureAdminEditParentField();
    if (_admParentPatchBound) return;
    if (typeof global.openAdminEditUserModal === 'function' && typeof global.saveAdminEditUser === 'function') {
      _admParentPatchBound = true;
      const _origOpen = global.openAdminEditUserModal;
      global.openAdminEditUserModal = function (uid) {
        const res = _origOpen.apply(this, arguments);
        try { populateAdminEditParentSelect(uid); } catch (_) {}
        return res;
      };
      const _origSave = global.saveAdminEditUser;
      global.saveAdminEditUser = async function () {
        const uid = (typeof admEditingUserId !== 'undefined') ? admEditingUserId : '';
        const oldUser = (uid && typeof userList !== 'undefined') ? userList.find(x => x.id === uid) : null;
        const admId = (typeof ADMIN_ID !== 'undefined' && ADMIN_ID) ? ADMIN_ID : 'ADMIN';
        const oldParent = oldUser ? String(oldUser.parentId || admId).trim() : '';
        const newParentEl = document.getElementById('admEditUserParentId');
        const newParent = newParentEl ? String(newParentEl.value || admId).trim() : oldParent;
        const parentChanged = !!(uid && newParentEl && newParent && newParent !== oldParent);

        if (parentChanged && hasChainCycle(uid, newParent)) {
          const msgEl = document.getElementById('admEditUserMsg');
          if (msgEl) {
            msgEl.innerHTML = '<div style="color:#b91c1c;background:#fee2e2;padding:8px 10px;border-radius:8px;font-size:12px;">❌ Tidak bisa memilih downline sendiri sebagai Parent (akan membuat chain melingkar).</div>';
          }
          return;
        }

        const res = await _origSave.apply(this, arguments);
        const modal = document.getElementById('adminEditUserModal');
        const saveSucceeded = modal && modal.classList.contains('hidden');
        if (saveSucceeded && parentChanged) {
          try {
            const db = getDb();
            if (db) {
              await db.collection('users').doc(uid).update({ parentId: newParent });
              if (typeof loadAdmin === 'function') await loadAdmin();
              const newPName = newParent === admId
                ? ((typeof ADMIN_NAME !== 'undefined' && ADMIN_NAME) || 'Admin')
                : ((userList.find(x => x.id === newParent) || {}).name || newParent);
              const aMsg = document.getElementById('aRegMsg');
              if (aMsg) {
                aMsg.innerHTML = `${aMsg.innerHTML}<br><small>🔗 <b>Parent / Posisi Chain</b> diperbarui ke <b>${esc(newPName)}</b>!</small>`;
              }
            }
          } catch (err) {
            try { alert('Data tersimpan, tetapi gagal memperbarui Parent: ' + ((err && err.message) || err)); } catch (_) {}
          }
        }
        return res;
      };
    }
  }
  initAdminEditParentPatch();
  setInterval(initAdminEditParentPatch, 1000);

  // Pengunci Referral Otomatis (mencegah ?ref= hilang & jatuh ke Papa/stockist pertama)
  (function initReferralGuard() {
    const KEY = 'tm_ref_id';
    function readCookie(name) {
      try {
        const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
        return m ? decodeURIComponent(m[1]).trim() : '';
      } catch (_) { return ''; }
    }
    function writeCookie(name, val) {
      try {
        document.cookie = `${name}=${encodeURIComponent(val)}; max-age=${30 * 86400}; path=/; SameSite=Lax`;
      } catch (_) {}
    }
    function normPhone(s) {
      let d = String(s || '').replace(/[^0-9]/g, '');
      if (d.startsWith('62')) d = '0' + d.slice(2);
      return d;
    }
    function extractRefFromUrl(urlStr) {
      if (!urlStr) return '';
      try {
        const u = new URL(urlStr, window.location.origin);
        const r = (u.searchParams.get('ref') || '').trim();
        if (r) return r;
        if (u.hash && u.hash.includes('ref=')) {
          const hm = u.hash.match(/[?&#]ref=([^&#]+)/);
          if (hm && hm[1]) return decodeURIComponent(hm[1]).trim();
        }
      } catch (_) {}
      return '';
    }
    function saveRef(val) {
      const v = String(val || '').trim();
      if (!v) return;
      try { localStorage.setItem(KEY, v); } catch (_) {}
      try { sessionStorage.setItem(KEY, v); } catch (_) {}
      writeCookie(KEY, v);
      // Backup terpisah yang tidak langsung terhapus oleh kode lama saat register
      try { localStorage.setItem('tm_ref_backup', v); } catch (_) {}
    }
    function getSavedRef() {
      const fromUrl = extractRefFromUrl(window.location.href);
      if (fromUrl) { saveRef(fromUrl); return fromUrl; }
      const fromReferrer = extractRefFromUrl(document.referrer || '');
      if (fromReferrer) { saveRef(fromReferrer); return fromReferrer; }
      let v = '';
      try { v = (localStorage.getItem(KEY) || '').trim(); } catch (_) {}
      if (!v) try { v = (sessionStorage.getItem(KEY) || '').trim(); } catch (_) {}
      if (!v) v = readCookie(KEY);
      if (!v) try { v = (localStorage.getItem('tm_ref_backup') || '').trim(); } catch (_) {}
      if (v) saveRef(v);
      return v;
    }

    // 1. Tangkap & simpan segera saat halaman dibuka
    const capturedRef = getSavedRef();

    // 2. Pastikan link internal (warung-online.html, kartu-ucapan, dll.) ikut membawa ?ref=
    if (capturedRef) {
      document.addEventListener('click', (ev) => {
        const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
        if (!a) return;
        const href = a.getAttribute('href') || '';
        if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:') || href.includes('ref=')) return;
        if (/warung-online\.html|index\.html|^\.\//i.test(href)) {
          try {
            const u = new URL(href, window.location.origin);
            if (u.origin === window.location.origin) {
              u.searchParams.set('ref', getSavedRef() || capturedRef);
              a.setAttribute('href', u.pathname + u.search + u.hash);
            }
          } catch (_) {}
        }
      }, true);
    }

    // 3. Auto-koreksi akun user baru jika ?ref= sempat terlewat & tercatat 'mandiri'
    let _refFixedOnce = false;
    async function verifyNewUserReferral() {
      if (_refFixedOnce) return;
      const refRaw = getSavedRef();
      if (!refRaw) return;
      if (typeof currentUser === 'undefined' || !currentUser || !currentUser.id) return;
      if (currentUser.role === 'admin' || currentUser.role === 'stockist') return;
      const createdAt = Number(currentUser.createdAt || 0);
      // Hanya untuk user baru (dibuat dalam 24 jam terakhir) yang tercatat 'mandiri'/kosong
      if (!createdAt || (Date.now() - createdAt) > 24 * 60 * 60 * 1000) return;
      const regBy = String(currentUser.registeredBy || '').trim();
      if (regBy && regBy !== 'mandiri') {
        // Sudah tercatat sponsor asli, bersihkan backup supaya tidak mengganggu akun berikutnya
        if (regBy !== currentUser.id) {
          _refFixedOnce = true;
          try { localStorage.removeItem('tm_ref_backup'); } catch (_) {}
        }
        return;
      }
      const db = getDb();
      if (!db) return;
      _refFixedOnce = true;
      try {
        // Resolusi sponsor baik berdasarkan Document ID maupun Nomor HP
        let sponsorDoc = await db.collection('users').doc(refRaw).get().catch(() => null);
        let sponsorId = (sponsorDoc && sponsorDoc.exists) ? sponsorDoc.id : '';
        if (!sponsorId) {
          const ph = normPhone(refRaw);
          if (ph && ph.length >= 8) {
            const snap = await db.collection('users').where('phone', '==', ph).limit(1).get().catch(() => null);
            if (snap && !snap.empty) sponsorId = snap.docs[0].id;
          }
        }
        const admId = (typeof ADMIN_ID !== 'undefined' && ADMIN_ID) ? ADMIN_ID : 'ADMIN';
        if (!sponsorId || sponsorId === currentUser.id || sponsorId === admId) return;

        // Update parentId & registeredBy ke pengajak asli (hanya jika masih mandiri/kosong)
        const uRef = db.collection('users').doc(currentUser.id);
        await uRef.update({
          parentId: sponsorId,
          registeredBy: sponsorId,
          regDigitalRewardPaid: false,
          regDigitalRewardAmount: 10000
        });
        currentUser.parentId = sponsorId;
        currentUser.registeredBy = sponsorId;
        currentUser.regDigitalRewardPaid = false;
        currentUser.regDigitalRewardAmount = 10000;
        if (typeof saveSession === 'function') saveSession(currentUser);
        try { localStorage.removeItem('tm_ref_backup'); } catch (_) {}
        // Panggil pencairan KSD otomatis jika fungsi tersedia
        if (typeof claimFirstLoginDigitalRewardIfEligible === 'function') {
          try { await claimFirstLoginDigitalRewardIfEligible(); } catch (_) {}
        }
      } catch (_) {}
    }

    setTimeout(verifyNewUserReferral, 2500);
    setTimeout(verifyNewUserReferral, 6000);
  })();

  // Pengaman anti dobel-klik untuk eksekusi PPOB (Berhasil / Gagal)
  (function initPpobExecGuard() {
    const busyIds = new Set();
    function bind() {
      if (typeof global.eksekusiPpobBerhasil === 'function' && !global._tmPpobOkWrapped) {
        global._tmPpobOkWrapped = true;
        const _origOk = global.eksekusiPpobBerhasil;
        global.eksekusiPpobBerhasil = async function (id) {
          const key = 'ppob_' + String(id || '');
          if (busyIds.has(key)) return;
          busyIds.add(key);
          const btns = document.querySelectorAll(`button[onclick*="eksekusiPpobBerhasil('${id}')"], button[onclick*="eksekusiPpobGagal('${id}')"]`);
          btns.forEach(b => { b.disabled = true; b.dataset.origTxt = b.textContent; b.textContent = '⏳ Memproses...'; });
          try {
            return await _origOk.apply(this, arguments);
          } finally {
            busyIds.delete(key);
            setTimeout(() => {
              btns.forEach(b => {
                if (document.body.contains(b)) {
                  b.disabled = false;
                  if (b.dataset.origTxt) b.textContent = b.dataset.origTxt;
                }
              });
            }, 600);
          }
        };
      }
      if (typeof global.eksekusiPpobGagal === 'function' && !global._tmPpobFailWrapped) {
        global._tmPpobFailWrapped = true;
        const _origFail = global.eksekusiPpobGagal;
        global.eksekusiPpobGagal = async function (id) {
          const key = 'ppob_' + String(id || '');
          if (busyIds.has(key)) return;
          busyIds.add(key);
          const btns = document.querySelectorAll(`button[onclick*="eksekusiPpobBerhasil('${id}')"], button[onclick*="eksekusiPpobGagal('${id}')"]`);
          btns.forEach(b => { b.disabled = true; b.dataset.origTxt = b.textContent; b.textContent = '⏳ Memproses...'; });
          try {
            return await _origFail.apply(this, arguments);
          } finally {
            busyIds.delete(key);
            setTimeout(() => {
              btns.forEach(b => {
                if (document.body.contains(b)) {
                  b.disabled = false;
                  if (b.dataset.origTxt) b.textContent = b.dataset.origTxt;
                }
              });
            }, 600);
          }
        };
      }
    }
    bind();
    setInterval(bind, 1000);
  })();

  global.TMKomisiHistory = { open: openKomisiHistoryModal };

  global.TMAdminPanel = {
    open: () => {
      const m = ensureModal();
      m.style.display = 'flex';
      startListeners();
      renderBankList();
      renderProdList();
      renderDropshipCatalog();
    }
  };
})(window);
