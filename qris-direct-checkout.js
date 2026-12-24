/* =====================================================================
 * TOKO MODERN AFFILIATE — DIRECT QRIS CHECKOUT & AUTO-REFERRAL LEAD
 * Modul drop-in untuk warung-online.html & studio-digital.html
 *
 * Cara pasang:
 * 1. Upload file ini ke root GitHub Toko-saya
 * 2. Daftarkan di vercel.json -> builds:
 *      { "src": "qris-direct-checkout.js", "use": "@vercel/static" }
 * 3. Tambahkan 1 baris sebelum </body> di warung-online.html / studio-digital.html:
 *      <script src="./qris-direct-checkout.js"></script>
 *
 * Prinsip Kejujuran & Keamanan:
 * - Parameter ?ref=<idPengirim> otomatis dikunci di localStorage (first-click wins).
 * - Prospek baru cukup isi No. WA (status: 'prospek', KSD Rp 10.000 BELUM cair).
 * - Pembayaran QRIS langsung memakai koleksi `topups` (kompatibel penuh dengan
 *   /api/qris-mutasi-webhook). Kode unik 3 digit TIDAK dipotong Admin — 100%
 *   kembali menjadi Saldo Utama pembeli!
 * ===================================================================== */
(function (global) {
  'use strict';

  const REF_STORAGE_KEY = 'tm_ref_id';
  const GUEST_UID_KEY = 'tm_guest_uid';
  const ORDER_TTL_MS = 30 * 60 * 1000; // Masa aktif QRIS 30 menit
  const DEFAULT_ADMIN_ID = 'ADMIN';

  function fmtRp(n) {
    const v = Math.round(Number(n) || 0);
    return 'Rp ' + v.toLocaleString('id-ID');
  }

  function normPhone(raw) {
    const digits = String(raw || '').replace(/[^0-9]/g, '');
    if (!digits) return '';
    if (digits.startsWith('62')) return '0' + digits.slice(2);
    if (digits.startsWith('8')) return '0' + digits;
    return digits;
  }

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // 1. Kunci pengirim link (?ref=) otomatis di localStorage (first-click wins)
  function captureRefFromUrl() {
    try {
      const qs = new URLSearchParams(window.location.search);
      const ref = (qs.get('ref') || '').trim();
      if (ref && !localStorage.getItem(REF_STORAGE_KEY)) {
        localStorage.setItem(REF_STORAGE_KEY, ref);
      }
      return localStorage.getItem(REF_STORAGE_KEY) || DEFAULT_ADMIN_ID;
    } catch (_) {
      return DEFAULT_ADMIN_ID;
    }
  }

  function getLockedRef() {
    try {
      return localStorage.getItem(REF_STORAGE_KEY) || DEFAULT_ADMIN_ID;
    } catch (_) {
      return DEFAULT_ADMIN_ID;
    }
  }

  // Buat link share pintar (deep-link + ref pengirim)
  function buildProductShareLink(basePage, paramsObj, senderRefId) {
    const url = new URL(basePage, window.location.origin);
    Object.keys(paramsObj || {}).forEach(k => {
      if (paramsObj[k] != null && paramsObj[k] !== '') url.searchParams.set(k, String(paramsObj[k]));
    });
    const finalRef = senderRefId || getLockedRef();
    if (finalRef && finalRef !== DEFAULT_ADMIN_ID) {
      url.searchParams.set('ref', finalRef);
    }
    return url.toString();
  }

  // Cari posisi terbuka pertama (aturan 5 mitra langsung per baris / spillover)
  function findOpenParent(rootId, allUsers, maxBreadth) {
    const maxB = Number(maxBreadth) > 0 ? Number(maxBreadth) : 5;
    if (!rootId || rootId === DEFAULT_ADMIN_ID) return DEFAULT_ADMIN_ID;
    const queue = [rootId];
    const seen = new Set([rootId]);
    while (queue.length > 0) {
      const cur = queue.shift();
      const children = allUsers.filter(u => u.parentId === cur);
      if (children.length < maxB) return cur;
      for (const ch of children) {
        if (!seen.has(ch.id)) {
          seen.add(ch.id);
          queue.push(ch.id);
        }
      }
    }
    return rootId;
  }

  // Buat kode unik 3 digit (101..999) yang belum dipakai transaksi pending lain
  async function generateUniqueCode(db, baseAmount) {
    const used = new Set();
    try {
      const snap = await db.collection('topups').where('status', '==', 'pending').get();
      snap.forEach(d => {
        const data = d.data() || {};
        if (Number(data.exactAmount) >= baseAmount && Number(data.exactAmount) < baseAmount + 1000) {
          used.add(Number(data.exactAmount) - baseAmount);
        }
      });
    } catch (_) {}
    for (let i = 0; i < 60; i++) {
      const code = Math.floor(101 + Math.random() * 898); // 101..998
      if (!used.has(code)) return code;
    }
    return Math.floor(101 + (Date.now() % 898));
  }

  // Cari atau buat akun prospek hanya dari No. WA (nama opsional)
  async function ensureProspectUser(db, { phoneRaw, name, address }) {
    const phone = normPhone(phoneRaw);
    if (!phone || phone.length < 9) {
      throw new Error('Masukkan nomor WhatsApp yang valid (minimal 9 digit).');
    }
    const cleanName = String(name || '').trim();
    const cleanAddr = String(address || '').trim();
    const uSnap = await db.collection('users').get();
    const allUsers = uSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    // Cek apakah No. WA sudah ada (hindari akun ganda)
    const existing = allUsers.find(u => normPhone(u.phone) === phone);
    if (existing) {
      const patch = {};
      if (cleanName && (!existing.name || existing.name === 'Calon Mitra')) patch.name = cleanName;
      if (cleanAddr && !existing.address) patch.address = cleanAddr;
      if (Object.keys(patch).length > 0) {
        await db.collection('users').doc(existing.id).update(patch);
      }
      try { localStorage.setItem(GUEST_UID_KEY, existing.id); } catch (_) {}
      return Object.assign({}, existing, patch);
    }

    const lockedRef = getLockedRef();
    const sponsorExists = lockedRef === DEFAULT_ADMIN_ID || allUsers.some(u => u.id === lockedRef);
    const finalSponsor = sponsorExists ? lockedRef : DEFAULT_ADMIN_ID;
    const parentId = findOpenParent(finalSponsor, allUsers, 5);
    const now = Date.now();
    const newUser = {
      name: cleanName || 'Calon Mitra',
      phone,
      address: cleanAddr,
      role: 'user',
      accountStatus: cleanName ? 'aktif' : 'prospek',
      parentId,
      registeredBy: finalSponsor,
      blocked: false,
      saldoUtama: 0,
      saldoVoucherDigital: 0,
      komisiAfiliasi: 0,
      komisiReferral: 0,
      komisiOmzet: 0,
      omzetDitarik: 0,
      // Pengaman anti-spam: KSD Rp 10.000 belum cair selama status masih 'prospek'
      regDigitalRewardPaid: finalSponsor === DEFAULT_ADMIN_ID,
      regDigitalRewardAmount: finalSponsor === DEFAULT_ADMIN_ID ? 0 : 10000,
      totalItemsBought: 0,
      createdAt: now
    };
    const docRef = await db.collection('users').add(newUser);
    try { localStorage.setItem(GUEST_UID_KEY, docRef.id); } catch (_) {}
    return Object.assign({ id: docRef.id }, newUser);
  }

  // Modal UI checkout langsung QRIS (berfungsi di Warung Online & Studio Digital)
  function ensureModal() {
    let m = document.getElementById('tmDirectQrisModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'tmDirectQrisModal';
    m.style.cssText =
      'position:fixed;inset:0;background:rgba(2,6,23,0.82);z-index:99999;display:none;align-items:center;justify-content:center;padding:14px;';
    m.innerHTML = `
      <div style="width:100%;max-width:420px;background:#0f172a;color:#f8fafc;border:2px solid #f59e0b;border-radius:16px;padding:16px;max-height:92vh;overflow-y:auto;box-shadow:0 20px 50px rgba(0,0,0,0.5);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h3 id="tmDqTitle" style="margin:0;font-size:15px;font-weight:900;color:#fde68a;">Checkout QRIS Langsung</h3>
          <button type="button" id="tmDqClose" style="background:#334155;color:#fff;border:0;border-radius:8px;padding:4px 10px;font-weight:800;cursor:pointer;">✕</button>
        </div>
        <div id="tmDqProductBox" style="background:rgba(255,255,255,0.06);border:1px solid rgba(245,158,11,0.35);border-radius:10px;padding:10px;font-size:12px;margin-bottom:10px;line-height:1.45;"></div>

        <!-- Step 1: Form No. WA & Nama -->
        <div id="tmDqStepForm">
          <label style="display:block;font-size:11.5px;font-weight:700;color:#fde68a;margin-bottom:3px;">No. WhatsApp Aktif (Wajib)</label>
          <input id="tmDqPhone" type="tel" placeholder="Contoh: 081234567890" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:9px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:13px;margin-bottom:8px;">

          <label style="display:block;font-size:11.5px;font-weight:700;color:#cbd5e1;margin-bottom:3px;">Nama Lengkap (Opsional saat simpan, wajib saat kirim barang)</label>
          <input id="tmDqName" type="text" placeholder="Nama lengkap Anda" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:9px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:13px;margin-bottom:8px;">

          <div id="tmDqAddrWrap" style="display:none;">
            <label style="display:block;font-size:11.5px;font-weight:700;color:#cbd5e1;margin-bottom:3px;">Alamat Pengiriman</label>
            <textarea id="tmDqAddr" rows="2" placeholder="Jl., RT/RW, Desa/Kelurahan, Kecamatan" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:9px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:12.5px;margin-bottom:8px;font-family:inherit;"></textarea>
          </div>

          <div style="background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.45);border-radius:9px;padding:8px;font-size:11.2px;color:#a7f3d0;margin-bottom:10px;line-height:1.4;">
            <strong>Jaminan Jujur:</strong> Kode unik 3 digit QRIS <b>100% dikembalikan</b> menjadi <b>Saldo Utama</b> di akun Toko Modern Anda setelah pembayaran terverifikasi.
          </div>
          <div id="tmDqErr" style="color:#fca5a5;font-size:11.5px;font-weight:700;margin-bottom:8px;"></div>
          <button type="button" id="tmDqBtnPay" style="width:100%;background:linear-gradient(135deg,#f59e0b,#d97706);color:#0f172a;border:0;border-radius:10px;padding:11px;font-weight:900;font-size:13px;cursor:pointer;">💳 Buat Tagihan QRIS</button>
          <button type="button" id="tmDqBtnSaveOnly" style="width:100%;margin-top:7px;background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:10px;padding:8px;font-weight:700;font-size:11.5px;cursor:pointer;">Simpan Dulu Pakai No. WA Saja</button>
        </div>

        <!-- Step 2: Layar QRIS & Auto-Verify -->
        <div id="tmDqStepQris" style="display:none;text-align:center;">
          <div id="tmDqQrisImgWrap" style="background:#fff;border-radius:12px;padding:10px;display:inline-block;margin-bottom:8px;"></div>
          <div id="tmDqAmountBox" style="background:#0b1224;border:1.5px solid #f59e0b;border-radius:10px;padding:10px;font-size:12px;line-height:1.5;text-align:left;margin-bottom:8px;"></div>
          <div id="tmDqStatusBox" style="background:rgba(14,165,233,0.16);border:1px solid #38bdf8;color:#bae6fd;border-radius:9px;padding:8px;font-size:11.5px;font-weight:700;margin-bottom:8px;">⏳ Menunggu pembayaran masuk (otomatis terdeteksi)...</div>
          <div id="tmDqCountdown" style="font-size:11px;color:#fde68a;margin-bottom:8px;"></div>
          <a id="tmDqConfirmWa" href="#" target="_blank" style="display:block;width:100%;box-sizing:border-box;background:#10b981;color:#fff;text-decoration:none;border-radius:10px;padding:9px;font-weight:800;font-size:12px;">📲 Konfirmasi Bukti ke Admin WA</a>
        </div>
      </div>
    `;
    document.body.appendChild(m);
    m.querySelector('#tmDqClose').onclick = () => { m.style.display = 'none'; };
    return m;
  }

  let activeUnsub = null;
  let activeTimer = null;

  function openCheckout(opts) {
    // opts: { db, type: 'warung'|'digital', productId, productName, baseAmount, ongkir, qrisImageUrl, adminWa, onPaid }
    const db = opts.db || window.db;
    if (!db) throw new Error('Firestore db belum siap.');
    const modal = ensureModal();
    const isWarung = opts.type === 'warung';
    const baseAmount = Math.round(Number(opts.baseAmount || 0) + Number(opts.ongkir || 0));

    modal.querySelector('#tmDqTitle').textContent = isWarung ? 'Checkout Warung Online (QRIS)' : 'Beli Produk Digital (QRIS)';
    modal.querySelector('#tmDqProductBox').innerHTML =
      `<b>${esc(opts.productName || 'Produk Toko Modern')}</b><br>` +
      `Harga${opts.ongkir ? ' + Ongkir' : ''}: <b style="color:#fde68a;">${fmtRp(baseAmount)}</b>` +
      `<br><small style="color:#94a3b8;">Pengajak terkunci: <b>${esc(getLockedRef())}</b></small>`;

    modal.querySelector('#tmDqAddrWrap').style.display = isWarung ? 'block' : 'none';
    modal.querySelector('#tmDqStepForm').style.display = 'block';
    modal.querySelector('#tmDqStepQris').style.display = 'none';
    modal.querySelector('#tmDqErr').textContent = '';

    const errEl = modal.querySelector('#tmDqErr');
    const btnPay = modal.querySelector('#tmDqBtnPay');
    const btnSave = modal.querySelector('#tmDqBtnSaveOnly');

    btnSave.onclick = async () => {
      errEl.textContent = '';
      const phone = modal.querySelector('#tmDqPhone').value.trim();
      const name = modal.querySelector('#tmDqName').value.trim();
      btnSave.disabled = true;
      try {
        const user = await ensureProspectUser(db, { phoneRaw: phone, name, address: '' });
        errEl.style.color = '#6ee7b7';
        errEl.textContent = `✅ Nomor ${user.phone} tersimpan di bawah pengajak. Anda bisa lanjut beli kapan saja.`;
      } catch (e) {
        errEl.style.color = '#fca5a5';
        errEl.textContent = e.message || String(e);
      } finally {
        btnSave.disabled = false;
      }
    };

    btnPay.onclick = async () => {
      errEl.style.color = '#fca5a5';
      errEl.textContent = '';
      const phone = modal.querySelector('#tmDqPhone').value.trim();
      const name = modal.querySelector('#tmDqName').value.trim();
      const addr = modal.querySelector('#tmDqAddr').value.trim();
      if (!phone || normPhone(phone).length < 9) {
        errEl.textContent = 'No. WhatsApp wajib diisi dengan benar.';
        return;
      }
      if (!name) {
        errEl.textContent = 'Isi Nama Lengkap untuk melanjutkan pemesanan.';
        return;
      }
      if (isWarung && !addr) {
        errEl.textContent = 'Alamat pengiriman wajib diisi untuk barang Warung Online.';
        return;
      }
      btnPay.disabled = true;
      btnPay.textContent = '⏳ Menyiapkan QRIS...';
      try {
        const buyer = await ensureProspectUser(db, { phoneRaw: phone, name, address: addr });
        const uniqueCode = await generateUniqueCode(db, baseAmount);
        const exactAmount = baseAmount + uniqueCode;
        const now = Date.now();
        const expiresAt = now + ORDER_TTL_MS;

        // 1. Catat di `topups` supaya webhook `/api/qris-mutasi-webhook` otomatis mengenali & mengembalikan 100% paidAmount ke Saldo Utama pembeli
        const topupRef = await db.collection('topups').add({
          userId: buyer.id,
          userName: buyer.name,
          userPhone: buyer.phone,
          amount: exactAmount,
          exactAmount,
          uniqueCode,
          baseAmount,
          source: 'direct_qris_checkout',
          orderType: opts.type,
          productId: opts.productId || '',
          productName: opts.productName || '',
          status: 'pending',
          createdAt: now,
          expiresAt
        });

        // 2. Catat di `directQrisOrders` untuk melacak pengembalian kode unik & pelepasan produk
        const directRef = await db.collection('directQrisOrders').add({
          topupId: topupRef.id,
          userId: buyer.id,
          userName: buyer.name,
          userPhone: buyer.phone,
          userAddress: addr,
          sponsorId: buyer.registeredBy || DEFAULT_ADMIN_ID,
          orderType: opts.type,
          productId: opts.productId || '',
          productName: opts.productName || '',
          baseAmount,
          uniqueCode,
          exactAmount,
          refundedUniqueCodeToSaldo: uniqueCode,
          status: 'pending',
          createdAt: now,
          expiresAt
        });

        // Tampilkan layar QRIS
        modal.querySelector('#tmDqStepForm').style.display = 'none';
        modal.querySelector('#tmDqStepQris').style.display = 'block';

        const qImgWrap = modal.querySelector('#tmDqQrisImgWrap');
        if (opts.qrisImageUrl) {
          qImgWrap.innerHTML = `<img src="${esc(opts.qrisImageUrl)}" alt="QRIS Toko Modern" style="width:190px;height:190px;object-fit:contain;display:block;">`;
        } else {
          qImgWrap.innerHTML = `<div style="width:190px;padding:24px 10px;color:#0f172a;font-size:11.5px;font-weight:700;">Scan QRIS Resmi Toko Modern sesuai nominal persis di bawah ini</div>`;
        }

        modal.querySelector('#tmDqAmountBox').innerHTML =
          `<div>Harga Produk${opts.ongkir ? ' + Ongkir' : ''}: <b>${fmtRp(baseAmount)}</b></div>` +
          `<div>Kode Unik (kembali jadi Saldo Utama): <b style="color:#6ee7b7;">+${fmtRp(uniqueCode)}</b></div>` +
          `<div style="border-top:1px dashed #475569;margin-top:5px;padding-top:5px;font-size:13.5px;">Transfer PERSIS: <b style="color:#fde68a;">${fmtRp(exactAmount)}</b></div>`;

        const adminWa = String(opts.adminWa || '').replace(/[^0-9]/g, '');
        const waText = encodeURIComponent(
          `Halo Admin Toko Modern, saya sudah transfer QRIS ${fmtRp(exactAmount)} untuk ${opts.productName} (Kode Order: ${directRef.id}, WA: ${buyer.phone}). Mohon dicek ya.`
        );
        modal.querySelector('#tmDqConfirmWa').href = adminWa ? `https://wa.me/${adminWa}?text=${waText}` : `https://wa.me/?text=${waText}`;

        // Countdown 30 menit
        if (activeTimer) clearInterval(activeTimer);
        const cdEl = modal.querySelector('#tmDqCountdown');
        const tick = () => {
          const left = Math.max(0, expiresAt - Date.now());
          const mm = String(Math.floor(left / 60000)).padStart(2, '0');
          const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0');
          cdEl.textContent = left > 0 ? `Batas waktu bayar: ${mm}:${ss}` : 'Waktu QRIS habis — silakan buat tagihan baru.';
          if (left <= 0 && activeTimer) clearInterval(activeTimer);
        };
        tick();
        activeTimer = setInterval(tick, 1000);

        // Real-time listener saat webhook mutasi menandai topup 'approved'
        if (activeUnsub) activeUnsub();
        const statusBox = modal.querySelector('#tmDqStatusBox');
        activeUnsub = db.collection('topups').doc(topupRef.id).onSnapshot(async snap => {
          if (!snap.exists) return;
          const d = snap.data() || {};
          if (d.status === 'approved') {
            if (activeUnsub) { activeUnsub(); activeUnsub = null; }
            if (activeTimer) clearInterval(activeTimer);
            // Potong hanya baseAmount dari Saldo Utama sehingga uniqueCode 100% tetap di saldo pembeli!
            await db.runTransaction(async tx => {
              const ordRef = db.collection('directQrisOrders').doc(directRef.id);
              const ordDoc = await tx.get(ordRef);
              if (!ordDoc.exists || ordDoc.data().status === 'paid') return;
              const uRef = db.collection('users').doc(buyer.id);
              tx.update(uRef, {
                saldoUtama: firebase.firestore.FieldValue.increment(-baseAmount),
                accountStatus: 'aktif',
                totalItemsBought: firebase.firestore.FieldValue.increment(1),
                lastShoppedAt: Date.now()
              });
              tx.update(ordRef, { status: 'paid', paidAt: Date.now() });
            });
            statusBox.style.background = 'rgba(16,185,129,0.22)';
            statusBox.style.borderColor = '#10b981';
            statusBox.style.color = '#a7f3d0';
            statusBox.innerHTML = `✅ PEMBAYARAN LUNAS! Kode unik <b>${fmtRp(uniqueCode)}</b> telah masuk kembali sebagai <b>Saldo Utama</b> Anda.`;
            if (typeof opts.onPaid === 'function') {
              opts.onPaid({ orderId: directRef.id, buyer, uniqueCode, baseAmount, exactAmount });
            }
          }
        });
      } catch (e) {
        errEl.textContent = e.message || String(e);
      } finally {
        btnPay.disabled = false;
        btnPay.textContent = '💳 Buat Tagihan QRIS';
      }
    };

    modal.style.display = 'flex';
  }


  // =====================================================================
  // AUTO-WIRE SHARE LINK (?ref=) & TOMBOL BELI QRIS DI KEDUA HALAMAN
  // =====================================================================
  function getCurrentSenderRef() {
    try {
      if (window.currentUser && window.currentUser.id) return window.currentUser.id;
      const saved = localStorage.getItem('tm_session_user') || localStorage.getItem('currentUser');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.id) return parsed.id;
      }
    } catch (_) {}
    return getLockedRef();
  }

  function getPageKind() {
    const path = (window.location.pathname || '').toLowerCase();
    if (path.includes('warung-online')) return 'warung';
    if (path.includes('studio-digital')) return 'digital';
    return '';
  }

  function shareCurrentProductLink() {
    const kind = getPageKind();
    const qs = new URLSearchParams(window.location.search);
    const refId = getCurrentSenderRef();
    let shareUrl = '';
    let label = 'Produk Toko Modern';

    if (kind === 'warung') {
      const itemId = qs.get('produk') || qs.get('item') || '';
      shareUrl = buildProductShareLink('/warung-online.html', itemId ? { item: itemId } : {}, refId);
      label = 'Warung Online Toko Modern';
    } else if (kind === 'digital') {
      const toolId = qs.get('tool') || '';
      const params = { preview: '1' };
      if (toolId) params.tool = toolId;
      shareUrl = buildProductShareLink('/studio-digital.html', params, refId);
      label = toolId ? `Studio Digital (${toolId.replace(/_/g, ' ')})` : 'Studio Digital Toko Modern';
    } else {
      shareUrl = window.location.href;
    }

    const msg = `Lihat ${label} di sini (bisa langsung coba/pesan, kode unik QRIS 100% kembali ke Saldo Utama):
${shareUrl}`;
    if (navigator.share) {
      navigator.share({ title: label, text: msg, url: shareUrl }).catch(() => {
        window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank');
      });
    } else {
      try { navigator.clipboard && navigator.clipboard.writeText(shareUrl); } catch (_) {}
      window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank');
    }
  }

  function mountAutoShareAndPreviewUI() {
    const kind = getPageKind();
    if (!kind) return;
    const qs = new URLSearchParams(window.location.search);

    // 1. Tombol melayang Share hanya di studio-digital.html (Warung Online pakai tombol WA bawaan per produk)
    if (kind === 'digital' && !document.getElementById('tmShareProductPill')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'tmShareProductPill';
      btn.style.cssText =
        'position:fixed;left:12px;bottom:14px;z-index:9990;background:#0f172a;color:#fde68a;border:1.5px solid #f59e0b;border-radius:999px;padding:9px 14px;font-size:12px;font-weight:800;box-shadow:0 8px 20px rgba(0,0,0,0.35);cursor:pointer;';
      btn.textContent = kind === 'digital' ? '🔗 Share Produk' : '🔗 Share Warung';
      btn.onclick = shareCurrentProductLink;
      document.body.appendChild(btn);
    }

    // 2. Jika mode pratinjau (?preview=1) pada Studio Digital, tampilkan banner + tombol Beli QRIS
    if (kind === 'digital' && qs.get('preview') === '1' && !document.getElementById('tmPreviewBanner')) {
      const toolId = qs.get('tool') || '';
      const bar = document.createElement('div');
      bar.id = 'tmPreviewBanner';
      bar.style.cssText =
        'position:fixed;top:0;left:0;right:0;z-index:9992;background:linear-gradient(90deg,#0f172a,#1e3a8a);color:#f8fafc;border-bottom:2px solid #f59e0b;padding:8px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;box-shadow:0 4px 14px rgba(0,0,0,0.35);';
      bar.innerHTML =
        `<div style="line-height:1.3;">` +
        `<b style="color:#fde68a;">Mode Pratinjau</b> • Daftar/Beli langsung via QRIS<br>` +
        `<span style="color:#a7f3d0;">Kode unik 3 digit 100% kembali ke Saldo Utama</span></div>` +
        `<button type="button" id="tmPreviewBuyBtn" style="flex-shrink:0;background:#f59e0b;color:#0f172a;border:0;border-radius:8px;padding:7px 11px;font-weight:900;font-size:11.5px;cursor:pointer;">💳 Beli QRIS</button>`;
      document.body.appendChild(bar);
      document.getElementById('tmPreviewBuyBtn').onclick = () => {
        if (!window.db) {
          alert('Koneksi database sedang memuat, coba beberapa detik lagi.');
          return;
        }
        openCheckout({
          db: window.db,
          type: 'digital',
          productId: toolId || 'studio_digital',
          productName: toolId ? `Studio Digital: ${toolId.replace(/_/g, ' ')}` : 'Produk Studio Digital',
          baseAmount: 25000
        });
      };
    }

    // 3. Tombol cepat Simpan WA / Beli QRIS bagi tamu di Warung Online
    if (kind === 'warung' && !document.getElementById('tmQuickQrisBuyBtn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'tmQuickQrisBuyBtn';
      btn.style.cssText =
        'position:fixed;right:12px;bottom:14px;z-index:9990;background:linear-gradient(135deg,#f59e0b,#d97706);color:#0f172a;border:0;border-radius:999px;padding:9px 14px;font-size:12px;font-weight:900;box-shadow:0 8px 20px rgba(0,0,0,0.35);cursor:pointer;';
      btn.textContent = '💳 Bayar QRIS';
      btn.onclick = () => {
        if (!window.db) {
          alert('Koneksi database sedang memuat, coba beberapa detik lagi.');
          return;
        }
        const itemId = qs.get('produk') || qs.get('item') || '';
        openCheckout({
          db: window.db,
          type: 'warung',
          productId: itemId || 'warung_item',
          productName: itemId ? `Pesanan Warung Online (${itemId})` : 'Pesanan Warung Online',
          baseAmount: 0
        });
      };
      document.body.appendChild(btn);
    }
  }


  // Override fungsi bawaan Warung Online agar tombol 📲 WA & 🔗 per produk
  // otomatis menyertakan &ref=<idPengirim> dan narasi QRIS terbaru.
  function patchWarungCardShareFunctions() {
    if (getPageKind() !== 'warung') return;
    if (typeof window.getProductUrl === 'function' && !window._tmOrigGetProductUrl) {
      window._tmOrigGetProductUrl = window.getProductUrl;
      window.getProductUrl = function (pid) {
        const base = window.location.origin + window.location.pathname;
        const refId = getCurrentSenderRef();
        const url = `${base}?produk=${encodeURIComponent(pid)}`;
        return (refId && refId !== DEFAULT_ADMIN_ID)
          ? `${url}&ref=${encodeURIComponent(refId)}`
          : url;
      };
    }
    if (typeof window.buildProductShareText === 'function' && !window._tmOrigBuildProductShareText) {
      window._tmOrigBuildProductShareText = window.buildProductShareText;
      window.buildProductShareText = function (prod) {
        const origTxt = window._tmOrigBuildProductShareText(prod);
        return String(origTxt).replace(
          'Pesan langsung (bayar Saldo Utama, aman & praktis):',
          'Pesan langsung (bisa bayar QRIS langsung — kode unik 100% kembali ke Saldo Utama!):'
        );
      };
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { mountAutoShareAndPreviewUI(); patchWarungCardShareFunctions(); });
  } else {
    mountAutoShareAndPreviewUI();
    patchWarungCardShareFunctions();
  }
  setTimeout(patchWarungCardShareFunctions, 700);

  captureRefFromUrl();

  global.TMDirectCheckout = {
    captureRefFromUrl,
    getLockedRef,
    buildProductShareLink,
    ensureProspectUser,
    openCheckout
  };
})(window);
