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
            <div style="font-size:11px;color:#cbd5e1;">SeaBank, Produk, Dropship, Monitoring, Bayar QRIS &amp; Mesin Komisi</div>
          </div>
          <button type="button" id="tmAdmClose" style="background:#334155;color:#fff;border:0;border-radius:8px;padding:5px 11px;font-weight:800;cursor:pointer;">✕</button>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:10px 10px;background:#0b1224;border-bottom:1px solid #1e293b;">
          <button type="button" id="tmAdmTabBank" style="background:#f59e0b;color:#0f172a;border:0;border-radius:9px;padding:8px 4px;font-size:11px;font-weight:900;cursor:pointer;">🏦 SeaBank (<span id="tmAdmCntBank">0</span>)</button>
          <button type="button" id="tmAdmTabProd" style="background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:9px;padding:8px 4px;font-size:11px;font-weight:800;cursor:pointer;">📦 Produk (<span id="tmAdmCntProd">0</span>)</button>
          <button type="button" id="tmAdmTabDs" style="background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:9px;padding:8px 4px;font-size:11px;font-weight:800;cursor:pointer;">🛒 Dropship (<span id="tmAdmCntDs">0</span>)</button>
          <button type="button" id="tmAdmTabMon" style="background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:9px;padding:8px 4px;font-size:11px;font-weight:800;cursor:pointer;">🔎 Monitoring &amp; Komplain (<span id="tmAdmCntCmp">0</span>)</button>
          <button type="button" id="tmAdmTabQris" style="background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:9px;padding:8px 4px;font-size:11px;font-weight:800;cursor:pointer;">📷 Bayar QRIS (<span id="tmAdmCntQris">0</span>)</button>
          <button type="button" id="tmAdmTabKomisi" style="background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:9px;padding:8px 4px;font-size:11px;font-weight:800;cursor:pointer;">👑 Mesin Komisi</button>
          <button type="button" id="tmAdmTabUpgrade" style="grid-column:1 / -1;background:#1e293b;color:#fde68a;border:1px solid #f59e0b;border-radius:9px;padding:8px 6px;font-size:11.5px;font-weight:800;cursor:pointer;">🛠️ Upgrade &amp; Perbaikan APK (Cari Kode)</button>
        </div>

        <div id="tmAdmBody" style="padding:12px;overflow-y:auto;flex:1;">
          <div id="tmAdmListBank"></div>
          <div id="tmAdmListProd" style="display:none;"></div>
          <div id="tmAdmListDs" style="display:none;"></div>
          <div id="tmAdmListMon" style="display:none;"></div>
          <div id="tmAdmListQris" style="display:none;"></div>
          <div id="tmAdmListKomisi" style="display:none;"></div>
          <div id="tmAdmListUpgrade" style="display:none;"></div>
        </div>
      </div>
    `;
    document.body.appendChild(m);
    m.querySelector('#tmAdmClose').onclick = () => { m.style.display = 'none'; };

    const tabB = m.querySelector('#tmAdmTabBank');
    const tabP = m.querySelector('#tmAdmTabProd');
    const tabD = m.querySelector('#tmAdmTabDs');
    const tabM = m.querySelector('#tmAdmTabMon');
    const tabQ = m.querySelector('#tmAdmTabQris');
    const tabK = m.querySelector('#tmAdmTabKomisi');
    const tabU = m.querySelector('#tmAdmTabUpgrade');
    const lstB = m.querySelector('#tmAdmListBank');
    const lstP = m.querySelector('#tmAdmListProd');
    const lstD = m.querySelector('#tmAdmListDs');
    const lstM = m.querySelector('#tmAdmListMon');
    const lstQ = m.querySelector('#tmAdmListQris');
    const lstK = m.querySelector('#tmAdmListKomisi');
    const lstU = m.querySelector('#tmAdmListUpgrade');
    const resetTabs = () => {
      [tabB, tabP, tabD, tabM, tabQ, tabK, tabU].forEach(t => {
        if (!t) return;
        t.style.background = '#1e293b'; t.style.color = '#e2e8f0'; t.style.border = '1px solid #475569';
      });
      [lstB, lstP, lstD, lstM, lstQ, lstK, lstU].forEach(l => { if (l) l.style.display = 'none'; });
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
    tabM.onclick = () => {
      resetTabs(); lstM.style.display = 'block';
      tabM.style.background = '#4f46e5'; tabM.style.color = '#ffffff'; tabM.style.border = '0';
      try { ensureUserMonitorCard(); populateMonitorUserSelect(); ensureAdminComplaintBoard(); loadAdminComplaintsBoard(); } catch (_) {}
    };
    tabQ.onclick = () => {
      resetTabs(); lstQ.style.display = 'block';
      tabQ.style.background = '#ea580c'; tabQ.style.color = '#ffffff'; tabQ.style.border = '0';
      if (typeof window.injectAdminQrisBayarUI === 'function') {
        window.injectAdminQrisBayarUI(lstQ);
      } else {
        lstQ.innerHTML = '<div style="padding:14px;color:#fde68a;font-size:12px;">Memuat modul Bayar QRIS &amp; Link ShopeePay...</div>';
      }
    };
    tabK.onclick = () => {
      resetTabs(); lstK.style.display = 'block';
      tabK.style.background = '#0ea5e9'; tabK.style.color = '#082f49'; tabK.style.border = '0';
      const komRoot = document.getElementById('tmMesinKomisiAdminRoot');
      if (komRoot && komRoot.parentElement !== lstK) {
        lstK.appendChild(komRoot);
      }
      if (!document.getElementById('tmHideInnerKomCloseStyle')) {
        const st = document.createElement('style');
        st.id = 'tmHideInnerKomCloseStyle';
        st.textContent = `
          #tmAdmListKomisi .tm-live-close { display: none !important; }
          #tmAdmListKomisi .tm-live-shell {
            margin: 0 !important;
            background: #f8fafc !important;
            color: #0f172a !important;
            border: 1.5px solid #cbd5e1 !important;
            box-shadow: 0 2px 10px rgba(15,23,42,0.06) !important;
            padding: 14px 12px !important;
          }
          #tmAdmListKomisi .tm-live-header { padding: 6px 0 12px !important; }
          #tmAdmListKomisi .tm-live-header h2 { color: #0f2447 !important; font-size: 17px !important; }
          #tmAdmListKomisi .tm-live-header p { color: #475569 !important; }
          #tmAdmListKomisi .tm-live-panel {
            background: #ffffff !important;
            border: 1.5px solid #e2e8f0 !important;
            color: #0f172a !important;
            box-shadow: 0 1px 4px rgba(15,23,42,0.05) !important;
          }
          #tmAdmListKomisi .tm-live-panel h3 { color: #0f2447 !important; }
          #tmAdmListKomisi .tm-live-row {
            color: #1e293b !important;
            border-bottom: 1px solid #e2e8f0 !important;
          }
          #tmAdmListKomisi .tm-live-in { color: #047857 !important; font-weight: 800 !important; }
          #tmAdmListKomisi .tm-live-ksd { color: #b45309 !important; font-weight: 800 !important; }
          #tmAdmListKomisi .tm-live-growth-warn {
            background: #fffbeb !important;
            color: #78350f !important;
            border: 1px solid #fcd34d !important;
          }
          #tmAdmListKomisi .tm-live-card {
            background: #ffffff !important;
            border: 1px solid #cbd5e1 !important;
            box-shadow: 0 2px 6px rgba(15,23,42,0.05) !important;
          }
        `;
        document.head.appendChild(st);
      }
      try { if (typeof window.renderAdminRekap === 'function') window.renderAdminRekap(); } catch (_) {}
      try { if (typeof renderRekap === 'function') renderRekap(); } catch (_) {}
      try { if (typeof switchTab === 'function' && !komRoot?.innerHTML.trim()) switchTab('tabAdminRekap'); } catch (_) {}
    };


    function bumpVer(v) {
      const m = String(v || 'v1.0').match(/^v?(\d+)\.(\d+)$/i);
      if (!m) return 'v1.1';
      return 'v' + m[1] + '.' + (Number(m[2]) + 1);
    }
    function escU(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }
    let _upgAppsCache = [];
    async function renderUpgradePanel() {
      if (!lstU) return;
      const _db = (typeof db !== 'undefined' && db) ? db : window.db;
      lstU.innerHTML = `
        <div style="background:#f8fafc;color:#0f172a;border:1.5px solid #cbd5e1;border-radius:14px;padding:12px;">
          <div style="font-size:14px;font-weight:900;color:#0f2447;margin-bottom:4px;">🛠️ Mesin Perbaikan &amp; Upgrade APK</div>
          <div style="font-size:11.5px;color:#475569;margin-bottom:10px;line-height:1.4;">Cari aplikasi pembeli berdasarkan <b>Kode APK</b> (mis: <code>TM-DOO-8K2P</code>) atau nama usaha. Upgrade menimpa file di link yang <b>sama</b> agar data lama pembeli tetap aman.</div>
          <div style="display:flex;gap:6px;margin-bottom:8px;">
            <input id="tmUpgSearch" placeholder="Ketik Kode APK / Nama Usaha / slug..." style="flex:1;padding:9px 10px;border-radius:9px;border:1.5px solid #94a3b8;background:#fff;color:#0f172a;font-size:12.5px;" />
            <button type="button" id="tmUpgRefresh" style="padding:9px 12px;border:0;border-radius:9px;background:#0f2447;color:#fde047;font-weight:800;font-size:12px;cursor:pointer;">🔄 Muat</button>
          </div>
          <details style="margin-bottom:10px;background:#fff;border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;">
            <summary style="font-size:12px;font-weight:800;color:#0369a1;cursor:pointer;">➕ Daftarkan APK Lama (Terbit Sebelum Sistem Kode)</summary>
            <div style="display:grid;gap:6px;margin-top:8px;">
              <input id="tmUpgRegTitle" placeholder="Nama Usaha (mis: INDRA CARWASH)" style="padding:8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;" />
              <input id="tmUpgRegUrl" placeholder="Link / slug file (mis: indra-carwash.html atau URL penuh)" style="padding:8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;" />
              <select id="tmUpgRegTool" style="padding:8px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;background:#fff;">
                <option value="doorsmeer">Car Wash / Doorsmeer (doorsmeer)</option>
                <option value="manajemen_organisasi">Manajemen Organisasi Pro (manajemen_organisasi)</option>
                <option value="kas_perjalanan">Kas Perjalanan / Transportasi (kas_perjalanan)</option>
                <option value="pusat_aplikasi">Pusat Aplikasi (pusat_aplikasi)</option>
                <option value="other">Lainnya (isi manual slug/custom)</option>
              </select>
              <button type="button" id="tmUpgRegSave" style="padding:9px;border:0;border-radius:8px;background:#059669;color:#fff;font-weight:900;font-size:12px;cursor:pointer;">💾 Simpan &amp; Buat Kode APK</button>
            </div>
          </details>
          <div id="tmUpgStatus" style="font-size:11.5px;margin-bottom:6px;color:#0369a1;font-weight:700;"></div>
          <div id="tmUpgList" style="display:grid;gap:8px;">Memuat daftar APK...</div>
        </div>
      `;

      const statusEl = lstU.querySelector('#tmUpgStatus');
      const listEl = lstU.querySelector('#tmUpgList');
      const searchEl = lstU.querySelector('#tmUpgSearch');

      const drawList = () => {
        const q = (searchEl.value || '').trim().toLowerCase();
        const rows = _upgAppsCache.filter(a => {
          if (!q) return true;
          return [a.appCode, a.title, a.slug, a.fileName, a.toolId, a.sellerName].some(v => String(v || '').toLowerCase().includes(q));
        });
        if (!rows.length) {
          listEl.innerHTML = '<div style="padding:12px;background:#fff;border:1px dashed #cbd5e1;border-radius:10px;font-size:12px;color:#64748b;text-align:center;">Belum ada APK yang cocok. Gunakan form <b>Daftarkan APK Lama</b> di atas jika aplikasi sudah terbit sebelumnya.</div>';
          return;
        }
        listEl.innerHTML = rows.map(a => `
          <div style="background:#fff;border:1.5px solid #cbd5e1;border-radius:12px;padding:10px;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;flex-wrap:wrap;">
              <div>
                <span style="display:inline-block;background:#0f2447 !important;color:#fde047 !important;font-size:11px;font-weight:900;padding:3px 9px;border-radius:99px;letter-spacing:0.4px;">${escU(a.appCode)}</span>
                <span style="display:inline-block;background:#e0f2fe !important;color:#0369a1 !important;font-size:10.5px;font-weight:800;padding:3px 8px;border-radius:99px;margin-left:4px;">${escU(a.version || 'v1.0')}</span>
                <div style="font-size:13.5px;font-weight:900;color:#0f172a;margin-top:5px;">${escU(a.title || a.slug)}</div>
              </div>
              ${a.url ? `<a href="${escU(a.url)}" target="_blank" rel="noopener" style="text-decoration:none;background:#0284c7 !important;color:#ffffff !important;font-size:11px;font-weight:800;padding:6px 10px;border-radius:8px;">🌐 Buka</a>` : ''}
            </div>
            <div style="font-size:11px;color:#475569;margin-top:4px;word-break:break-all;">
              File: <b>${escU(a.fileName || (a.slug + '.html'))}</b> • Tool: <b>${escU(a.toolId || '-')}</b> • Penjual: <b>${escU(a.sellerName || '-')}</b>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
              <button type="button" data-upg-std="${escU(a.appCode)}" style="flex:1;min-width:130px;padding:8px 9px;border:0;border-radius:8px;background:#059669 !important;color:#ffffff !important;font-size:11.5px;font-weight:900;cursor:pointer;">🔄 Upgrade Versi Terbaru</button>
              <label style="flex:1;min-width:130px;padding:8px 9px;border:1px solid #d97706;border-radius:8px;background:#fef3c7 !important;color:#92400e !important;font-size:11.5px;font-weight:900;cursor:pointer;text-align:center;">
                📂 Upload Revisi Khusus
                <input type="file" accept=".html,text/html" data-upg-file="${escU(a.appCode)}" style="display:none;" />
              </label>
            </div>
            <div style="display:flex;gap:6px;margin-top:7px;">
              <input data-upg-note="${escU(a.appCode)}" value="${escU(a.customNotes || '')}" placeholder="Catatan revisi / permintaan custom pembeli..." style="flex:1;padding:6px 8px;border:1px solid #cbd5e1;border-radius:7px;font-size:11px;color:#0f172a;background:#fff;" />
              <button type="button" data-upg-savenote="${escU(a.appCode)}" style="padding:6px 10px;border:0;border-radius:7px;background:#334155 !important;color:#ffffff !important;font-size:11px;font-weight:800;cursor:pointer;">Simpan</button>
            </div>
            <div style="margin-top:7px;padding-top:6px;border-top:1px dashed #e2e8f0;display:flex;justify-content:flex-end;">
              <button type="button" data-upg-del="${escU(a.appCode)}" style="padding:6px 10px;border:1px solid #fca5a5;border-radius:7px;background:#fee2e2 !important;color:#b91c1c !important;font-size:11px;font-weight:800;cursor:pointer;">🗑️ Hapus Data Uji Coba</button>
            </div>
          </div>
        `).join('');

        listEl.querySelectorAll('[data-upg-del]').forEach(btn => {
          btn.onclick = async () => {
            const code = btn.dataset.upgDel;
            const a = _upgAppsCache.find(x => x.appCode === code);
            const label = a ? (a.title || a.slug || code) : code;
            if (!confirm('Hapus "' + label + '" (' + code + ') dari daftar APK?\n\nCatatan: Ini hanya menghapus data dari daftar panel (cocok untuk data uji coba). Link web asli di Vercel tetap tidak berubah.')) return;
            btn.disabled = true;
            btn.textContent = '⏳ Menghapus...';
            try {
              await _db.collection('publishedApps').doc(code).delete();
              _upgAppsCache = _upgAppsCache.filter(x => x.appCode !== code);
              statusEl.textContent = '🗑️ Data APK ' + code + ' berhasil dihapus dari daftar.';
              drawList();
            } catch (e) {
              statusEl.textContent = '⚠️ Gagal menghapus: ' + (e.message || e);
              btn.disabled = false;
              btn.textContent = '🗑️ Hapus Data Uji Coba';
            }
          };
        });

        listEl.querySelectorAll('[data-upg-savenote]').forEach(btn => {
          btn.onclick = async () => {
            const code = btn.dataset.upgSavenote;
            const inp = listEl.querySelector('[data-upg-note="' + code + '"]');
            try {
              await _db.collection('publishedApps').doc(code).update({ customNotes: (inp ? inp.value.trim() : ''), updatedAt: new Date().toISOString() });
              const row = _upgAppsCache.find(x => x.appCode === code); if (row) row.customNotes = inp.value.trim();
              statusEl.textContent = '✅ Catatan ' + code + ' disimpan.';
            } catch (e) { statusEl.textContent = '⚠️ Gagal simpan catatan: ' + (e.message || e); }
          };
        });

        listEl.querySelectorAll('[data-upg-std]').forEach(btn => {
          btn.onclick = async () => {
            const code = btn.dataset.upgStd;
            const a = _upgAppsCache.find(x => x.appCode === code);
            if (!a) return;
            const nextVer = bumpVer(a.version);
            if (!confirm('Upgrade "' + a.title + '" (' + code + ') ke versi terbaru ' + nextVer + '?\nLink & data lama pembeli tetap aman.')) return;
            btn.disabled = true; btn.textContent = '⏳ Meng-upgrade...';
            statusEl.textContent = '⏳ Mengambil template terbaru studio-digital.html...';
            try {
              const srcRes = await fetch('./studio-digital.html?_t=' + Date.now(), { cache: 'no-store' });
              if (!srcRes.ok) throw new Error('Gagal membaca studio-digital.html (' + srcRes.status + ')');
              let rawHtml = await srcRes.text();
              const iconStr = a.iconData || '';
              const runtimeIconScript = iconStr ? '(function(){var ic=window.__TM_STANDALONE_ICON__;if(!ic)return;var s=function(r,t){var l=document.createElement("link");l.rel=r;if(t)l.type=t;l.href=ic;document.head.appendChild(l);};s("icon","image/jpeg");s("apple-touch-icon");})();' : '';
              const noCacheMeta = '<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate"><meta http-equiv="Pragma" content="no-cache"><meta http-equiv="Expires" content="0">';
              const injectTag = noCacheMeta + '<' + 'script>' +
                'window.__TM_STANDALONE_TOOL__=' + JSON.stringify(a.toolId || 'doorsmeer') + ';' +
                'window.__TM_STANDALONE_TITLE__=' + JSON.stringify(a.title || a.slug) + ';' +
                'window.__TM_APP_CODE__=' + JSON.stringify(a.appCode) + ';' +
                'window.__TM_APP_VERSION__=' + JSON.stringify(nextVer) + ';' +
                (a.absMode ? ('window.__TM_ABSENSI_MODE__=' + JSON.stringify(a.absMode) + ';') : '') +
                (iconStr ? ('window.__TM_STANDALONE_ICON__=' + JSON.stringify(iconStr) + ';') : '') +
                'window.__TM_LOCKED_RESELL__=true;' + runtimeIconScript + '</' + 'script>';
              rawHtml = rawHtml.replace(/<title>[\s\S]*?<\/title>/i, '<title>' + escU(a.title || a.slug) + '</title>');
              rawHtml = rawHtml.replace(/<link\s+rel=["']manifest["'][^>]*>/ig, '');
              if (iconStr) rawHtml = rawHtml.replace(/<link\s+rel=["'](?:apple-touch-icon|icon|shortcut icon)["'][^>]*>/ig, '');
              rawHtml = /<head[^>]*>/i.test(rawHtml) ? rawHtml.replace(/<head[^>]*>/i, m0 => m0 + '\n' + injectTag) : (injectTag + rawHtml);
              rawHtml = rawHtml.replace(/\/api\/publish-app/g, '#disabled-standalone-locked');
              const r = await fetch('/api/publish-app', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ slug: a.slug, title: a.title, html: rawHtml, allowOverwrite: true, appCode: a.appCode, iconUrl: iconStr })
              });
              const d = await r.json().catch(() => ({}));
              if (!r.ok || !d || !d.ok) throw new Error((d && d.error) || ('HTTP ' + r.status));
              await _db.collection('publishedApps').doc(code).update({ version: nextVer, updatedAt: new Date().toISOString() });
              a.version = nextVer;
              statusEl.textContent = '✅ "' + a.title + '" berhasil di-upgrade ke ' + nextVer + '! Tunggu 15–45 detik lalu refresh aplikasi pembeli.';
              drawList();
            } catch (e) {
              statusEl.textContent = '⚠️ Upgrade gagal: ' + (e.message || e);
              btn.disabled = false; btn.textContent = '🔄 Upgrade Versi Terbaru';
            }
          };
        });

        listEl.querySelectorAll('[data-upg-file]').forEach(inp => {
          inp.onchange = async () => {
            const f = inp.files && inp.files[0];
            if (!f) return;
            const code = inp.dataset.upgFile;
            const a = _upgAppsCache.find(x => x.appCode === code);
            if (!a) return;
            const nextVer = bumpVer(a.version);
            statusEl.textContent = '⏳ Meng-upload revisi khusus untuk ' + code + '...';
            try {
              let customHtml = await f.text();
              if (!/http-equiv=["']Cache-Control["']/i.test(customHtml) && /<head[^>]*>/i.test(customHtml)) {
                customHtml = customHtml.replace(/<head[^>]*>/i, m0 => m0 + '\n<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate"><meta http-equiv="Pragma" content="no-cache"><meta http-equiv="Expires" content="0">');
              }
              const r = await fetch('/api/publish-app', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ slug: a.slug, title: a.title, html: customHtml, allowOverwrite: true, appCode: a.appCode, iconUrl: a.iconData || '' })
              });
              const d = await r.json().catch(() => ({}));
              if (!r.ok || !d || !d.ok) throw new Error((d && d.error) || ('HTTP ' + r.status));
              await _db.collection('publishedApps').doc(code).update({ version: nextVer, updatedAt: new Date().toISOString() });
              a.version = nextVer;
              statusEl.textContent = '✅ Revisi khusus "' + a.title + '" berhasil menimpa ' + a.fileName + ' (' + nextVer + ')!';
              drawList();
            } catch (e) {
              statusEl.textContent = '⚠️ Upload revisi gagal: ' + (e.message || e);
            }
          };
        });
      };

      const loadAll = async () => {
        if (!_db) { listEl.innerHTML = '<div style="color:#dc2626;font-size:12px;">Firestore belum siap.</div>'; return; }
        listEl.innerHTML = '<div style="font-size:12px;color:#475569;">Memuat daftar APK...</div>';
        try {
          const snap = await _db.collection('publishedApps').limit(150).get();
          _upgAppsCache = [];
          snap.forEach(doc => { const d = doc.data() || {}; _upgAppsCache.push(Object.assign({ appCode: doc.id }, d)); });
          _upgAppsCache.sort((x, y) => String(y.updatedAt || y.createdAt || '').localeCompare(String(x.updatedAt || x.createdAt || '')));
          drawList();
        } catch (e) {
          listEl.innerHTML = '<div style="color:#dc2626;font-size:12px;">Gagal memuat: ' + escU(e.message || e) + '</div>';
        }
      };

      searchEl.oninput = drawList;
      lstU.querySelector('#tmUpgRefresh').onclick = loadAll;
      lstU.querySelector('#tmUpgRegSave').onclick = async () => {
        const title = (lstU.querySelector('#tmUpgRegTitle').value || '').trim();
        const rawUrl = (lstU.querySelector('#tmUpgRegUrl').value || '').trim();
        const toolId = lstU.querySelector('#tmUpgRegTool').value;
        if (!title || !rawUrl) { statusEl.textContent = '⚠️ Isi Nama Usaha dan Link/Slug file dulu.'; return; }
        const slugMatch = rawUrl.match(/\/?([a-z0-9-]+)\.html/i);
        const slug = (slugMatch ? slugMatch[1] : rawUrl.replace(/[^a-z0-9-]/gi, '-')).toLowerCase();
        const fileName = slug + '.html';
        const fullUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : ('https://toko-modern-apps.vercel.app/' + fileName);
        const code = 'TM-' + String(toolId || 'APP').replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 3) + '-' + Math.random().toString(36).replace(/[^a-z0-9]/g, '').toUpperCase().slice(0, 4).padEnd(4, 'X');
        try {
          await _db.collection('publishedApps').doc(code).set({
            appCode: code, toolId, title, slug, fileName, url: fullUrl, version: 'v1.0',
            sellerId: 'admin', sellerName: 'Admin (Manual)', iconData: '', customNotes: 'Didaftarkan manual',
            status: 'active', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
          });
          lstU.querySelector('#tmUpgRegTitle').value = '';
          lstU.querySelector('#tmUpgRegUrl').value = '';
          statusEl.textContent = '✅ Terdaftar! Kode APK: ' + code;
          loadAll();
        } catch (e) { statusEl.textContent = '⚠️ Gagal mendaftar: ' + (e.message || e); }
      };

      loadAll();
    }
    if (tabU) {
      tabU.onclick = () => {
        resetTabs(); lstU.style.display = 'block';
        tabU.style.background = '#f59e0b'; tabU.style.color = '#0f172a'; tabU.style.border = '0';
        renderUpgradePanel();
      };
    }

    window.openTmAdminModal = (tabKey) => {
      if (!isAdminUser()) return;
      m.style.display = 'flex';
      startListeners();
      renderBankList();
      renderProdList();
      renderDropshipCatalog();
      if (tabKey === 'upgrade' && tabU) tabU.click();
      else if (tabKey === 'qris') tabQ.click();
      else if (tabKey === 'komisi') tabK.click();
      else if (tabKey === 'mon') tabM.click();
      else if (tabKey === 'ds') tabD.click();
      else if (tabKey === 'prod') tabP.click();
      else tabB.click();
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
    const pendingList = prodSubsCache.filter(sub => isPendingProdSub(sub));
    const doneList = prodSubsCache.filter(sub => !isPendingProdSub(sub));

    const pendingHtml = pendingList.length
      ? pendingList.map(sub => {
          const vids = Array.isArray(sub.videoUrls) ? sub.videoUrls : [];
          return `
            <div style="background:#0b1224;border:1.5px solid #10b981;border-radius:12px;padding:11px;margin-bottom:10px;font-size:12px;line-height:1.45;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
                <b style="color:#fde68a;font-size:13px;">${esc(sub.name || 'Produk')}</b>
                <span style="background:#f59e0b;color:#0f172a;font-size:10px;font-weight:900;padding:2px 7px;border-radius:99px;white-space:nowrap;">${esc(sub.status || 'Menunggu ACC')}</span>
              </div>
              <div style="color:#cbd5e1;">Pemilik Warung: <b>${esc(sub.ownerName || '-')}</b></div>
              <div style="color:#94a3b8;margin:4px 0;max-height:110px;overflow-y:auto;padding-right:4px;">${esc(sub.description || '-')}</div>
              ${sub.photoUrl ? `<img src="${esc(sub.photoUrl)}" style="width:100%;max-height:150px;object-fit:cover;border-radius:8px;border:1px solid #334155;margin:6px 0;">` : ''}
              ${vids.length ? `<div style="font-size:11px;margin-bottom:6px;">Video: ${vids.map((v, i) => `<a href="${esc(v)}" target="_blank" style="color:#7dd3fc;margin-right:8px;">Video ${i + 1}</a>`).join('')}</div>` : ''}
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
            </div>
          `;
        }).join('')
      : '<div style="text-align:center;color:#064e3b;background:#ecfdf5;border:1.5px solid #16a34a;border-radius:10px;padding:12px;font-size:12px;font-weight:700;margin-bottom:10px;">✅ Tidak ada pengajuan produk yang menunggu verifikasi.</div>';

    const doneHtml = doneList.length
      ? `
        <details style="margin-top:8px;background:#0b1224;border:1px solid #334155;border-radius:12px;padding:9px 10px;">
          <summary style="cursor:pointer;font-size:12px;font-weight:800;color:#cbd5e1;list-style:none;display:flex;justify-content:space-between;align-items:center;">
            <span>📂 Rekap Pengajuan Selesai (${doneList.length})</span>
            <span style="font-size:10.5px;color:#94a3b8;">Ketuk untuk buka</span>
          </summary>
          <div style="margin-top:8px;display:flex;flex-direction:column;gap:6px;">
            ${doneList.map(sub => {
              const isOk = sub.status === 'Disetujui';
              const badgeCol = isOk ? '#10b981' : '#ef4444';
              const dtTxt = fmtTime(sub.approvedAt || sub.rejectedAt || sub.createdAt);
              return `
                <div style="background:#0f172a;border:1px solid #1e293b;border-radius:9px;padding:8px 10px;font-size:11.5px;line-height:1.4;">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                    <b style="color:#fde68a;font-size:12px;">${esc(sub.name || 'Produk')}</b>
                    <span style="background:${badgeCol};color:#0f172a;font-size:9.5px;font-weight:900;padding:1px 7px;border-radius:99px;white-space:nowrap;">${esc(sub.status || '-')}</span>
                  </div>
                  <div style="color:#cbd5e1;font-size:11px;margin-top:2px;">Pemilik: <b>${esc(sub.ownerName || '-')}</b> · ${esc(dtTxt)}</div>
                  ${isOk ? `<div style="color:#6ee7b7;font-size:11px;font-weight:700;margin-top:2px;">Modal: ${fmtRp(sub.modalPrice || 0)} · Jual: ${fmtRp(sub.sellPrice || 0)}</div>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </details>
      `
      : '';

    wrap.innerHTML = pendingHtml + doneHtml;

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
            <div>Total: <b style="color:#6ee7b7;">${fmtRp(o.totalBayar || o.sellTotal || 0)}</b> ${o.freeShippingApplied || Number(o.shippingFee || 0) === 0 ? '<span style="color:#064e3b;font-size:10.5px;">(Free Ongkir)</span>' : `<span style="color:#94a3b8;font-size:10.5px;">(Ongkir ${fmtRp(o.shippingFee)})</span>`}</div>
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
        if (!isAdminUser()) return;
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
      <div style="width:100%;max-width:500px;max-height:88dvh;display:flex;flex-direction:column;background:#0f172a;color:#f8fafc;border:2px solid #f59e0b;border-radius:16px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.68);">
        <div style="flex-shrink:0;padding:13px 16px;background:linear-gradient(90deg,#0f172a,#1e3a8a);border-bottom:1px solid #334155;display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div style="min-width:0;">
            <div id="tmKhTitle" style="font-size:15px;font-weight:900;color:#fde68a;line-height:1.25;">📊 Riwayat Komisi</div>
            <div id="tmKhSub" style="font-size:11px;color:#cbd5e1;line-height:1.35;margin-top:2px;">Rincian sumber komisi Anda</div>
          </div>
          <button type="button" id="tmKhClose" style="flex-shrink:0;background:#334155;color:#fff;border:0;border-radius:8px;padding:6px 12px;font-weight:800;cursor:pointer;">✕</button>
        </div>
        <div id="tmKhTabs" style="flex-shrink:0;display:flex;flex-wrap:wrap;gap:6px;padding:10px 12px;background:#0b1224;border-bottom:1px solid #1e293b;align-items:center;"></div>
        <div id="tmKhTotalBar" style="flex-shrink:0;padding:8px 14px;background:#111c36;border-bottom:1px solid #1e293b;display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;">
          <span style="color:#cbd5e1;">Total ditampilkan</span>
          <b id="tmKhTotalVal" style="color:#6ee7b7;font-size:13.5px;">Rp 0</b>
        </div>
        <div id="tmKhBody" style="padding:12px;overflow-y:auto;flex:1;min-height:0;-webkit-overflow-scrolling:touch;"></div>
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
      return `<button type="button" data-kh-tab="${t.key}" style="flex-shrink:0;white-space:nowrap;border-radius:99px;padding:6px 10px;font-size:11px;font-weight:800;line-height:1.2;cursor:pointer;border:${active ? '0' : '1px solid #475569'};background:${active ? t.col : '#1e293b'};color:${active ? '#0f172a' : '#e2e8f0'};">${t.label} (${cnt})</button>`;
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

    // 6a-bis. Reward KSD Video Motivasi (penonton + 10% pengirim link referral)
    try {
      const mSnap = await db.collection('motivasiRewards').get().catch(() => null);
      if (mSnap) mSnap.docs.forEach(doc => {
        const d = doc.data() || {};
        const uid = String(d.userId || '').trim();
        const amt = Number(d.amount || 0);
        const refId = String(d.referrerId || '').trim();
        const refAmt = Number(d.referrerKsd || 0);
        const vTitle = d.title || 'Video Motivasi';
        const vName = d.userName || userLabel(uid);
        const ts = d.claimedAt || d.createdAt || 0;
        if (amt > 0 && (isAdmin || (resolvedMyId && uid === resolvedMyId))) {
          pushEntry('ksd_mot_' + doc.id, {
            kind: 'ksd',
            sign: '+',
            amount: amt,
            title: `KSD Video Motivasi — ${vTitle}`,
            detail: `Tonton sampai habis • Penerima: ${vName}`,
            recipient: vName,
            source: 'Video Motivasi',
            createdAt: ts
          });
        }
        if (refId && refAmt > 0 && (isAdmin || (resolvedMyId && refId === resolvedMyId))) {
          pushEntry('ksd_mot_ref_' + doc.id, {
            kind: 'ksd',
            sign: '+',
            amount: refAmt,
            title: `KSD 10% Link Video — ${vTitle}`,
            detail: `Dari ${vName} menonton sampai habis • Penerima: ${userLabel(refId)}`,
            recipient: userLabel(refId),
            source: 'Link Referral Video',
            createdAt: ts
          });
        }
      });
    } catch (_) {}

    // 6b. PPOB Orders (ppobOrders) & e-Wallet (ewalletOrders) — Komisi 7-Chain (termasuk +Rp 100 Admin puncak chain) & Saldo Utama
    async function _appendPpobAndEwalletHistory(colName, labelPrefix) {
      try {
        const snap = await db.collection(colName).orderBy('createdAt', 'desc').limit(150).get();
        snap.docs.forEach(doc => {
          const o = doc.data() || {};
          if (o.status !== 'Berhasil') return;
          const ts = o.completedAt || o.createdAt || 0;
          const buyerId = String(o.userId || '').trim();
          const buyerName = o.userName || userLabel(buyerId);
          const prodTitle = colName === 'ewalletOrders'
            ? `${o.provider || 'e-Wallet'} • ${o.targetNumber || '-'}`
            : `${o.productName || (o.type === 'pln' ? 'Token PLN' : 'Pulsa')} • ${o.targetNumber || '-'}`;
          const spendAmt = Number(o.totalCharge || o.harga || o.nominal || 0);

          // Pengeluaran Saldo Utama pembeli
          if (spendAmt > 0 && (isAdmin || (resolvedMyId && buyerId === resolvedMyId))) {
            pushEntry(`${colName}_buy_${doc.id}`, {
              kind: 'saldo',
              sign: '-',
              amount: spendAmt,
              title: `${labelPrefix} — ${prodTitle}`,
              detail: `Pembeli: ${buyerName}${o.totalKomisiDistributed ? ` • Komisi Chain: ${fmtRp(o.totalKomisiDistributed)}` : ''}`,
              recipient: buyerName,
              source: `${labelPrefix} (Saldo Utama)`,
              createdAt: ts
            });
          }

          // Komisi 7-Chain (masing-masing member + bagian Admin puncak chain)
          const recs = Array.isArray(o.komisiRecipients) ? o.komisiRecipients : [];
          const totalDist = Number(o.totalKomisiDistributed || 0);
          let memberSum = 0;
          recs.forEach(r => {
            const amt = Number(r.amount || 0);
            memberSum += amt;
            if (!isAdmin && resolvedMyId && String(r.userId || '') === resolvedMyId && amt > 0) {
              pushEntry(`${colName}_ch_u_${doc.id}_${r.userId}`, {
                kind: 'chain',
                sign: '+',
                amount: amt,
                title: `Komisi Chain ${labelPrefix} — ${prodTitle}`,
                detail: `Pembeli: ${buyerName} • Chain ke-${r.chain || '-'}`,
                recipient: r.userName || userLabel(r.userId),
                source: `${labelPrefix} (7 Chain)`,
                createdAt: ts
              });
            }
          });
          if (isAdmin && totalDist > 0) {
            const adminShare = Math.max(0, totalDist - memberSum);
            const recParts = recs.map(r => `${r.userName || userLabel(r.userId)}: ${fmtRp(r.amount || 0)}`);
            if (adminShare > 0) recParts.push(`ADMIN: ${fmtRp(adminShare)}`);
            pushEntry(`${colName}_ch_adm_${doc.id}`, {
              kind: 'chain',
              sign: '+',
              amount: adminShare > 0 ? adminShare : totalDist,
              title: `Komisi Chain ${labelPrefix} — ${prodTitle}`,
              detail: `Pembeli: ${buyerName} • Total seluruh chain: ${fmtRp(totalDist)}${recParts.length ? ` • ${recParts.join(', ')}` : ''}`,
              recipient: recParts.length ? recParts.join(', ') : 'Rantai Afiliator',
              source: `${labelPrefix} (7 Chain)`,
              createdAt: ts
            });
          }

          // Laba Bersih Admin (khusus Admin)
          const netAmt = Number(colName === 'ewalletOrders' ? (o.keuntunganBersihAdmin || 0) : (o.keuntunganBersih || 0));
          if (isAdmin && netAmt > 0) {
            pushEntry(`${colName}_net_${doc.id}`, {
              kind: 'bersih',
              sign: '+',
              amount: netAmt,
              title: `Laba Bersih ${labelPrefix} — ${prodTitle}`,
              detail: `Pembeli: ${buyerName} • Harga: ${fmtRp(spendAmt)}`,
              recipient: 'ADMIN',
              source: `${labelPrefix} (Bersih Admin)`,
              createdAt: ts
            });
          }
        });
      } catch (_) {}
    }
    await _appendPpobAndEwalletHistory('ppobOrders', 'PPOB');
    await _appendPpobAndEwalletHistory('ewalletOrders', 'e-Wallet');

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
    if (!el || (el.querySelector && el.querySelector('#statSaldo')) || el.id === 'statSaldo') return;
    if (!el || el.dataset.tmKomisiBound === '1') return;
    if (el.closest('#tmMesinKomisiUserRoot') || el.closest('#tmMesinKomisiAdminRoot') || el.closest('.tm-live-shell')) return;
    if (el.querySelector('#statMesinKomisiQuick') || el.id === 'statMesinKomisiQuick') return;
    if (el.closest('[aria-hidden="true"]')) return;
    const _upTxt = (el.textContent || '').toUpperCase();
    if (_upTxt.includes('MESIN SEMUA KOMISI') || _upTxt.includes('MESIN KOMISI')) return;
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
    if (!el || (el.querySelector && el.querySelector('#statSaldo')) || el.id === 'statSaldo') return '';
    if (!el || el.dataset.tmKomisiBound === '1') return '';
    if (el.closest('#tmKomisiHistoryModal') || el.closest('#tmAdminPanelModal') || el.closest('#tmMesinKomisiUserRoot') || el.closest('#tmMesinKomisiAdminRoot') || el.closest('.tm-live-shell')) return '';
    if (el.querySelector('#statMesinKomisiQuick') || el.id === 'statMesinKomisiQuick') return '';
    if (el.closest('[aria-hidden="true"]')) return '';
    if (el.children.length > 6) return '';
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim().toUpperCase();
    if (!txt || txt.length > 100 || !txt.includes('RP')) return '';
    if (txt.includes('MESIN SEMUA KOMISI') || txt.includes('MESIN KOMISI')) return '';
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

  function rtIsAdminIdOrName(uid, name) {
    const u = String(uid || '').trim().toUpperCase();
    const n = String(name || '').trim().toLowerCase();
    if (u === 'ADMIN' || u === 'MASTER' || u === 'PUSAT') return true;
    if (n === 'admin' || n === 'affiliate system' || n.startsWith('admin ')) return true;
    return false;
  }

  function rtUserLabel(uid, fallback) {
    const key = String(uid || '').trim();
    if (!key) return fallback || 'Afiliator';
    if (key.toUpperCase() === 'ADMIN') return 'ADMIN';
    return rtUserNameMap[key] || fallback || 'Afiliator';
  }

  function rtRebuildExtra() {
    const _isAdmViewer = isAdminUser();
    const _hideAdminComm = (txt) => {
      if (_isAdmViewer) return false;
      const low = String(txt || '').toLowerCase();
      return (low.includes('admin') || low.includes('affiliate system')) &&
             (low.includes('komisi') || low.includes('dapat ') || low.includes('mendapat '));
    };
    const all = []
      .concat(rtOrdersItems, rtWarungItems, rtTransferItems, rtEwalletItems)
      .filter(x => x && x.text && !_hideAdminComm(x.text))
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
      const _admView = isAdminUser();
      const pushUnique = (txt) => {
        const key = txt.replace(/\s+/g, ' ').trim();
        if (!key || seen.has(key)) return;
        if (!_admView) {
          const low = key.toLowerCase();
          if ((low.includes('admin') || low.includes('affiliate system')) &&
              (low.includes('komisi') || low.includes('mendapat') || low.includes('dapat '))) {
            return;
          }
        }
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
    const _rtCacheTs = Number(sessionStorage.getItem('tm_rt_feed_ts_v2') || 0);
    const _rtCacheRaw = sessionStorage.getItem('tm_rt_feed_data_v2');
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
        sessionStorage.setItem('tm_rt_feed_data_v2', JSON.stringify({
          o: rtOrdersItems, w: rtWarungItems, t: rtTransferItems, e: rtEwalletItems
        }));
        sessionStorage.setItem('tm_rt_feed_ts_v2', String(Date.now()));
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
          if (c10 > 0 && (isAdminUser() || !rtIsAdminIdOrName(c10Uid, rtUserLabel(c10Uid)))) {
            out.push({ ts: ts - 1, text: `💰 ${rtUserLabel(c10Uid)} dapat Komisi 10% ${fmtRp(c10)} (${prod})` });
          }
          const chMap = (o.referralBonusPerChain && typeof o.referralBonusPerChain === 'object' && !Array.isArray(o.referralBonusPerChain))
            ? o.referralBonusPerChain : null;
          if (chMap) {
            Object.keys(chMap).forEach(uid => {
              const amt = Number(chMap[uid] || 0);
              if (amt > 0 && (isAdminUser() || !rtIsAdminIdOrName(uid, rtUserLabel(uid)))) {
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
              const rUid = o.registrarUserId || o.registrarId || '';
              const rName = o.registrarName || rtUserLabel(rUid, 'Afiliator');
              if (isAdminUser() || !rtIsAdminIdOrName(rUid, rName)) {
                out.push({ ts: ts - 1, text: `💰 ${rName} dapat Komisi Warung Online ${fmtRp(o.regCommPaid)}` });
              }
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

  // =========================================================================
  // 1) UPGRADE "Tambah Saldo Utama Agen / User" -> dukung Saldo Utama, KL, Chain & KSD
  // =========================================================================
  const TM_WALLET_META = {
    saldoUtama:          { label: '💰 Saldo Utama',                         short: 'Saldo Utama',  type: 'userSaldo' },
    komisiAfiliasi:      { label: '🤝 Komisi Langsung / KL (10%)',          short: 'Komisi KL',    type: 'manualKL' },
    komisiReferral:      { label: '🔗 Komisi Afiliasi (7-Chain)',           short: 'Komisi Chain', type: 'manualChain' },
    saldoVoucherDigital: { label: '🎫 KSD (Komisi Saldo Digital Non-PPOB)', short: 'KSD',          type: 'manualKSD' }
  };

  function upgradeTambahSaldoCard() {
    const userSel = document.getElementById('saldoUser');
    if (!userSel || document.getElementById('tmSaldoTargetType')) return;
    const card = userSel.closest('.card');
    if (card) {
      const h2 = card.querySelector('h2');
      if (h2) h2.textContent = 'Tambah / Koreksi Saldo, KL, Chain & KSD User';
    }
    const wrap = document.createElement('div');
    wrap.id = 'tmSaldoTypeWrap';
    wrap.style.cssText = 'margin-top:8px;';
    wrap.innerHTML = `
      <label for="tmSaldoTargetType" style="display:block;font-weight:700;color:#0f172a;">Jenis Saldo / Komisi</label>
      <select id="tmSaldoTargetType" style="width:100%;padding:8px 10px;border:1.5px solid #0ea5e9;border-radius:8px;background:#f0f9ff;color:#0f172a;font-size:13px;margin-top:4px;">
        <option value="saldoUtama">💰 Saldo Utama</option>
        <option value="komisiAfiliasi">🤝 Komisi Langsung / KL (10%)</option>
        <option value="komisiReferral">🔗 Komisi Afiliasi (7-Chain)</option>
        <option value="saldoVoucherDigital">🎫 KSD (Komisi Saldo Digital Non-PPOB)</option>
      </select>
      <label for="tmSaldoDir" style="display:block;font-weight:700;color:#0f172a;margin-top:8px;">Tindakan</label>
      <select id="tmSaldoDir" style="width:100%;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f172a;font-size:13px;margin-top:4px;">
        <option value="add">➕ Tambahkan (+)</option>
        <option value="sub">➖ Kurangi / Koreksi (-)</option>
      </select>
    `;
    userSel.parentNode.insertBefore(wrap, userSel.nextSibling);

    const ketEl = document.getElementById('saldoKet');
    if (ketEl) ketEl.placeholder = 'Contoh: KSD Misi Ke-1 / Koreksi Chain PPOB / Top Up QRIS';

    const btn = card ? card.querySelector('button[onclick*="tambahSaldo"]') : null;
    if (btn) btn.textContent = '💾 Simpan Penyesuaian';
  }

  function bindTambahSaldoOverride() {
    upgradeTambahSaldoCard();
    if (typeof global.tambahSaldo === 'function' && !global._tmTambahSaldoWrapped) {
      global._tmTambahSaldoWrapped = true;
      global.tambahSaldo = async function () {
        const uid = (document.getElementById('saldoUser')?.value || '').trim();
        const amount = parseInt(document.getElementById('saldoAmount')?.value || '0', 10);
        const ket = (document.getElementById('saldoKet')?.value || '').trim();
        const field = (document.getElementById('tmSaldoTargetType')?.value || 'saldoUtama').trim();
        const dir = (document.getElementById('tmSaldoDir')?.value || 'add').trim();
        const meta = TM_WALLET_META[field] || TM_WALLET_META.saldoUtama;
        const msgLog = (txt, kind) => {
          if (typeof global.log === 'function') return global.log(txt, 'saldoMsg', kind);
          const el = document.getElementById('saldoMsg');
          if (el) el.innerHTML = `<div style="margin-top:8px;font-size:12px;">${txt}</div>`;
        };
        if (!uid || !amount || amount <= 0) {
          return msgLog('Pilih user & masukkan jumlah lebih dari 0.');
        }
        if (!ket) {
          return msgLog('Isi <b>Keterangan</b> terlebih dahulu agar tercatat rapi di riwayat & monitoring.');
        }
        const db = getDb();
        if (!db) return msgLog('Database belum siap.');
        const signed = dir === 'sub' ? -amount : amount;
        try {
          const uRef = db.collection('users').doc(uid);
          const uSnap = await uRef.get();
          if (!uSnap.exists) return msgLog('Akun user tidak ditemukan.');
          const uData = uSnap.data() || {};
          const curVal = Number(uData[field] || 0);
          if (dir === 'sub' && curVal < amount) {
            return msgLog(`❌ ${meta.short} saat ini hanya ${fmtRp(curVal)}, tidak cukup untuk dikurangi ${fmtRp(amount)}.`);
          }
          const upd = {};
          upd[field] = firebase.firestore.FieldValue.increment(signed);
          await uRef.update(upd);
          await db.collection('transfers').add({
            type: meta.type,
            walletField: field,
            walletLabel: meta.short,
            direction: dir,
            userId: uid,
            toUserId: uid,
            toUserName: uData.name || uData.nama || uid,
            fromUserName: 'Admin',
            amount: amount,
            signedAmount: signed,
            ket: ket,
            createdAt: Date.now()
          });
          const signTxt = dir === 'sub' ? '-' : '+';
          const uName = uData.name || uData.nama || uid;
          msgLog(`✅ <b>${esc(meta.short)}</b> milik <b>${esc(uName)}</b> ${signTxt}${fmtRp(amount)} (${esc(ket)}).`, 'ok');
          const amtEl = document.getElementById('saldoAmount'); if (amtEl) amtEl.value = '';
          const ketEl = document.getElementById('saldoKet'); if (ketEl) ketEl.value = '';
          if (typeof global.loadAdmin === 'function') await global.loadAdmin();
          if (typeof global.loadHistoriTransfer === 'function') global.loadHistoriTransfer();
          // Hapus cache running text supaya keterangan terbaru langsung ikut segar
          try { sessionStorage.removeItem('tm_rt_feed_ts_v2'); } catch (_) {}
        } catch (err) {
          msgLog('❌ Gagal menyimpan: ' + esc((err && err.message) || err));
        }
      };
    }
  }
  bindTambahSaldoOverride();
  setInterval(bindTambahSaldoOverride, 1000);

  // =========================================================================
  // 2) PAPAN MONITORING TRANSAKSI PER USER (PPOB, e-Wallet, Non-PPOB, Warung Online, Transfer/Koreksi)
  // =========================================================================
  function ensureUserMonitorCard() {
    const monHost = document.getElementById('tmAdmListMon');
    const existing = document.getElementById('tmUserMonitorCard');
    if (existing) {
      if (monHost && existing.parentNode !== monHost) monHost.appendChild(existing);
      return;
    }
    if (!monHost) return;

    const card = document.createElement('div');
    card.className = 'card';
    card.id = 'tmUserMonitorCard';
    card.style.cssText = 'background:#f8fafc;color:#0f172a;border-radius:12px;padding:12px;margin:0;box-shadow:none;';
    card.innerHTML = `
      <h2 style="margin-bottom:6px;">🔎 Papan Monitoring Transaksi User</h2>
      <p style="font-size:12px;color:#475569;margin:0 0 10px;">Panggil nama user untuk melihat semua transaksinya sesuai tanggal (PPOB, e-Wallet, Non-PPOB, Warung Online &amp; Transfer/Koreksi Admin).</p>
      <label for="tmMonSearch" style="display:block;font-weight:700;color:#0f172a;">Cari Nama / No HP</label>
      <input id="tmMonSearch" type="text" placeholder="Ketik nama atau no HP (contoh: Fadli, Zakir, Robin)" style="width:100%;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;margin-top:4px;">
      <label for="tmMonUserSelect" style="display:block;font-weight:700;color:#0f172a;margin-top:8px;">Pilih User</label>
      <select id="tmMonUserSelect" style="width:100%;padding:8px 10px;border:1.5px solid #6366f1;border-radius:8px;background:#eef2ff;color:#0f172a;font-size:13px;margin-top:4px;"></select>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
        <div>
          <label for="tmMonDateFrom" style="display:block;font-size:11.5px;font-weight:700;color:#334155;">Dari Tanggal</label>
          <input id="tmMonDateFrom" type="date" style="width:100%;padding:7px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:3px;font-size:12px;">
        </div>
        <div>
          <label for="tmMonDateTo" style="display:block;font-size:11.5px;font-weight:700;color:#334155;">Sampai Tanggal</label>
          <input id="tmMonDateTo" type="date" style="width:100%;padding:7px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:3px;font-size:12px;">
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
        <button type="button" id="tmMonBtnToday" style="padding:5px 10px;font-size:11.5px;background:#e2e8f0;color:#0f172a;border:none;border-radius:999px;font-weight:700;cursor:pointer;">Hari Ini</button>
        <button type="button" id="tmMonBtn7d" style="padding:5px 10px;font-size:11.5px;background:#e2e8f0;color:#0f172a;border:none;border-radius:999px;font-weight:700;cursor:pointer;">7 Hari</button>
        <button type="button" id="tmMonBtnAll" style="padding:5px 10px;font-size:11.5px;background:#e2e8f0;color:#0f172a;border:none;border-radius:999px;font-weight:700;cursor:pointer;">Semua</button>
      </div>
      <button type="button" id="tmMonBtnLoad" style="margin-top:10px;width:100%;padding:10px;border:none;border-radius:10px;background:linear-gradient(135deg,#4f46e5,#0ea5e9);color:#fff;font-weight:800;cursor:pointer;">🔍 Tampilkan Semua Transaksi</button>
      <div id="tmMonResult" style="margin-top:12px;"></div>
    `;
    monHost.appendChild(card);

    document.getElementById('tmMonSearch').addEventListener('input', populateMonitorUserSelect);
    document.getElementById('tmMonBtnToday').addEventListener('click', () => {
      const t = new Date();
      const iso = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
      document.getElementById('tmMonDateFrom').value = iso;
      document.getElementById('tmMonDateTo').value = iso;
    });
    document.getElementById('tmMonBtn7d').addEventListener('click', () => {
      const t = new Date();
      const d7 = new Date(t.getTime() - 6 * 86400000);
      const fmtIso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      document.getElementById('tmMonDateFrom').value = fmtIso(d7);
      document.getElementById('tmMonDateTo').value = fmtIso(t);
    });
    document.getElementById('tmMonBtnAll').addEventListener('click', () => {
      document.getElementById('tmMonDateFrom').value = '';
      document.getElementById('tmMonDateTo').value = '';
    });
    document.getElementById('tmMonUserSelect').addEventListener('focus', () => { ensureMonitorUsersLoaded(); });
    document.getElementById('tmMonBtnLoad').addEventListener('click', runUserMonitorQuery);
    populateMonitorUserSelect();
  }

  let _lastMonUsersHash = '';
  let _tmMonUsersFallback = [];
  let _tmMonUsersFetching = false;
  let _tmMonUsersFetchedAt = 0;

  function getMonitorUsers() {
    if (typeof userList !== 'undefined' && Array.isArray(userList) && userList.length > 0) {
      _tmMonUsersFallback = userList;
      return userList;
    }
    if (_tmMonUsersFallback.length > 0) return _tmMonUsersFallback;
    try {
      const raw = localStorage.getItem('tm_mon_users_cache');
      const ts = Number(localStorage.getItem('tm_mon_users_ts') || 0);
      if (raw && (Date.now() - ts) < 10 * 60 * 1000) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          _tmMonUsersFallback = parsed;
          return parsed;
        }
      }
    } catch (_) {}
    return [];
  }

  async function ensureMonitorUsersLoaded() {
    const cur = getMonitorUsers();
    if (cur.length > 0) return cur;
    if (_tmMonUsersFetching || (Date.now() - _tmMonUsersFetchedAt) < 15000) return cur;
    const db = getDb();
    if (!db) return cur;
    _tmMonUsersFetching = true;
    _tmMonUsersFetchedAt = Date.now();
    try {
      const snap = await db.collection('users').limit(200).get();
      _tmMonUsersFallback = snap.docs.map(d => {
        const x = d.data() || {};
        return { id: d.id, name: x.name || x.nama || x.tokoName || '-', phone: x.phone || '', role: x.role || 'user' };
      });
      try {
        localStorage.setItem('tm_mon_users_cache', JSON.stringify(_tmMonUsersFallback));
        localStorage.setItem('tm_mon_users_ts', String(Date.now()));
      } catch (_) {}
      _lastMonUsersHash = '';
      populateMonitorUserSelect();
    } catch (_) {}
    finally {
      _tmMonUsersFetching = false;
    }
    return _tmMonUsersFallback;
  }

  function populateMonitorUserSelect() {
    const sel = document.getElementById('tmMonUserSelect');
    if (!sel) return;
    const list = getMonitorUsers();
    if (list.length === 0) {
      if (sel.options.length === 0) {
        sel.innerHTML = '<option value="">⏳ Memuat daftar user...</option>';
      }
      ensureMonitorUsersLoaded();
      return;
    }
    const q = (document.getElementById('tmMonSearch')?.value || '').trim().toLowerCase();
    const prev = sel.value;
    const filtered = list
      .filter(u => {
        if (!q) return true;
        return String(u.name || '').toLowerCase().includes(q) || String(u.phone || '').toLowerCase().includes(q);
      })
      .slice()
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    const h = q + '|' + filtered.map(u => u.id).join(',');
    if (h === _lastMonUsersHash && sel.options.length > 0) return;
    _lastMonUsersHash = h;
    if (filtered.length === 0) {
      sel.innerHTML = '<option value="">— User tidak ditemukan —</option>';
      return;
    }
    sel.innerHTML = filtered
      .map(u => `<option value="${esc(u.id)}">${esc(u.name || '-')} (${esc(u.phone || '-')})</option>`)
      .join('');
    if (prev && filtered.some(u => u.id === prev)) sel.value = prev;
  }

  function normDateBounds() {
    const f = (document.getElementById('tmMonDateFrom')?.value || '').trim();
    const t = (document.getElementById('tmMonDateTo')?.value || '').trim();
    const startTs = f ? new Date(f + 'T00:00:00').getTime() : 0;
    const endTs = t ? new Date(t + 'T23:59:59.999').getTime() : Infinity;
    return { startTs, endTs };
  }

  function normPhoneSimple(s) {
    let d = String(s || '').replace(/[^0-9]/g, '');
    if (d.startsWith('62')) d = '0' + d.slice(2);
    return d;
  }

  async function backfillOrderCommission(db, orderId) {
    const adminId = (typeof ADMIN_ID !== 'undefined' && ADMIN_ID) ? ADMIN_ID : 'ADMIN';
    const orderRef = db.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) throw new Error('Data transaksi tidak ditemukan.');
    const ord = orderSnap.data() || {};
    const price = Math.max(0, Math.floor(Number(ord.total || 0)));
    if (price <= 0) throw new Error('Nominal transaksi tidak valid.');
    if (ord.commissionBackfilledAt || ord.komisiAfiliasiTotal > 0 || ord.totalReferralDistributed > 0) {
      throw new Error('Komisi untuk transaksi ini sudah pernah diproses.');
    }

    const buyerId = String(ord.userId || '').trim();
    let buyerName = String(ord.userName || ord.buyerName || buyerId || 'User');
    let buyerData = {};
    if (buyerId) {
      const bSnap = await db.collection('users').doc(buyerId).get().catch(() => null);
      if (bSnap && bSnap.exists) {
        buyerData = bSnap.data() || {};
        buyerName = String(buyerData.name || buyerName);
      }
    }

    const parentId = String(buyerData.parentId || '').trim() || adminId;
    const registrarId = String(buyerData.registeredBy || '').trim() || parentId || adminId;
    const productName = String(ord.productName || (Array.isArray(ord.items) && ord.items[0] ? (ord.items[0].name || ord.items[0].title) : '') || 'Produk Digital');

    let customChainBonus = 0;
    try {
      const ovSnap = await db.collection('settings').doc('studioOverrides').get().catch(() => null);
      const ovAll = (ovSnap && ovSnap.exists) ? (ovSnap.data() || {}) : {};
      const tid = String(ord.toolId || '').trim();
      if (tid && ovAll[tid] && Number(ovAll[tid].komisiChain) > 0) {
        customChainBonus = Math.floor(Number(ovAll[tid].komisiChain));
      }
    } catch (_) {}

    const directComm = Math.floor(price * 0.10);
    const chainUnit = customChainBonus > 0 ? customChainBonus : Math.floor(price * 0.01);

    // Kumpulkan rantai upline sampai 7 tingkat (diakhiri ADMIN)
    const chainIds = [];
    const seen = new Set();
    let curr = parentId || adminId;
    let step = 1;
    while (curr && step <= 7) {
      if (seen.has(curr)) break;
      seen.add(curr);
      chainIds.push(curr);
      if (curr === adminId) break;
      const uSnap = await db.collection('users').doc(curr).get().catch(() => null);
      const uData = (uSnap && uSnap.exists) ? (uSnap.data() || {}) : {};
      const nextParent = String(uData.parentId || '').trim();
      curr = nextParent || adminId;
      step++;
    }
    if (!chainIds.length) chainIds.push(adminId);

    const totalChainComm = chainUnit * chainIds.length;
    const adminNet = Math.max(0, price - directComm - totalChainComm);
    const nowTs = Date.now();
    const adminSaldoRef = db.collection('settings').doc('adminSaldo');

    await db.runTransaction(async (tx) => {
      const freshOrd = await tx.get(orderRef);
      const fo = freshOrd.exists ? (freshOrd.data() || {}) : {};
      if (fo.commissionBackfilledAt || fo.komisiAfiliasiTotal > 0 || fo.totalReferralDistributed > 0) {
        throw new Error('Komisi transaksi ini sudah diproses.');
      }

      const admSnap = await tx.get(adminSaldoRef);
      const adm = admSnap.exists ? (admSnap.data() || {}) : {};
      let admSaldo = Number(adm.saldo || 0) + adminNet;
      let admKl = Number(adm.komisiAfiliasi || 0);
      let admChain = Number(adm.komisiReferral || 0);

      // Siapkan bacaan dokumen user unik di luar penulisan
      const userIdsToRead = Array.from(new Set([registrarId, ...chainIds].filter(id => id && id !== adminId)));
      const userDocs = {};
      for (const uid of userIdsToRead) {
        const ref = db.collection('users').doc(uid);
        const snap = await tx.get(ref);
        if (snap.exists) userDocs[uid] = { ref, data: snap.data() || {}, addKl: 0, addChain: 0 };
      }

      if (registrarId === adminId) {
        admKl += directComm;
      } else if (userDocs[registrarId]) {
        userDocs[registrarId].addKl += directComm;
      } else {
        admKl += directComm;
      }

      for (const cid of chainIds) {
        if (cid === adminId) {
          admChain += chainUnit;
        } else if (userDocs[cid]) {
          userDocs[cid].addChain += chainUnit;
        } else {
          admChain += chainUnit;
        }
      }

      // Tulis pembaruan saldo
      tx.set(adminSaldoRef, {
        saldo: admSaldo,
        komisiAfiliasi: admKl,
        komisiReferral: admChain,
        updatedAt: nowTs
      }, { merge: true });

      for (const uid of Object.keys(userDocs)) {
        const entry = userDocs[uid];
        const upd = {};
        if (entry.addKl > 0) upd.komisiAfiliasi = Number(entry.data.komisiAfiliasi || 0) + entry.addKl;
        if (entry.addChain > 0) upd.komisiReferral = Number(entry.data.komisiReferral || 0) + entry.addChain;
        if (Object.keys(upd).length) tx.update(entry.ref, upd);
      }

      tx.update(orderRef, {
        status: 'paid',
        komisiAfiliasiTotal: directComm,
        totalReferralDistributed: totalChainComm,
        referralBonusPerChain: chainUnit,
        adminNetPenjualan: adminNet,
        commissionBackfilledAt: nowTs,
        commissionBackfilledBy: adminId,
        productName: productName
      });
    });

    // Kirim notifikasi komisi ke setiap penerima
    const notifBatch = [];
    notifBatch.push({
      recipientId: registrarId,
      type: 'KL',
      amount: directComm,
      buyerId,
      buyerName,
      productName,
      orderId,
      source: 'digital_resell_backfill',
      createdAt: nowTs
    });
    for (const cid of chainIds) {
      notifBatch.push({
        recipientId: cid,
        type: 'Chain',
        amount: chainUnit,
        buyerId,
        buyerName,
        productName,
        orderId,
        source: 'digital_resell_backfill',
        createdAt: nowTs
      });
    }
    await Promise.all(notifBatch.map(n => db.collection('commissionNotifs').add(n).catch(() => null)));

    return [
      `✅ Komisi berhasil dinaikkan untuk transaksi ${buyerName} (${fmtRp(price)})!`,
      `• Komisi Langsung 10%: ${fmtRp(directComm)} → ${registrarId === adminId ? 'Admin' : registrarId}`,
      `• Komisi Chain (${chainIds.length}× ${fmtRp(chainUnit)}): ${fmtRp(totalChainComm)}`,
      `• Net Admin Penjualan: ${fmtRp(adminNet)}`,
      `Notifikasi komisi sudah dikirim ke setiap penerima.`
    ].join('\n');
  }

  async function runUserMonitorQuery() {
    const uid = (document.getElementById('tmMonUserSelect')?.value || '').trim();
    const resEl = document.getElementById('tmMonResult');
    if (!resEl) return;
    if (!uid) {
      resEl.innerHTML = '<div style="color:#b91c1c;font-size:12px;">Pilih user terlebih dahulu.</div>';
      return;
    }
    const db = getDb();
    if (!db) {
      resEl.innerHTML = '<div style="color:#b91c1c;font-size:12px;">Database belum siap.</div>';
      return;
    }
    const targetUser = getMonitorUsers().find(u => u.id === uid) || null;
    const targetName = (targetUser && targetUser.name) || uid;
    const targetPhone = normPhoneSimple((targetUser && targetUser.phone) || '');
    const { startTs, endTs } = normDateBounds();
    const inRange = (ts) => {
      const n = Number(ts || 0);
      return n >= startTs && n <= endTs;
    };

    resEl.innerHTML = '<div style="text-align:center;color:#475569;padding:12px;font-size:12px;">⏳ Memuat semua riwayat transaksi...</div>';
    try {
      const [ppobS, ewS, ordS, wrgS, trS] = await Promise.all([
        db.collection('ppobOrders').orderBy('createdAt', 'desc').limit(150).get().catch(() => null),
        db.collection('ewalletOrders').orderBy('createdAt', 'desc').limit(120).get().catch(() => null),
        db.collection('orders').orderBy('createdAt', 'desc').limit(150).get().catch(() => null),
        db.collection('warungOrders').orderBy('createdAt', 'desc').limit(120).get().catch(() => null),
        db.collection('transfers').orderBy('createdAt', 'desc').limit(200).get().catch(() => null)
      ]);

      const rows = [];
      let cntPpob = 0, cntNon = 0, cntWrg = 0, cntTr = 0;

      // 1. PPOB
      if (ppobS) {
        ppobS.docs.forEach(d => {
          const x = d.data() || {};
          if (x.userId !== uid && (!targetPhone || normPhoneSimple(x.userPhone) !== targetPhone)) return;
          const ts = Number(x.completedAt || x.createdAt || 0);
          if (!inRange(ts)) return;
          cntPpob++;
          rows.push({
            ts,
            cat: 'PPOB',
            catBg: '#dbeafe',
            catFg: '#1d4ed8',
            title: `${x.productName || (x.type === 'pln' ? 'Token PLN' : 'Pulsa')} • ${x.targetNumber || '-'}`,
            amount: fmtRp(x.harga || 0),
            status: x.status || '-',
            detail: x.replyMessage || (x.totalKomisiDistributed ? `Komisi Chain: ${fmtRp(x.totalKomisiDistributed)}` : '')
          });
        });
      }

      // 2. e-Wallet
      if (ewS) {
        ewS.docs.forEach(d => {
          const x = d.data() || {};
          if (x.userId !== uid && (!targetPhone || normPhoneSimple(x.userPhone) !== targetPhone)) return;
          const ts = Number(x.completedAt || x.createdAt || 0);
          if (!inRange(ts)) return;
          cntPpob++;
          rows.push({
            ts,
            cat: 'e-Wallet',
            catBg: '#cffafe',
            catFg: '#0e7490',
            title: `${x.provider || 'e-Wallet'} • ${x.targetNumber || '-'}`,
            amount: fmtRp(x.totalCharge || x.harga || x.nominal || 0),
            status: x.status || '-',
            detail: x.rawResultText || x.replyMessage || ''
          });
        });
      }

      // 3. Non-PPOB / Orders Digital
      if (ordS) {
        ordS.docs.forEach(d => {
          const x = d.data() || {};
          if (x.userId !== uid) return;
          const ts = Number(x.createdAt || 0);
          if (!inRange(ts)) return;
          cntNon++;
          const items = Array.isArray(x.items) ? x.items.map(i => `${i.name || i.title || 'Produk'} ×${i.qty || 1}`).join(', ') : (x.productName || 'Produk Non-PPOB');
          const priceNum = Number(x.total || 0);
          const needsCommBackfill = priceNum > 0 && !x.commissionBackfilledAt && !x.komisiAfiliasiTotal && !x.totalReferralDistributed && (x.type === 'digital_resell_license' ? x.status !== 'paid' : x.status === 'success');
          rows.push({
            ts,
            cat: 'Non-PPOB',
            catBg: '#ede9fe',
            catFg: '#6d28d9',
            title: items,
            amount: fmtRp(priceNum),
            status: x.status || 'Selesai',
            detail: x.voucherUsed ? `Pakai KSD ${fmtRp(x.voucherUsed)}` : (x.komisiAfiliasiTotal ? `Komisi KL: ${fmtRp(x.komisiAfiliasiTotal)}` : (needsCommBackfill ? 'Belum ada komisi tercatat' : '')),
            orderId: needsCommBackfill ? d.id : ''
          });
        });
      }

      // 4. Warung Online
      if (wrgS) {
        wrgS.docs.forEach(d => {
          const x = d.data() || {};
          const matchBuyer = x.buyerId === uid || x.userId === uid || (targetPhone && normPhoneSimple(x.buyerPhone) === targetPhone);
          const matchRef = x.registrarUserId === uid || x.registrarId === uid;
          if (!matchBuyer && !matchRef) return;
          const ts = Number(x.completedAt || x.shippedAt || x.createdAt || 0);
          if (!inRange(ts)) return;
          cntWrg++;
          const items = Array.isArray(x.items) ? x.items.map(i => `${i.name || 'Produk'} ×${i.qty || 1}`).join(', ') : (x.orderCode || 'Warung Online');
          rows.push({
            ts,
            cat: matchBuyer ? 'Warung Online' : 'Komisi Warung',
            catBg: '#ffedd5',
            catFg: '#c2410c',
            title: items,
            amount: matchBuyer ? fmtRp(x.totalBayar || 0) : `+${fmtRp(x.regCommPaid || 0)}`,
            status: x.status || '-',
            detail: matchBuyer ? `Pembeli: ${x.buyerName || '-'}` : `Dari pembelian ${x.buyerName || '-'}`
          });
        });
      }

      // 5. Transfers / Top Up / Koreksi Manual Admin (Saldo Utama, KL, Chain, KSD)
      if (trS) {
        trS.docs.forEach(d => {
          const x = d.data() || {};
          const isMatch = x.userId === uid || x.toUserId === uid || x.fromUserId === uid;
          if (!isMatch) return;
          const ts = Number(x.createdAt || 0);
          if (!inRange(ts)) return;
          cntTr++;
          const isOut = x.fromUserId === uid && x.toUserId && x.toUserId !== uid;
          const isSub = x.direction === 'sub' || Number(x.signedAmount) < 0 || isOut;
          const labelType = x.walletLabel || (x.type === 'manualKL' ? 'Komisi KL' : x.type === 'manualChain' ? 'Komisi Chain' : x.type === 'manualKSD' ? 'KSD' : (x.type || 'Transfer'));
          rows.push({
            ts,
            cat: 'Transfer / Saldo',
            catBg: isSub ? '#fee2e2' : '#dcfce7',
            catFg: isSub ? '#b91c1c' : '#15803d',
            title: labelType,
            amount: `${isSub ? '-' : '+'}${fmtRp(x.amount || 0)}`,
            status: x.fromUserName === 'Admin' ? 'Manual Admin' : (x.type || 'Selesai'),
            detail: x.ket || x.note || ''
          });
        });
      }

      // 6. Komplain Transaksi user (muncul langsung di hasil Papan Monitoring)
      try {
        const cmpS = await db.collection('complaints').where('userId', '==', uid).get().catch(() => null);
        if (cmpS) {
          cmpS.docs.forEach(d => {
            const x = d.data() || {};
            const ts = Number(x.createdAt || 0);
            if (!inRange(ts)) return;
            rows.push({
              ts,
              cat: 'Komplain',
              catBg: '#fee2e2',
              catFg: '#b91c1c',
              title: `${x.category || 'Komplain'} • ${x.txLabel || '-'}`,
              amount: x.txAmount ? fmtRp(x.txAmount) : '-',
              status: x.status || 'Menunggu Cek',
              detail: (x.message || '') + (x.adminNote ? ` | Admin: ${x.adminNote}` : '')
            });
          });
        }
      } catch (_) {}

      rows.sort((a, b) => b.ts - a.ts);
      const summaryHtml = `
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:10px;">
          <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:6px;text-align:center;">
            <div style="font-size:15px;font-weight:900;color:#0f172a;">${rows.length}</div>
            <div style="font-size:10px;color:#475569;">Total</div>
          </div>
          <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:6px;text-align:center;">
            <div style="font-size:15px;font-weight:900;color:#1d4ed8;">${cntPpob}</div>
            <div style="font-size:10px;color:#1e40af;">PPOB</div>
          </div>
          <div style="background:#f5f3ff;border:1px solid #ddd6fe;border-radius:8px;padding:6px;text-align:center;">
            <div style="font-size:15px;font-weight:900;color:#6d28d9;">${cntNon + cntWrg}</div>
            <div style="font-size:10px;color:#5b21b6;">Non/Warung</div>
          </div>
          <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:6px;text-align:center;">
            <div style="font-size:15px;font-weight:900;color:#15803d;">${cntTr}</div>
            <div style="font-size:10px;color:#166534;">Saldo/Trf</div>
          </div>
        </div>
      `;

      if (rows.length === 0) {
        resEl.innerHTML = summaryHtml + `<div style="text-align:center;color:#64748b;padding:12px;font-size:12px;background:#f8fafc;border-radius:8px;">Tidak ada transaksi untuk <b>${esc(targetName)}</b> pada rentang tanggal ini.</div>`;
        return;
      }

      const listHtml = rows.map(r => {
        const dt = r.ts ? new Date(r.ts).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
        return `
          <div style="border:1px solid #e2e8f0;border-radius:10px;padding:9px 10px;margin-bottom:7px;background:#fff;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
              <span style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:999px;background:${r.catBg};color:${r.catFg};">${esc(r.cat)}</span>
              <span style="font-size:10.5px;color:#64748b;">${esc(dt)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
              <div style="font-size:12px;font-weight:700;color:#0f172a;line-height:1.35;">${esc(r.title)}</div>
              <div style="font-size:12.5px;font-weight:900;color:#0f172a;white-space:nowrap;">${esc(r.amount)}</div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:4px;font-size:11px;color:#475569;">
              <span style="line-height:1.3;">${r.detail ? esc(r.detail) : ''}</span>
              <span style="font-weight:700;white-space:nowrap;color:#334155;">${esc(r.status)}</span>
            </div>
            ${r.orderId ? `<div style="margin-top:7px;padding-top:6px;border-top:1px dashed #e2e8f0;display:flex;justify-content:flex-end;"><button type="button" data-tm-backfill-order="${esc(r.orderId)}" style="background:linear-gradient(135deg,#1b3b7a,#2753a6);color:#fff;border:none;border-radius:8px;padding:6px 11px;font-size:11px;font-weight:800;cursor:pointer;">💸 Naikkan Komisi</button></div>` : ''}
          </div>
        `;
      }).join('');

      resEl.innerHTML = `<div style="font-size:12px;font-weight:700;color:#334155;margin-bottom:8px;">Menampilkan riwayat: <b>${esc(targetName)}</b></div>` + summaryHtml + `<div style="max-height:420px;overflow-y:auto;">${listHtml}</div>`;
      resEl.querySelectorAll('[data-tm-backfill-order]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const oid = btn.getAttribute('data-tm-backfill-order');
          if (!oid || btn.disabled) return;
          btn.disabled = true;
          const prevTxt = btn.textContent;
          btn.textContent = '⏳ Memproses...';
          try {
            const msg = await backfillOrderCommission(db, oid);
            if (typeof alert === 'function') alert(msg);
            await runUserMonitorQuery();
          } catch (e) {
            btn.disabled = false;
            btn.textContent = prevTxt;
            if (typeof alert === 'function') alert('Gagal memproses komisi: ' + ((e && e.message) || e));
          }
        });
      });
    } catch (err) {
      resEl.innerHTML = `<div style="color:#b91c1c;font-size:12px;">Gagal memuat data: ${esc((err && err.message) || err)}</div>`;
    }
  }

  ensureUserMonitorCard();
  setInterval(() => {
    ensureUserMonitorCard();
    populateMonitorUserSelect();
  }, 1200);

  // =========================================================================
  // 3) SISTEM KOMPLAIN TRANSAKSI (Sisi User + Muncul di Papan Monitoring Admin)
  // =========================================================================
  function isLoggedInRegularUser() {
    if (typeof currentUser === 'undefined' || !currentUser || !currentUser.id) return false;
    return currentUser.role !== 'admin';
  }

  function ensureUserComplaintButton() {
    // Sembunyikan tombol "Kendala? Chat Admin" dan catatan jam kerja WA di semua halaman
    if (!document.getElementById('tmHideWaAdminStyle')) {
      const st = document.createElement('style');
      st.id = 'tmHideWaAdminStyle';
      st.textContent = '.luxury-wa-btn, .luxury-wa-note { display: none !important; }';
      document.head.appendChild(st);
    }
    const pageUser = document.getElementById('pageUser');
    const visibleUser = pageUser && !pageUser.classList.contains('hidden') && isLoggedInRegularUser();
    let btn = document.getElementById('tmUserComplaintBtn');
    if (!visibleUser) {
      if (btn) btn.style.display = 'none';
      return;
    }
    const actionsRow = document.querySelector('#pageUser .luxury-header-actions');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'tmUserComplaintBtn';
      btn.className = 'small';
      btn.textContent = '🚨 Komplain Transaksi';
      btn.style.cssText = 'background:linear-gradient(135deg,#dc2626,#b91c1c);color:#fff;border:1px solid #fecaca;border-radius:10px;padding:9px 14px;font-size:12.5px;font-weight:800;box-shadow:0 4px 12px rgba(185,28,28,0.3);cursor:pointer;display:inline-flex;align-items:center;gap:5px;';
      btn.addEventListener('click', openUserComplaintModal);
    }
    if (actionsRow) {
      if (btn.parentNode !== actionsRow) {
        actionsRow.insertBefore(btn, actionsRow.firstChild);
      }
      btn.style.display = 'inline-flex';
    } else {
      if (!btn.parentNode) document.body.appendChild(btn);
      btn.style.display = 'inline-flex';
    }
  }

  function ensureUserComplaintModal() {
    let m = document.getElementById('tmComplaintModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'tmComplaintModal';
    m.style.cssText = 'display:none;position:fixed;top:0;right:0;bottom:0;left:0;width:100%;height:100%;z-index:10050;background:rgba(15,23,42,0.68);align-items:center;justify-content:center;padding:12px;box-sizing:border-box;';
    m.innerHTML = `
      <div style="background:#fff;color:#0f172a;border-radius:16px;width:100%;max-width:440px;max-height:90vh;overflow-y:auto;padding:16px;box-sizing:border-box;box-shadow:0 20px 45px rgba(0,0,0,0.35);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h3 style="margin:0;font-size:16px;color:#b91c1c;">🚨 Komplain Transaksi</h3>
          <button type="button" id="tmCmpClose" style="background:#f1f5f9;color:#0f172a;border:none;border-radius:8px;padding:5px 10px;font-weight:800;cursor:pointer;">✕</button>
        </div>
        <p style="font-size:12px;color:#475569;margin:0 0 10px;line-height:1.4;">Laporkan transaksi yang belum diproses, gagal tapi saldo terpotong, atau top up / komisi belum masuk agar langsung dicek Admin di Papan Monitoring.</p>
        <label style="display:block;font-size:12px;font-weight:700;margin-bottom:3px;">Pilih Transaksi Bermasalah</label>
        <select id="tmCmpTxSelect" style="width:100%;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12.5px;background:#f8fafc;color:#0f172a;"></select>
        <label style="display:block;font-size:12px;font-weight:700;margin:8px 0 3px;">Jenis Masalah</label>
        <select id="tmCmpCategory" style="width:100%;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12.5px;background:#fff;color:#0f172a;">
          <option value="Transaksi belum diproses / Pending lama">Transaksi belum diproses / Pending lama</option>
          <option value="Status Gagal tapi saldo terpotong">Status Gagal tapi saldo terpotong</option>
          <option value="Top Up belum masuk">Top Up belum masuk</option>
          <option value="Token / SN / Produk belum diterima">Token / SN / Produk belum diterima</option>
          <option value="Komisi / KSD belum masuk">Komisi / KSD belum masuk</option>
          <option value="Lainnya">Lainnya</option>
        </select>
        <label style="display:block;font-size:12px;font-weight:700;margin:8px 0 3px;">Keterangan / Kronologi</label>
        <textarea id="tmCmpMessage" rows="3" placeholder="Jelaskan singkat kendalanya (contoh: sudah bayar QRIS Rp 25.000 jam 14.30 tapi saldo belum masuk)..." style="width:100%;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12.5px;box-sizing:border-box;font-family:inherit;"></textarea>
        <button type="button" id="tmCmpSubmit" style="margin-top:10px;width:100%;padding:10px;background:linear-gradient(135deg,#dc2626,#b91c1c);color:#fff;border:none;border-radius:10px;font-weight:800;font-size:13px;cursor:pointer;">📨 Kirim Komplain ke Admin</button>
        <div id="tmCmpMsg" style="margin-top:8px;font-size:12px;"></div>
        <hr style="border:none;border-top:1px dashed #cbd5e1;margin:14px 0 10px;">
        <div style="font-size:12.5px;font-weight:800;color:#0f172a;margin-bottom:6px;">📋 Status Komplain Saya</div>
        <div id="tmCmpMyList" style="font-size:12px;color:#475569;">Memuat...</div>
      </div>
    `;
    document.body.appendChild(m);
    document.getElementById('tmCmpClose').addEventListener('click', () => { m.style.display = 'none'; });
    m.addEventListener('click', (ev) => { if (ev.target === m) m.style.display = 'none'; });
    document.getElementById('tmCmpSubmit').addEventListener('click', submitUserComplaint);
    return m;
  }

  let _tmCmpTxOptions = [];
  async function openUserComplaintModal() {
    if (!isLoggedInRegularUser()) return;
    const m = ensureUserComplaintModal();
    m.style.display = 'flex';
    const msgEl = document.getElementById('tmCmpMsg');
    if (msgEl) msgEl.innerHTML = '';
    const sel = document.getElementById('tmCmpTxSelect');
    sel.innerHTML = '<option value="NONE">⏳ Memuat daftar transaksi...</option>';
    const db = getDb();
    if (!db) return;
    const uid = currentUser.id;
    const myPhone = normPhoneSimple(currentUser.phone || '');
    _tmCmpTxOptions = [];
    try {
      const [ppobS, ewS, ordS, wrgS] = await Promise.all([
        db.collection('ppobOrders').orderBy('createdAt', 'desc').limit(60).get().catch(() => null),
        db.collection('ewalletOrders').orderBy('createdAt', 'desc').limit(40).get().catch(() => null),
        db.collection('orders').orderBy('createdAt', 'desc').limit(60).get().catch(() => null),
        db.collection('warungOrders').orderBy('createdAt', 'desc').limit(40).get().catch(() => null)
      ]);
      if (ppobS) {
        ppobS.docs.forEach(d => {
          const x = d.data() || {};
          if (x.userId !== uid && (!myPhone || normPhoneSimple(x.userPhone) !== myPhone)) return;
          _tmCmpTxOptions.push({
            id: d.id, col: 'ppobOrders', ts: Number(x.createdAt || 0),
            label: `[PPOB] ${x.productName || 'Pulsa/Token'} • ${x.targetNumber || '-'} (${fmtRp(x.harga || 0)}) - ${x.status || '-'}`,
            amount: Number(x.harga || 0), status: x.status || '-'
          });
        });
      }
      if (ewS) {
        ewS.docs.forEach(d => {
          const x = d.data() || {};
          if (x.userId !== uid && (!myPhone || normPhoneSimple(x.userPhone) !== myPhone)) return;
          _tmCmpTxOptions.push({
            id: d.id, col: 'ewalletOrders', ts: Number(x.createdAt || 0),
            label: `[e-Wallet] ${x.provider || 'e-Wallet'} • ${x.targetNumber || '-'} (${fmtRp(x.totalCharge || x.nominal || 0)}) - ${x.status || '-'}`,
            amount: Number(x.totalCharge || x.nominal || 0), status: x.status || '-'
          });
        });
      }
      if (ordS) {
        ordS.docs.forEach(d => {
          const x = d.data() || {};
          if (x.userId !== uid) return;
          const items = Array.isArray(x.items) ? x.items.map(i => i.name || i.title || 'Produk').join(', ') : 'Non-PPOB';
          _tmCmpTxOptions.push({
            id: d.id, col: 'orders', ts: Number(x.createdAt || 0),
            label: `[Non-PPOB] ${items} (${fmtRp(x.total || 0)}) - ${x.status || 'Selesai'}`,
            amount: Number(x.total || 0), status: x.status || 'Selesai'
          });
        });
      }
      if (wrgS) {
        wrgS.docs.forEach(d => {
          const x = d.data() || {};
          if (x.buyerId !== uid && x.userId !== uid && (!myPhone || normPhoneSimple(x.buyerPhone) !== myPhone)) return;
          _tmCmpTxOptions.push({
            id: d.id, col: 'warungOrders', ts: Number(x.createdAt || 0),
            label: `[Warung] ${x.orderCode || 'Pesanan'} (${fmtRp(x.totalBayar || 0)}) - ${x.status || '-'}`,
            amount: Number(x.totalBayar || 0), status: x.status || '-'
          });
        });
      }
      _tmCmpTxOptions.sort((a, b) => b.ts - a.ts);
      let html = '<option value="NONE">Transaksi Lainnya / Belum Muncul di Daftar</option>';
      _tmCmpTxOptions.slice(0, 20).forEach((t, idx) => {
        html += `<option value="${idx}">${esc(t.label)}</option>`;
      });
      sel.innerHTML = html;
    } catch (_) {
      sel.innerHTML = '<option value="NONE">Transaksi Lainnya / Belum Muncul di Daftar</option>';
    }
    loadMyComplaints();
  }

  async function submitUserComplaint() {
    if (!isLoggedInRegularUser()) return;
    const db = getDb();
    const msgEl = document.getElementById('tmCmpMsg');
    const txt = (document.getElementById('tmCmpMessage')?.value || '').trim();
    const cat = (document.getElementById('tmCmpCategory')?.value || 'Lainnya').trim();
    const selVal = (document.getElementById('tmCmpTxSelect')?.value || 'NONE').trim();
    if (!txt) {
      if (msgEl) msgEl.innerHTML = '<div style="color:#b91c1c;background:#fee2e2;padding:7px 9px;border-radius:8px;">Mohon isi keterangan / kronologi masalah.</div>';
      return;
    }
    const tx = selVal !== 'NONE' ? _tmCmpTxOptions[Number(selVal)] : null;
    const btn = document.getElementById('tmCmpSubmit');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Mengirim...'; }
    try {
      await db.collection('complaints').add({
        userId: currentUser.id,
        userName: currentUser.name || 'Afiliator',
        userPhone: currentUser.phone || '',
        txCollection: tx ? tx.col : '',
        txId: tx ? tx.id : '',
        txLabel: tx ? tx.label : 'Transaksi Lainnya / Belum Muncul',
        txAmount: tx ? tx.amount : 0,
        txStatus: tx ? tx.status : '-',
        category: cat,
        message: txt,
        status: 'Menunggu Cek',
        adminNote: '',
        createdAt: Date.now()
      });
      document.getElementById('tmCmpMessage').value = '';
      if (msgEl) msgEl.innerHTML = '<div style="color:#15803d;background:#dcfce7;padding:7px 9px;border-radius:8px;">✅ Komplain berhasil dikirim &amp; langsung tampil di Papan Monitoring Admin.</div>';
      loadMyComplaints();
    } catch (e) {
      if (msgEl) msgEl.innerHTML = `<div style="color:#b91c1c;background:#fee2e2;padding:7px 9px;border-radius:8px;">Gagal mengirim: ${esc((e && e.message) || e)}</div>`;
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '📨 Kirim Komplain ke Admin'; }
    }
  }

  async function loadMyComplaints() {
    const box = document.getElementById('tmCmpMyList');
    if (!box || !isLoggedInRegularUser()) return;
    const db = getDb();
    if (!db) return;
    try {
      const snap = await db.collection('complaints').where('userId', '==', currentUser.id).get();
      const list = snap.docs.map(d => ({ id: d.id, ...(d.data() || {}) })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      if (!list.length) {
        box.innerHTML = '<div style="color:#94a3b8;font-size:11.5px;">Belum ada komplain yang dikirim.</div>';
        return;
      }
      box.innerHTML = list.slice(0, 10).map(c => {
        const bg = c.status === 'Selesai' ? '#dcfce7' : (c.status === 'Sedang Dicek' ? '#fef3c7' : '#fee2e2');
        const fg = c.status === 'Selesai' ? '#15803d' : (c.status === 'Sedang Dicek' ? '#b45309' : '#b91c1c');
        const dt = c.createdAt ? new Date(c.createdAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-';
        return `
          <div style="border:1px solid #e2e8f0;border-radius:8px;padding:7px 9px;margin-bottom:6px;background:#f8fafc;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <span style="font-size:10px;font-weight:800;padding:2px 7px;border-radius:999px;background:${bg};color:${fg};">${esc(c.status || 'Menunggu Cek')}</span>
              <span style="font-size:10px;color:#64748b;">${esc(dt)}</span>
            </div>
            <div style="font-weight:700;font-size:11.5px;margin-top:3px;color:#0f172a;">${esc(c.txLabel || c.category || '-')}</div>
            <div style="font-size:11px;color:#475569;margin-top:2px;">${esc(c.message || '')}</div>
            ${c.adminNote ? `<div style="margin-top:4px;font-size:11px;color:#0f766e;background:#ccfbf1;padding:4px 7px;border-radius:6px;"><b>Balasan Admin:</b> ${esc(c.adminNote)}</div>` : ''}
          </div>
        `;
      }).join('');
    } catch (_) {
      box.innerHTML = '<div style="color:#94a3b8;font-size:11.5px;">Belum bisa memuat riwayat komplain.</div>';
    }
  }

  // Integrasi panel Komplain Transaksi di dalam card Papan Monitoring Admin
  function ensureAdminComplaintBoard() {
    const monCard = document.getElementById('tmUserMonitorCard');
    if (!monCard || document.getElementById('tmAdminComplaintWrap')) return;
    const wrap = document.createElement('div');
    wrap.id = 'tmAdminComplaintWrap';
    wrap.style.cssText = 'background:#fef2f2;border:1.5px solid #fca5a5;border-radius:12px;padding:10px;margin-bottom:12px;';
    wrap.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">
        <div style="font-size:12.5px;font-weight:900;color:#991b1b;">🚨 Komplain Transaksi User <span id="tmAdmCmpBadge" style="background:#dc2626;color:#fff;font-size:10px;padding:1px 7px;border-radius:999px;margin-left:4px;">0</span></div>
        <button type="button" id="tmAdmCmpRefresh" style="background:#fff;color:#991b1b;border:1px solid #fca5a5;border-radius:8px;padding:3px 8px;font-size:11px;font-weight:800;cursor:pointer;">🔄 Muat</button>
      </div>
      <div id="tmAdmCmpList" style="font-size:11.5px;color:#7f1d1d;">Klik <b>🔄 Muat</b> untuk menampilkan komplain terbaru.</div>
    `;
    const firstLabel = monCard.querySelector('label');
    if (firstLabel) monCard.insertBefore(wrap, firstLabel);
    else monCard.appendChild(wrap);
    document.getElementById('tmAdmCmpRefresh').addEventListener('click', loadAdminComplaintsBoard);
    loadAdminComplaintsBoard();
  }

  async function loadAdminComplaintsBoard() {
    const listEl = document.getElementById('tmAdmCmpList');
    const badgeEl = document.getElementById('tmAdmCmpBadge');
    const db = getDb();
    if (!listEl || !db) return;
    listEl.innerHTML = '<div style="color:#7f1d1d;font-size:11.5px;">⏳ Memuat komplain...</div>';
    try {
      const snap = await db.collection('complaints').orderBy('createdAt', 'desc').limit(40).get();
      const list = snap.docs.map(d => ({ id: d.id, ...(d.data() || {}) }));
      const activeCount = list.filter(c => c.status !== 'Selesai').length;
      if (badgeEl) badgeEl.textContent = String(activeCount);
      const tabBadge = document.getElementById('tmAdmCntCmp');
      if (tabBadge) tabBadge.textContent = String(activeCount);
      if (list.length === 0) {
        listEl.innerHTML = '<div style="color:#15803d;font-size:11.5px;">✅ Belum ada komplain transaksi.</div>';
        return;
      }
      listEl.innerHTML = list.slice(0, 15).map(c => {
        const bg = c.status === 'Selesai' ? '#dcfce7' : (c.status === 'Sedang Dicek' ? '#fef3c7' : '#fee2e2');
        const fg = c.status === 'Selesai' ? '#15803d' : (c.status === 'Sedang Dicek' ? '#b45309' : '#b91c1c');
        const dt = c.createdAt ? new Date(c.createdAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-';
        return `
          <div style="background:#fff;border:1px solid #fecaca;border-radius:9px;padding:8px 9px;margin-bottom:6px;color:#0f172a;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <span style="font-weight:800;font-size:12px;">${esc(c.userName || '-')} <small style="color:#64748b;font-weight:600;">(${esc(c.userPhone || '-')})</small></span>
              <span style="font-size:10px;font-weight:800;padding:1px 7px;border-radius:999px;background:${bg};color:${fg};">${esc(c.status || 'Menunggu Cek')}</span>
            </div>
            <div style="font-size:11px;color:#991b1b;font-weight:700;margin-top:3px;">${esc(c.txLabel || c.category || '-')}</div>
            <div style="font-size:11px;color:#334155;margin-top:2px;"><b>${esc(c.category || '')}:</b> ${esc(c.message || '')}</div>
            <div style="font-size:10px;color:#64748b;margin-top:2px;">${esc(dt)}</div>
            ${c.adminNote ? `<div style="font-size:10.5px;color:#0f766e;background:#ccfbf1;padding:3px 6px;border-radius:6px;margin-top:3px;"><b>Catatan Admin:</b> ${esc(c.adminNote)}</div>` : ''}
            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px;">
              <button type="button" onclick="window.tmMonitorFocusUser('${esc(c.userId || '')}','${esc(c.userName || '')}')" style="background:#e0e7ff;color:#3730a3;border:none;border-radius:6px;padding:4px 8px;font-size:10.5px;font-weight:800;cursor:pointer;">🔎 Cek User Ini</button>
              ${c.status !== 'Sedang Dicek' && c.status !== 'Selesai' ? `<button type="button" onclick="window.tmUpdateComplaintStatus('${esc(c.id)}','Sedang Dicek')" style="background:#fef3c7;color:#92400e;border:none;border-radius:6px;padding:4px 8px;font-size:10.5px;font-weight:800;cursor:pointer;">⏳ Sedang Dicek</button>` : ''}
              ${c.status !== 'Selesai' ? `<button type="button" onclick="window.tmUpdateComplaintStatus('${esc(c.id)}','Selesai')" style="background:#dcfce7;color:#166534;border:none;border-radius:6px;padding:4px 8px;font-size:10.5px;font-weight:800;cursor:pointer;">✅ Selesai</button>` : ''}
            </div>
          </div>
        `;
      }).join('');
    } catch (e) {
      listEl.innerHTML = `<div style="color:#b91c1c;font-size:11.5px;">Gagal memuat komplain: ${esc((e && e.message) || e)}</div>`;
    }
  }

  global.tmMonitorFocusUser = function (uid, name) {
    const srch = document.getElementById('tmMonSearch');
    if (srch) srch.value = '';
    _lastMonUsersHash = '';
    populateMonitorUserSelect();
    const sel = document.getElementById('tmMonUserSelect');
    if (sel && uid) sel.value = uid;
    runUserMonitorQuery();
  };

  global.tmUpdateComplaintStatus = async function (cid, newStatus) {
    const db = getDb();
    if (!db || !cid) return;
    let note = '';
    if (newStatus === 'Selesai') {
      const inp = prompt('Catatan penyelesaian untuk user (opsional):', 'Sudah dicek & diselesaikan Admin.');
      if (inp === null) return;
      note = inp.trim();
    }
    try {
      const upd = { status: newStatus, updatedAt: Date.now() };
      if (newStatus === 'Selesai') { upd.adminNote = note; upd.resolvedAt = Date.now(); }
      await db.collection('complaints').doc(cid).update(upd);
      loadAdminComplaintsBoard();
    } catch (e) {
      alert('Gagal update status komplain: ' + ((e && e.message) || e));
    }
  };

  setInterval(() => {
    ensureUserComplaintButton();
    ensureAdminComplaintBoard();
  }, 1400);

  // =========================================================================
  // 4) FIX KONTRAS HEADER TABEL GELAP + SATUKAN PENCARIAN "Riwayat Transaksi & Komisi"
  // =========================================================================
  function ensureDarkTableHeaderContrast() {
    if (document.getElementById('tmDarkTableHeaderFix')) return;
    const st = document.createElement('style');
    st.id = 'tmDarkTableHeaderFix';
    st.textContent = `
      div[style*="rgba(15,23,42"] table th,
      div[style*="rgba(15, 23, 42"] table th,
      div[style*="#0f172a"] table th {
        background: #1e293b !important;
        color: #fde68a !important;
        border-bottom: 1.5px solid #475569 !important;
      }
      div[style*="rgba(15,23,42"] table td,
      div[style*="rgba(15, 23, 42"] table td {
        color: #f8fafc;
      }
    `;
    document.head.appendChild(st);
  }

  let _tmUniTimer = null;
  let _tmUniCache = null;
  let _tmUniCacheTs = 0;

  async function loadUnifiedMonitorSnapshot() {
    const db = getDb();
    if (!db) return null;
    if (_tmUniCache && (Date.now() - _tmUniCacheTs) < 60 * 1000) return _tmUniCache;
    const [ppobS, ewS, ordS, wrgS, trS, cmpS] = await Promise.all([
      db.collection('ppobOrders').orderBy('createdAt', 'desc').limit(150).get().catch(() => null),
      db.collection('ewalletOrders').orderBy('createdAt', 'desc').limit(100).get().catch(() => null),
      db.collection('orders').orderBy('createdAt', 'desc').limit(150).get().catch(() => null),
      db.collection('warungOrders').orderBy('createdAt', 'desc').limit(100).get().catch(() => null),
      db.collection('transfers').orderBy('createdAt', 'desc').limit(150).get().catch(() => null),
      db.collection('complaints').orderBy('createdAt', 'desc').limit(50).get().catch(() => null)
    ]);
    _tmUniCache = { ppobS, ewS, ordS, wrgS, trS, cmpS };
    _tmUniCacheTs = Date.now();
    return _tmUniCache;
  }

  function findMatchingUserIds(qLow) {
    const ids = new Set();
    const phones = new Set();
    if (typeof userList !== 'undefined' && Array.isArray(userList)) {
      userList.forEach(u => {
        const nm = String(u.name || '').toLowerCase();
        const ph = normPhoneSimple(u.phone || '');
        if (nm.includes(qLow) || (ph && ph.includes(qLow.replace(/[^0-9]/g, '') || '___'))) {
          ids.add(u.id);
          if (ph) phones.add(ph);
        }
      });
    }
    return { ids, phones };
  }

  async function renderUnifiedSearchInline(qRaw, box) {
    const q = String(qRaw || '').trim().toLowerCase();
    if (!q || q.length < 2) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }
    box.style.display = 'block';
    box.innerHTML = '<div style="font-size:11.5px;color:#cbd5e1;padding:6px 0;">⏳ Mencari semua transaksi (PPOB, e-Wallet, Non-PPOB, Warung, Transfer, Komplain)...</div>';
    try {
      const snap = await loadUnifiedMonitorSnapshot();
      if (!snap) { box.innerHTML = ''; return; }
      const { ids, phones } = findMatchingUserIds(q);
      const qDigits = q.replace(/[^0-9]/g, '');
      const hitText = (s) => String(s || '').toLowerCase().includes(q);
      const hitPhone = (p) => {
        const np = normPhoneSimple(p || '');
        if (!np) return false;
        return phones.has(np) || (qDigits.length >= 4 && np.includes(qDigits));
      };
      const out = [];

      if (snap.ppobS) {
        snap.ppobS.docs.forEach(d => {
          const x = d.data() || {};
          if (!ids.has(x.userId) && !hitText(x.userName) && !hitPhone(x.userPhone) && !hitPhone(x.targetNumber) && !hitText(x.productName)) return;
          out.push({
            ts: Number(x.completedAt || x.createdAt || 0),
            cat: 'PPOB', bg: '#1d4ed8',
            who: x.userName || '-',
            title: `${x.productName || (x.type === 'pln' ? 'Token PLN' : 'Pulsa')} • ${x.targetNumber || '-'}`,
            amt: fmtRp(x.harga || 0),
            st: x.status || '-',
            sub: x.totalKomisiDistributed ? `Komisi Chain: ${fmtRp(x.totalKomisiDistributed)}` : ''
          });
        });
      }
      if (snap.ewS) {
        snap.ewS.docs.forEach(d => {
          const x = d.data() || {};
          if (!ids.has(x.userId) && !hitText(x.userName) && !hitPhone(x.userPhone) && !hitPhone(x.targetNumber)) return;
          out.push({
            ts: Number(x.completedAt || x.createdAt || 0),
            cat: 'e-Wallet', bg: '#0e7490',
            who: x.userName || '-',
            title: `${x.provider || 'e-Wallet'} • ${x.targetNumber || '-'}`,
            amt: fmtRp(x.totalCharge || x.harga || x.nominal || 0),
            st: x.status || '-',
            sub: ''
          });
        });
      }
      if (snap.ordS) {
        snap.ordS.docs.forEach(d => {
          const x = d.data() || {};
          const items = Array.isArray(x.items) ? x.items.map(i => `${i.name || i.title || 'Produk'} ×${i.qty || 1}`).join(', ') : 'Non-PPOB';
          if (!ids.has(x.userId) && !hitText(x.userName) && !hitText(items)) return;
          out.push({
            ts: Number(x.createdAt || 0),
            cat: 'Non-PPOB', bg: '#6d28d9',
            who: x.userName || '-',
            title: items,
            amt: fmtRp(x.total || 0),
            st: x.status || 'Selesai',
            sub: x.voucherUsed ? `KSD: ${fmtRp(x.voucherUsed)}` : (x.komisiAfiliasiTotal ? `KL: ${fmtRp(x.komisiAfiliasiTotal)}` : '')
          });
        });
      }
      if (snap.wrgS) {
        snap.wrgS.docs.forEach(d => {
          const x = d.data() || {};
          if (!ids.has(x.buyerId) && !ids.has(x.userId) && !hitText(x.buyerName) && !hitPhone(x.buyerPhone) && !hitText(x.registrarName)) return;
          const items = Array.isArray(x.items) ? x.items.map(i => `${i.name || 'Produk'} ×${i.qty || 1}`).join(', ') : (x.orderCode || 'Warung Online');
          out.push({
            ts: Number(x.completedAt || x.createdAt || 0),
            cat: 'Warung', bg: '#c2410c',
            who: x.buyerName || '-',
            title: items,
            amt: fmtRp(x.totalBayar || 0),
            st: x.status || '-',
            sub: ''
          });
        });
      }
      if (snap.trS) {
        snap.trS.docs.forEach(d => {
          const x = d.data() || {};
          if (!ids.has(x.userId) && !ids.has(x.toUserId) && !ids.has(x.fromUserId) && !hitText(x.toUserName) && !hitText(x.fromUserName) && !hitText(x.ket)) return;
          const isSub = x.direction === 'sub' || Number(x.signedAmount) < 0;
          const lbl = x.walletLabel || x.type || 'Transfer';
          out.push({
            ts: Number(x.createdAt || 0),
            cat: 'Saldo/Trf', bg: isSub ? '#b91c1c' : '#15803d',
            who: x.toUserName || x.fromUserName || '-',
            title: `${lbl}${x.ket ? ' — ' + x.ket : ''}`,
            amt: `${isSub ? '-' : '+'}${fmtRp(x.amount || 0)}`,
            st: x.fromUserName === 'Admin' ? 'Manual Admin' : 'Selesai',
            sub: ''
          });
        });
      }
      if (snap.cmpS) {
        snap.cmpS.docs.forEach(d => {
          const x = d.data() || {};
          if (!ids.has(x.userId) && !hitText(x.userName) && !hitPhone(x.userPhone) && !hitText(x.txLabel)) return;
          out.push({
            ts: Number(x.createdAt || 0),
            cat: 'Komplain', bg: '#dc2626',
            who: x.userName || '-',
            title: `${x.category || 'Komplain'} • ${x.txLabel || '-'}`,
            amt: x.txAmount ? fmtRp(x.txAmount) : '-',
            st: x.status || 'Menunggu Cek',
            sub: x.message || ''
          });
        });
      }

      out.sort((a, b) => b.ts - a.ts);
      if (out.length === 0) {
        box.innerHTML = `<div style="font-size:11.5px;color:#fca5a5;padding:6px 0;">Tidak ditemukan transaksi apa pun untuk "<b>${esc(qRaw)}</b>".</div>`;
        return;
      }
      const rowsHtml = out.slice(0, 30).map(r => {
        const dt = r.ts ? new Date(r.ts).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-';
        return `
          <div style="background:#0f172a;border:1px solid #334155;border-radius:8px;padding:7px 9px;margin-bottom:5px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <span style="font-size:9.5px;font-weight:800;padding:1px 7px;border-radius:999px;background:${r.bg};color:#fff;">${esc(r.cat)}</span>
              <span style="font-size:10px;color:#94a3b8;">${esc(dt)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;gap:8px;margin-top:3px;">
              <div style="font-size:11.5px;color:#f8fafc;line-height:1.3;"><b>${esc(r.who)}</b> — ${esc(r.title)}</div>
              <div style="font-size:11.5px;font-weight:800;color:#fde68a;white-space:nowrap;">${esc(r.amt)}</div>
            </div>
            <div style="display:flex;justify-content:space-between;gap:6px;margin-top:2px;font-size:10.5px;color:#cbd5e1;">
              <span>${esc(r.sub)}</span>
              <span style="font-weight:700;color:#064e3b;">${esc(r.st)}</span>
            </div>
          </div>
        `;
      }).join('');
      box.innerHTML = `
        <div style="font-size:11.5px;font-weight:800;color:#fde68a;margin-bottom:6px;">📊 Hasil Terpadu (${out.length} data untuk "${esc(qRaw)}") — PPOB, Non-PPOB, Warung, Saldo &amp; Komplain:</div>
        <div style="max-height:300px;overflow-y:auto;">${rowsHtml}</div>
      `;
    } catch (err) {
      box.innerHTML = `<div style="font-size:11.5px;color:#fca5a5;">Gagal mencari: ${esc((err && err.message) || err)}</div>`;
    }
  }

  function hookUnifiedMonitoringSearch() {
    ensureDarkTableHeaderContrast();
    const inputs = document.querySelectorAll('input[placeholder*="Cari nama pembeli"]');
    inputs.forEach(inp => {
      if (inp.dataset.tmUnifiedBound) return;
      inp.dataset.tmUnifiedBound = '1';
      inp.placeholder = '🔍 Ketik nama / no HP (PPOB, Non-PPOB, Warung, Saldo & Komplain)...';
      const box = document.createElement('div');
      box.className = 'tm-unified-search-box';
      box.style.cssText = 'display:none;background:#020617;border:1px solid #475569;border-radius:10px;padding:8px 10px;margin:0 0 10px;';
      inp.parentNode.insertBefore(box, inp.nextSibling);
      inp.addEventListener('input', () => {
        clearTimeout(_tmUniTimer);
        const val = inp.value;
        _tmUniTimer = setTimeout(() => renderUnifiedSearchInline(val, box), 380);
      });
    });
  }

  ensureDarkTableHeaderContrast();
  hookUnifiedMonitoringSearch();
  setInterval(hookUnifiedMonitoringSearch, 1200);

  // Sembunyikan Papan Monitoring lama di halaman rekap supaya hanya ada 1 tempat (tombol melayang 🛡️ Admin)
  function hideOldInlineMonitoringBoard() {
    const oldEl = document.getElementById('adminMonitoringBoard');
    if (oldEl) {
      const card = oldEl.closest('.card') || oldEl;
      if (card.id !== 'tmUserMonitorCard' && !card.closest('#tmAdminPanelModal')) {
        card.style.display = 'none';
      }
    }
    if (!document.getElementById('tmHideOldMonStyle')) {
      const st = document.createElement('style');
      st.id = 'tmHideOldMonStyle';
      st.textContent = `
        #adminMonitoringBoard { display: none !important; }
      `;
      document.head.appendChild(st);
    }
  }
  hideOldInlineMonitoringBoard();
  setInterval(hideOldInlineMonitoringBoard, 800);

  // =========================================================================
  // 5) PINDAHKAN "Permintaan & Transaksi Masuk (Real-Time)" KE DALAM TAB MONITORING (TOMBOL MELAYANG ADMIN)
  // =========================================================================
  function moveLiveInboxIntoMonitoringTab() {
    const monHost = document.getElementById('tmAdmListMon');
    const inbox = document.getElementById('adminLiveInboxCard');
    if (!monHost || !inbox) return;
    if (inbox.parentNode !== monHost) {
      inbox.style.cssText = 'background:#f8fafc;color:#0f172a;border:1.5px solid #38bdf8;border-radius:12px;padding:10px;margin:0 0 12px 0;box-shadow:none;';
      const monCard = document.getElementById('tmUserMonitorCard');
      if (monCard && monCard.parentNode === monHost) {
        monHost.insertBefore(inbox, monCard);
      } else {
        monHost.appendChild(inbox);
      }
    }
  }
  setInterval(moveLiveInboxIntoMonitoringTab, 900);

  // =========================================================================
  // 6) KUNCI TOMBOL TRANSAKSI MANUAL SELAMA MASIH ADA YANG "Pending" (BELUM DI-ACC ADMIN)
  // =========================================================================
  (function initPendingTxGuard() {
    const inflight = new Set();

    async function hasPendingDoc(colName) {
      const db = getDb();
      if (!db || typeof currentUser === 'undefined' || !currentUser || !currentUser.id) return false;
      try {
        const snap = await db.collection(colName).where('userId', '==', currentUser.id).get();
        return snap.docs.some(d => {
          const st = String((d.data() || {}).status || '').trim().toLowerCase();
          return st === 'pending' || st === 'menunggu' || st === 'menunggu acc' || st === 'proses';
        });
      } catch (_) {
        return false;
      }
    }

    function showGuardAlert(msgId, text) {
      if (msgId && typeof global.log === 'function') {
        try { global.log(text, msgId); return; } catch (_) {}
      }
      const el = msgId ? document.getElementById(msgId) : null;
      if (el) {
        el.innerHTML = `<div style="margin-top:8px;padding:8px 10px;border-radius:8px;background:#fef3c7;color:#92400e;border:1px solid #f59e0b;font-size:12px;font-weight:700;">${text}</div>`;
        return;
      }
      try { alert(text.replace(/<[^>]+>/g, '')); } catch (_) {}
    }

    function wrapSubmit(fnName, colName, msgIdResolver, label) {
      if (typeof global[fnName] !== 'function' || global['_tmGuard_' + fnName]) return;
      global['_tmGuard_' + fnName] = true;
      const _orig = global[fnName];
      global[fnName] = async function () {
        const msgId = typeof msgIdResolver === 'function' ? msgIdResolver.apply(this, arguments) : msgIdResolver;
        if (inflight.has(fnName)) {
          showGuardAlert(msgId, `⏳ Permintaan <b>${label}</b> sedang dikirim, mohon tunggu...`);
          return;
        }
        inflight.add(fnName);
        try {
          const stillPending = await hasPendingDoc(colName);
          if (stillPending) {
            showGuardAlert(msgId, `🔒 Anda masih punya transaksi <b>${label}</b> yang <b>menunggu ACC Admin</b>. Tunggu sampai selesai diproses sebelum menekan transaksi baru.`);
            return;
          }
          return await _orig.apply(this, arguments);
        } finally {
          setTimeout(() => inflight.delete(fnName), 1200);
        }
      };
    }

    function bindAllGuards() {
      wrapSubmit('ajukanPpob', 'ppobOrders', (type) => (type === 'pln' ? 'plnMsg' : (type === 'data' ? 'dataMsg' : 'pulsaMsg')), 'Pulsa / Data / Token PLN');
      wrapSubmit('ajukanEwallet', 'ewalletOrders', 'ewalletMsg', 'Top Up e-Wallet');
      wrapSubmit('ajukanTopupQris', 'topups', 'topupMsg', 'Top Up QRIS');
      wrapSubmit('ajukanPenarikan', 'withdrawals', 'tarikMsg', 'Penarikan Saldo');
    }
    bindAllGuards();
    setInterval(bindAllGuards, 1200);
  })();

  // =========================================================================
  // 7) NOTIFIKASI SUARA + GETAR REAL-TIME (Transaksi & Komplain Baru untuk Admin)
  // =========================================================================
  (function initAdminSoundNotifications() {
    let audioCtx = null;
    function unlockAudio() {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!audioCtx) audioCtx = new AC();
        if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      } catch (_) {}
    }
    document.addEventListener('click', unlockAudio, { passive: true });
    document.addEventListener('touchstart', unlockAudio, { passive: true });

    function playChime(isAlert) {
      try {
        unlockAudio();
        if (navigator.vibrate) {
          navigator.vibrate(isAlert ? [180, 90, 180, 90, 220] : [120, 70, 140]);
        }
        if (!audioCtx) return;
        const now = audioCtx.currentTime;
        const notes = isAlert
          ? [{ f: 880, t: 0, d: 0.16 }, { f: 1174, t: 0.18, d: 0.16 }, { f: 880, t: 0.36, d: 0.22 }]
          : [{ f: 659.25, t: 0, d: 0.16 }, { f: 987.77, t: 0.18, d: 0.24 }];
        notes.forEach(n => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = isAlert ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(n.f, now + n.t);
          gain.gain.setValueAtTime(0.001, now + n.t);
          gain.gain.exponentialRampToValueAtTime(0.28, now + n.t + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + n.t + n.d);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(now + n.t);
          osc.stop(now + n.t + n.d + 0.02);
        });
      } catch (_) {}
    }
    global.tmPlayNotifSound = playChime;

    function isAdminViewActive() {
      const pa = document.getElementById('pageAdmin');
      return !!(pa && !pa.classList.contains('hidden')) || (typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'admin');
    }

    let listenersActive = false;
    function startSoundListeners() {
      if (listenersActive || !isAdminViewActive()) return;
      const db = getDb();
      if (!db) return;
      listenersActive = true;

      const MAX_SOUND_AGE_MS = 10 * 60 * 1000;
      const listenerStartMs = Date.now();
      const parseTs = (v) => {
        if (!v) return 0;
        if (typeof v === 'number') return v;
        if (typeof v === 'object' && typeof v.toMillis === 'function') return v.toMillis();
        const p = Date.parse(String(v));
        return Number.isFinite(p) ? p : 0;
      };
      const isFresh = (d) => {
        const ts = parseTs(d && (d.createdAt || d.timestamp || d.paidAt));
        if (!ts) return false;
        return ts >= (listenerStartMs - MAX_SOUND_AGE_MS) && (Date.now() - ts) <= MAX_SOUND_AGE_MS;
      };

      const watchCol = (colName, isAlert, isQualifying) => {
        let initialDone = false;
        const seenKey = 'tm_sound_seen_' + colName;
        let seen = new Set();
        try { seen = new Set(JSON.parse(localStorage.getItem(seenKey) || '[]')); } catch (_) {}
        const saveSeen = () => {
          try { localStorage.setItem(seenKey, JSON.stringify(Array.from(seen).slice(-120))); } catch (_) {}
        };
        try {
          db.collection(colName).orderBy('createdAt', 'desc').limit(8).onSnapshot(snap => {
            const fromCache = !!(snap.metadata && snap.metadata.fromCache);
            let hasNew = false;
            let changed = false;
            snap.docs.forEach(d => {
              const data = d.data() || {};
              if (!isQualifying(data)) return;
              if (!seen.has(d.id)) {
                seen.add(d.id);
                changed = true;
                if (initialDone && !fromCache && isFresh(data)) hasNew = true;
              }
            });
            if (changed) saveSeen();
            if (initialDone && !fromCache && hasNew) playChime(isAlert);
            if (!fromCache) initialDone = true;
          }, () => {});
        } catch (_) {}
      };

      const isPending = (d) => {
        const s = String(d.status || '').trim().toLowerCase();
        return s === 'pending' || s === 'menunggu' || s === 'menunggu cek' || s === 'menunggu acc';
      };

      // Komplain (bunyi 3x segitiga — prioritas tinggi)
      watchCol('complaints', true, isPending);
      // Transaksi manual masuk (bunyi 2x lonceng)
      watchCol('ppobOrders', false, isPending);
      watchCol('ewalletOrders', false, isPending);
      watchCol('topups', false, isPending);
      watchCol('withdrawals', false, isPending);
      watchCol('directBankOrders', false, isPending);
      watchCol('warungProductSubmissions', false, isPending);
    }

    startSoundListeners();
    setInterval(startSoundListeners, 2000);
  })();

  // =========================================================================
  // 8) HAPUS PROGRAM & TOMBOL "Warung Modern Afiliatte" + "Kelola Warung & Rekap Agen"
  //    Ubah semua user eks-Warung Afiliatte menjadi AFILIATOR (role: 'user')
  // =========================================================================
  (function initRetireWarungAfiliatte() {
    if (!document.getElementById('tmRetireWarungAfilStyle')) {
      const st = document.createElement('style');
      st.id = 'tmRetireWarungAfilStyle';
      st.textContent = `
        #roleBtnStockist,
        button[data-tab="tabWarungDesa"],
        #btnTabAgenWarung,
        button[data-tab="tabAgenWarung"],
        #tabWarungDesa,
        #tabAgenWarung,
        button[data-tab="tabAdminWarung"],
        #tabAdminWarung,
        select#regRole option[value="stockist"],
        select#admEditUserRole option[value="stockist"] {
          display: none !important;
        }
        #roleBtnUser {
          width: 100% !important;
          flex: 1 1 100% !important;
        }
      `;
      document.head.appendChild(st);
    }

    // Override label peran agar semua eks-stockist tampil sebagai Afiliator
    if (typeof global.roleDisplayLabel === 'function' && !global._tmRoleLabelRetireWrapped) {
      global._tmRoleLabelRetireWrapped = true;
      const _origRoleLbl = global.roleDisplayLabel;
      global.roleDisplayLabel = function (role) {
        if (role === 'stockist') return 'Afiliator';
        if (role === 'user') return 'Afiliator';
        return _origRoleLbl.apply(this, arguments);
      };
    }

    // Pastikan tidak ada user yang terjebak di mode login 'stockist'
    function enforceUserLoginRole() {
      try {
        if (typeof loginRole !== 'undefined' && loginRole === 'stockist' && typeof global.pilihRole === 'function') {
          global.pilihRole('user');
        }
      } catch (_) {}
      // Jika tab lama sedang terbuka, kembalikan ke tab awal
      try {
        const tw = document.getElementById('tabWarungDesa');
        const ta = document.getElementById('tabAgenWarung');
        const taw = document.getElementById('tabAdminWarung');
        if ((tw && !tw.classList.contains('hidden')) || (ta && !ta.classList.contains('hidden'))) {
          if (typeof global.switchTab === 'function') global.switchTab('tabBelanja');
        } else if (taw && !taw.classList.contains('hidden')) {
          if (typeof global.switchTab === 'function') global.switchTab('tabAdminProduk');
        }
      } catch (_) {}
    }

    // Ganti teks label "AGEN WARUNG MODERN AFILIATTE" / "Warung Modern Afiliatte" yang masih tampil di badge/teks
    function rewriteLegacyRoleBadges() {
      const selectors = ['#userRoleBadge', '.role-badge', '#adminUserTable td', '.luxury-header-badge'];
      selectors.forEach(sel => {
        document.querySelectorAll(sel).forEach(el => {
          const txt = el.textContent || '';
          if (/warung\s+modern\s+afiliat+e/i.test(txt)) {
            el.textContent = txt.replace(/agen\s+warung\s+modern\s+afiliat+e/ig, 'AFILIATOR').replace(/warung\s+modern\s+afiliat+e/ig, 'AFILIATOR');
          }
        });
      });
    }

    // Auto-migrasi akun eks-'stockist' menjadi 'user' (Afiliator) di Firestore saat Admin membuka halaman atau user login
    let _stockistMigrated = false;
    async function migrateStockistUsersToAfiliator() {
      if (_stockistMigrated) return;
      const db = getDb();
      if (!db) return;
      const isAdm = (typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'admin');
      if (isAdm) {
        _stockistMigrated = true;
        try {
          const snap = await db.collection('users').where('role', '==', 'stockist').get();
          for (const d of snap.docs) {
            await db.collection('users').doc(d.id).update({ role: 'user', prevRole: 'stockist' });
          }
          if (!snap.empty && typeof global.loadAdmin === 'function') {
            await global.loadAdmin();
          }
        } catch (_) {}
      } else if (typeof currentUser !== 'undefined' && currentUser && currentUser.id && currentUser.role === 'stockist') {
        _stockistMigrated = true;
        try {
          await db.collection('users').doc(currentUser.id).update({ role: 'user', prevRole: 'stockist' });
          currentUser.role = 'user';
          currentUser.prevRole = 'stockist';
          if (typeof global.saveSession === 'function') global.saveSession(currentUser);
          rewriteLegacyRoleBadges();
        } catch (_) {}
      }
    }

    // Juga pastikan saat tombol "Masuk Sekarang" ditekan oleh nomor eks-stockist, role-nya otomatis diubah ke 'user' sebelum login cek role
    function hookLoginForLegacyStockist() {
      if (typeof global.loginOrRegister === 'function' && !global._tmLoginStockistHooked) {
        global._tmLoginStockistHooked = true;
        const _origLogin = global.loginOrRegister;
        global.loginOrRegister = async function () {
          try {
            const db = getDb();
            const phoneInp = document.getElementById('loginPhone');
            const raw = phoneInp ? String(phoneInp.value || '').trim() : '';
            if (db && raw) {
              const norm = (typeof global.normalizePhone === 'function') ? global.normalizePhone(raw) : raw.replace(/[^0-9]/g, '');
              if (norm && norm.length >= 8) {
                const snap = await db.collection('users').where('phone', '==', norm).limit(1).get().catch(() => null);
                if (snap && !snap.empty && (snap.docs[0].data() || {}).role === 'stockist') {
                  await db.collection('users').doc(snap.docs[0].id).update({ role: 'user', prevRole: 'stockist' });
                }
              }
            }
          } catch (_) {}
          return _origLogin.apply(this, arguments);
        };
      }
    }

    enforceUserLoginRole();
    rewriteLegacyRoleBadges();
    hookLoginForLegacyStockist();
    migrateStockistUsersToAfiliator();
    setInterval(() => {
      enforceUserLoginRole();
      rewriteLegacyRoleBadges();
      hookLoginForLegacyStockist();
      migrateStockistUsersToAfiliator();
    }, 1200);
  })();

  // =========================================================================
  // 9) JAM OPERASIONAL PPOB SELAIN PULSA & PAKET DATA (Tutup 21:00 - 07:00 WIB)
  // =========================================================================
  (function initPpobOperationalHours() {
    const MSG = 'Silahkan transaksi pada jam 07:00 WIB s/d 21:00 WIB ya.';

    function getWibHour() {
      const nowUtc = Date.now() + new Date().getTimezoneOffset() * 60000;
      return new Date(nowUtc + 7 * 3600000).getHours();
    }
    function isClosedWib() {
      const h = getWibHour();
      return h >= 21 || h < 7;
    }

    function showClosedNotice(msgId) {
      if (msgId) {
        const el = document.getElementById(msgId);
        if (el) {
          el.innerHTML = `<div style="margin-top:8px;padding:9px 11px;border-radius:9px;background:#fef3c7;color:#92400e;border:1.5px solid #f59e0b;font-size:12.5px;font-weight:800;">🌙 ${MSG}</div>`;
        }
      }
      try { alert(MSG); } catch (_) {}
    }

    // Intercept klik tombol kirim & kartu layanan PPOB selain Pulsa & Paket Data
    document.addEventListener('click', (ev) => {
      if (!isClosedWib()) return;
      const btn = ev.target && ev.target.closest ? ev.target.closest('button, .ppob-tile, [onclick]') : null;
      if (!btn) return;
      const id = btn.id || '';
      const oc = btn.getAttribute('onclick') || '';
      const txt = (btn.textContent || '').trim();

      // Jangan pernah blokir Pulsa & Paket Data
      if (/pulsa|paket\s*data|data\b/i.test(txt) && !/pln|token|tagihan|wifi|bulanan|e-?wallet|ovo|dana|gopay|shopeepay|linkaja/i.test(txt)) {
        return;
      }
      if (/ajukanPpob\(['"](pulsa|data)['"]\)/i.test(oc)) return;

      const isRestrictedBtn =
        id === 'btnCekTagihanPasca' ||
        /ajukanPpob\(['"]pln['"]\)/i.test(oc) ||
        /ajukanEwallet/i.test(oc) ||
        /openTagihanPanel|openEwalletPanel|selectTagihanType/i.test(oc) ||
        (/openPpob|pilihPpob|switchPpob/i.test(oc) && /pln|token|ewallet|tagihan|wifi/i.test(oc));

      if (isRestrictedBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        const msgId = id === 'btnCekTagihanPasca'
          ? 'tagihanMsg'
          : (/ajukanEwallet/i.test(oc) ? 'ewalletMsg' : 'plnMsg');
        showClosedNotice(msgId);
      }
    }, true);

    // Wrap langsung fungsi global agar tetap aman jika dipanggil dari script lain
    function wrapHours() {
      if (typeof global.ajukanPpob === 'function' && !global._tmHoursPpobWrapped) {
        global._tmHoursPpobWrapped = true;
        const _orig = global.ajukanPpob;
        global.ajukanPpob = async function (type) {
          if (type !== 'pulsa' && type !== 'data' && isClosedWib()) {
            showClosedNotice(type === 'pln' ? 'plnMsg' : '');
            return;
          }
          return _orig.apply(this, arguments);
        };
      }
      if (typeof global.ajukanEwallet === 'function' && !global._tmHoursEwWrapped) {
        global._tmHoursEwWrapped = true;
        const _origEw = global.ajukanEwallet;
        global.ajukanEwallet = async function () {
          if (isClosedWib()) {
            showClosedNotice('ewalletMsg');
            return;
          }
          return _origEw.apply(this, arguments);
        };
      }
    }

    // Visual penanda saat tutup (tetap bisa diklik agar pesan jam layanan muncul)
    function updateVisualState() {
      const closed = isClosedWib();
      const targets = document.querySelectorAll('#btnCekTagihanPasca, button[onclick*="ajukanPpob(\'pln\')"], button[onclick*="ajukanEwallet"]');
      targets.forEach(el => {
        if (closed) {
          el.style.opacity = '0.62';
          el.style.filter = 'grayscale(0.35)';
          el.title = MSG;
        } else {
          el.style.opacity = '';
          el.style.filter = '';
          el.title = '';
        }
      });
      let banner = document.getElementById('tmPpobNightBanner');
      const ppobTab = document.getElementById('tabPpob') || document.getElementById('cardTagihanPasca');
      if (closed && ppobTab) {
        if (!banner) {
          banner = document.createElement('div');
          banner.id = 'tmPpobNightBanner';
          banner.style.cssText = 'background:linear-gradient(135deg,#0f172a,#1e3a8a);color:#fde68a;border:1.5px solid #f59e0b;border-radius:10px;padding:9px 12px;margin:8px 0;font-size:12px;font-weight:800;text-align:center;';
          banner.textContent = '🌙 Layanan PPOB selain Pulsa & Paket Data tutup sementara (21:00–07:00 WIB). ' + MSG;
          const host = document.getElementById('tabPpob') || document.body;
          if (host.firstChild) host.insertBefore(banner, host.firstChild);
          else host.appendChild(banner);
        }
        banner.style.display = 'block';
      } else if (banner) {
        banner.style.display = 'none';
      }
    }

    wrapHours();
    updateVisualState();
    setInterval(() => {
      wrapHours();
      updateVisualState();
    }, 30000);
  })();

  // =========================================================================
  // 10) FOLLOW-UP TRANSAKSI CHAIN DI BAWAH USER (di tab History Transaksi Lengkap)
  // =========================================================================
  (function initUserChainFollowUp() {
    let _fuUsersCache = [];
    let _fuUsersTs = 0;
    let _fuDownline = [];
    let _fuLoading = false;

    function toWaUrl(phone, text) {
      let d = String(phone || '').replace(/[^0-9]/g, '');
      if (d.startsWith('0')) d = '62' + d.slice(1);
      if (!d.startsWith('62')) d = '62' + d;
      return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
    }

    function ensureCard() {
      const tab = document.getElementById('tabHistoryTransaksi');
      if (!tab || document.getElementById('tmChainFollowUpCard')) return;
      const card = document.createElement('div');
      card.className = 'card';
      card.id = 'tmChainFollowUpCard';
      card.style.cssText = 'margin-top:12px;border:1.5px solid #38bdf8;background:linear-gradient(180deg,#f0f9ff 0%,#ffffff 100%);';
      card.innerHTML = `
        <h2 style="margin:0 0 4px;font-size:16px;color:#0f172a;border:none;padding:0;">👥 Follow-Up Transaksi Chain di Bawah Anda</h2>
        <p style="font-size:12px;color:#475569;margin:0 0 10px;line-height:1.4;">Pantau transaksi afiliator di chain bawah Anda (Chain 1–7) untuk memudahkan follow up ramah &amp; pendampingan.</p>
        <label for="tmFuSearch" style="display:block;font-size:12px;font-weight:700;color:#0f172a;">Cari Nama / No HP Afiliator</label>
        <input id="tmFuSearch" type="text" placeholder="Ketik nama atau no HP afiliator binaan..." style="width:100%;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;margin-top:3px;font-size:12.5px;box-sizing:border-box;">
        <label for="tmFuSelect" style="display:block;font-size:12px;font-weight:700;color:#0f172a;margin-top:8px;">Pilih Afiliator di Chain Bawah Anda</label>
        <select id="tmFuSelect" style="width:100%;padding:8px 10px;border:1.5px solid #0284c7;border-radius:8px;background:#fff;color:#0f172a;font-size:12.5px;margin-top:3px;">
          <option value="">⏳ Klik "Muat Daftar Chain"...</option>
        </select>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">
          <div>
            <label for="tmFuFrom" style="display:block;font-size:11px;font-weight:700;color:#334155;">Dari Tanggal</label>
            <input id="tmFuFrom" type="date" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px;font-size:12px;box-sizing:border-box;">
          </div>
          <div>
            <label for="tmFuTo" style="display:block;font-size:11px;font-weight:700;color:#334155;">Sampai Tanggal</label>
            <input id="tmFuTo" type="date" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px;margin-top:2px;font-size:12px;box-sizing:border-box;">
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
          <button type="button" id="tmFuToday" style="padding:4px 10px;font-size:11px;background:#e2e8f0;color:#0f172a;border:none;border-radius:999px;font-weight:700;cursor:pointer;">Hari Ini</button>
          <button type="button" id="tmFu7d" style="padding:4px 10px;font-size:11px;background:#e2e8f0;color:#0f172a;border:none;border-radius:999px;font-weight:700;cursor:pointer;">7 Hari</button>
          <button type="button" id="tmFuAll" style="padding:4px 10px;font-size:11px;background:#e2e8f0;color:#0f172a;border:none;border-radius:999px;font-weight:700;cursor:pointer;">Semua</button>
          <button type="button" id="tmFuRefreshList" style="padding:4px 10px;font-size:11px;background:#e0f2fe;color:#0369a1;border:none;border-radius:999px;font-weight:800;cursor:pointer;">🔄 Muat Daftar Chain</button>
        </div>
        <button type="button" id="tmFuLoadBtn" style="margin-top:10px;width:100%;padding:10px;border:none;border-radius:10px;background:linear-gradient(135deg,#0284c7,#0f766e);color:#fff;font-weight:800;font-size:13px;cursor:pointer;">🔍 Lihat Transaksi Chain</button>
        <div id="tmFuResult" style="margin-top:10px;"></div>
      `;
      tab.appendChild(card);

      document.getElementById('tmFuSearch').addEventListener('input', renderDownlineOptions);
      document.getElementById('tmFuToday').addEventListener('click', () => {
        const t = new Date();
        const iso = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
        document.getElementById('tmFuFrom').value = iso;
        document.getElementById('tmFuTo').value = iso;
      });
      document.getElementById('tmFu7d').addEventListener('click', () => {
        const t = new Date();
        const d7 = new Date(t.getTime() - 6 * 86400000);
        const fmt = dt => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        document.getElementById('tmFuFrom').value = fmt(d7);
        document.getElementById('tmFuTo').value = fmt(t);
      });
      document.getElementById('tmFuAll').addEventListener('click', () => {
        document.getElementById('tmFuFrom').value = '';
        document.getElementById('tmFuTo').value = '';
      });
      document.getElementById('tmFuRefreshList').addEventListener('click', () => loadDownlineList(true));
      document.getElementById('tmFuLoadBtn').addEventListener('click', loadSelectedDownlineTx);
      document.getElementById('tmFuSelect').addEventListener('focus', () => { if (_fuDownline.length === 0) loadDownlineList(false); });
    }

    async function loadDownlineList(force) {
      if (_fuLoading) return;
      if (typeof currentUser === 'undefined' || !currentUser || !currentUser.id) return;
      const sel = document.getElementById('tmFuSelect');
      const db = getDb();
      if (!sel || !db) return;
      if (!force && _fuUsersCache.length > 0 && (Date.now() - _fuUsersTs) < 10 * 60 * 1000) {
        computeDownline();
        renderDownlineOptions();
        return;
      }
      _fuLoading = true;
      sel.innerHTML = '<option value="">⏳ Memuat afiliator chain bawah Anda...</option>';
      try {
        const snap = await db.collection('users').limit(250).get();
        _fuUsersCache = snap.docs.map(d => {
          const x = d.data() || {};
          return {
            id: d.id,
            name: x.name || x.nama || '-',
            phone: x.phone || '',
            parentId: String(x.parentId || '').trim(),
            registeredBy: String(x.registeredBy || '').trim()
          };
        });
        _fuUsersTs = Date.now();
        computeDownline();
        renderDownlineOptions();
      } catch (_) {
        sel.innerHTML = '<option value="">Gagal memuat daftar chain. Coba lagi.</option>';
      } finally {
        _fuLoading = false;
      }
    }

    function computeDownline() {
      const myId = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.id : '';
      if (!myId) { _fuDownline = []; return; }
      const depthMap = new Map();
      const queue = [{ id: myId, d: 0 }];
      while (queue.length > 0) {
        const cur = queue.shift();
        if (cur.d >= 7) continue;
        _fuUsersCache.forEach(u => {
          if (u.id === myId || depthMap.has(u.id)) return;
          if (u.parentId === cur.id || (cur.d === 0 && u.registeredBy === cur.id)) {
            depthMap.set(u.id, { ...u, chain: cur.d + 1 });
            queue.push({ id: u.id, d: cur.d + 1 });
          }
        });
      }
      _fuDownline = Array.from(depthMap.values()).sort((a, b) => a.chain - b.chain || String(a.name).localeCompare(String(b.name)));
    }

    function renderDownlineOptions() {
      const sel = document.getElementById('tmFuSelect');
      if (!sel) return;
      const q = (document.getElementById('tmFuSearch')?.value || '').trim().toLowerCase();
      if (_fuDownline.length === 0) {
        sel.innerHTML = '<option value="">— Belum ada afiliator di chain bawah Anda —</option>';
        return;
      }
      const list = _fuDownline.filter(u => !q || String(u.name).toLowerCase().includes(q) || String(u.phone).toLowerCase().includes(q));
      if (list.length === 0) {
        sel.innerHTML = '<option value="">— Tidak cocok dengan pencarian —</option>';
        return;
      }
      const prev = sel.value;
      sel.innerHTML = list
        .map(u => `<option value="${esc(u.id)}">${esc(u.name)} (${esc(u.phone || '-')}) — Chain ${u.chain}</option>`)
        .join('');
      if (prev && list.some(u => u.id === prev)) sel.value = prev;
    }

    async function loadSelectedDownlineTx() {
      const sel = document.getElementById('tmFuSelect');
      const resEl = document.getElementById('tmFuResult');
      const db = getDb();
      if (!sel || !resEl || !db) return;
      const uid = String(sel.value || '').trim();
      if (!uid) {
        await loadDownlineList(false);
        return;
      }
      const target = _fuDownline.find(u => u.id === uid);
      if (!target) return;
      const f = (document.getElementById('tmFuFrom')?.value || '').trim();
      const t = (document.getElementById('tmFuTo')?.value || '').trim();
      const startTs = f ? new Date(f + 'T00:00:00').getTime() : 0;
      const endTs = t ? new Date(t + 'T23:59:59.999').getTime() : Infinity;
      const inRange = ts => { const n = Number(ts || 0); return n >= startTs && n <= endTs; };
      const targetPh = normPhoneSimple(target.phone || '');

      resEl.innerHTML = '<div style="text-align:center;font-size:12px;color:#475569;padding:10px;">⏳ Memuat riwayat transaksi...</div>';
      try {
        const [ppobS, ewS, ordS, wrgS] = await Promise.all([
          db.collection('ppobOrders').orderBy('createdAt', 'desc').limit(120).get().catch(() => null),
          db.collection('ewalletOrders').orderBy('createdAt', 'desc').limit(80).get().catch(() => null),
          db.collection('orders').orderBy('createdAt', 'desc').limit(120).get().catch(() => null),
          db.collection('warungOrders').orderBy('createdAt', 'desc').limit(80).get().catch(() => null)
        ]);
        const rows = [];
        let totalBelanja = 0;

        if (ppobS) ppobS.docs.forEach(d => {
          const x = d.data() || {};
          if (x.userId !== uid && (!targetPh || normPhoneSimple(x.userPhone) !== targetPh)) return;
          const ts = Number(x.completedAt || x.createdAt || 0);
          if (!inRange(ts)) return;
          const amt = Number(x.harga || 0);
          if (x.status === 'Berhasil') totalBelanja += amt;
          rows.push({ ts, cat: 'PPOB', bg: '#dbeafe', fg: '#1d4ed8', title: `${x.productName || 'Pulsa/Token'}`, amt: fmtRp(amt), st: x.status || '-' });
        });
        if (ewS) ewS.docs.forEach(d => {
          const x = d.data() || {};
          if (x.userId !== uid && (!targetPh || normPhoneSimple(x.userPhone) !== targetPh)) return;
          const ts = Number(x.completedAt || x.createdAt || 0);
          if (!inRange(ts)) return;
          const amt = Number(x.totalCharge || x.nominal || 0);
          if (x.status === 'Berhasil') totalBelanja += amt;
          rows.push({ ts, cat: 'e-Wallet', bg: '#cffafe', fg: '#0e7490', title: `${x.provider || 'e-Wallet'}`, amt: fmtRp(amt), st: x.status || '-' });
        });
        if (ordS) ordS.docs.forEach(d => {
          const x = d.data() || {};
          if (x.userId !== uid) return;
          const ts = Number(x.createdAt || 0);
          if (!inRange(ts)) return;
          const amt = Number(x.total || 0);
          totalBelanja += amt;
          const items = Array.isArray(x.items) ? x.items.map(i => `${i.name || i.title || 'Produk'} ×${i.qty || 1}`).join(', ') : (x.productName || 'Produk Non-PPOB');
          rows.push({ ts, cat: 'Non-PPOB', bg: '#ede9fe', fg: '#6d28d9', title: items, amt: fmtRp(amt), st: x.status || 'Berhasil' });
        });
        if (wrgS) wrgS.docs.forEach(d => {
          const x = d.data() || {};
          if (x.buyerId !== uid && x.userId !== uid && (!targetPh || normPhoneSimple(x.buyerPhone) !== targetPh)) return;
          const ts = Number(x.completedAt || x.createdAt || 0);
          if (!inRange(ts)) return;
          const amt = Number(x.totalBayar || 0);
          if (x.status !== 'DIBATALKAN_REFUND') totalBelanja += amt;
          const items = Array.isArray(x.items) ? x.items.map(i => `${i.name || 'Produk'} ×${i.qty || 1}`).join(', ') : 'Warung Online';
          rows.push({ ts, cat: 'Warung Online', bg: '#ffedd5', fg: '#c2410c', title: items, amt: fmtRp(amt), st: x.status || '-' });
        });

        rows.sort((a, b) => b.ts - a.ts);
        const myName = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || 'Saya';
        const waDraft = rows.length === 0
          ? `Halo ${target.name}, apa kabar? Ini ${myName} dari Toko Modern. Kalau ada produk PPOB/herbal/aplikasi yang mau dicek atau butuh dibantu panduannya, kabari saja ya.`
          : `Halo ${target.name}, terima kasih sudah aktif transaksi di Toko Modern! Kalau ada kendala atau mau info produk lainnya, kabari ${myName} ya.`;
        const waBtn = target.phone
          ? `<a href="${toWaUrl(target.phone, waDraft)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:5px;background:#16a34a;color:#fff;text-decoration:none;padding:6px 12px;border-radius:8px;font-size:11.5px;font-weight:800;margin-top:6px;">💬 Follow Up via WA</a>`
          : '';

        const headerHtml = `
          <div style="background:#ffffff;color:#0f172a;border:1.5px solid #cbd5e1;border-left:4px solid #1b3b7a;border-radius:10px;padding:10px 12px;margin-bottom:8px;box-shadow:0 2px 6px rgba(15,23,42,0.06);">
            <div style="font-size:13px;font-weight:800;color:#1b3b7a;">${esc(target.name)} <span style="font-weight:700;color:#b45309;">(Chain ${target.chain})</span></div>
            <div style="font-size:12px;color:#334155;margin-top:3px;">Total Transaksi: <b style="color:#0f172a;">${rows.length}</b> • Nilai Belanja: <b style="color:#0f172a;">${fmtRp(totalBelanja)}</b></div>
            ${waBtn}
          </div>
        `;
        if (rows.length === 0) {
          resEl.innerHTML = headerHtml + `<div style="font-size:12px;color:#64748b;text-align:center;padding:10px;background:#f8fafc;border-radius:8px;">Belum ada transaksi pada rentang tanggal ini — cocok untuk disapa &amp; dipandu ramah.</div>`;
          return;
        }
        const listHtml = rows.slice(0, 30).map(r => {
          const dt = r.ts ? new Date(r.ts).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-';
          return `
            <div style="border:1px solid #e2e8f0;border-radius:9px;padding:7px 9px;margin-bottom:5px;background:#fff;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="font-size:10px;font-weight:800;padding:1px 7px;border-radius:999px;background:${r.bg};color:${r.fg};">${esc(r.cat)}</span>
                <span style="font-size:10px;color:#64748b;">${esc(dt)}</span>
              </div>
              <div style="display:flex;justify-content:space-between;gap:8px;margin-top:3px;font-size:12px;">
                <span style="font-weight:700;color:#0f172a;">${esc(r.title)}</span>
                <span style="font-weight:800;color:#0f172a;white-space:nowrap;">${esc(r.amt)}</span>
              </div>
              <div style="font-size:10.5px;color:#475569;margin-top:2px;text-align:right;font-weight:700;">${esc(r.st)}</div>
            </div>
          `;
        }).join('');
        resEl.innerHTML = headerHtml + `<div style="max-height:320px;overflow-y:auto;">${listHtml}</div>`;
      } catch (err) {
        resEl.innerHTML = `<div style="color:#b91c1c;font-size:12px;">Gagal memuat transaksi: ${esc((err && err.message) || err)}</div>`;
      }
    }

    ensureCard();
    setInterval(() => {
      ensureCard();
      const tab = document.getElementById('tabHistoryTransaksi');
      if (tab && !tab.classList.contains('hidden') && _fuDownline.length === 0 && !_fuLoading && _fuUsersCache.length === 0) {
        loadDownlineList(false);
      }
    }, 1500);
  })();


  /* =========================================================
     FIREBASE QUOTA GUARD (AUTO-LOCK SAAT QUOTA EXCEEDED)
     - Deteksi otomatis error resource-exhausted / Quota exceeded
       dari Firestore (get/onSnapshot/add/set/update/delete)
       maupun unhandledrejection.
     - Simpan status kunci di localStorage sampai jam reset harian
       Firestore (00:00 Pacific Time = 15:00 WIB musim dingin /
       14:00 WIB musim panas).
     - Blokir semua aksi transaksi & registrasi/daftar user baru
       saat kuota habis dan tampilkan informasi otomatis + hitung mundur.
     - Otomatis terbuka lagi begitu waktu reset tercapai.
     ========================================================= */
  (function initFirebaseQuotaGuard() {
    const LS_KEY = 'tm_firebase_quota_lock_v1';
    const BANNER_ID = 'tmQuotaLockBanner';
    const MODAL_ID = 'tmQuotaLockModal';
    let _patchedFirestore = false;
    let _wrappedFns = {};

    function isQuotaError(err) {
      if (!err) return false;
      const code = String(err.code || '').toLowerCase();
      const msg = String(err.message || err.toString() || '').toLowerCase();
      return (
        code === 'resource-exhausted' ||
        code.indexOf('resource-exhausted') >= 0 ||
        msg.indexOf('quota exceeded') >= 0 ||
        msg.indexOf('resource-exhausted') >= 0 ||
        msg.indexOf('resource exhausted') >= 0
      );
    }

    function getNextQuotaResetTs() {
      // Firestore Spark reset setiap pukul 00:00 America/Los_Angeles (PT)
      // Musim dingin (PST, Nov-Mar): 08:00 UTC = 15:00 WIB
      // Musim panas (PDT, Mar-Nov): 07:00 UTC = 14:00 WIB
      const now = new Date();
      try {
        const ptStr = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/Los_Angeles',
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit',
          hour12: false
        }).format(now);
        const m = ptStr.match(/(\d{2})\/(\d{2})\/(\d{4}),?\s+(\d{2}):(\d{2}):(\d{2})/);
        if (m) {
          const month = parseInt(m[1], 10);
          const day = parseInt(m[2], 10);
          const year = parseInt(m[3], 10);
          const hour = parseInt(m[4], 10) % 24;
          const min = parseInt(m[5], 10);
          const sec = parseInt(m[6], 10);
          // Hitung sisa detik menuju 00:00 PT berikutnya
          const elapsedSec = hour * 3600 + min * 60 + sec;
          const remainMs = Math.max(60000, (86400 - elapsedSec) * 1000 + 30000);
          return Date.now() + remainMs;
        }
      } catch (e) {}
      // Fallback UTC+7 -> pukul 15:00 WIB berikutnya
      const wibMs = Date.now() + 7 * 3600 * 1000;
      const wib = new Date(wibMs);
      let targetWib = Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate(), 15, 0, 30);
      if (wibMs >= targetWib) targetWib += 86400 * 1000;
      return targetWib - 7 * 3600 * 1000;
    }

    function formatWibTime(ts) {
      try {
        return new Date(ts).toLocaleString('id-ID', {
          timeZone: 'Asia/Jakarta',
          day: '2-digit', month: 'short',
          hour: '2-digit', minute: '2-digit'
        }).replace('.', ':') + ' WIB';
      } catch (e) {
        return '15:00 WIB';
      }
    }

    function formatCountdown(ts) {
      const diff = Math.max(0, Number(ts || 0) - Date.now());
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      if (h > 0) return `${h} jam ${m} menit lagi`;
      if (m > 0) return `${m} menit ${s} detik lagi`;
      return `${s} detik lagi`;
    }

    function getLock() {
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (!data || !data.lockedUntil) return null;
        if (Date.now() >= Number(data.lockedUntil)) {
          localStorage.removeItem(LS_KEY);
          removeBanner();
          return null;
        }
        return data;
      } catch (e) {
        return null;
      }
    }

    function setLock(customUntilTs, reasonText) {
      const until = customUntilTs || getNextQuotaResetTs();
      const data = {
        lockedUntil: until,
        detectedAt: Date.now(),
        reason: reasonText || 'quota-exceeded'
      };
      try { localStorage.setItem(LS_KEY, JSON.stringify(data)); } catch (e) {}
      renderBanner(data);
      return data;
    }

    function clearLock() {
      try { localStorage.removeItem(LS_KEY); } catch (e) {}
      removeBanner();
      const m = document.getElementById(MODAL_ID);
      if (m) m.style.display = 'none';
    }

    function removeBanner() {
      const b = document.getElementById(BANNER_ID);
      if (b && b.parentNode) b.parentNode.removeChild(b);
    }

    function renderBanner(lock) {
      if (!lock) { removeBanner(); return; }
      let b = document.getElementById(BANNER_ID);
      if (!b) {
        b = document.createElement('div');
        b.id = BANNER_ID;
        b.style.cssText = [
          'position:fixed', 'top:0', 'left:0', 'right:0', 'z-index:999999',
          'background:linear-gradient(90deg,#7f1d1d,#b91c1c,#991b1b)',
          'color:#fef2f2', 'padding:10px 14px', 'font-family:system-ui,-apple-system,sans-serif',
          'font-size:12px', 'line-height:1.4', 'box-shadow:0 4px 16px rgba(0,0,0,0.35)',
          'border-bottom:2px solid #fbbf24', 'display:flex', 'align-items:center',
          'justify-content:space-between', 'gap:10px'
        ].join(';');
        (document.body || document.documentElement).appendChild(b);
      }
      const jamPulih = formatWibTime(lock.lockedUntil);
      const sisa = formatCountdown(lock.lockedUntil);
      b.innerHTML =
        `<div style="flex:1;min-width:0;">` +
          `<div style="font-weight:900;color:#fde68a;font-size:12.5px;">⏸️ Kuota Harian Sistem Sedang Penuh</div>` +
          `<div>Transaksi &amp; registrasi link sementara dijeda. Otomatis pulih sekitar <b>${jamPulih}</b> (${sisa}).</div>` +
        `</div>` +
        `<button type="button" id="tmQuotaBannerDetailBtn" style="flex-shrink:0;background:#fde68a;color:#7f1d1d;border:none;border-radius:8px;padding:6px 10px;font-weight:800;font-size:11px;cursor:pointer;">Info</button>`;
      const btn = document.getElementById('tmQuotaBannerDetailBtn');
      if (btn) btn.onclick = () => showModal(lock, 'aktivitas ini');
    }

    function showModal(lock, actionLabel) {
      if (!lock) return;
      let m = document.getElementById(MODAL_ID);
      if (!m) {
        m = document.createElement('div');
        m.id = MODAL_ID;
        m.style.cssText = 'position:fixed;inset:0;z-index:1000000;background:rgba(15,23,42,0.72);display:none;align-items:center;justify-content:center;padding:16px;';
        (document.body || document.documentElement).appendChild(m);
      }
      const jamPulih = formatWibTime(lock.lockedUntil);
      const sisa = formatCountdown(lock.lockedUntil);
      const isAdm = (typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'admin');
      m.innerHTML = `
        <div style="background:#0f172a;color:#f8fafc;border:2px solid #fbbf24;border-radius:16px;max-width:380px;width:100%;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,0.5);font-family:system-ui,-apple-system,sans-serif;text-align:center;">
          <div style="font-size:36px;line-height:1;">⏳</div>
          <div style="font-size:16px;font-weight:900;color:#fde68a;margin-top:8px;">Kuota Harian Sistem Sedang Habis</div>
          <div style="font-size:12.5px;color:#e2e8f0;margin-top:8px;line-height:1.5;">
            Mohon maaf, <b>${actionLabel || 'transaksi dan registrasi'}</b> untuk sementara tidak dapat diproses karena kuota harian database gratis sudah mencapai batas.
          </div>
          <div style="background:#1e293b;border:1px solid #334155;border-radius:12px;padding:10px;margin-top:12px;font-size:12px;">
            <div style="color:#94a3b8;">Estimasi pulih otomatis:</div>
            <div style="color:#34d399;font-weight:900;font-size:14px;margin-top:2px;">${jamPulih}</div>
            <div style="color:#cbd5e1;font-size:11.5px;margin-top:2px;">(${sisa})</div>
          </div>
          <div style="font-size:11.5px;color:#cbd5e1;margin-top:10px;line-height:1.45;">
            Silakan lakukan transaksi atau pendaftaran/kirim link kembali saat kuota sudah pulih ya. Saldo dan data Anda tetap aman.
          </div>
          <div style="display:flex;gap:8px;margin-top:14px;justify-content:center;">
            <button type="button" id="tmQuotaModalCloseBtn" style="flex:1;background:linear-gradient(90deg,#f59e0b,#eab308);color:#0f172a;border:none;border-radius:10px;padding:10px;font-weight:900;font-size:13px;cursor:pointer;">Mengerti</button>
            ${isAdm ? '<button type="button" id="tmQuotaModalUnlockBtn" style="background:#334155;color:#f8fafc;border:1px solid #64748b;border-radius:10px;padding:10px 12px;font-weight:800;font-size:11.5px;cursor:pointer;">Buka Kunci (Admin)</button>' : ''}
          </div>
        </div>
      `;
      m.style.display = 'flex';
      const closeBtn = document.getElementById('tmQuotaModalCloseBtn');
      if (closeBtn) closeBtn.onclick = () => { m.style.display = 'none'; };
      const unlockBtn = document.getElementById('tmQuotaModalUnlockBtn');
      if (unlockBtn) unlockBtn.onclick = () => { clearLock(); };
    }

    function handleDetectedError(err, sourceLabel) {
      if (!isQuotaError(err)) return false;
      const existing = getLock();
      const lock = existing || setLock(getNextQuotaResetTs(), sourceLabel || 'quota-exceeded');
      renderBanner(lock);
      if (!existing) showModal(lock, 'transaksi dan pendaftaran');
      return true;
    }

    // 1) Deteksi global promise rejection / runtime error
    window.addEventListener('unhandledrejection', (ev) => {
      if (ev && ev.reason && handleDetectedError(ev.reason, 'unhandledrejection')) {
        // biarkan banner & modal tampil
      }
    });
    window.addEventListener('error', (ev) => {
      if (ev && (ev.error || ev.message)) {
        handleDetectedError(ev.error || { message: ev.message }, 'window-error');
      }
    });

    // 2) Patch Firestore SDK compat prototype agar semua error quota langsung tertangkap
    function patchFirestorePrototypes() {
      if (_patchedFirestore) return;
      try {
        if (typeof firebase === 'undefined' || !firebase.firestore) return;
        const dbObj = typeof db !== 'undefined' && db ? db : firebase.firestore();
        if (!dbObj || typeof dbObj.collection !== 'function') return;
        const sampleCol = dbObj.collection('__tm_quota_probe__');
        const sampleDoc = sampleCol.doc('__probe__');
        const colProto = Object.getPrototypeOf(sampleCol);
        const queryProto = Object.getPrototypeOf(colProto);
        const docProto = Object.getPrototypeOf(sampleDoc);

        [colProto, queryProto].forEach((proto) => {
          if (!proto || proto.__tmQuotaWrapped) return;
          proto.__tmQuotaWrapped = true;
          if (typeof proto.get === 'function') {
            const origGet = proto.get;
            proto.get = function () {
              return origGet.apply(this, arguments).catch((e) => {
                handleDetectedError(e, 'firestore-get');
                throw e;
              });
            };
          }
          if (typeof proto.onSnapshot === 'function') {
            const origSnap = proto.onSnapshot;
            proto.onSnapshot = function () {
              const args = Array.prototype.slice.call(arguments);
              // Jika ada callback error sebagai argumen ke-2 atau observer object
              if (args.length >= 2 && typeof args[1] === 'function') {
                const origErrCb = args[1];
                args[1] = function (e) {
                  handleDetectedError(e, 'firestore-snapshot');
                  return origErrCb.apply(this, arguments);
                };
              } else if (args.length >= 1 && args[0] && typeof args[0] === 'object' && typeof args[0].next === 'function') {
                const obs = Object.assign({}, args[0]);
                const origErrCb = obs.error;
                obs.error = function (e) {
                  handleDetectedError(e, 'firestore-snapshot');
                  if (typeof origErrCb === 'function') return origErrCb.apply(this, arguments);
                };
                args[0] = obs;
              } else if (args.length === 1 && typeof args[0] === 'function') {
                args.push(function (e) { handleDetectedError(e, 'firestore-snapshot'); });
              }
              return origSnap.apply(this, args);
            };
          }
        });

        if (colProto && !colProto.__tmQuotaAddWrapped && typeof colProto.add === 'function') {
          colProto.__tmQuotaAddWrapped = true;
          const origAdd = colProto.add;
          colProto.add = function () {
            if (getLock()) {
              const lock = getLock();
              showModal(lock, 'penyimpanan transaksi/data');
              return Promise.reject(Object.assign(new Error('Quota exceeded'), { code: 'resource-exhausted' }));
            }
            return origAdd.apply(this, arguments).catch((e) => {
              handleDetectedError(e, 'firestore-add');
              throw e;
            });
          };
        }

        if (docProto && !docProto.__tmQuotaDocWrapped) {
          docProto.__tmQuotaDocWrapped = true;
          ['get', 'set', 'update', 'delete'].forEach((mName) => {
            if (typeof docProto[mName] !== 'function') return;
            const orig = docProto[mName];
            docProto[mName] = function () {
              if (mName !== 'get' && getLock()) {
                const lock = getLock();
                showModal(lock, 'transaksi atau pendaftaran');
                return Promise.reject(Object.assign(new Error('Quota exceeded'), { code: 'resource-exhausted' }));
              }
              return orig.apply(this, arguments).catch((e) => {
                handleDetectedError(e, 'firestore-doc-' + mName);
                throw e;
              });
            };
          });
        }

        _patchedFirestore = true;
      } catch (e) {}
    }

    // 3) Bungkus fungsi transaksi & registrasi/kirim link agar langsung menolak dengan popup ramah saat terkunci
    const GUARDED_ACTIONS = [
      { name: 'checkout', label: 'transaksi belanja produk' },
      { name: 'ajukanPenarikan', label: 'pengajuan penarikan saldo' },
      { name: 'ajukanTopupQris', label: 'pengajuan top up QRIS' },
      { name: 'ajukanPpob', label: 'transaksi PPOB (Pulsa/Data/Token/Tagihan)' },
      { name: 'transferSaldoAntarUser', label: 'transfer saldo antar user' },
      { name: 'submitWarungOrder', label: 'pesanan Warung Online' },
      { name: 'ajukanEwallet', label: 'transaksi e-Wallet' },
      { name: 'beliKalender2027', label: 'pembelian Kalender 2027' },
      { name: 'beliKartuUcapan', label: 'pembelian Kartu Ucapan' },
      { name: 'beliLinkedStudioProduct', label: 'pembelian produk Studio Digital' },
      { name: 'beliDigitalTool', label: 'pembelian alat digital' },
      { name: 'daftarkanUser', label: 'pendaftaran user baru' },
      { name: 'daftarMandiriViaLink', label: 'registrasi melalui link afiliator' }
    ];

    function wrapGuardedActions() {
      GUARDED_ACTIONS.forEach(({ name, label }) => {
        if (_wrappedFns[name]) return;
        const orig = window[name];
        if (typeof orig !== 'function') return;
        if (orig.__tmQuotaGuarded) { _wrappedFns[name] = true; return; }
        const wrapped = function () {
          const lock = getLock();
          if (lock) {
            showModal(lock, label);
            return;
          }
          try {
            const res = orig.apply(this, arguments);
            if (res && typeof res.catch === 'function') {
              return res.catch((err) => {
                if (handleDetectedError(err, name)) return;
                throw err;
              });
            }
            return res;
          } catch (err) {
            if (handleDetectedError(err, name)) return;
            throw err;
          }
        };
        wrapped.__tmQuotaGuarded = true;
        window[name] = wrapped;
        _wrappedFns[name] = true;
      });
    }

    // 4) Inisialisasi & refresh countdown setiap 15 detik + auto-unlock otomatis
    patchFirestorePrototypes();
    wrapGuardedActions();
    const initialLock = getLock();
    if (initialLock) renderBanner(initialLock);

    setInterval(() => {
      patchFirestorePrototypes();
      wrapGuardedActions();
      const lock = getLock();
      if (lock) {
        renderBanner(lock);
      } else {
        removeBanner();
      }
    }, 5000);

    // Expose utilitas kontrol manual / pengujian untuk Admin
    global.TMQuotaGuard = {
      isLocked: () => !!getLock(),
      getLock,
      lockUntilReset: (reason) => {
        const l = setLock(getNextQuotaResetTs(), reason || 'manual-admin');
        showModal(l, 'transaksi dan pendaftaran');
        return l;
      },
      unlock: () => { clearLock(); return true; },
      showNotice: (label) => {
        const l = getLock();
        if (l) showModal(l, label || 'transaksi dan pendaftaran');
      }
    };
  })();

  /* =====================================================================
     DAFTAR PENGUNJUNG HARI INI (Log Identitas + Modal Admin Klik Kartu)
     ===================================================================== */
  (function initDailyVisitorLogs() {
    function getTodayKey() {
      // Gunakan waktu lokal perangkat (WIB) agar tepat lewat jam 00:00 tanggal otomatis berganti
      const d = new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }

    function getDeviceLabel() {
      const ua = (navigator.userAgent || '').toLowerCase();
      if (/android/.test(ua)) return 'Android';
      if (/iphone|ipad|ipod/.test(ua)) return 'iPhone / iPad';
      if (/windows/.test(ua)) return 'Windows PC';
      if (/macintosh|mac os/.test(ua)) return 'Mac';
      return 'Perangkat Lain';
    }

    function getDeviceVisitorId() {
      try {
        let vid = localStorage.getItem('tm_device_vid');
        if (!vid) {
          vid = 'd_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
          localStorage.setItem('tm_device_vid', vid);
        }
        return vid;
      } catch (e) {
        return 'd_anon';
      }
    }

    function getActiveUserObj() {
      return global.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null) || null;
    }

    function getUrlRef() {
      try {
        const sp = new URLSearchParams(window.location.search || '');
        return (sp.get('ref') || sp.get('sponsor') || '').trim();
      } catch (e) {
        return '';
      }
    }

    function normalizeWaHref(phone) {
      let s = String(phone || '').replace(/[^\d]/g, '');
      if (!s) return '';
      if (s.startsWith('0')) s = '62' + s.slice(1);
      else if (s.startsWith('8')) s = '62' + s;
      return 'https://wa.me/' + s;
    }

    let lastLoggedSig = '';
    async function logVisitorIdentity() {
      const db = getDb();
      if (!db) return;
      if (global.TMQuotaGuard && global.TMQuotaGuard.isLocked()) return;

      const today = getTodayKey();
      const u = getActiveUserObj();
      const uid = u ? String(u.id || u.uid || u.userId || '').trim() : '';
      const uname = u ? String(u.name || u.nama || '').trim() : '';
      const uphone = u ? String(u.phone || u.hp || u.wa || '').trim() : '';
      const urole = u ? String(u.role || 'User').trim() : 'Tamu';

      const docKey = uid ? ('u_' + uid.replace(/[^a-zA-Z0-9_-]/g, '_')) : getDeviceVisitorId();
      const sig = `${today}|${docKey}|${uname ? '1' : '0'}`;
      if (lastLoggedSig === sig) return;

      const storeKey = `tm_vlog_${today}_${docKey}`;
      try {
        const prev = localStorage.getItem(storeKey);
        if (prev === (uname ? 'user' : 'guest')) {
          lastLoggedSig = sig;
          return;
        }
      } catch (e) {}

      try {
        const ref = db.collection('visitors').doc(today).collection('logs').doc(docKey);
        const now = Date.now();
        const urlRef = getUrlRef();
        const payload = {
          visitorKey: docKey,
          userId: uid,
          name: uname || 'Pengunjung / Tamu',
          phone: uphone,
          role: urole,
          isLoggedIn: !!uid,
          device: getDeviceLabel(),
          lastSeen: now,
          date: today
        };
        if (urlRef) payload.ref = urlRef;

        const snap = await ref.get().catch(() => null);
        if (!snap || !snap.exists) {
          payload.firstSeen = now;
          payload.visits = 1;
          await ref.set(payload, { merge: true });
        } else {
          await ref.set(payload, { merge: true });
        }

        lastLoggedSig = sig;
        try {
          localStorage.setItem(storeKey, uname ? 'user' : 'guest');
        } catch (e) {}
      } catch (e) {
        // Diamkan agar tidak mengganggu alur utama pengguna
      }
    }

    function ensureVisitorModal() {
      let m = document.getElementById('tmVisitorLogModal');
      if (m) return m;
      m = document.createElement('div');
      m.id = 'tmVisitorLogModal';
      m.style.cssText = 'position:fixed;inset:0;background:rgba(2,6,23,0.82);z-index:100001;display:none;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;';
      m.innerHTML = `
        <div style="width:100%;max-width:480px;max-height:88vh;display:flex;flex-direction:column;background:#0f172a;color:#f8fafc;border:2px solid #38bdf8;border-radius:16px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,0.6);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:12px 14px;background:linear-gradient(135deg,#0284c7,#1d4ed8);">
            <div>
              <h3 style="margin:0;font-size:15px;font-weight:900;color:#fff;">👥 Daftar Pengunjung</h3>
              <div id="tmVlSub" style="font-size:11px;color:#dbeafe;margin-top:2px;">Memuat data pengunjung...</div>
            </div>
            <button type="button" id="tmVlClose" style="background:rgba(15,23,42,0.45);color:#fff;border:0;border-radius:8px;padding:6px 11px;font-weight:900;cursor:pointer;">✕</button>
          </div>
          <div style="padding:10px 12px;background:#1e293b;border-bottom:1px solid #334155;display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;gap:8px;align-items:center;">
              <input id="tmVlDate" type="date" style="flex:1;padding:7px 9px;border-radius:8px;border:1px solid #475569;background:#0f172a;color:#fff;font-size:12px;">
              <button type="button" id="tmVlRefresh" style="background:#0ea5e9;color:#fff;border:0;border-radius:8px;padding:7px 12px;font-weight:800;font-size:12px;cursor:pointer;white-space:nowrap;">🔄 Muat Ulang</button>
            </div>
            <input id="tmVlSearch" type="text" placeholder="Cari nama, no. HP, ID, atau perangkat..." style="width:100%;box-sizing:border-box;padding:7px 10px;border-radius:8px;border:1px solid #475569;background:#0f172a;color:#fff;font-size:12px;">
            <div id="tmVlSummary" style="display:flex;flex-wrap:wrap;gap:6px;font-size:11px;font-weight:700;"></div>
          </div>
          <div id="tmVlBody" style="padding:10px 12px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:8px;"></div>
        </div>
      `;
      document.body.appendChild(m);
      m.querySelector('#tmVlClose').onclick = () => { m.style.display = 'none'; };
      m.addEventListener('click', (e) => { if (e.target === m) m.style.display = 'none'; });
      return m;
    }

    let currentLogsCache = [];
    let currentCounterCount = 0;

    function renderVisitorList(filterText) {
      const body = document.getElementById('tmVlBody');
      const sum = document.getElementById('tmVlSummary');
      if (!body || !sum) return;

      const totalLogged = currentLogsCache.length;
      const loginCount = currentLogsCache.filter(v => v.isLoggedIn || (v.userId && String(v.userId).trim() !== '')).length;
      const guestCount = totalLogged - loginCount;

      sum.innerHTML = `
        <span style="background:#0284c7;color:#fff;padding:3px 8px;border-radius:99px;">Counter: ${currentCounterCount}</span>
        <span style="background:#059669;color:#fff;padding:3px 8px;border-radius:99px;">Tercatat: ${totalLogged}</span>
        <span style="background:#7c3aed;color:#fff;padding:3px 8px;border-radius:99px;">User Login: ${loginCount}</span>
        <span style="background:#475569;color:#fff;padding:3px 8px;border-radius:99px;">Tamu: ${guestCount}</span>
      `;

      const q = String(filterText || '').trim().toLowerCase();
      const filtered = !q ? currentLogsCache : currentLogsCache.filter(v => {
        const blob = `${v.name || ''} ${v.phone || ''} ${v.userId || ''} ${v.role || ''} ${v.device || ''} ${v.ref || ''}`.toLowerCase();
        return blob.includes(q);
      });

      if (filtered.length === 0) {
        body.innerHTML = `
          <div style="text-align:center;color:#94a3b8;padding:24px 12px;font-size:12.5px;line-height:1.5;">
            ${totalLogged === 0
              ? 'Belum ada identitas pengunjung yang tercatat pada tanggal ini.<br><span style="font-size:11px;color:#64748b;">Catatan: pengunjung lama sebelum fitur ini dipasang hanya tercatat sebagai angka total (Counter).</span>'
              : 'Tidak ada pengunjung yang cocok dengan pencarian.'}
          </div>
        `;
        return;
      }

      body.innerHTML = filtered.map(v => {
        const isUser = !!(v.isLoggedIn || (v.userId && String(v.userId).trim() !== ''));
        const roleLabel = v.role || (isUser ? 'User' : 'Tamu');
        const badgeBg = roleLabel.toLowerCase().includes('admin')
          ? '#ef4444'
          : (roleLabel.toLowerCase().includes('agen') ? '#f59e0b' : (isUser ? '#10b981' : '#64748b'));
        const badgeColor = (roleLabel.toLowerCase().includes('agen') || isUser) && !roleLabel.toLowerCase().includes('admin') ? '#0f172a' : '#fff';
        const waUrl = normalizeWaHref(v.phone);
        const timeStr = fmtTime(v.lastSeen || v.firstSeen || 0);
        return `
          <div style="background:#1e293b;border:1px solid #334155;border-left:4px solid ${badgeBg};border-radius:10px;padding:9px 11px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <div style="font-size:13px;font-weight:900;color:#fde68a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(v.name || 'Pengunjung / Tamu')}</div>
              <span style="background:${badgeBg};color:${badgeColor};font-size:10px;font-weight:900;padding:2px 7px;border-radius:99px;white-space:nowrap;">${esc(roleLabel)}</span>
            </div>
            <div style="font-size:11.5px;color:#cbd5e1;margin-top:4px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
              <span>🕒 ${esc(timeStr)}</span>
              <span>📱 ${esc(v.device || '-')}</span>
              ${v.userId ? `<span>🆔 ${esc(v.userId)}</span>` : ''}
            </div>
            <div style="font-size:11.5px;color:#94a3b8;margin-top:4px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
              ${v.phone
                ? (waUrl
                    ? `<a href="${waUrl}" target="_blank" rel="noopener" style="color:#34d399;font-weight:800;text-decoration:none;">💬 ${esc(v.phone)}</a>`
                    : `<span>📞 ${esc(v.phone)}</span>`)
                : '<span>Belum ada No. WA (Tamu)</span>'}
              ${v.ref ? `<span style="color:#38bdf8;">🔗 Ref: ${esc(v.ref)}</span>` : ''}
            </div>
          </div>
        `;
      }).join('');
    }

    async function loadVisitorLogs(dateKey) {
      const db = getDb();
      const body = document.getElementById('tmVlBody');
      const sub = document.getElementById('tmVlSub');
      if (!db || !body) return;
      if (sub) sub.textContent = `Tanggal: ${dateKey}`;
      body.innerHTML = '<div style="text-align:center;color:#fde68a;padding:24px 10px;font-size:12.5px;">⏳ Memuat daftar pengunjung...</div>';

      try {
        const [countDoc, logSnap] = await Promise.all([
          db.collection('visitors').doc(dateKey).get().catch(() => null),
          db.collection('visitors').doc(dateKey).collection('logs').orderBy('lastSeen', 'desc').limit(150).get().catch(() => null)
        ]);
        currentCounterCount = (countDoc && countDoc.exists) ? Number(countDoc.data().count || 0) : 0;
        currentLogsCache = (logSnap && !logSnap.empty)
          ? logSnap.docs.map(d => ({ id: d.id, ...(d.data() || {}) }))
          : [];
        const searchVal = (document.getElementById('tmVlSearch')?.value || '');
        renderVisitorList(searchVal);
      } catch (e) {
        body.innerHTML = `<div style="text-align:center;color:#fca5a5;padding:20px 10px;font-size:12px;">Gagal memuat data: ${esc(e && e.message ? e.message : String(e))}</div>`;
      }
    }

    function openVisitorLogModal(dateOverride) {
      if (!isAdminUser()) {
        alert('Fitur ini khusus Admin.');
        return;
      }
      const m = ensureVisitorModal();
      const dateInput = m.querySelector('#tmVlDate');
      const searchInput = m.querySelector('#tmVlSearch');
      const refreshBtn = m.querySelector('#tmVlRefresh');
      const targetDate = dateOverride || getTodayKey();
      dateInput.value = targetDate;
      searchInput.value = '';
      m.style.display = 'flex';

      dateInput.onchange = () => loadVisitorLogs(dateInput.value || getTodayKey());
      refreshBtn.onclick = () => loadVisitorLogs(dateInput.value || getTodayKey());
      searchInput.oninput = () => renderVisitorList(searchInput.value);

      loadVisitorLogs(targetDate);
    }

    function patchVisitorTodayCard() {
      const valEl = document.getElementById('admVisitorToday');
      if (!valEl) return;
      const card = valEl.closest('.stat');
      if (!card || card.dataset.tmVisitorWired === '1') return;
      card.dataset.tmVisitorWired = '1';
      card.style.cursor = 'pointer';
      card.title = 'Klik untuk melihat daftar pengunjung hari ini';

      if (!card.querySelector('.tm-visitor-hint')) {
        const hint = document.createElement('div');
        hint.className = 'tm-visitor-hint';
        hint.style.cssText = 'font-size:11px;font-weight:700;opacity:0.92;margin-top:4px;text-decoration:underline;cursor:pointer;';
        hint.textContent = '👆 Lihat pengunjung';
        card.appendChild(hint);
      }

      card.addEventListener('click', () => openVisitorLogModal());
    }

    // Jalankan pencatatan & pemasangan klik kartu secara aman
    setTimeout(() => { logVisitorIdentity(); patchVisitorTodayCard(); }, 1200);
    setInterval(() => {
      patchVisitorTodayCard();
      logVisitorIdentity();
    }, 5000);

    global.TMVisitorLog = { open: openVisitorLogModal, logNow: logVisitorIdentity };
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
