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


  // =====================================================================
  // FITUR TAMBAHAN 1: TRANSFER BANK MANUAL (SEABANK 901195465653) + UPLOAD BUKTI
  // =====================================================================
  const SEABANK_ACC = '901195465653';
  const MSG_BANK_CHECKING =
    'Terima kasih, bukti transfer Anda sudah kami terima. Admin sedang melakukan pengecekan mutasi SeaBank. Mohon menunggu sebentar dan jangan melakukan transfer ulang.';

  function compressImageToDataUrl(file, maxWidth, quality) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('File gambar tidak ditemukan.'));
      const reader = new FileReader();
      reader.onload = ev => {
        const img = new Image();
        img.onload = () => {
          const mw = maxWidth || 900;
          const scale = img.width > mw ? mw / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality || 0.72));
        };
        img.onerror = () => reject(new Error('Gagal membaca gambar bukti transfer.'));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error('Gagal membuka file.'));
      reader.readAsDataURL(file);
    });
  }

  function injectSeaBankOptionIntoModal() {
    const modal = document.getElementById('tmDirectQrisModal');
    if (!modal || document.getElementById('tmBankMethodWrap')) return;
    const btnPay = modal.querySelector('#tmDqBtnPay');
    if (!btnPay) return;

    const wrap = document.createElement('div');
    wrap.id = 'tmBankMethodWrap';
    wrap.style.cssText = 'margin-top:10px;border-top:1px dashed #475569;padding-top:10px;';
    wrap.innerHTML = `
      <div style="font-size:11.5px;font-weight:800;color:#7dd3fc;margin-bottom:5px;">Atau Transfer Bank Manual (Non-QRIS)</div>
      <div style="background:#0b1224;border:1px solid #38bdf8;border-radius:9px;padding:8px 10px;font-size:11.5px;margin-bottom:7px;line-height:1.45;">
        Bank: <b style="color:#fff;">SeaBank (a.n. Admin Toko Modern)</b><br>
        No. Rekening: <b id="tmSeaBankNo" style="color:#fde68a;font-size:13px;letter-spacing:0.6px;">${SEABANK_ACC}</b>
        <button type="button" id="tmCopySeaBank" style="margin-left:6px;background:#0284c7;color:#fff;border:0;border-radius:6px;padding:2px 7px;font-size:10.5px;font-weight:700;cursor:pointer;">Salin</button>
      </div>
      <label style="display:block;font-size:11px;font-weight:700;color:#cbd5e1;margin-bottom:3px;">Upload Bukti Transfer (JPG/PNG)</label>
      <input id="tmBankProofFile" type="file" accept="image/*" style="width:100%;font-size:11px;color:#e2e8f0;margin-bottom:7px;">
      <div id="tmBankProofMsg" style="font-size:11px;margin-bottom:6px;line-height:1.38;"></div>
      <button type="button" id="tmBtnSendBankProof" style="width:100%;background:#0284c7;color:#fff;border:0;border-radius:9px;padding:9px;font-weight:800;font-size:12px;cursor:pointer;">📤 Kirim Bukti Transfer SeaBank</button>
    `;
    btnPay.parentElement.appendChild(wrap);

    wrap.querySelector('#tmCopySeaBank').onclick = () => {
      try { navigator.clipboard && navigator.clipboard.writeText(SEABANK_ACC); } catch (_) {}
      wrap.querySelector('#tmCopySeaBank').textContent = 'Tersalin!';
      setTimeout(() => { wrap.querySelector('#tmCopySeaBank').textContent = 'Salin'; }, 1500);
    };

    wrap.querySelector('#tmBtnSendBankProof').onclick = async () => {
      const msgEl = wrap.querySelector('#tmBankProofMsg');
      msgEl.style.color = '#fca5a5';
      const phone = modal.querySelector('#tmDqPhone').value.trim();
      const name = modal.querySelector('#tmDqName').value.trim();
      const addr = modal.querySelector('#tmDqAddr').value.trim();
      const fileInput = wrap.querySelector('#tmBankProofFile');
      const file = fileInput && fileInput.files && fileInput.files[0];

      if (!phone || normPhone(phone).length < 9) {
        msgEl.textContent = 'Isi No. WhatsApp dulu di kolom atas.';
        return;
      }
      if (!file) {
        msgEl.textContent = 'Pilih / upload foto bukti transfer terlebih dahulu.';
        return;
      }
      const btn = wrap.querySelector('#tmBtnSendBankProof');
      btn.disabled = true;
      btn.textContent = '⏳ Mengunggah bukti...';
      try {
        const buyer = await ensureProspectUser(window.db, { phoneRaw: phone, name, address: addr });
        const proofDataUrl = await compressImageToDataUrl(file, 850, 0.7);
        const prodTitle = (modal.querySelector('#tmDqProductBox b')?.textContent || 'Produk Toko Modern').trim();
        await window.db.collection('directBankOrders').add({
          userId: buyer.id,
          userName: buyer.name,
          userPhone: buyer.phone,
          userAddress: addr,
          sponsorId: buyer.registeredBy || DEFAULT_ADMIN_ID,
          productName: prodTitle,
          bankName: 'SeaBank',
          bankAccount: SEABANK_ACC,
          proofImageDataUrl: proofDataUrl,
          status: 'Menunggu Verifikasi',
          replyMessage: MSG_BANK_CHECKING,
          createdAt: Date.now()
        });
        if (typeof window.sendViaFonnte === 'function' && buyer.phone) {
          window.sendViaFonnte(buyer.phone, `[TOKO MODERN] ${MSG_BANK_CHECKING}`).catch(() => {});
        }
        msgEl.style.color = '#6ee7b7';
        msgEl.innerHTML = `✅ <b>${MSG_BANK_CHECKING}</b>`;
        fileInput.value = '';
      } catch (e) {
        msgEl.textContent = e.message || String(e);
      } finally {
        btn.disabled = false;
        btn.textContent = '📤 Kirim Bukti Transfer SeaBank';
      }
    };
  }

  // =====================================================================
  // FITUR TAMBAHAN 2: PEMILIK WARUNG AJUKAN PRODUK (TANPA HARGA MODAL/JUAL)
  //                   + PANEL ADMIN SET HARGA & ACC
  // =====================================================================
  function openWarungSubmitModal() {
    let m = document.getElementById('tmWarungSubmitModal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'tmWarungSubmitModal';
      m.style.cssText = 'position:fixed;inset:0;background:rgba(2,6,23,0.84);z-index:99998;display:flex;align-items:center;justify-content:center;padding:14px;';
      m.innerHTML = `
        <div style="width:100%;max-width:430px;background:#0f172a;color:#f8fafc;border:2px solid #10b981;border-radius:16px;padding:16px;max-height:92vh;overflow-y:auto;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <h3 style="margin:0;font-size:15px;font-weight:900;color:#6ee7b7;">🏪 Ajukan Produk Warung Sendiri</h3>
            <button type="button" id="tmWsClose" style="background:#334155;color:#fff;border:0;border-radius:8px;padding:4px 10px;font-weight:800;cursor:pointer;">✕</button>
          </div>
          <p style="font-size:11.5px;color:#cbd5e1;margin:0 0 10px;line-height:1.4;">Pemilik warung hanya mengisi <b>Nama, Foto, Video, dan Deskripsi</b>. Harga Modal &amp; Harga Jual akan ditentukan &amp; di-ACC oleh Admin sebelum tayang.</p>
          <label style="display:block;font-size:11.5px;font-weight:700;color:#fde68a;margin-bottom:3px;">Nama Produk</label>
          <input id="tmWsName" type="text" placeholder="Contoh: Keripik Balado Asli 250g" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:12.5px;margin-bottom:8px;">
          <label style="display:block;font-size:11.5px;font-weight:700;color:#fde68a;margin-bottom:3px;">Deskripsi Produk</label>
          <textarea id="tmWsDesc" rows="3" placeholder="Jelaskan bahan, ukuran, berat, dan keunggulan produk..." style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:12px;margin-bottom:8px;font-family:inherit;"></textarea>
          <label style="display:block;font-size:11.5px;font-weight:700;color:#cbd5e1;margin-bottom:3px;">Upload Foto Produk (JPG/PNG)</label>
          <input id="tmWsPhoto" type="file" accept="image/*" style="width:100%;font-size:11px;color:#e2e8f0;margin-bottom:8px;">
          <label style="display:block;font-size:11.5px;font-weight:700;color:#cbd5e1;margin-bottom:3px;">Link Video Produk (Opsional — URL MP4 / YouTube / Drive)</label>
          <input id="tmWsVideoUrl" type="url" placeholder="https://..." style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:12px;margin-bottom:8px;">
          <div id="tmWsMsg" style="font-size:11.5px;font-weight:700;margin-bottom:8px;"></div>
          <button type="button" id="tmWsSubmit" style="width:100%;background:#10b981;color:#fff;border:0;border-radius:10px;padding:10px;font-weight:900;font-size:13px;cursor:pointer;">📤 Kirim Pengajuan ke Admin</button>
        </div>
      `;
      document.body.appendChild(m);
      m.querySelector('#tmWsClose').onclick = () => { m.style.display = 'none'; };
    }
    m.style.display = 'flex';
    m.querySelector('#tmWsMsg').textContent = '';

    m.querySelector('#tmWsSubmit').onclick = async () => {
      const msg = m.querySelector('#tmWsMsg');
      msg.style.color = '#fca5a5';
      const ownerId = getCurrentSenderRef();
      const name = m.querySelector('#tmWsName').value.trim();
      const desc = m.querySelector('#tmWsDesc').value.trim();
      const videoUrl = m.querySelector('#tmWsVideoUrl').value.trim();
      const photoFile = m.querySelector('#tmWsPhoto').files?.[0];
      if (!name || !desc) {
        msg.textContent = 'Nama produk dan deskripsi wajib diisi.';
        return;
      }
      if (!photoFile) {
        msg.textContent = 'Mohon unggah minimal 1 foto produk.';
        return;
      }
      const btn = m.querySelector('#tmWsSubmit');
      btn.disabled = true;
      btn.textContent = '⏳ Mengirim ke Admin...';
      try {
        const photoDataUrl = await compressImageToDataUrl(photoFile, 900, 0.72);
        await window.db.collection('warungProductSubmissions').add({
          ownerId: ownerId || DEFAULT_ADMIN_ID,
          ownerName: (window.currentUser && window.currentUser.name) || 'Pemilik Warung',
          ownerPhone: (window.currentUser && window.currentUser.phone) || '',
          name,
          description: desc,
          photoUrl: photoDataUrl,
          videoUrls: videoUrl ? [videoUrl] : [],
          status: 'Menunggu ACC Admin',
          modalPrice: null,
          sellPrice: null,
          createdAt: Date.now()
        });
        msg.style.color = '#6ee7b7';
        msg.textContent = '✅ Produk berhasil diajukan! Admin akan menentukan harga modal & harga jual lalu meng-ACC agar tayang.';
        m.querySelector('#tmWsName').value = '';
        m.querySelector('#tmWsDesc').value = '';
        m.querySelector('#tmWsVideoUrl').value = '';
        m.querySelector('#tmWsPhoto').value = '';
      } catch (e) {
        msg.textContent = e.message || String(e);
      } finally {
        btn.disabled = false;
        btn.textContent = '📤 Kirim Pengajuan ke Admin';
      }
    };
  }

  function mountWarungOwnerAndBankHooks() {
    if (getPageKind() === 'warung' && !document.getElementById('tmOwnerSubmitBtn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'tmOwnerSubmitBtn';
      btn.style.cssText =
        'position:fixed;left:12px;bottom:14px;z-index:9990;background:#059669;color:#fff;border:1.5px solid #6ee7b7;border-radius:999px;padding:9px 13px;font-size:11.5px;font-weight:800;box-shadow:0 8px 20px rgba(0,0,0,0.35);cursor:pointer;';
      btn.textContent = '➕ Ajukan Produk';
      btn.onclick = openWarungSubmitModal;
      document.body.appendChild(btn);
    }
    // Pastikan opsi SeaBank otomatis muncul setiap modal QRIS dibuka
    injectSeaBankOptionIntoModal();
  }

  // Expose helper admin ACC produk warung & verifikasi transfer SeaBank
  function attachAdminHelpers() {
    if (!global.TMDirectCheckout) return;
    global.TMDirectCheckout.openWarungSubmitModal = openWarungSubmitModal;
    global.TMDirectCheckout.approveWarungSubmission = async function (subId, modalPrice, sellPrice) {
      if (!window.db) throw new Error('Firestore db belum siap.');
      const mp = Math.round(Number(modalPrice) || 0);
      const sp = Math.round(Number(sellPrice) || 0);
      if (mp <= 0 || sp <= mp) throw new Error('Harga jual harus lebih besar dari harga modal.');
      const ref = window.db.collection('warungProductSubmissions').doc(subId);
      const snap = await ref.get();
      if (!snap.exists) throw new Error('Pengajuan tidak ditemukan.');
      const d = snap.data() || {};
      await window.db.collection('warungProducts').add({
        ownerId: d.ownerId || '',
        produsenTokoName: d.ownerName || 'Mitra Warung',
        name: d.name || '',
        description: d.description || '',
        imageUrl: d.photoUrl || '',
        photos: d.photoUrl ? [d.photoUrl] : [],
        videos: Array.isArray(d.videoUrls) ? d.videoUrls : [],
        modalPrice: mp,
        sellPrice: sp,
        stock: 10,
        active: true,
        approvedAt: Date.now(),
        createdAt: Date.now()
      });
      await ref.update({ status: 'Disetujui', modalPrice: mp, sellPrice: sp, approvedAt: Date.now() });
    };
    global.TMDirectCheckout.verifyBankOrder = async function (orderId, isApproved, note) {
      if (!window.db) throw new Error('Firestore db belum siap.');
      const ref = window.db.collection('directBankOrders').doc(orderId);
      const snap = await ref.get();
      if (!snap.exists) throw new Error('Pesanan bank tidak ditemukan.');
      const x = snap.data() || {};
      const status = isApproved ? 'Lunas' : 'Ditolak / Belum Masuk';
      const reply = isApproved
        ? `[TOKO MODERN] ✅ Transfer SeaBank Anda untuk ${x.productName} sudah DITERIMA & terverifikasi. Pesanan sedang diproses.`
        : `[TOKO MODERN] ❌ Transfer SeaBank Anda untuk ${x.productName} belum terdeteksi masuk.${note ? ' Catatan: ' + note : ''} Silakan cek kembali atau hubungi Admin.`;
      await ref.update({ status, replyMessage: reply, verifiedAt: Date.now() });
      if (isApproved && x.userId) {
        await window.db.collection('users').doc(x.userId).update({
          accountStatus: 'aktif',
          lastShoppedAt: Date.now()
        }).catch(() => {});
      }
      if (typeof window.sendViaFonnte === 'function' && x.userPhone) {
        window.sendViaFonnte(x.userPhone, reply).catch(() => {});
      }
    };
  }

  setInterval(() => {
    mountWarungOwnerAndBankHooks();
    attachAdminHelpers();
  }, 900);

  global.TMDirectCheckout = {
    captureRefFromUrl,
    getLockedRef,
    buildProductShareLink,
    ensureProspectUser,
    openCheckout
  };
})(window);
