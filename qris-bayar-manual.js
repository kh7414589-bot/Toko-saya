/**
 * qris-bayar-manual.js
 * Modul Bayar QRIS Pakai Saldo Utama (Eksekusi Manual Admin via ShopeePay)
 * - Upload foto QRIS (kompres otomatis JPEG <= ~180KB agar aman di Firestore Spark)
 * - Cek Jam Operasional WIB (bisa diatur Admin, default 07:00 - 22:00 WIB)
 * - Notifikasi WA Admin via EWALLET_WORKER_URL (tetap berdering meski logout / layar mati)
 * - Tombol Unduh QRIS + Deep Link Buka ShopeePay (shopeeid://)
 * - Modal Balasan Siap Tempel No. Transaksi -> potong Saldo Utama atomik & kirim balasan otomatis ke user
 */
(function () {
  'use strict';

  if (window._tmQrisBayarManualLoaded) return;
  window._tmQrisBayarManualLoaded = true;

  const DEFAULT_CFG = {
    enabled: true,
    openTime: '07:00',
    closeTime: '22:00',
    biayaAdmin: 0
  };

  let cfg = Object.assign({}, DEFAULT_CFG);
  let cfgUnsub = null;
  let userUnsub = null;
  let adminUnsub = null;
  let selectedQrisDataUrl = '';
  let activeCamStream = null;
  function stopActiveCam() {
    try { if (activeCamStream) { activeCamStream.getTracks().forEach(t => t.stop()); } } catch(_) {}
    activeCamStream = null;
    const box = document.getElementById('qbLiveCamBox');
    if (box) box.style.display = 'none';
  }
  let adminFirstLoad = true;

  const fmtRp = n => 'Rp ' + Math.round(Number(n || 0)).toLocaleString('id-ID');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = ts => {
    if (!ts) return '-';
    const d = new Date(Number(ts));
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  function getNowWibMinutes() {
    const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
    return now.getUTCHours() * 60 + now.getUTCMinutes();
  }

  function parseHm(str, fallback) {
    const m = String(str || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return fallback;
    return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]));
  }

  function checkOperationalStatus() {
    if (cfg.enabled === false) {
      return { open: false, label: 'Layanan Bayar QRIS sedang ditutup sementara oleh Admin.' };
    }
    const openMin = parseHm(cfg.openTime, 7 * 60);
    const closeMin = parseHm(cfg.closeTime, 22 * 60);
    const cur = getNowWibMinutes();
    const isOpen = openMin <= closeMin
      ? (cur >= openMin && cur < closeMin)
      : (cur >= openMin || cur < closeMin);
    if (isOpen) {
      return { open: true, label: `Buka (${cfg.openTime} – ${cfg.closeTime} WIB)` };
    }
    return { open: false, label: `Di luar jam operasional. Buka kembali pukul ${cfg.openTime} WIB (${cfg.openTime} – ${cfg.closeTime} WIB).` };
  }

  function playAlertSound() {
    try {
      if (typeof window.playTxNotificationSound === 'function') {
        window.playTxNotificationSound('topup');
      } else {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          const ctx = new AC();
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(880, ctx.currentTime);
          g.gain.setValueAtTime(0.15, ctx.currentTime);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
          osc.connect(g); g.connect(ctx.destination);
          osc.start(); osc.stop(ctx.currentTime + 0.35);
        }
      }
      if (navigator.vibrate) navigator.vibrate([220, 100, 220]);
    } catch (_) {}
  }

  function compressImageToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Format gambar tidak valid.'));
        img.onload = () => {
          const maxDim = 900;
          let w = img.width, h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
            else { w = Math.round(w * maxDim / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          let q = 0.78;
          let out = canvas.toDataURL('image/jpeg', q);
          while (out.length > 260000 && q > 0.42) {
            q -= 0.1;
            out = canvas.toDataURL('image/jpeg', q);
          }
          resolve(out);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function listenConfig() {
    if (typeof window.db === 'undefined' || !window.db || cfgUnsub) return;
    cfgUnsub = window.db.collection('settings').doc('qrisBayarConfig').onSnapshot(doc => {
      if (doc.exists) {
        const d = doc.data() || {};
        cfg = {
          enabled: d.enabled !== false,
          openTime: d.openTime || '07:00',
          closeTime: d.closeTime || '22:00',
          biayaAdmin: Number(d.biayaAdmin || 0)
        };
      }
      refreshHoursBanner();
      fillAdminCfgInputs();
    }, () => {});
  }

  function refreshHoursBanner() {
    const b = document.getElementById('qbHoursBanner');
    const btn = document.getElementById('btnAjukanQrisBayar');
    const balWarn = document.getElementById('qbBalanceWarn');
    const nomIn = document.getElementById('qbNominal');
    const st = checkOperationalStatus();
    if (b) {
      b.style.background = st.open ? '#dcfce7' : '#fee2e2';
      b.style.color = st.open ? '#166534' : '#991b1b';
      b.style.borderColor = st.open ? '#86efac' : '#fca5a5';
      b.innerHTML = st.open ? `🟢 <b>${esc(st.label)}</b>` : `🔴 <b>${esc(st.label)}</b>`;
    }

    const curSaldo = Number((window.currentUser && window.currentUser.saldoUtama) || 0);
    const nom = Math.max(0, Math.round(Number((nomIn && nomIn.value) || 0)));
    const fee = Math.round(Number(cfg.biayaAdmin || 0));
    const total = nom + fee;
    const minNeed = Math.max(1000, total);
    const isSaldoKurang = (nom > 0 && curSaldo < total) || (nom === 0 && curSaldo < 1000 + fee);

    if (balWarn) {
      if (isSaldoKurang) {
        const kurang = Math.max(0, (nom > 0 ? total : 1000 + fee) - curSaldo);
        balWarn.style.display = 'block';
        balWarn.innerHTML = `⚠️ <b>Saldo Utama tidak mencukupi.</b> Saldo Anda: <b>${fmtRp(curSaldo)}</b> • Dibutuhkan: <b>${fmtRp(nom > 0 ? total : minNeed)}</b> (kurang <b>${fmtRp(kurang)}</b>).`;
      } else {
        balWarn.style.display = 'none';
        balWarn.innerHTML = '';
      }
    }

    if (btn) {
      const blocked = !st.open || isSaldoKurang;
      btn.disabled = blocked;
      btn.style.opacity = blocked ? '0.5' : '1';
      btn.style.cursor = blocked ? 'not-allowed' : 'pointer';
      if (!st.open) {
        btn.textContent = '🔴 Sedang Tutup (Di Luar Jam Operasional)';
      } else if (isSaldoKurang) {
        btn.textContent = '🚫 Saldo Utama Tidak Mencukupi';
      } else {
        btn.textContent = '🚀 Kirim Permintaan Bayar QRIS';
      }
    }
  }

  function fillAdminCfgInputs() {
    const en = document.getElementById('admQbEnabled');
    const op = document.getElementById('admQbOpen');
    const cl = document.getElementById('admQbClose');
    const fe = document.getElementById('admQbFee');
    if (en && document.activeElement !== en) en.checked = cfg.enabled !== false;
    if (op && document.activeElement !== op) op.value = cfg.openTime || '07:00';
    if (cl && document.activeElement !== cl) cl.value = cfg.closeTime || '22:00';
    if (fe && document.activeElement !== fe) fe.value = Number(cfg.biayaAdmin || 0);
  }

  function openShopeePay() {
    const now = Date.now();
    // Coba deep link aplikasi Shopee di Android, fallback ke web Shopee jika tidak terbuka
    try { window.location.href = 'shopeeid://'; } catch (_) {}
    setTimeout(() => {
      if (Date.now() - now < 1600 && !document.hidden) {
        window.open('https://shopee.co.id/', '_blank', 'noopener');
      }
    }, 1100);
  }

  function downloadDataUrl(dataUrl, fileName) {
    try {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = fileName || 'qris-tujuan.jpg';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (_) {
      window.open(dataUrl, '_blank', 'noopener');
    }
  }

  function openReplyModal(order) {
    const old = document.getElementById('tmQbReplyModal');
    if (old) old.remove();
    const nom = Math.round(Number(order.nominal || 0));
    const fee = Math.round(Number(order.biayaAdmin || cfg.biayaAdmin || 0));
    const total = nom + fee;
    const m = document.createElement('div');
    m.id = 'tmQbReplyModal';
    m.style.cssText = 'position:fixed;inset:0;z-index:100120;background:rgba(2,6,23,0.82);display:flex;align-items:center;justify-content:center;padding:14px;font-family:system-ui,-apple-system,sans-serif;';
    m.innerHTML = `
      <div style="width:100%;max-width:420px;background:#ffffff;color:#0f172a;border-radius:16px;overflow:hidden;border:2px solid #c9972c;box-shadow:0 24px 60px rgba(0,0,0,0.45);">
        <div style="background:linear-gradient(135deg,#0f2447,#1b3b7a);color:#fde68a;padding:13px 16px;display:flex;justify-content:space-between;align-items:center;">
          <b style="font-size:14.5px;">✅ Konfirmasi &amp; Kirim Balasan QRIS</b>
          <button type="button" id="tmQbClose" style="background:rgba(255,255,255,0.18);color:#fff;border:0;border-radius:8px;padding:4px 10px;font-weight:800;cursor:pointer;">✕</button>
        </div>
        <div style="padding:14px 16px;display:grid;gap:9px;font-size:12.5px;">
          <div style="background:#f1f5f9;border-radius:9px;padding:9px 11px;">
            <div>Pemesan: <b>${esc(order.userName || '-')}</b> (${esc(order.userPhone || '-')})</div>
            <div>Tujuan/Toko: <b>${esc(order.merchantName || 'QRIS Tujuan')}</b></div>
            <div>Total Potong Saldo: <b style="color:#0f2447;" id="tmQbTotalTxt">${fmtRp(total)}</b></div>
          </div>
          <div>
            <label style="font-weight:700;display:block;margin-bottom:3px;">Nominal QRIS (Rp)</label>
            <input id="tmQbModNom" type="number" value="${nom}" style="width:100%;padding:9px 11px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:13px;box-sizing:border-box;">
          </div>
          <div>
            <label style="font-weight:700;display:block;margin-bottom:3px;">Biaya Admin (Rp)</label>
            <input id="tmQbModFee" type="number" value="${fee}" style="width:100%;padding:9px 11px;border:1.5px solid #cbd5e1;border-radius:8px;font-size:13px;box-sizing:border-box;">
          </div>
          <div>
            <label style="font-weight:700;display:block;margin-bottom:3px;">No. Transaksi / Ref ShopeePay (Tempel di sini)</label>
            <input id="tmQbModRef" type="text" placeholder="Contoh: SP20261230XXXXXX" style="width:100%;padding:9px 11px;border:1.5px solid #c9972c;border-radius:8px;font-size:13px;font-weight:700;box-sizing:border-box;">
          </div>
          <div>
            <label style="font-weight:700;display:block;margin-bottom:3px;">Pratinjau Balasan Otomatis ke User</label>
            <textarea id="tmQbModPreview" rows="3" readonly style="width:100%;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:12px;background:#f8fafc;color:#0f172a;box-sizing:border-box;"></textarea>
          </div>
          <div style="display:flex;gap:8px;margin-top:4px;">
            <button type="button" id="tmQbCancel" style="flex:1;padding:10px;border:1px solid #cbd5e1;background:#e2e8f0;color:#0f172a;border-radius:9px;font-weight:800;cursor:pointer;">Batal</button>
            <button type="button" id="tmQbSubmit" style="flex:1.4;padding:10px;border:0;background:linear-gradient(135deg,#16a34a,#15803d);color:#fff;border-radius:9px;font-weight:800;cursor:pointer;">Kirim &amp; Potong Saldo</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(m);

    const nomIn = m.querySelector('#tmQbModNom');
    const feeIn = m.querySelector('#tmQbModFee');
    const refIn = m.querySelector('#tmQbModRef');
    const prev = m.querySelector('#tmQbModPreview');
    const totTxt = m.querySelector('#tmQbTotalTxt');

    const syncPrev = () => {
      const n = Math.max(0, Math.round(Number(nomIn.value || 0)));
      const f = Math.max(0, Math.round(Number(feeIn.value || 0)));
      const t = n + f;
      const r = (refIn.value || '').trim();
      totTxt.textContent = fmtRp(t);
      prev.value = `Transaksi pembayaran QRIS${order.merchantName ? ' (' + order.merchantName + ')' : ''} telah BERHASIL. Saldo Utama terpotong ${fmtRp(t)}${f > 0 ? ' (Nominal ' + fmtRp(n) + ' + Admin ' + fmtRp(f) + ')' : ''}.${r ? ' No. Transaksi: ' + r : ''}`;
    };
    nomIn.oninput = syncPrev;
    feeIn.oninput = syncPrev;
    refIn.oninput = syncPrev;
    syncPrev();

    const close = () => m.remove();
    m.querySelector('#tmQbClose').onclick = close;
    m.querySelector('#tmQbCancel').onclick = close;

    m.querySelector('#tmQbSubmit').onclick = async () => {
      const n = Math.max(0, Math.round(Number(nomIn.value || 0)));
      const f = Math.max(0, Math.round(Number(feeIn.value || 0)));
      const t = n + f;
      const refNo = (refIn.value || '').trim();
      if (n < 1000) return alert('Nominal minimal Rp 1.000.');
      if (!refNo) return alert('Silakan tempel No. Transaksi / Ref ShopeePay terlebih dahulu.');
      const submitBtn = m.querySelector('#tmQbSubmit');
      submitBtn.disabled = true;
      submitBtn.textContent = '⏳ Memproses...';
      try {
        const orderRef = window.db.collection('qrisBayarOrders').doc(order.id);
        const userRef = window.db.collection('users').doc(order.userId);
        const replyMessage = prev.value;
        await window.db.runTransaction(async tx => {
          const oSnap = await tx.get(orderRef);
          if (!oSnap.exists) throw new Error('Pesanan tidak ditemukan.');
          if (oSnap.data().status === 'Berhasil') throw new Error('Pesanan sudah diproses sebelumnya.');
          const uSnap = await tx.get(userRef);
          if (!uSnap.exists) throw new Error('Akun user tidak ditemukan.');
          const curSaldo = Number(uSnap.data().saldoUtama || 0);
          if (curSaldo < t) throw new Error(`Saldo Utama user tidak cukup (Saldo: ${fmtRp(curSaldo)}, Butuh: ${fmtRp(t)}).`);
          tx.update(userRef, { saldoUtama: firebase.firestore.FieldValue.increment(-t) });
          tx.update(orderRef, {
            status: 'Berhasil',
            nominal: n,
            biayaAdmin: f,
            totalCharge: t,
            refNumber: refNo,
            replyMessage,
            completedAt: Date.now()
          });
        });
        close();
        alert('✅ Berhasil! Saldo user sudah dipotong & balasan otomatis terkirim.');
      } catch (e) {
        alert('Gagal memproses: ' + e.message);
        submitBtn.disabled = false;
        submitBtn.textContent = 'Kirim & Potong Saldo';
      }
    };
  }

  function openUserQrisModal() {
    let overlay = document.getElementById('tmQbUserModalOverlay');
    if (overlay) {
      overlay.style.display = 'flex';
      refreshHoursBanner();
      startUserListener();
      return;
    }
    overlay = document.createElement('div');
    overlay.id = 'tmQbUserModalOverlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:100110;background:rgba(2,6,23,0.82);display:flex;align-items:center;justify-content:center;padding:12px;font-family:system-ui,-apple-system,sans-serif;';
    overlay.innerHTML = `
      <div id="cardQrisBayarManual" style="width:100%;max-width:440px;max-height:90vh;overflow-y:auto;border:2px solid #ea580c;background:#fff;color:#0f172a;border-radius:16px;padding:15px;box-shadow:0 24px 60px rgba(0,0,0,0.5);">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h3 style="margin:0;color:#0f2447;font-size:15.5px;">📷 Bayar QRIS Pakai Saldo Utama</h3>
          <button type="button" id="tmQbUserClose" style="background:#e2e8f0;color:#0f172a;border:0;border-radius:8px;padding:5px 10px;font-weight:800;cursor:pointer;">✕</button>
        </div>
        <div id="qbHoursBanner" style="font-size:11.5px;border:1px solid #cbd5e1;border-radius:8px;padding:7px 10px;margin-bottom:10px;"></div>
        <label style="font-size:12px;font-weight:700;display:block;margin-bottom:4px;">1. Scan Kamera / Upload Foto QRIS Tujuan</label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:8px;">
          <button type="button" id="qbOpenLiveCamBtn" style="display:flex;align-items:center;justify-content:center;gap:5px;padding:11px 8px;border:0;border-radius:9px;background:linear-gradient(135deg,#ea580c,#c2410c);color:#fff;font-weight:900;font-size:12.5px;cursor:pointer;text-align:center;">📸 Buka Kamera Scan</button>
          <div style="position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;gap:5px;padding:11px 8px;border-radius:9px;background:#0f2447;color:#fde68a;font-weight:900;font-size:12.5px;text-align:center;user-select:none;">
            🖼️ Pilih Galeri
            <input id="qbFileInput" type="file" accept="image/*" style="position:absolute;inset:0;width:100%;height:100%;opacity:0.01;cursor:pointer;z-index:2;font-size:100px;">
          </div>
        </div>
        <div id="qbLiveCamBox" style="display:none;margin-bottom:8px;background:#000;border-radius:11px;overflow:hidden;border:2px solid #ea580c;">
          <video id="qbLiveVideo" autoplay playsinline muted style="width:100%;max-height:260px;object-fit:cover;display:block;"></video>
          <div style="display:grid;grid-template-columns:1.4fr 0.6fr;gap:6px;padding:8px;background:#0f172a;">
            <button type="button" id="qbSnapBtn" style="padding:10px;border:0;border-radius:8px;background:#16a34a;color:#fff;font-weight:900;font-size:13px;cursor:pointer;">📸 Jepret QRIS</button>
            <button type="button" id="qbStopCamBtn" style="padding:10px;border:0;border-radius:8px;background:#475569;color:#fff;font-weight:800;font-size:12px;cursor:pointer;">Batal</button>
          </div>
        </div>
        <div id="qbPreviewWrap" style="display:none;text-align:center;margin-bottom:8px;"><img id="qbPreviewImg" style="max-width:190px;max-height:190px;border-radius:10px;border:1.5px solid #cbd5e1;"></div>
        <label style="font-size:12px;font-weight:700;display:block;margin-bottom:3px;">2. Nama Toko / Keterangan (Opsional)</label>
        <input id="qbMerchant" type="text" placeholder="Contoh: Warung Makan Berkah" style="width:100%;padding:9px 11px;border:1.5px solid #cbd5e1;border-radius:9px;margin-bottom:8px;box-sizing:border-box;">
        <label style="font-size:12px;font-weight:700;display:block;margin-bottom:3px;">3. Nominal Pembayaran (Rp)</label>
        <input id="qbNominal" type="number" min="1000" placeholder="Contoh: 25000" style="width:100%;padding:9px 11px;border:1.5px solid #cbd5e1;border-radius:9px;margin-bottom:6px;box-sizing:border-box;">
        <div id="qbBalanceWarn" style="display:none;background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;border-radius:8px;padding:7px 10px;font-size:11.5px;margin-bottom:8px;"></div>
        <button type="button" id="btnAjukanQrisBayar" style="width:100%;padding:11px;border:0;border-radius:10px;background:linear-gradient(135deg,#0f2447,#1b3b7a);color:#fde68a;font-weight:900;font-size:13.5px;cursor:pointer;">🚀 Kirim Permintaan Bayar QRIS</button>
        <div id="qbMsg" style="margin-top:8px;font-size:12px;"></div>
        <div style="margin-top:12px;border-top:1px solid #e2e8f0;padding-top:10px;">
          <div style="font-size:12.5px;font-weight:800;color:#0f2447;margin-bottom:6px;">📋 Riwayat Bayar QRIS Anda</div>
          <div id="qbUserHistory" style="display:grid;gap:7px;font-size:12px;color:#334155;">Memuat...</div>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    overlay.onclick = (e) => { if (e.target === overlay) { stopActiveCam(); overlay.style.display = 'none'; } };
    overlay.querySelector('#tmQbUserClose').onclick = () => { stopActiveCam(); overlay.style.display = 'none'; };
    overlay.querySelector('#qbNominal').oninput = refreshHoursBanner;

    const handleQrisImg = async (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (!f) { selectedQrisDataUrl = ''; overlay.querySelector('#qbPreviewWrap').style.display = 'none'; return; }
      try {
        selectedQrisDataUrl = await compressImageToDataUrl(f);
        overlay.querySelector('#qbPreviewImg').src = selectedQrisDataUrl;
        overlay.querySelector('#qbPreviewWrap').style.display = 'block';
      } catch (e) {
        selectedQrisDataUrl = '';
        alert(e.message);
      }
    };
    overlay.querySelector('#qbStopCamBtn').onclick = stopActiveCam;
    overlay.querySelector('#qbOpenLiveCamBtn').onclick = async () => {
      const msg = overlay.querySelector('#qbMsg');
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (msg) msg.innerHTML = '<div style="color:#991b1b;">Browser tidak mendukung kamera langsung. Silakan pakai tombol <b>Pilih Galeri</b>.</div>';
        return;
      }
      stopActiveCam();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        activeCamStream = stream;
        const box = overlay.querySelector('#qbLiveCamBox');
        const vid = overlay.querySelector('#qbLiveVideo');
        vid.srcObject = stream;
        box.style.display = 'block';
        await vid.play().catch(() => {});
      } catch (err) {
        if (msg) msg.innerHTML = '<div style="color:#991b1b;">Gagal membuka kamera: ' + esc(err.message || err) + '. Anda tetap bisa pakai tombol <b>Pilih Galeri</b>.</div>';
      }
    };
    overlay.querySelector('#qbSnapBtn').onclick = () => {
      const vid = overlay.querySelector('#qbLiveVideo');
      if (!vid || !vid.videoWidth) return;
      const maxDim = 900;
      let w = vid.videoWidth, h = vid.videoHeight;
      if (w > maxDim || h > maxDim) {
        if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
        else { w = Math.round(w * maxDim / h); h = maxDim; }
      }
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(vid, 0, 0, w, h);
      selectedQrisDataUrl = c.toDataURL('image/jpeg', 0.8);
      overlay.querySelector('#qbPreviewImg').src = selectedQrisDataUrl;
      overlay.querySelector('#qbPreviewWrap').style.display = 'block';
      stopActiveCam();
    };
    overlay.querySelector('#qbFileInput').onchange = handleQrisImg;
    overlay.querySelector('#btnAjukanQrisBayar').onclick = async () => {
      const msg = overlay.querySelector('#qbMsg');
      const st = checkOperationalStatus();
      if (!st.open) { msg.innerHTML = `<div style="color:#991b1b;font-weight:700;">${esc(st.label)}</div>`; return; }
      if (!window.currentUser || !window.currentUser.id) { msg.innerHTML = '<div style="color:#991b1b;">Silakan login terlebih dahulu.</div>'; return; }
      if (!selectedQrisDataUrl) { msg.innerHTML = '<div style="color:#991b1b;">Silakan upload foto QRIS tujuan terlebih dahulu.</div>'; return; }
      const nom = Math.round(Number(overlay.querySelector('#qbNominal').value || 0));
      if (nom < 1000) { msg.innerHTML = '<div style="color:#991b1b;">Nominal minimal Rp 1.000.</div>'; return; }
      const fee = Math.round(Number(cfg.biayaAdmin || 0));
      const total = nom + fee;
      if (Number(window.currentUser.saldoUtama || 0) < total) {
        msg.innerHTML = `<div style="color:#991b1b;">Saldo Utama tidak cukup. Dibutuhkan ${fmtRp(total)}.</div>`;
        return;
      }
      const btn = overlay.querySelector('#btnAjukanQrisBayar');
      btn.disabled = true; btn.textContent = '⏳ Mengirim...';
      try {
        const merchant = (overlay.querySelector('#qbMerchant').value || '').trim();
        const docRef = await window.db.collection('qrisBayarOrders').add({
          userId: window.currentUser.id,
          userName: window.currentUser.name || 'Mitra',
          userPhone: window.currentUser.phone || '',
          merchantName: merchant,
          nominal: nom,
          biayaAdmin: fee,
          totalCharge: total,
          qrisImage: selectedQrisDataUrl,
          status: 'Menunggu Eksekusi',
          refNumber: '',
          replyMessage: 'Permintaan bayar QRIS diterima. Menunggu eksekusi Admin via ShopeePay.',
          createdAt: Date.now()
        });
        if (typeof window.EWALLET_WORKER_URL !== 'undefined' && window.EWALLET_WORKER_URL) {
          fetch(window.EWALLET_WORKER_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'ewallet-notify',
              orderId: docRef.id,
              kind: 'qris_bayar',
              userName: window.currentUser.name || 'Mitra',
              merchantName: merchant || 'QRIS Tujuan',
              nominal: nom
            })
          }).catch(() => {});
        }
        selectedQrisDataUrl = '';
        overlay.querySelector('#qbFileInput').value = '';
        overlay.querySelector('#qbPreviewWrap').style.display = 'none';
        overlay.querySelector('#qbMerchant').value = '';
        overlay.querySelector('#qbNominal').value = '';
        msg.innerHTML = `<div style="color:#166534;font-weight:700;">✅ Permintaan terkirim! Menunggu eksekusi Admin.</div>`;
      } catch (e) {
        msg.innerHTML = `<div style="color:#991b1b;">Gagal: ${esc(e.message)}</div>`;
      } finally {
        refreshHoursBanner();
      }
    };

    refreshHoursBanner();
    startUserListener();
  }

  window.openUserQrisBayarModal = openUserQrisModal;

  function injectUserUI() {
    // 1) Jadikan SELURUH kartu Saldo Utama (#statSaldo) langsung membuka Scan / Bayar QRIS
    const statSaldo = document.getElementById('statSaldo');
    if (statSaldo) {
      const saldoCard = statSaldo.closest('.stat') || statSaldo.parentElement;
      if (saldoCard && saldoCard.dataset.tmQbCardBound !== '1') {
        saldoCard.dataset.tmQbCardBound = '1';
        saldoCard.style.cursor = 'pointer';
        // Hapus tulisan lama "Lihat riwayat" jika sempat terpasang
        saldoCard.querySelectorAll('div, span').forEach(x => {
          if ((x.textContent || '').includes('Lihat riwayat')) x.remove();
        });
        saldoCard.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
          openUserQrisModal();
        }, true);
        if (!saldoCard.querySelector('#btnSaldoBayarQris')) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.id = 'btnSaldoBayarQris';
          btn.textContent = '📸 Scan QRIS untuk Bayar';
          btn.style.cssText = 'display:block;width:100%;margin-top:8px;padding:8px 10px;border:1.5px solid #fde68a;border-radius:9px;background:linear-gradient(135deg,#ea580c,#c2410c);color:#ffffff;font-weight:900;font-size:12px;cursor:pointer;box-shadow:0 3px 10px rgba(234,88,12,0.35);position:relative;z-index:5;';
          saldoCard.appendChild(btn);
        }
      }
    }

    // 2) Pasang juga di dalam popup "Riwayat Saldo Utama" jika user terlanjur ketuk kartu Saldo Utama
    if (!document.getElementById('btnModalSaldoBayarQris')) {
      const allEls = document.querySelectorAll('h2, h3, div, span, b');
      for (let i = 0; i < allEls.length; i++) {
        const el = allEls[i];
        const t = (el.textContent || '').trim();
        if (t === '💰 Riwayat Saldo Utama' || t === 'Riwayat Saldo Utama') {
          const modalCard = el.closest('[style*="border-radius"]') || el.parentElement?.parentElement;
          if (modalCard && !modalCard.querySelector('#btnModalSaldoBayarQris') && modalCard.offsetParent !== null) {
            const mBtn = document.createElement('button');
            mBtn.type = 'button';
            mBtn.id = 'btnModalSaldoBayarQris';
            mBtn.textContent = '📸 Scan QRIS untuk Bayar';
            mBtn.style.cssText = 'display:block;width:calc(100% - 24px);margin:10px 12px 4px;padding:10px 12px;border:1.5px solid #fde68a;border-radius:10px;background:linear-gradient(135deg,#ea580c,#c2410c);color:#fff;font-weight:900;font-size:13px;cursor:pointer;box-shadow:0 4px 12px rgba(234,88,12,0.32);';
            mBtn.onclick = (e) => {
              e.preventDefault();
              e.stopPropagation();
              openUserQrisModal();
            };
            const header = el.closest('div[style*="background"]') || el.parentElement;
            if (header && header.parentNode) {
              header.parentNode.insertBefore(mBtn, header.nextSibling);
            }
          }
          break;
        }
      }
    }
  }

  function startUserListener() {
    if (!window.db || !window.currentUser || !window.currentUser.id || userUnsub) return;
    userUnsub = window.db.collection('qrisBayarOrders')
      .where('userId', '==', window.currentUser.id)
      .onSnapshot(snap => {
        const box = document.getElementById('qbUserHistory');
        if (!box) return;
        const rows = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        if (!rows.length) { box.innerHTML = '<div>Belum ada riwayat bayar QRIS.</div>'; return; }
        box.innerHTML = rows.slice(0, 15).map(o => {
          const color = o.status === 'Berhasil' ? '#166534' : (o.status === 'Ditolak' ? '#991b1b' : '#b45309');
          return `<div style="border:1px solid #cbd5e1;border-radius:9px;padding:8px 10px;background:#f8fafc;">
            <div style="display:flex;justify-content:space-between;gap:6px;">
              <b>${esc(o.merchantName || 'QRIS Tujuan')}</b>
              <b style="color:${color};">${esc(o.status)}</b>
            </div>
            <div>Nominal: <b>${fmtRp(o.totalCharge || o.nominal)}</b> • ${fmtDate(o.createdAt)}</div>
            ${o.replyMessage ? `<div style="margin-top:3px;color:#0f2447;">${esc(o.replyMessage)}</div>` : ''}
          </div>`;
        }).join('');
      }, () => {});
  }

  function injectAdminUI() {
    if (!window.currentUser || window.currentUser.role !== 'admin') return;
    const admTab = document.getElementById('tabAdminPpob');
    if (!admTab || document.getElementById('admCardQrisBayar')) return;

    const box = document.createElement('div');
    box.id = 'admCardQrisBayar';
    box.className = 'card';
    box.style.cssText = 'border:2px solid #ea580c;background:#fff;color:#0f172a;border-radius:14px;padding:14px;margin-top:12px;';
    box.innerHTML = `
      <h3 style="margin:0 0 8px;color:#0f2447;">📷 Antrian Bayar QRIS (Eksekusi Manual ShopeePay)</h3>
      <div style="background:#f1f5f9;border-radius:10px;padding:10px;margin-bottom:10px;display:grid;gap:7px;font-size:12px;">
        <label style="display:flex;align-items:center;gap:6px;font-weight:700;"><input type="checkbox" id="admQbEnabled"> Aktifkan Layanan Bayar QRIS</label>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
          <div><span>Jam Buka</span><input id="admQbOpen" type="time" style="width:100%;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></div>
          <div><span>Jam Tutup</span><input id="admQbClose" type="time" style="width:100%;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></div>
          <div><span>Biaya Admin</span><input id="admQbFee" type="number" min="0" style="width:100%;padding:5px;border:1px solid #cbd5e1;border-radius:6px;"></div>
        </div>
        <button type="button" id="btnSaveQbCfg" style="padding:7px;border:0;border-radius:8px;background:#0f2447;color:#fde68a;font-weight:800;cursor:pointer;">💾 Simpan Jam &amp; Pengaturan</button>
      </div>
      <div id="admQbList" style="display:grid;gap:10px;font-size:12px;">Memuat antrian...</div>
    `;
    admTab.insertBefore(box, admTab.firstChild);

    box.querySelector('#btnSaveQbCfg').onclick = async () => {
      try {
        await window.db.collection('settings').doc('qrisBayarConfig').set({
          enabled: box.querySelector('#admQbEnabled').checked,
          openTime: box.querySelector('#admQbOpen').value || '07:00',
          closeTime: box.querySelector('#admQbClose').value || '22:00',
          biayaAdmin: Math.max(0, Math.round(Number(box.querySelector('#admQbFee').value || 0)))
        }, { merge: true });
        alert('✅ Jam operasional & pengaturan Bayar QRIS tersimpan.');
      } catch (e) { alert('Gagal simpan: ' + e.message); }
    };
    fillAdminCfgInputs();
    startAdminListener();
  }

  function startAdminListener() {
    if (!window.db || adminUnsub || !window.currentUser || window.currentUser.role !== 'admin') return;
    adminUnsub = window.db.collection('qrisBayarOrders').onSnapshot(snap => {
      if (!adminFirstLoad) {
        const added = snap.docChanges().some(ch => ch.type === 'added' && ch.doc.data()?.status === 'Menunggu Eksekusi');
        if (added) playAlertSound();
      }
      adminFirstLoad = false;

      const listEl = document.getElementById('admQbList');
      if (!listEl) return;
      const rows = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
      if (!rows.length) { listEl.innerHTML = '<div>Belum ada permintaan bayar QRIS.</div>'; return; }

      listEl.innerHTML = rows.slice(0, 30).map(o => {
        const pending = o.status === 'Menunggu Eksekusi';
        return `<div style="border:1.5px solid ${pending ? '#ea580c' : '#cbd5e1'};border-radius:11px;padding:10px;background:${pending ? '#fff7ed' : '#f8fafc'};">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <b>${esc(o.userName || '-')} (${esc(o.userPhone || '-')})</b>
            <b style="color:${pending ? '#c2410c' : (o.status === 'Berhasil' ? '#166534' : '#991b1b')};">${esc(o.status)}</b>
          </div>
          <div>Toko: <b>${esc(o.merchantName || 'QRIS Tujuan')}</b> • Nominal: <b>${fmtRp(o.nominal)}</b> (Total: <b>${fmtRp(o.totalCharge || o.nominal)}</b>)</div>
          <div style="font-size:11px;color:#64748b;margin-bottom:6px;">${fmtDate(o.createdAt)}${o.refNumber ? ' • Ref: ' + esc(o.refNumber) : ''}</div>
          ${o.qrisImage ? `<div style="text-align:center;margin-bottom:7px;"><img src="${o.qrisImage}" style="max-width:170px;max-height:170px;border-radius:8px;border:1px solid #cbd5e1;"></div>` : ''}
          ${pending ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;">
            <button type="button" class="qb-dl" data-id="${esc(o.id)}" style="padding:7px;border:0;border-radius:7px;background:#0284c7;color:#fff;font-weight:800;font-size:11.5px;cursor:pointer;">📥 Unduh QRIS</button>
            <button type="button" class="qb-sp" style="padding:7px;border:0;border-radius:7px;background:#ea580c;color:#fff;font-weight:800;font-size:11.5px;cursor:pointer;">🧡 Buka ShopeePay</button>
          </div>
          <div style="display:grid;grid-template-columns:1.3fr 0.7fr;gap:6px;">
            <button type="button" class="qb-ok" data-id="${esc(o.id)}" style="padding:8px;border:0;border-radius:7px;background:#16a34a;color:#fff;font-weight:800;font-size:12px;cursor:pointer;">✅ Selesai (Tempel Ref)</button>
            <button type="button" class="qb-no" data-id="${esc(o.id)}" style="padding:8px;border:0;border-radius:7px;background:#dc2626;color:#fff;font-weight:800;font-size:12px;cursor:pointer;">❌ Tolak</button>
          </div>` : (o.replyMessage ? `<div style="margin-top:4px;font-size:11.5px;color:#0f2447;">${esc(o.replyMessage)}</div>` : '')}
        </div>`;
      }).join('');

      const byId = new Map(rows.map(r => [r.id, r]));
      listEl.querySelectorAll('.qb-dl').forEach(b => b.onclick = () => {
        const o = byId.get(b.dataset.id);
        if (o && o.qrisImage) downloadDataUrl(o.qrisImage, `qris-${o.id.slice(0, 6)}.jpg`);
      });
      listEl.querySelectorAll('.qb-sp').forEach(b => b.onclick = openShopeePay);
      listEl.querySelectorAll('.qb-ok').forEach(b => b.onclick = () => {
        const o = byId.get(b.dataset.id);
        if (o) openReplyModal(o);
      });
      listEl.querySelectorAll('.qb-no').forEach(b => b.onclick = async () => {
        const o = byId.get(b.dataset.id);
        if (!o) return;
        const reason = prompt('Alasan penolakan (opsional):', 'Transaksi dibatalkan / QRIS tidak terbaca');
        if (reason === null) return;
        await window.db.collection('qrisBayarOrders').doc(o.id).update({
          status: 'Ditolak',
          replyMessage: `Permintaan bayar QRIS ditolak: ${reason || '-'}. Saldo Utama tidak dipotong.`,
          completedAt: Date.now()
        });
      });
    }, () => {});
  }

  function boot() {
    listenConfig();
    injectUserUI();
    injectAdminUI();
    refreshHoursBanner();
    if (window.currentUser && window.currentUser.id) {
      if (window.currentUser.role === 'admin') startAdminListener();
      else startUserListener();
    }
  }

  setInterval(boot, 1200);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
