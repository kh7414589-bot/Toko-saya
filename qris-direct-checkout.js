/* =====================================================================
 * TOKO MODERN AFFILIATE — DIRECT CHECKOUT (QRIS & TRANSFER SEABANK)
 *                        + PENGAJUAN PRODUK PEMILIK WARUNG
 *
 * File ini terpasang di warung-online.html & studio-digital.html.
 * Khusus pembeli tamu via QRIS / Transfer SeaBank: langsung bayar tanpa
 * perlu memahami atau memakai Saldo Utama terlebih dahulu.
 * ===================================================================== */
(function (global) {
  'use strict';

  const REF_STORAGE_KEY = 'tm_ref_id';
  const GUEST_UID_KEY = 'tm_guest_uid';
  const ORDER_TTL_MS = 30 * 60 * 1000;
  const DEFAULT_ADMIN_ID = 'ADMIN';
  const SEABANK_ACC = '901195465653';
  const MSG_BANK_CHECKING =
    'Terima kasih, pesanan Anda sudah kami terima dan sedang diproses. Tim kami sedang memverifikasi transfer Anda di rekening SeaBank. Mohon menunggu sebentar dan tidak perlu melakukan transfer ulang.';

  function fmtRp(n) {
    return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
  }

  function normPhone(raw) {
    const d = String(raw || '').replace(/[^0-9]/g, '');
    if (!d) return '';
    if (d.startsWith('62')) return '0' + d.slice(2);
    if (d.startsWith('8')) return '0' + d;
    return d;
  }

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Ambil instance Firestore dengan aman (bekerja baik `const db` maupun `window.db`)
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
    try { return localStorage.getItem(REF_STORAGE_KEY) || DEFAULT_ADMIN_ID; } catch (_) { return DEFAULT_ADMIN_ID; }
  }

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
    const p = (window.location.pathname || '').toLowerCase();
    if (p.includes('warung-online')) return 'warung';
    if (p.includes('studio-digital')) return 'digital';
    return '';
  }

  function buildProductShareLink(basePage, paramsObj, senderRefId) {
    const url = new URL(basePage, window.location.origin);
    Object.keys(paramsObj || {}).forEach(k => {
      if (paramsObj[k] != null && paramsObj[k] !== '') url.searchParams.set(k, String(paramsObj[k]));
    });
    const finalRef = senderRefId || getLockedRef();
    if (finalRef && finalRef !== DEFAULT_ADMIN_ID) url.searchParams.set('ref', finalRef);
    return url.toString();
  }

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

  function compressImageToDataUrl(file, maxWidth, quality) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('File gambar tidak ditemukan.'));
      const reader = new FileReader();
      reader.onload = ev => {
        const img = new Image();
        img.onload = () => {
          const mw = maxWidth || 850;
          const scale = img.width > mw ? mw / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality || 0.72));
        };
        img.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error('Gagal membuka file.'));
      reader.readAsDataURL(file);
    });
  }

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
      const code = Math.floor(101 + Math.random() * 898);
      if (!used.has(code)) return code;
    }
    return Math.floor(101 + (Date.now() % 898));
  }

  // Simpan prospek / pembeli di bawah pengirim link (tanpa cairkan KSD saat masih prospek)
  async function ensureProspectUser(db, { phoneRaw, name, address }) {
    const phone = normPhone(phoneRaw);
    if (!phone || phone.length < 9) throw new Error('Masukkan nomor WhatsApp yang valid (minimal 9 digit).');
    const cleanName = String(name || '').trim();
    const cleanAddr = String(address || '').trim();
    const uSnap = await db.collection('users').get();
    const allUsers = uSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    const existing = allUsers.find(u => normPhone(u.phone) === phone);
    if (existing) {
      const patch = {};
      if (cleanName && (!existing.name || existing.name === 'Calon Afiliator')) patch.name = cleanName;
      if (cleanAddr && !existing.address) patch.address = cleanAddr;
      if (Object.keys(patch).length > 0) await db.collection('users').doc(existing.id).update(patch);
      try { localStorage.setItem(GUEST_UID_KEY, existing.id); } catch (_) {}
      return Object.assign({}, existing, patch);
    }

    const lockedRef = getLockedRef();
    const sponsorExists = lockedRef === DEFAULT_ADMIN_ID || allUsers.some(u => u.id === lockedRef);
    const finalSponsor = sponsorExists ? lockedRef : DEFAULT_ADMIN_ID;
    const parentId = findOpenParent(finalSponsor, allUsers, 5);
    const newUser = {
      name: cleanName || 'Calon Afiliator',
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
      regDigitalRewardPaid: finalSponsor === DEFAULT_ADMIN_ID,
      regDigitalRewardAmount: finalSponsor === DEFAULT_ADMIN_ID ? 0 : 10000,
      totalItemsBought: 0,
      createdAt: Date.now()
    };
    const docRef = await db.collection('users').add(newUser);
    try { localStorage.setItem(GUEST_UID_KEY, docRef.id); } catch (_) {}
    return Object.assign({ id: docRef.id }, newUser);
  }

  // Modal checkout langsung (QRIS + Transfer SeaBank built-in!)
  function ensureModal() {
    let m = document.getElementById('tmDirectQrisModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'tmDirectQrisModal';
    m.style.cssText =
      'position:fixed;inset:0;background:rgba(2,6,23,0.84);z-index:99999;display:none;align-items:center;justify-content:center;padding:14px;';
    m.innerHTML = `
      <div style="width:100%;max-width:430px;background:#0f172a;color:#f8fafc;border:2px solid #f59e0b;border-radius:16px;padding:16px;max-height:92vh;overflow-y:auto;box-shadow:0 20px 50px rgba(0,0,0,0.5);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h3 id="tmDqTitle" style="margin:0;font-size:15px;font-weight:900;color:#fde68a;">Checkout Pesanan</h3>
          <button type="button" id="tmDqClose" style="background:#334155;color:#fff;border:0;border-radius:8px;padding:4px 10px;font-weight:800;cursor:pointer;">✕</button>
        </div>
        <div id="tmDqProductBox" style="background:rgba(255,255,255,0.06);border:1px solid rgba(245,158,11,0.35);border-radius:10px;padding:10px;font-size:12px;margin-bottom:10px;line-height:1.45;"></div>

        <!-- Step 1: Data Pembeli & Pilih Metode -->
        <div id="tmDqStepForm">
          <label style="display:block;font-size:11.5px;font-weight:700;color:#fde68a;margin-bottom:3px;">No. WhatsApp Aktif (Wajib)</label>
          <input id="tmDqPhone" type="tel" placeholder="Contoh: 081234567890" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:9px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:13px;margin-bottom:8px;">

          <label style="display:block;font-size:11.5px;font-weight:700;color:#cbd5e1;margin-bottom:3px;">Nama Lengkap</label>
          <input id="tmDqName" type="text" placeholder="Nama lengkap Anda" style="width:100%;box-sizing:border-box;padding:9px 10px;border-radius:9px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:13px;margin-bottom:8px;">

          <div id="tmDqAddrWrap" style="display:none;">
            <label style="display:block;font-size:11.5px;font-weight:700;color:#cbd5e1;margin-bottom:3px;">Alamat Pengiriman</label>
            <textarea id="tmDqAddr" rows="2" placeholder="Jl., RT/RW, Desa/Kelurahan, Kecamatan" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:9px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:12.5px;margin-bottom:8px;font-family:inherit;"></textarea>
          </div>

          <div id="tmDqFormErr" style="color:#fca5a5;font-size:11.5px;font-weight:700;margin-bottom:8px;"></div>
          <button type="button" id="tmBtnProceedCheckout" style="width:100%;background:linear-gradient(135deg,#f59e0b,#d97706);color:#0f172a;border:0;border-radius:10px;padding:12px;font-weight:900;font-size:13.5px;cursor:pointer;">🛒 Checkout</button>
        </div>

        <!-- Step 1B: Pilihan Metode Pembayaran (muncul SETELAH klik Checkout) -->
        <div id="tmDqMethodWrap" style="display:none;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <div style="font-size:12px;font-weight:800;color:#fde68a;">Pilih Metode Pembayaran</div>
            <button type="button" id="tmBackToForm" style="background:transparent;color:#93c5fd;border:0;font-size:11.5px;font-weight:700;cursor:pointer;padding:2px 4px;">← Ubah Data</button>
          </div>

          <!-- Opsi Saldo Utama (HANYA tampil untuk user terdaftar) -->
          <div id="tmSaldoOptionWrap" style="display:none;margin-bottom:8px;">
            <button type="button" id="tmTabSaldo" style="width:100%;background:#1e293b;color:#f8fafc;border:2px solid #10b981;border-radius:10px;padding:10px 12px;font-size:12.5px;font-weight:800;cursor:pointer;text-align:left;display:flex;justify-content:space-between;align-items:center;">
              <span>💰 Saldo Utama</span>
              <span id="tmSaldoBadgeTxt" style="color:#6ee7b7;font-size:11.5px;"></span>
            </button>
            <div id="tmPanelSaldo" style="display:none;background:#0b1224;border:1px solid #10b981;border-radius:9px;padding:10px;margin-top:6px;font-size:12px;line-height:1.45;">
              <div id="tmSaldoStatusMsg" style="margin-bottom:6px;"></div>
              <button type="button" id="tmBtnUseSaldo" style="width:100%;background:#10b981;color:#052e16;border:0;border-radius:8px;padding:9px;font-weight:900;font-size:12.5px;cursor:pointer;">Lanjut Bayar dengan Saldo Utama</button>
            </div>
          </div>

          <!-- Tab pilih QRIS & Transfer Rekening Bank Admin -->
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:4px 0 10px;">
            <button type="button" id="tmTabQris" style="background:#f59e0b;color:#0f172a;border:2px solid #fde68a;border-radius:9px;padding:9px;font-size:12px;font-weight:900;cursor:pointer;">💳 QRIS</button>
            <button type="button" id="tmTabBank" style="background:#1e293b;color:#e2e8f0;border:2px solid #475569;border-radius:9px;padding:9px;font-size:12px;font-weight:800;cursor:pointer;">🏦 SeaBank Admin</button>
          </div>

          <!-- Panel QRIS -->
          <div id="tmPanelQris">
            <p style="font-size:11.5px;color:#cbd5e1;margin:0 0 8px;line-height:1.4;">Bayar instan menggunakan m-Banking atau e-Wallet apa saja (scan QRIS dengan nominal persis).</p>
            <div id="tmDqErr" style="color:#fca5a5;font-size:11.5px;font-weight:700;margin-bottom:8px;"></div>
            <button type="button" id="tmDqBtnPay" style="width:100%;background:linear-gradient(135deg,#f59e0b,#d97706);color:#0f172a;border:0;border-radius:10px;padding:11px;font-weight:900;font-size:13px;cursor:pointer;">💳 Buat Tagihan QRIS</button>
          </div>

          <!-- Panel Transfer SeaBank -->
          <div id="tmPanelBank" style="display:none;">
            <div style="background:#0b1224;border:1.5px solid #38bdf8;border-radius:10px;padding:10px;font-size:12px;margin-bottom:8px;line-height:1.5;">
              <div>Bank: <b style="color:#ffffff;">SeaBank</b> (a.n. Admin Toko Modern)</div>
              <div style="margin-top:3px;">No. Rekening: <b style="color:#fde68a;font-size:14px;letter-spacing:0.8px;">${SEABANK_ACC}</b>
                <button type="button" id="tmCopySeaBank" style="margin-left:6px;background:#0284c7;color:#fff;border:0;border-radius:6px;padding:3px 9px;font-size:11px;font-weight:700;cursor:pointer;">Salin</button>
              </div>
            </div>
            <label style="display:block;font-size:11.5px;font-weight:700;color:#cbd5e1;margin-bottom:4px;">Upload Bukti Transfer (Foto JPG/PNG)</label>
            <input id="tmBankProofFile" type="file" accept="image/*" style="width:100%;font-size:11.5px;color:#e2e8f0;margin-bottom:8px;">
            <div id="tmBankProofMsg" style="font-size:11.5px;font-weight:700;margin-bottom:8px;line-height:1.4;"></div>
            <button type="button" id="tmBtnSendBankProof" style="width:100%;background:#0284c7;color:#fff;border:0;border-radius:10px;padding:11px;font-weight:900;font-size:13px;cursor:pointer;">📤 Kirim Bukti Transfer SeaBank</button>
          </div>
        </div>

        <!-- Step 2: Layar QRIS -->
        <div id="tmDqStepQris" style="display:none;text-align:center;">
          <div id="tmDqQrisImgWrap" style="background:#fff;border-radius:12px;padding:10px;display:inline-block;margin-bottom:8px;"></div>
          <div id="tmDqAmountBox" style="background:#0b1224;border:1.5px solid #f59e0b;border-radius:10px;padding:10px;font-size:12.5px;line-height:1.5;text-align:left;margin-bottom:8px;"></div>
          <div id="tmDqStatusBox" style="background:rgba(14,165,233,0.16);border:1px solid #38bdf8;color:#bae6fd;border-radius:9px;padding:8px;font-size:11.5px;font-weight:700;margin-bottom:8px;">⏳ Menunggu pembayaran masuk (otomatis terdeteksi)...</div>
          <div id="tmDqCountdown" style="font-size:11px;color:#fde68a;margin-bottom:8px;"></div>
          <a id="tmDqConfirmWa" href="#" target="_blank" style="display:block;width:100%;box-sizing:border-box;background:#10b981;color:#fff;text-decoration:none;border-radius:10px;padding:9px;font-weight:800;font-size:12px;">📲 Konfirmasi Bukti ke Admin WA</a>
        </div>
      </div>
    `;
    document.body.appendChild(m);
    m.querySelector('#tmDqClose').onclick = () => { m.style.display = 'none'; };

    const tabQ = m.querySelector('#tmTabQris');
    const tabB = m.querySelector('#tmTabBank');
    const tabS = m.querySelector('#tmTabSaldo');
    const pnlQ = m.querySelector('#tmPanelQris');
    const pnlB = m.querySelector('#tmPanelBank');
    const pnlS = m.querySelector('#tmPanelSaldo');
    tabQ.onclick = () => {
      pnlQ.style.display = 'block'; pnlB.style.display = 'none'; pnlS.style.display = 'none';
      tabQ.style.background = '#f59e0b'; tabQ.style.color = '#0f172a'; tabQ.style.borderColor = '#fde68a';
      tabB.style.background = '#1e293b'; tabB.style.color = '#e2e8f0'; tabB.style.borderColor = '#475569';
    };
    tabB.onclick = () => {
      pnlQ.style.display = 'none'; pnlB.style.display = 'block'; pnlS.style.display = 'none';
      tabB.style.background = '#0284c7'; tabB.style.color = '#ffffff'; tabB.style.borderColor = '#7dd3fc';
      tabQ.style.background = '#1e293b'; tabQ.style.color = '#e2e8f0'; tabQ.style.borderColor = '#475569';
    };
    tabS.onclick = () => {
      pnlS.style.display = 'block'; pnlQ.style.display = 'none'; pnlB.style.display = 'none';
    };
    m.querySelector('#tmBackToForm').onclick = () => {
      m.querySelector('#tmDqMethodWrap').style.display = 'none';
      m.querySelector('#tmDqStepForm').style.display = 'block';
    };
    m.querySelector('#tmCopySeaBank').onclick = () => {
      try { navigator.clipboard && navigator.clipboard.writeText(SEABANK_ACC); } catch (_) {}
      const btn = m.querySelector('#tmCopySeaBank');
      btn.textContent = 'Tersalin!';
      setTimeout(() => { btn.textContent = 'Salin'; }, 1500);
    };
    return m;
  }

  let activeUnsub = null;
  let activeTimer = null;

  function openCheckout(opts) {
    const db = (opts && opts.db) || getDb();
    if (!db) {
      alert('Koneksi database sedang memuat, coba beberapa detik lagi.');
      return;
    }
    const modal = ensureModal();
    const isWarung = opts.type === 'warung';
    const baseAmount = Math.round(Number(opts.baseAmount || 0) + Number(opts.ongkir || 0));

    modal.querySelector('#tmDqTitle').textContent = isWarung ? 'Checkout Warung Online' : 'Checkout Produk Digital';
    modal.querySelector('#tmDqProductBox').innerHTML =
      `<b>${esc(opts.productName || 'Produk Toko Modern')}</b>` +
      (baseAmount > 0 ? `<br>Total Harga: <b style="color:#fde68a;">${fmtRp(baseAmount)}</b>` : `<br><small style="color:#cbd5e1;">Nominal sesuai harga produk yang Anda pesan</small>`);

    modal.querySelector('#tmDqAddrWrap').style.display = isWarung ? 'block' : 'none';
    if (opts.prefillPhone) modal.querySelector('#tmDqPhone').value = opts.prefillPhone;
    if (opts.prefillName) modal.querySelector('#tmDqName').value = opts.prefillName;
    if (opts.prefillAddr) modal.querySelector('#tmDqAddr').value = opts.prefillAddr;

    modal.querySelector('#tmDqStepForm').style.display = 'block';
    modal.querySelector('#tmDqMethodWrap').style.display = 'none';
    modal.querySelector('#tmDqStepQris').style.display = 'none';

    // Jika dibuka langsung dari tombol pilihan saat saldo tidak cukup, loncat ke tab yang dipilih
    if (opts.initialTab === 'qris' || opts.initialTab === 'bank') {
      modal.querySelector('#tmDqStepForm').style.display = 'none';
      modal.querySelector('#tmDqMethodWrap').style.display = 'block';
      const tabQ = modal.querySelector('#tmTabQris');
      const tabB = modal.querySelector('#tmTabBank');
      if (opts.initialTab === 'bank' && tabB) tabB.click();
      else if (tabQ) tabQ.click();
    }
    modal.querySelector('#tmDqFormErr').textContent = '';
    modal.querySelector('#tmDqErr').textContent = '';
    modal.querySelector('#tmBankProofMsg').textContent = '';

    // Deteksi apakah user sudah terdaftar / login (cek window.currentUser atau badge Saldo di halaman)
    function detectRegisteredSaldo() {
      let loggedIn = false;
      let saldoVal = null;
      if (window.currentUser && window.currentUser.id) {
        loggedIn = true;
        if (window.currentUser.saldoUtama !== undefined) saldoVal = Number(window.currentUser.saldoUtama) || 0;
      }
      if (saldoVal === null) {
        const bodyTxt = document.body ? (document.body.innerText || '') : '';
        const mSaldo = bodyTxt.match(/Saldo\s*:\s*Rp\s*([0-9.,]+)/i);
        if (mSaldo) {
          loggedIn = true;
          saldoVal = Number(mSaldo[1].replace(/[^0-9]/g, '')) || 0;
        }
      }
      return { loggedIn, saldoVal };
    }

    const btnProceed = modal.querySelector('#tmBtnProceedCheckout');
    btnProceed.onclick = () => {
      const fErr = modal.querySelector('#tmDqFormErr');
      fErr.textContent = '';
      const phone = modal.querySelector('#tmDqPhone').value.trim();
      const name = modal.querySelector('#tmDqName').value.trim();
      const addr = modal.querySelector('#tmDqAddr').value.trim();
      if (!phone || normPhone(phone).length < 9) { fErr.textContent = 'No. WhatsApp wajib diisi dengan benar.'; return; }
      if (!name) { fErr.textContent = 'Isi Nama Lengkap untuk melanjutkan.'; return; }
      if (isWarung && !addr) { fErr.textContent = 'Alamat pengiriman wajib diisi.'; return; }

      const { loggedIn, saldoVal } = detectRegisteredSaldo();
      const saldoWrap = modal.querySelector('#tmSaldoOptionWrap');
      if (loggedIn) {
        saldoWrap.style.display = 'block';
        modal.querySelector('#tmSaldoBadgeTxt').textContent = saldoVal !== null ? fmtRp(saldoVal) : 'Tersedia';
        const statusMsg = modal.querySelector('#tmSaldoStatusMsg');
        const btnUseSaldo = modal.querySelector('#tmBtnUseSaldo');
        if (baseAmount > 0 && saldoVal !== null && saldoVal < baseAmount) {
          statusMsg.innerHTML = '<span style="color:#fca5a5;font-weight:700;">Saldo Utama tidak mencukupi.</span> Silakan bayar langsung via <b>QRIS</b> atau <b>Transfer SeaBank</b> di bawah ini.';
          btnUseSaldo.style.display = 'none';
        } else {
          statusMsg.innerHTML = 'Anda terdaftar sebagai afiliator Toko Modern. Anda dapat membayar pesanan ini menggunakan <b>Saldo Utama</b> melalui keranjang belanja.';
          btnUseSaldo.style.display = 'block';
          btnUseSaldo.onclick = () => {
            modal.style.display = 'none';
            if (typeof window.openCartModal === 'function') {
              try { window.openCartModal(); } catch (_) {}
            }
          };
        }
      } else {
        saldoWrap.style.display = 'none';
      }

      modal.querySelector('#tmDqStepForm').style.display = 'none';
      modal.querySelector('#tmDqMethodWrap').style.display = 'block';
      modal.querySelector('#tmPanelQris').style.display = 'block';
      modal.querySelector('#tmPanelBank').style.display = 'none';
      modal.querySelector('#tmPanelSaldo').style.display = 'none';
    };

    // 1. Handler QRIS
    const btnPay = modal.querySelector('#tmDqBtnPay');
    let qrisLock = false;
    btnPay.onclick = async () => {
      if (qrisLock || btnPay.disabled) return;
      const errEl = modal.querySelector('#tmDqErr');
      errEl.textContent = '';
      const phone = modal.querySelector('#tmDqPhone').value.trim();
      const name = modal.querySelector('#tmDqName').value.trim();
      const addr = modal.querySelector('#tmDqAddr').value.trim();
      if (!phone || normPhone(phone).length < 9) { errEl.textContent = 'No. WhatsApp wajib diisi dengan benar.'; return; }
      if (!name) { errEl.textContent = 'Isi Nama Lengkap untuk melanjutkan.'; return; }
      if (isWarung && !addr) { errEl.textContent = 'Alamat pengiriman wajib diisi.'; return; }

      qrisLock = true;
      btnPay.disabled = true;
      btnPay.textContent = '⏳ Menyiapkan QRIS...';
      try {
        const buyer = await ensureProspectUser(db, { phoneRaw: phone, name, address: addr });
        const uniqueCode = await generateUniqueCode(db, baseAmount);
        const exactAmount = baseAmount + uniqueCode;
        const now = Date.now();
        const expiresAt = now + ORDER_TTL_MS;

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
          status: 'pending',
          createdAt: now,
          expiresAt
        });

        modal.querySelector('#tmDqStepForm').style.display = 'none';
        modal.querySelector('#tmDqMethodWrap').style.display = 'none';
        modal.querySelector('#tmDqStepQris').style.display = 'block';
        const qImgWrap = modal.querySelector('#tmDqQrisImgWrap');
        qImgWrap.innerHTML = opts.qrisImageUrl
          ? `<img src="${esc(opts.qrisImageUrl)}" alt="QRIS Toko Modern" style="width:190px;height:190px;object-fit:contain;display:block;">`
          : `<div style="width:190px;padding:22px 10px;color:#0f172a;font-size:11.5px;font-weight:700;">Scan QRIS Resmi Toko Modern sesuai nominal di bawah ini</div>`;

        modal.querySelector('#tmDqAmountBox').innerHTML =
          `<div>Total Transfer Persis: <b style="color:#fde68a;font-size:15px;">${fmtRp(exactAmount)}</b></div>` +
          `<div style="font-size:11px;color:#94a3b8;margin-top:3px;">Termasuk kode verifikasi 3 digit agar pembayaran otomatis dikenali sistem.</div>`;

        const adminWa = String(opts.adminWa || '').replace(/[^0-9]/g, '');
        const waText = encodeURIComponent(`Halo Admin Toko Modern, saya sudah bayar QRIS ${fmtRp(exactAmount)} untuk ${opts.productName} (Order: ${directRef.id}, WA: ${buyer.phone}).`);
        modal.querySelector('#tmDqConfirmWa').href = adminWa ? `https://wa.me/${adminWa}?text=${waText}` : `https://wa.me/?text=${waText}`;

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

        if (activeUnsub) activeUnsub();
        const statusBox = modal.querySelector('#tmDqStatusBox');
        activeUnsub = db.collection('topups').doc(topupRef.id).onSnapshot(async snap => {
          if (!snap.exists) return;
          if ((snap.data() || {}).status === 'approved') {
            if (activeUnsub) { activeUnsub(); activeUnsub = null; }
            if (activeTimer) clearInterval(activeTimer);
            await db.collection('directQrisOrders').doc(directRef.id).update({ status: 'paid', paidAt: Date.now() }).catch(() => {});
            await db.collection('users').doc(buyer.id).update({ accountStatus: 'aktif', lastShoppedAt: Date.now() }).catch(() => {});
            statusBox.style.background = 'rgba(16,185,129,0.22)';
            statusBox.style.borderColor = '#10b981';
            statusBox.style.color = '#a7f3d0';
            statusBox.innerHTML = '✅ PEMBAYARAN LUNAS! Pesanan Anda langsung kami proses.';
            if (typeof opts.onPaid === 'function') opts.onPaid({ orderId: directRef.id, buyer, baseAmount, exactAmount });
          }
        });
      } catch (e) {
        errEl.textContent = e.message || String(e);
      } finally {
        setTimeout(() => { qrisLock = false; btnPay.disabled = false; btnPay.textContent = '💳 Buat Tagihan QRIS'; }, 1200);
      }
    };

    // 2. Handler Transfer Bank SeaBank (901195465653) + Upload Bukti
    const btnBank = modal.querySelector('#tmBtnSendBankProof');
    let bankLock = false;
    btnBank.onclick = async () => {
      if (bankLock || btnBank.disabled) return;
      const msgEl = modal.querySelector('#tmBankProofMsg');
      msgEl.style.color = '#fca5a5';
      const phone = modal.querySelector('#tmDqPhone').value.trim();
      const name = modal.querySelector('#tmDqName').value.trim();
      const addr = modal.querySelector('#tmDqAddr').value.trim();
      const fileInput = modal.querySelector('#tmBankProofFile');
      const file = fileInput && fileInput.files && fileInput.files[0];

      if (!phone || normPhone(phone).length < 9) { msgEl.textContent = 'Isi No. WhatsApp dulu di kolom atas.'; return; }
      if (!name) { msgEl.textContent = 'Isi Nama Lengkap dulu di kolom atas.'; return; }
      if (isWarung && !addr) { msgEl.textContent = 'Isi Alamat Pengiriman dulu di kolom atas.'; return; }
      if (!file) { msgEl.textContent = 'Pilih foto bukti transfer terlebih dahulu.'; return; }

      bankLock = true;
      btnBank.disabled = true;
      btnBank.textContent = '⏳ Mengirim pesanan...';
      try {
        const buyer = await ensureProspectUser(db, { phoneRaw: phone, name, address: addr });
        const proofDataUrl = await compressImageToDataUrl(file, 850, 0.7);
        await db.collection('directBankOrders').add({
          userId: buyer.id,
          userName: buyer.name,
          userPhone: buyer.phone,
          userAddress: addr,
          sponsorId: buyer.registeredBy || DEFAULT_ADMIN_ID,
          orderType: opts.type,
          productId: opts.productId || '',
          productName: opts.productName || 'Produk Toko Modern',
          baseAmount,
          bankName: 'SeaBank',
          bankAccount: SEABANK_ACC,
          proofImageDataUrl: proofDataUrl,
          status: 'Sedang Diproses',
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
        setTimeout(() => { bankLock = false; btnBank.disabled = false; btnBank.textContent = '📤 Kirim Bukti Transfer SeaBank'; }, 2000);
      }
    };

    modal.style.display = 'flex';
  }

  // Modal Pengajuan Produk Pemilik Warung (tanpa Harga Modal / Harga Jual)
  function openWarungSubmitModal() {
    const db = getDb();
    if (!db) { alert('Koneksi database sedang memuat, coba beberapa detik lagi.'); return; }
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
          <p style="font-size:11.5px;color:#cbd5e1;margin:0 0 10px;line-height:1.4;">Pemilik warung hanya mengisi <b>Nama, Deskripsi, Foto, dan Video</b>. Harga Modal &amp; Harga Jual akan ditentukan &amp; di-ACC oleh Admin sebelum tayang.</p>
          <label style="display:block;font-size:11.5px;font-weight:700;color:#fde68a;margin-bottom:3px;">Nama Produk</label>
          <input id="tmWsName" type="text" placeholder="Contoh: Keripik Balado Asli 250g" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:12.5px;margin-bottom:8px;">
          <label style="display:block;font-size:11.5px;font-weight:700;color:#fde68a;margin-bottom:3px;">Deskripsi Produk</label>
          <textarea id="tmWsDesc" rows="3" placeholder="Jelaskan bahan, ukuran, berat, dan keunggulan produk..." style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:12px;margin-bottom:8px;font-family:inherit;"></textarea>
          <label style="display:block;font-size:11.5px;font-weight:700;color:#cbd5e1;margin-bottom:3px;">Upload Foto Produk (JPG/PNG)</label>
          <input id="tmWsPhoto" type="file" accept="image/*" style="width:100%;font-size:11px;color:#e2e8f0;margin-bottom:8px;">
          <label style="display:block;font-size:11.5px;font-weight:700;color:#cbd5e1;margin-bottom:3px;">Link Video Produk (Opsional — URL MP4 / YouTube)</label>
          <input id="tmWsVideoUrl" type="url" placeholder="https://..." style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:12px;margin-bottom:8px;">
          <label style="display:block;font-size:11.5px;font-weight:700;color:#fde68a;margin-bottom:3px;">No. WhatsApp Anda (untuk info verifikasi otomatis)</label>
          <input id="tmWsPhone" type="tel" placeholder="Contoh: 081234567890" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid #475569;background:#0b1224;color:#fff;font-size:12px;margin-bottom:8px;">
          <div id="tmWsMsg" style="font-size:11.5px;font-weight:700;margin-bottom:8px;"></div>
          <button type="button" id="tmWsSubmit" style="width:100%;background:#10b981;color:#fff;border:0;border-radius:10px;padding:10px;font-weight:900;font-size:13px;cursor:pointer;">📤 Kirim Pengajuan ke Admin</button>
        </div>
      `;
      document.body.appendChild(m);
      m.querySelector('#tmWsClose').onclick = () => { m.style.display = 'none'; };
    }
    m.style.display = 'flex';
    m.querySelector('#tmWsMsg').textContent = '';
    const phoneElInit = m.querySelector('#tmWsPhone');
    if (phoneElInit && !phoneElInit.value) {
      phoneElInit.value = (window.currentUser && window.currentUser.phone) || '';
    }

    m.querySelector('#tmWsSubmit').onclick = async () => {
      const msg = m.querySelector('#tmWsMsg');
      msg.style.color = '#fca5a5';
      const name = m.querySelector('#tmWsName').value.trim();
      const desc = m.querySelector('#tmWsDesc').value.trim();
      const videoUrl = m.querySelector('#tmWsVideoUrl').value.trim();
      const ownerPhone = ((m.querySelector('#tmWsPhone')?.value || '').trim()) || ((window.currentUser && window.currentUser.phone) || '');
      const ownerName = (window.currentUser && window.currentUser.name) || 'Pemilik Warung';
      const photoFile = m.querySelector('#tmWsPhoto').files?.[0];
      if (!name || !desc) { msg.textContent = 'Nama produk dan deskripsi wajib diisi.'; return; }
      if (!photoFile) { msg.textContent = 'Mohon unggah minimal 1 foto produk.'; return; }
      const btn = m.querySelector('#tmWsSubmit');
      btn.disabled = true;
      btn.textContent = '⏳ Mengirim ke Admin...';
      try {
        const photoDataUrl = await compressImageToDataUrl(photoFile, 900, 0.72);
        await db.collection('warungProductSubmissions').add({
          ownerId: getCurrentSenderRef(),
          ownerName,
          ownerPhone,
          name, description: desc,
          photoUrl: photoDataUrl,
          videoUrls: videoUrl ? [videoUrl] : [],
          status: 'Menunggu ACC Admin',
          modalPrice: null, sellPrice: null,
          createdAt: Date.now()
        });
        // Auto-reply WhatsApp via Fonnte (non-blocking) & notifikasi Admin
        (async () => {
          try {
            let fonnteToken = '';
            let adminWa = '';
            try {
              const gw = await db.collection('settings').doc('waGateway').get();
              if (gw.exists) fonnteToken = (gw.data().fonnteToken || '').trim();
            } catch (e) {}
            try {
              const wc = await db.collection('settings').doc('warungConfig').get();
              if (wc.exists) adminWa = (wc.data().adminWa || '').trim();
            } catch (e) {}
            await fetch('/api/warung-notify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                event: 'product_submission',
                baseUrl: window.location.origin,
                fonnteToken,
                ownerWa: ownerPhone,
                adminWa,
                submission: { productName: name, ownerName, ownerPhone }
              })
            });
          } catch (e) {
            console.warn('warung product submission auto-reply skipped:', e);
          }
        })();
        msg.style.color = '#6ee7b7';
        msg.innerHTML = '✅ <b>Pengajuan sedang diproses!</b><br>Terima kasih, pengajuan produk Anda telah diterima. Harap menunggu verifikasi dari pihak <b>Admin Warung Online Toko Modern</b>.' + (ownerPhone ? '<br><span style="color:#fde68a;">📲 Balasan otomatis juga dikirim ke WhatsApp ' + ownerPhone.replace(/</g, '&lt;') + '.</span>' : '');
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

  // Override tombol 📲 WA & 🔗 bawaan Warung Online
  function patchWarungCardShareFunctions() {
    if (getPageKind() !== 'warung') return;
    if (typeof window.getProductUrl === 'function' && !window._tmOrigGetProductUrl) {
      window._tmOrigGetProductUrl = window.getProductUrl;
      window.getProductUrl = function (pid) {
        const base = window.location.origin + window.location.pathname;
        const refId = getCurrentSenderRef();
        const url = `${base}?produk=${encodeURIComponent(pid)}`;
        return (refId && refId !== DEFAULT_ADMIN_ID) ? `${url}&ref=${encodeURIComponent(refId)}` : url;
      };
    }
    if (typeof window.buildProductShareText === 'function' && !window._tmOrigBuildProductShareText) {
      window._tmOrigBuildProductShareText = window.buildProductShareText;
      window.buildProductShareText = function (prod) {
        return String(window._tmOrigBuildProductShareText(prod)).replace(
          'Pesan langsung (bayar Saldo Utama, aman & praktis):',
          'Pesan langsung (bisa bayar QRIS atau Transfer Bank SeaBank):'
        );
      };
    }
  }

  // Hapus banner "Pembayaran khusus Saldo Utama (tanpa COD)" di Warung Online
  function hideWarungSaldoOnlyBanner() {
    if (getPageKind() !== 'warung') return;
    const candidates = document.querySelectorAll('div, p, section');
    candidates.forEach(el => {
      if (el.dataset.tmBannerHidden === '1') return;
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (
        txt.includes('pembayaran khusus saldo utama') &&
        txt.includes('tanpa cod') &&
        txt.length < 220 &&
        !el.querySelector('input, button, select, textarea')
      ) {
        el.style.display = 'none';
        el.dataset.tmBannerHidden = '1';
      }
    });
  }

  // Popup alternatif saat saldo afiliator tidak mencukupi saat belanja di Warung Online
  function showInsufficientSaldoOptions(rawMsg) {
    const old = document.getElementById('tmInsufficientSaldoModal');
    if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'tmInsufficientSaldoModal';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:99998;background:rgba(2,6,23,0.78);display:flex;align-items:center;justify-content:center;padding:16px;';
    wrap.innerHTML =
      '<div style="width:100%;max-width:380px;background:#0f172a;color:#f8fafc;border:1.5px solid #f59e0b;border-radius:16px;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,0.6);font-family:system-ui,-apple-system,sans-serif;text-align:center;">' +
        '<div style="font-size:28px;margin-bottom:6px;">⚠️</div>' +
        '<div style="font-weight:900;font-size:16px;color:#fde68a;margin-bottom:6px;">Saldo Utama Tidak Mencukupi</div>' +
        '<div style="font-size:12.5px;color:#cbd5e1;line-height:1.5;margin-bottom:14px;">' +
          esc(rawMsg || 'Saldo Utama Anda tidak mencukupi untuk pesanan ini.') +
          '<br><br>Anda tetap bisa langsung menyelesaikan pembayaran melalui <b>QRIS</b> atau <b>Transfer Bank SeaBank</b>.' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;gap:8px;">' +
          '<a href="./index.html?open=topup_qris" style="display:block;width:100%;box-sizing:border-box;background:#10b981;color:#052e16;text-decoration:none;border-radius:10px;padding:11px;font-weight:900;font-size:13px;">➕ Isi Ulang Saldo Utama</a>' +
          '<button type="button" id="tmInsuffBankBtn" style="width:100%;background:#0284c7;color:#fff;border:0;border-radius:10px;padding:11px;font-weight:900;font-size:13px;cursor:pointer;">🏦 Transfer Bank (SeaBank)</button>' +
          '<button type="button" id="tmInsuffQrisBtn" style="width:100%;background:linear-gradient(135deg,#f59e0b,#d97706);color:#0f172a;border:0;border-radius:10px;padding:11px;font-weight:900;font-size:13px;cursor:pointer;">💳 Bayar Langsung pakai QRIS</button>' +
          '<button type="button" id="tmInsuffCloseBtn" style="width:100%;background:#1e293b;color:#cbd5e1;border:1px solid #334155;border-radius:10px;padding:9px;font-weight:700;font-size:12px;cursor:pointer;">Tutup</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
    document.getElementById('tmInsuffCloseBtn').onclick = () => wrap.remove();
    wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.remove(); });
    const launch = (tab) => {
      wrap.remove();
      const qs = new URLSearchParams(window.location.search);
      const itemId = qs.get('produk') || qs.get('item') || '';
      openCheckout({
        type: 'warung',
        productId: itemId || 'warung_item',
        productName: itemId ? `Pesanan Warung Online (${itemId})` : 'Pesanan Warung Online',
        baseAmount: 0,
        initialTab: tab
      });
    };
    document.getElementById('tmInsuffBankBtn').onclick = () => launch('bank');
    document.getElementById('tmInsuffQrisBtn').onclick = () => launch('qris');
  }

  function patchInsufficientSaldoAlert() {
    if (getPageKind() !== 'warung' || window._tmOrigAlertPatched) return;
    window._tmOrigAlertPatched = true;
    const origAlert = window.alert;
    window.alert = function (msg) {
      const s = String(msg || '');
      const low = s.toLowerCase();
      if (
        (low.includes('saldo') && (low.includes('tidak cukup') || low.includes('tidak mencukupi') || low.includes('kurang')))
      ) {
        showInsufficientSaldoOptions(s);
        return;
      }
      return origAlert.apply(window, arguments);
    };
  }

  // Tampilkan tombol "Ajukan Produk" HANYA untuk pemilik warung (Produsen Warung)
  function isWarungOwner() {
    try {
      const u = window.currentUser || null;
      if (u && (u.isProdusenWarung || u.isWarungOwner || u.isWarungProdusen || u.produsenTokoName || u.warungId || String(u.role || '').toLowerCase().includes('produsen') || String(u.role || '').toLowerCase().includes('warung'))) {
        return true;
      }
      const els = document.querySelectorAll('span, div, button, a');
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (el.id === 'tmOwnerSubmitBtn') continue;
        const st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt === 'Produsen Warung' || txt === 'Warung Saya' || (el.tagName === 'BUTTON' && txt.includes('Warung Saya') && txt.length < 25)) {
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  function isAnyCheckoutModalOpen() {
    const lowBox = document.getElementById('tmInlineLowSaldoBox');
    if (lowBox && lowBox.offsetParent !== null) return true;
    const dq = document.getElementById('tmDirectQrisModal');
    if (dq && dq.style.display && dq.style.display !== 'none') return true;
    const btns = document.querySelectorAll('button');
    for (let i = 0; i < btns.length; i++) {
      const b = btns[i];
      if (b.dataset.tmOrigCheckoutBtn === '1') {
        let p = b.parentElement;
        while (p && p !== document.body) {
          const st = window.getComputedStyle(p);
          if (st.display === 'none' || st.visibility === 'hidden') return false;
          p = p.parentElement;
        }
        return true;
      }
    }
    return false;
  }

  function syncOwnerSubmitVisibility() {
    if (getPageKind() !== 'warung') return;
    const btn = document.getElementById('tmOwnerSubmitBtn');
    if (!btn) return;
    if (isAnyCheckoutModalOpen()) {
      btn.style.display = 'none';
      return;
    }
    btn.style.display = isWarungOwner() ? 'inline-flex' : 'none';
  }

  // Deteksi modal bawaan "Checkout Warung Online": jika Saldo Utama < Total Bayar,
  // sembunyikan tombol "Pesan Sekarang (Saldo Utama)" & tampilkan 3 opsi:
  // Isi Ulang Saldo Utama / Transfer Bank (SeaBank) / Bayar Langsung pakai QRIS
  function patchWarungCheckoutModalLowBalance() {
    if (getPageKind() !== 'warung') return;
    const btns = document.querySelectorAll('button');
    let submitBtn = null;
    for (let i = 0; i < btns.length; i++) {
      const b = btns[i];
      if (b.dataset.tmOrigCheckoutBtn === '1') { submitBtn = b; break; }
      const txt = (b.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt.includes('Pesan Sekarang') && txt.includes('Saldo Utama')) {
        b.dataset.tmOrigCheckoutBtn = '1';
        submitBtn = b;
        break;
      }
    }
    if (!submitBtn) return;

    // Cari container modal terdekat yang memuat "Total Bayar" dan "Saldo Utama Anda"
    let modalBox = submitBtn.parentElement;
    let found = false;
    for (let depth = 0; depth < 8 && modalBox; depth++) {
      const t = (modalBox.innerText || modalBox.textContent || '');
      if (/Total\s*Bayar/i.test(t) && /Saldo\s*Utama\s*Anda/i.test(t)) {
        found = true;
        break;
      }
      modalBox = modalBox.parentElement;
    }
    if (!found || !modalBox) return;

    const fullText = modalBox.innerText || modalBox.textContent || '';
    const mTotal = fullText.match(/Total\s*Bayar[^0-9]*Rp\s*([0-9.,]+)/i);
    const mSaldo = fullText.match(/Saldo\s*Utama\s*Anda[^0-9]*Rp\s*([0-9.,]+)/i);
    if (!mTotal || !mSaldo) return;

    const totalVal = Number(mTotal[1].replace(/[^0-9]/g, '')) || 0;
    const saldoVal = Number(mSaldo[1].replace(/[^0-9]/g, '')) || 0;

    let box = modalBox.querySelector('#tmInlineLowSaldoBox');
    if (totalVal > 0 && saldoVal < totalVal) {
      submitBtn.style.display = 'none';
      if (!box) {
        box = document.createElement('div');
        box.id = 'tmInlineLowSaldoBox';
        box.style.cssText = 'margin-top:10px;background:#1e293b;border:1.5px solid #f59e0b;border-radius:12px;padding:12px;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;';
        submitBtn.insertAdjacentElement('afterend', box);
      }
      const key = `${totalVal}_${saldoVal}`;
      if (box.dataset.tmState !== key) {
        box.dataset.tmState = key;
        const kurang = totalVal - saldoVal;
        box.innerHTML =
          `<div style="font-weight:900;font-size:12.5px;color:#fde68a;margin-bottom:4px;">⚠️ Saldo Utama tidak mencukupi (kurang ${fmtRp(kurang)})</div>` +
          `<div style="font-size:11.5px;color:#cbd5e1;margin-bottom:9px;line-height:1.4;">Silakan pilih salah satu cara untuk menyelesaikan pesanan ini:</div>` +
          `<div style="display:flex;flex-direction:column;gap:7px;">` +
            `<a href="./index.html?open=topup_qris" style="display:block;width:100%;box-sizing:border-box;text-align:center;background:#10b981;color:#052e16;text-decoration:none;border-radius:9px;padding:10px;font-weight:900;font-size:12.5px;">➕ Isi Ulang Saldo Utama</a>` +
            `<button type="button" id="tmInlineBankBtn" style="width:100%;background:#0284c7;color:#fff;border:0;border-radius:9px;padding:10px;font-weight:900;font-size:12.5px;cursor:pointer;">🏦 Transfer Bank (SeaBank)</button>` +
            `<button type="button" id="tmInlineQrisBtn" style="width:100%;background:linear-gradient(135deg,#f59e0b,#d97706);color:#0f172a;border:0;border-radius:9px;padding:10px;font-weight:900;font-size:12.5px;cursor:pointer;">💳 Bayar Langsung pakai QRIS</button>` +
          `</div>`;

        const grabPrefill = () => {
          const inputs = modalBox.querySelectorAll('input, textarea');
          let pName = '', pPhone = '', pAddr = '';
          inputs.forEach(inp => {
            const ph = (inp.placeholder || '').toLowerCase();
            const val = (inp.value || '').trim();
            if (!val) return;
            if (!pPhone && (inp.type === 'tel' || ph.includes('hp') || ph.includes('wa') || /^08[0-9]{7,}$/.test(val))) pPhone = val;
            else if (!pAddr && (inp.tagName === 'TEXTAREA' || ph.includes('jalan') || ph.includes('alamat'))) pAddr = val;
            else if (!pName && inp.type === 'text' && !ph.includes('catatan') && !ph.includes('giling')) pName = val;
          });
          // Ambil nama produk baris pertama yang mengandung "×" atau "x"
          let pTitle = 'Pesanan Warung Online';
          const lines = fullText.split('\n').map(s => s.trim()).filter(Boolean);
          for (const ln of lines) {
            if (/[×x]\s*\d+/.test(ln) && ln.length < 80) { pTitle = ln; break; }
          }
          return { pName, pPhone, pAddr, pTitle };
        };

        box.querySelector('#tmInlineBankBtn').onclick = () => {
          const pf = grabPrefill();
          openCheckout({
            type: 'warung',
            productName: pf.pTitle,
            baseAmount: totalVal,
            prefillName: pf.pName,
            prefillPhone: pf.pPhone,
            prefillAddr: pf.pAddr,
            initialTab: 'bank'
          });
        };
        box.querySelector('#tmInlineQrisBtn').onclick = () => {
          const pf = grabPrefill();
          openCheckout({
            type: 'warung',
            productName: pf.pTitle,
            baseAmount: totalVal,
            prefillName: pf.pName,
            prefillPhone: pf.pPhone,
            prefillAddr: pf.pAddr,
            initialTab: 'qris'
          });
        };
      }
    } else {
      submitBtn.style.display = '';
      if (box) box.remove();
    }
  }

  // Geser tombol "Ajukan Produk" otomatis ke atas bar keranjang kuning bawaan Warung Online
  function adjustWarungFloatingOffset() {
    if (getPageKind() !== 'warung') return;
    syncOwnerSubmitVisibility();
    patchWarungCheckoutModalLowBalance();
    const btn = document.getElementById('tmOwnerSubmitBtn');
    if (!btn || btn.style.display === 'none') return;
    let cartBarHeight = 0;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const els = document.querySelectorAll('div, section, footer, aside, nav');
    els.forEach(el => {
      if (el.id === 'tmOwnerSubmitBtn' || el.id === 'tmDirectQrisModal' || el.id === 'tmInsufficientSaldoModal' || el.id === 'tmWarungSubmitModal') return;
      const st = window.getComputedStyle(el);
      if (st.position !== 'fixed' && st.position !== 'sticky') return;
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return;
      const rect = el.getBoundingClientRect();
      // Catatan: jangan pakai offsetParent === null karena selalu null untuk position:fixed!
      if (rect.width < vw * 0.5 || rect.height < 35 || rect.height > 150) return;
      if (rect.bottom >= vh - 30 && rect.top > vh * 0.5) {
        const occupied = Math.ceil(vh - rect.top);
        if (occupied > cartBarHeight) cartBarHeight = occupied;
      }
    });
    btn.style.bottom = cartBarHeight > 0 ? (cartBarHeight + 12) + 'px' : '14px';
  }

  // Proteksi maksimal media di Warung Online (blokir download, klik kanan/tahan lama, drag, + watermark)
  function applyWarungMediaProtection() {
    if (getPageKind() !== 'warung' || window._tmMediaProtectApplied) return;
    window._tmMediaProtectApplied = true;

    const style = document.createElement('style');
    style.id = 'tmMediaProtectStyle';
    style.textContent = `
      img, video {
        -webkit-user-select: none !important;
        user-select: none !important;
        -webkit-touch-callout: none !important;
        -webkit-user-drag: none !important;
      }
      @media print {
        body { display: none !important; }
      }
      #tmWatermarkLayer {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 9970;
        opacity: 0.12;
        background-image: repeating-linear-gradient(
          -28deg,
          transparent 0px,
          transparent 85px,
          rgba(253, 230, 138, 0.04) 86px
        );
        overflow: hidden;
      }
      .tm-wm-txt {
        position: absolute;
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 15px;
        font-weight: 900;
        letter-spacing: 2px;
        color: #ffffff;
        transform: rotate(-28deg);
        white-space: nowrap;
        text-shadow: 0 1px 2px rgba(0,0,0,0.6);
      }
    `;
    document.head.appendChild(style);

    // Watermark diagonal ringan "TOKO MODERN" (tidak menghalangi klik tombol/form)
    if (!document.getElementById('tmWatermarkLayer')) {
      const wm = document.createElement('div');
      wm.id = 'tmWatermarkLayer';
      let html = '';
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 3; c++) {
          const top = r * 18 + 4;
          const left = c * 38 - 4 + (r % 2 === 0 ? 0 : 10);
          html += `<span class="tm-wm-txt" style="top:${top}%;left:${left}%;">TOKO MODERN</span>`;
        }
      }
      wm.innerHTML = html;
      document.body.appendChild(wm);
    }

    // Blokir klik kanan / tahan lama (save image) & drag pada gambar/video
    const blockOnMedia = (e) => {
      const t = e.target;
      if (!t) return;
      if (t.tagName === 'IMG' || t.tagName === 'VIDEO' || (t.closest && (t.closest('video') || t.closest('img')))) {
        e.preventDefault();
        return false;
      }
    };
    document.addEventListener('contextmenu', blockOnMedia, true);
    document.addEventListener('dragstart', blockOnMedia, true);

    // Blokir shortcut simpan / cetak / PrintScreen di desktop
    document.addEventListener('keydown', (e) => {
      const k = (e.key || '').toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === 's' || k === 'p' || k === 'u')) {
        e.preventDefault();
      }
      if (k === 'printscreen') {
        try { navigator.clipboard && navigator.clipboard.writeText(''); } catch (_) {}
      }
    }, true);

    // Matikan tombol download & Picture-in-Picture di semua elemen <video>
    const hardenVideos = () => {
      document.querySelectorAll('video').forEach(v => {
        if (!v.getAttribute('controlslist')) v.setAttribute('controlslist', 'nodownload noplaybackrate');
        v.setAttribute('disablepictureinpicture', 'true');
        v.setAttribute('oncontextmenu', 'return false;');
      });
      document.querySelectorAll('img').forEach(im => {
        im.setAttribute('draggable', 'false');
        im.setAttribute('oncontextmenu', 'return false;');
      });
    };
    hardenVideos();
    setInterval(hardenVideos, 1200);
  }

  function watchWarungUi() {
    if (getPageKind() !== 'warung') return;
    hideWarungSaldoOnlyBanner();
    patchInsufficientSaldoAlert();
    applyWarungMediaProtection();
    adjustWarungFloatingOffset();
    if (!window._tmBannerObserver && typeof MutationObserver !== 'undefined') {
      window._tmBannerObserver = new MutationObserver(() => {
        hideWarungSaldoOnlyBanner();
        adjustWarungFloatingOffset();
      });
      window._tmBannerObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    }
    window.addEventListener('resize', adjustWarungFloatingOffset);
    document.addEventListener('click', () => {
      setTimeout(adjustWarungFloatingOffset, 40);
      setTimeout(adjustWarungFloatingOffset, 220);
    }, true);
    // Jaga posisi tetap sinkron setiap 350ms jika bar berubah lewat animasi
    // Cegah klik ganda pada tombol Checkout / Bayar bawaan Warung Online (anti orderan ganda)
    if (!window._tmDoubleClickGuardAdded) {
      window._tmDoubleClickGuardAdded = true;
      const lastClickMap = new WeakMap();
      document.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('button') : null;
        if (!btn) return;
        const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (txt === 'checkout' || txt.startsWith('checkout ') || txt.includes('buat pesanan') || txt.includes('bayar sekarang') || txt.includes('kirim pesanan')) {
          const now = Date.now();
          const prev = lastClickMap.get(btn) || 0;
          if (now - prev < 3000) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          lastClickMap.set(btn, now);
        }
      }, true);
    }
    if (!window._tmOffsetInterval) {
      window._tmOffsetInterval = setInterval(adjustWarungFloatingOffset, 350);
    }
  }

  function mountAutoUI() {
    const kind = getPageKind();
    if (!kind) return;
    const qs = new URLSearchParams(window.location.search);

    if (kind === 'digital' && !document.getElementById('tmShareProductPill')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'tmShareProductPill';
      btn.style.cssText = 'position:fixed;left:12px;bottom:14px;z-index:9990;background:#0f172a;color:#fde68a;border:1.5px solid #f59e0b;border-radius:999px;padding:9px 14px;font-size:12px;font-weight:800;box-shadow:0 8px 20px rgba(0,0,0,0.35);cursor:pointer;';
      btn.textContent = '🔗 Share Produk';
      btn.onclick = () => {
        const toolId = qs.get('tool') || '';
        const params = { preview: '1' };
        if (toolId) params.tool = toolId;
        const shareUrl = buildProductShareLink('/studio-digital.html', params, getCurrentSenderRef());
        const msg = `Lihat produk Studio Digital di sini (bisa bayar langsung via QRIS / Transfer SeaBank):\n${shareUrl}`;
        window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank');
      };
      document.body.appendChild(btn);
    }

    if (kind === 'digital' && qs.get('preview') === '1' && !document.getElementById('tmPreviewBanner')) {
      const toolId = qs.get('tool') || '';
      const bar = document.createElement('div');
      bar.id = 'tmPreviewBanner';
      bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9992;background:linear-gradient(90deg,#0f172a,#1e3a8a);color:#f8fafc;border-bottom:2px solid #f59e0b;padding:8px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;box-shadow:0 4px 14px rgba(0,0,0,0.35);';
      bar.innerHTML =
        `<div style="line-height:1.3;"><b style="color:#fde68a;">Mode Pratinjau</b><br><span style="color:#cbd5e1;">Beli langsung via QRIS / Transfer SeaBank</span></div>` +
        `<button type="button" id="tmPreviewBuyBtn" style="flex-shrink:0;background:#f59e0b;color:#0f172a;border:0;border-radius:8px;padding:7px 11px;font-weight:900;font-size:11.5px;cursor:pointer;">💳 Beli Sekarang</button>`;
      document.body.appendChild(bar);
      document.getElementById('tmPreviewBuyBtn').onclick = () => {
        openCheckout({
          type: 'digital',
          productId: toolId || 'studio_digital',
          productName: toolId ? `Studio Digital: ${toolId.replace(/_/g, ' ')}` : 'Produk Studio Digital',
          baseAmount: 25000
        });
      };
    }

    if (kind === 'warung') {
      // Hapus tombol floating Checkout ganda jika masih ada dari versi lama
      const oldDup = document.getElementById('tmQuickQrisBuyBtn');
      if (oldDup) oldDup.remove();

      if (!document.getElementById('tmOwnerSubmitBtn')) {
        const b1 = document.createElement('button');
        b1.type = 'button';
        b1.id = 'tmOwnerSubmitBtn';
        b1.style.cssText = 'display:none;position:fixed;left:12px;bottom:14px;z-index:9980;background:#059669;color:#fff;border:1.5px solid #6ee7b7;border-radius:999px;padding:8px 13px;font-size:11.5px;font-weight:800;box-shadow:0 6px 16px rgba(0,0,0,0.35);cursor:pointer;transition:bottom 0.2s ease;';
        b1.textContent = '➕ Ajukan Produk';
        b1.onclick = openWarungSubmitModal;
        document.body.appendChild(b1);
      }
      // Beri ruang bawah agar produk paling bawah tidak tertutup bar keranjang
      try {
        if (document.body) document.body.style.paddingBottom = '96px';
      } catch (_) {}
      adjustWarungFloatingOffset();
    }
    patchWarungCardShareFunctions();
    watchWarungUi();
  }

  captureRefFromUrl();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountAutoUI);
  } else {
    mountAutoUI();
  }
  setTimeout(patchWarungCardShareFunctions, 700);

  global.TMDirectCheckout = {
    captureRefFromUrl,
    getLockedRef,
    buildProductShareLink,
    ensureProspectUser,
    openCheckout,
    openWarungSubmitModal,
    approveWarungSubmission: async function (subId, modalPrice, sellPrice) {
      const db = getDb();
      if (!db) throw new Error('Database belum siap.');
      const mp = Math.round(Number(modalPrice) || 0);
      const sp = Math.round(Number(sellPrice) || 0);
      if (mp <= 0 || sp <= mp) throw new Error('Harga jual harus lebih besar dari harga modal.');
      const ref = db.collection('warungProductSubmissions').doc(subId);
      const snap = await ref.get();
      if (!snap.exists) throw new Error('Pengajuan tidak ditemukan.');
      const d = snap.data() || {};
      await db.collection('warungProducts').add({
        ownerId: d.ownerId || '',
        produsenTokoName: d.ownerName || 'Mitra Warung',
        name: d.name || '',
        description: d.description || '',
        imageUrl: d.photoUrl || '',
        photos: d.photoUrl ? [d.photoUrl] : [],
        videos: Array.isArray(d.videoUrls) ? d.videoUrls : [],
        modalPrice: mp, sellPrice: sp, stock: 10, active: true,
        approvedAt: Date.now(), createdAt: Date.now()
      });
      await ref.update({ status: 'Disetujui', modalPrice: mp, sellPrice: sp, approvedAt: Date.now() });
    },
    verifyBankOrder: async function (orderId, isApproved, note) {
      const db = getDb();
      if (!db) throw new Error('Database belum siap.');
      const ref = db.collection('directBankOrders').doc(orderId);
      const snap = await ref.get();
      if (!snap.exists) throw new Error('Pesanan tidak ditemukan.');
      const x = snap.data() || {};
      const buyerName = x.userName ? `Kak ${x.userName}` : 'Kak';
      const status = isApproved ? 'Lunas' : 'Dibatalkan - Transfer Belum Masuk';
      const reply = isApproved
        ? `[TOKO MODERN] Halo ${buyerName}, terima kasih! Transfer Anda untuk pesanan *${x.productName}* sudah kami terima dan terverifikasi. Pesanan segera kami siapkan. 😊`
        : `[TOKO MODERN] Halo ${buyerName}, mohon maaf atas ketidaknyamanannya. Pesanan *${x.productName}* sementara kami batalkan karena sampai saat ini transfer belum terdeteksi masuk di rekening kami.${note ? ' Catatan: ' + note + '.' : ''} Apabila dana sudah terpotong di aplikasi bank Kakak, silakan balas pesan ini dengan tangkapan layar mutasi agar segera kami bantu cek ulang. Terima kasih atas pengertiannya. 🙏`;
      await ref.update({ status, replyMessage: reply, verifiedAt: Date.now() });
      if (isApproved && x.userId) {
        await db.collection('users').doc(x.userId).update({ accountStatus: 'aktif', lastShoppedAt: Date.now() }).catch(() => {});
      }
      if (typeof window.sendViaFonnte === 'function' && x.userPhone) {
        window.sendViaFonnte(x.userPhone, reply).catch(() => {});
      }
    }
  };
})(window);
