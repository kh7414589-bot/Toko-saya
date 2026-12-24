/* =====================================================================
 * TOKO MODERN AFFILIATE — PATCH PPOB MANUAL & TAGIHAN (WIFI / PLN BULANAN)
 * Drop-in module: upload ke root GitHub lalu tambahkan 1 baris sebelum </body> di index.html:
 *   <script src="./ppob-manual-tagihan-patch.js"></script>
 *
 * Fitur:
 * 1. Override auto-reply & modal Paste Hasil Transaksi untuk PPOB manual (OVO, DANA, ShopeePay, GoPay)
 *    - Auto-reply saat user klik Proses
 *    - Admin paste hasil transaksi -> sistem deteksi nominal otomatis + tambah biaya admin
 *    - Klik Kirim -> potong Saldo Utama user + catat komisi 7 chain + rekap history Admin & User
 * 2. Menu baru: Bayar WiFi & PLN Bulanan (Pascabayar)
 *    - Tahap 1: User masukkan IDPEL -> auto-reply cek tagihan -> Admin paste hasil cek -> otomatis + Rp 2.500
 *    - Guard Saldo: Tombol "Bayar Sekarang" disembunyikan & nonaktif jika Saldo Utama < Total Tagihan
 *    - Tahap 2: User klik Bayar -> auto-reply koneksi server -> Admin paste hasil bayar -> potong Saldo Utama + selesai
 * ===================================================================== */
(function () {
  'use strict';

  const MSG_PROSES =
    'Harap menunggu beberapa saat, system sedang koneksi dengan server terkait, proses sedang di lakukan dan jangan melakukan transaksi ulang sebelum ada balasan dari centre toko modern';
  const MSG_CEK_TAGIHAN =
    'Harap tunggu beberapa saat, system sedang melakukan pengecekan tagihan anda';
  const TAGIHAN_ADMIN_FEE = 2500;

  // Format angka ke Rupiah aman
  function fmtRp(n) {
    const val = Math.round(Number(n) || 0);
    if (typeof window.rupiah === 'function') return window.rupiah(val);
    return 'Rp ' + val.toLocaleString('id-ID');
  }

  // Ekstrak nominal rupiah dari teks paste (mis: "Rp 50.000", "Nominal: 50000", "Total 125.500")
  function parseNominalFromText(text) {
    if (!text) return 0;
    const raw = String(text);
    // Prioritas 1: setelah kata kunci tagihan/nominal/total/bayar/jumlah
    const kwRegex = /(?:total|tagihan|nominal|jumlah|bayar|nilai)\s*[:=-]?\s*(?:rp\.?\s*)?([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]{4,})/i;
    const kwMatch = raw.match(kwRegex);
    if (kwMatch && kwMatch[1]) {
      return parseInt(kwMatch[1].replace(/[.,]/g, ''), 10) || 0;
    }
    // Prioritas 2: format Rp xxx.xxx
    const rpRegex = /rp\.?\s*([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]{4,})/gi;
    const rpMatches = [];
    let m;
    while ((m = rpRegex.exec(raw)) !== null) {
      const n = parseInt(m[1].replace(/[.,]/g, ''), 10) || 0;
      if (n >= 1000) rpMatches.push(n);
    }
    if (rpMatches.length > 0) return rpMatches[0];
    // Prioritas 3: angka terformat ribuan standalone
    const numRegex = /\b([0-9]{1,3}(?:\.[0-9]{3})+)\b/g;
    const nums = [];
    while ((m = numRegex.exec(raw)) !== null) {
      const n = parseInt(m[1].replace(/\./g, ''), 10) || 0;
      if (n >= 1000) nums.push(n);
    }
    if (nums.length > 0) return nums[0];
    return 0;
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getUserBalance() {
    if (window.currentUser && window.currentUser.saldoUtama != null) {
      return Number(window.currentUser.saldoUtama) || 0;
    }
    return 0;
  }

  // Modal umum untuk Admin paste hasil transaksi / cek tagihan
  function ensureAdminReplyModal() {
    let modal = document.getElementById('tmAdminPasteModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'tmAdminPasteModal';
    modal.style.cssText =
      'position:fixed;inset:0;background:rgba(2,6,23,0.72);z-index:99999;display:none;align-items:center;justify-content:center;padding:16px;';
    modal.innerHTML = `
      <div style="background:#ffffff;color:#0f172a;width:100%;max-width:460px;border-radius:14px;padding:16px;box-shadow:0 20px 50px rgba(0,0,0,0.45);max-height:90vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <h3 id="tmModalTitle" style="margin:0;font-size:15px;font-weight:800;">Paste Hasil Transaksi</h3>
          <button type="button" id="tmModalClose" style="background:#e2e8f0;color:#0f172a;border:0;border-radius:8px;padding:4px 10px;font-weight:700;cursor:pointer;">✕</button>
        </div>
        <div id="tmModalInfo" style="background:#f1f5f9;border-radius:10px;padding:10px;font-size:12px;margin-bottom:10px;line-height:1.45;"></div>
        <label style="display:block;font-size:12px;font-weight:700;margin-bottom:4px;">Paste Hasil dari Server / Aplikasi:</label>
        <textarea id="tmModalPasteText" rows="5" placeholder="Tempel (paste) hasil transaksi atau cek tagihan di sini..." style="width:100%;box-sizing:border-box;border:1.5px solid #cbd5e1;border-radius:10px;padding:8px;font-size:12px;font-family:inherit;"></textarea>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;">
          <div>
            <label id="tmModalNominalLbl" style="display:block;font-size:11px;font-weight:700;margin-bottom:3px;">Nilai Terdeteksi (Rp)</label>
            <input id="tmModalNominal" type="number" min="0" style="width:100%;box-sizing:border-box;border:1.5px solid #cbd5e1;border-radius:8px;padding:7px;font-size:13px;font-weight:700;">
          </div>
          <div>
            <label style="display:block;font-size:11px;font-weight:700;margin-bottom:3px;">Biaya Admin (Rp)</label>
            <input id="tmModalAdminFee" type="number" min="0" style="width:100%;box-sizing:border-box;border:1.5px solid #cbd5e1;border-radius:8px;padding:7px;font-size:13px;font-weight:700;">
          </div>
        </div>
        <div id="tmModalBreakdown" style="margin-top:10px;background:#fefce8;border:1px solid #f59e0b;border-radius:10px;padding:9px;font-size:12.5px;line-height:1.45;"></div>
        <div id="tmModalErr" style="margin-top:8px;color:#b91c1c;font-size:12px;font-weight:700;"></div>
        <div style="display:flex;gap:8px;margin-top:12px;">
          <button type="button" id="tmModalCancel" style="flex:1;background:#e2e8f0;color:#0f172a;border:0;border-radius:10px;padding:10px;font-weight:700;cursor:pointer;">Batal</button>
          <button type="button" id="tmModalSubmit" style="flex:2;background:#059669;color:#ffffff;border:0;border-radius:10px;padding:10px;font-weight:800;cursor:pointer;">Kirim Auto Reply</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    const closeFn = () => { modal.style.display = 'none'; };
    modal.querySelector('#tmModalClose').onclick = closeFn;
    modal.querySelector('#tmModalCancel').onclick = closeFn;
    return modal;
  }

  function openPasteModal(opts) {
    const modal = ensureAdminReplyModal();
    const titleEl = modal.querySelector('#tmModalTitle');
    const infoEl = modal.querySelector('#tmModalInfo');
    const pasteEl = modal.querySelector('#tmModalPasteText');
    const nomLbl = modal.querySelector('#tmModalNominalLbl');
    const nomEl = modal.querySelector('#tmModalNominal');
    const feeEl = modal.querySelector('#tmModalAdminFee');
    const brkEl = modal.querySelector('#tmModalBreakdown');
    const errEl = modal.querySelector('#tmModalErr');
    const submitBtn = modal.querySelector('#tmModalSubmit');

    titleEl.textContent = opts.title || 'Paste Hasil Transaksi';
    infoEl.innerHTML = opts.infoHtml || '';
    nomLbl.textContent = opts.nominalLabel || 'Nilai Terdeteksi (Rp)';
    pasteEl.value = opts.initialText || '';
    nomEl.value = Math.round(Number(opts.initialNominal) || 0);
    feeEl.value = Math.round(Number(opts.adminFee) || 0);
    feeEl.readOnly = Boolean(opts.lockAdminFee);
    submitBtn.textContent = opts.submitLabel || 'Kirim Auto Reply';
    errEl.textContent = '';

    function refreshBreakdown() {
      const nom = Math.max(0, Math.round(Number(nomEl.value) || 0));
      const fee = Math.max(0, Math.round(Number(feeEl.value) || 0));
      const total = nom + fee;
      brkEl.innerHTML =
        `<div>${escapeHtml(opts.nominalLabel || 'Nilai')}: <b>${fmtRp(nom)}</b></div>` +
        `<div>Biaya Admin: <b>${fmtRp(fee)}</b></div>` +
        `<div style="border-top:1px dashed #d97706;margin-top:4px;padding-top:4px;">` +
        `<b>Total ${escapeHtml(opts.totalLabel || 'Potong Saldo Utama')}: <span style="color:#0f172a;font-size:14px;">${fmtRp(total)}</span></b></div>`;
    }

    pasteEl.oninput = () => {
      const parsed = parseNominalFromText(pasteEl.value);
      if (parsed > 0) nomEl.value = parsed;
      refreshBreakdown();
    };
    nomEl.oninput = refreshBreakdown;
    feeEl.oninput = refreshBreakdown;
    refreshBreakdown();

    submitBtn.onclick = async () => {
      errEl.textContent = '';
      const rawText = pasteEl.value.trim();
      const nom = Math.max(0, Math.round(Number(nomEl.value) || 0));
      const fee = Math.max(0, Math.round(Number(feeEl.value) || 0));
      const total = nom + fee;
      if (!rawText) {
        errEl.textContent = 'Mohon paste hasil terlebih dahulu.';
        return;
      }
      if (nom <= 0) {
        errEl.textContent = 'Nilai nominal belum valid. Cek kembali angka yang terdeteksi.';
        return;
      }
      submitBtn.disabled = true;
      const prevTxt = submitBtn.textContent;
      submitBtn.textContent = '⏳ Memproses...';
      try {
        await opts.onSubmit({ rawText, nominal: nom, adminFee: fee, total });
        modal.style.display = 'none';
      } catch (e) {
        errEl.textContent = e && e.message ? e.message : String(e);
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = prevTxt;
      }
    };

    modal.style.display = 'flex';
  }

  // =====================================================================
  // BAGIAN 1: REVISI PPOB MANUAL (OVO, DANA, ShopeePay, GoPay, dll.)
  // =====================================================================
  function patchEwalletManualFlow() {
    if (typeof window.ajukanEwallet === 'function' && !window._tmOrigAjukanEwallet) {
      window._tmOrigAjukanEwallet = window.ajukanEwallet;
      window.ajukanEwallet = async function () {
        const msg = document.getElementById('ewalletMsg');
        if (!window.currentUser) return;
        const phone = (document.getElementById('ewalletPhone')?.value || '').replace(/[^0-9]/g, '');
        const nominal = Math.round(Number(document.getElementById('ewalletNominal')?.value || 0));
        if (phone.length < 9) {
          if (msg) msg.innerHTML = '<div class="msg err">Nomor HP tujuan tidak valid.</div>';
          return;
        }
        if (!nominal || nominal < 10000) {
          if (msg) msg.innerHTML = '<div class="msg err">Nominal top up minimal Rp 10.000.</div>';
          return;
        }
        const cfg = window.ewalletConfig || { biayaAdmin: 2000 };
        const biayaAdmin = Number(cfg.biayaAdmin != null ? cfg.biayaAdmin : 2000);
        const modalFee = typeof window.getEwalletModalFee === 'function' ? window.getEwalletModalFee(window.selectedEwalletProvider || 'OVO') : 500;
        const totalCharge = nominal + biayaAdmin;
        if (getUserBalance() < totalCharge) {
          if (msg) {
            msg.innerHTML = `<div class="msg err">Saldo Utama tidak mencukupi. Butuh <b>${fmtRp(totalCharge)}</b>, saldo Anda <b>${fmtRp(getUserBalance())}</b>.</div>`;
          }
          return;
        }
        const btn = document.getElementById('btnAjukanEwallet');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ Mengirim pesanan...'; }
        try {
          const provider = window.selectedEwalletProvider || 'OVO';
          const ref = await window.db.collection('ewalletOrders').add({
            source: 'toko_modern',
            brandName: 'TOKO MODERN AFILIATTE',
            userId: window.currentUser.id,
            userName: window.currentUser.name || 'Afiliator',
            userPhone: window.currentUser.phone || '',
            userRole: 'member',
            provider,
            targetNumber: phone,
            nominal,
            biayaAdmin,
            modalFee,
            systemFee: 0,
            masterMarkup: 0,
            komisiPerChain: 100,
            totalCharge,
            status: 'Pending',
            replyMessage: MSG_PROSES,
            createdAt: Date.now()
          });
          if (typeof window.EWALLET_WORKER_URL !== 'undefined' && window.EWALLET_WORKER_URL) {
            fetch(window.EWALLET_WORKER_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'ewallet-notify', orderId: ref.id })
            }).catch(() => {});
          }
          if (msg) {
            msg.innerHTML = `<div class="msg ok">⏳ <b>${MSG_PROSES}</b><br><small>Pesanan <b>${escapeHtml(provider)} ${fmtRp(nominal)}</b> ke <b>${escapeHtml(phone)}</b> telah diterima centre.</small></div>`;
          }
          const nomInput = document.getElementById('ewalletNominal');
          if (nomInput) nomInput.value = '';
          if (typeof window.updateEwalletBreakdown === 'function') window.updateEwalletBreakdown();
          if (typeof window.startUserEwalletListener === 'function') window.startUserEwalletListener();
        } catch (e) {
          if (msg) msg.innerHTML = `<div class="msg err">Gagal mengajukan transaksi: ${escapeHtml(e.message)}</div>`;
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = '💳 Ajukan Top Up E-Wallet'; }
        }
      };
    }

    // Override tombol ✅ Selesai admin agar membuka modal Paste Hasil Transaksi
    if (typeof window.eksekusiEwalletBerhasil === 'function' && !window._tmOrigEksekusiEwalletBerhasil) {
      window._tmOrigEksekusiEwalletBerhasil = window.eksekusiEwalletBerhasil;
      window.eksekusiEwalletBerhasil = async function (id) {
        const snap = await window.db.collection('ewalletOrders').doc(id).get();
        if (!snap.exists) return;
        const x = snap.data() || {};
        if (x.status !== 'Pending') return;
        const defaultFee = Number(x.biayaAdmin != null ? x.biayaAdmin : ((window.ewalletConfig && window.ewalletConfig.biayaAdmin) || 2000));
        openPasteModal({
          title: `Paste Hasil ${x.provider || 'PPOB'} & Potong Saldo`,
          infoHtml:
            `Pemesan: <b>${escapeHtml(x.userName || '-')}</b> (${escapeHtml(x.userPhone || '-')})<br>` +
            `Tujuan: <b>${escapeHtml(x.provider || '')} • ${escapeHtml(x.targetNumber || '')}</b><br>` +
            `Pengajuan awal: <b>${fmtRp(x.nominal || 0)}</b>`,
          nominalLabel: 'Nilai dari Hasil Paste (Rp)',
          totalLabel: 'Potong Saldo Utama',
          initialNominal: Number(x.nominal || 0),
          adminFee: defaultFee,
          lockAdminFee: false,
          submitLabel: '✅ Kirim Auto Reply & Potong Saldo',
          onSubmit: async ({ rawText, nominal, adminFee, total }) => {
            const modalFee = Number(x.modalFee != null ? x.modalFee : (typeof window.getEwalletModalFee === 'function' ? window.getEwalletModalFee(x.provider) : 500));
            const brandName = x.brandName || (x.source === 'master_pulsa' ? 'MASTER PULSA' : 'TOKO MODERN AFILIATTE');
            let totalKomisiDistributed = 0;
            let adminKomisiRef = 0;
            let keuntunganBersihAdmin = 0;
            const komisiRecipients = [];

            if (x.source === 'master_pulsa') {
              const buyerRef = window.db.collection('mpUsers').doc(x.userId);
              const buyerSnap = await buyerRef.get();
              if (!buyerSnap.exists) throw new Error('Akun Master Pulsa / Agen tidak ditemukan.');
              if ((buyerSnap.data().depositSaldo || 0) < total) {
                throw new Error(`Saldo deposit pemesan tidak mencukupi (butuh ${fmtRp(total)}).`);
              }
              const systemFee = Number(x.systemFee != null ? x.systemFee : 100);
              const masterMarkup = Number(x.masterMarkup || 0);
              await buyerRef.update({ depositSaldo: firebase.firestore.FieldValue.increment(-total) });
              if (x.userRole === 'agen' && x.masterId && masterMarkup > 0) {
                await window.db.collection('mpUsers').doc(x.masterId).update({
                  labaMarkup: firebase.firestore.FieldValue.increment(masterMarkup)
                });
              }
              keuntunganBersihAdmin = systemFee;
              await window.db.collection('settings').doc('adminSaldo').set({
                saldo: firebase.firestore.FieldValue.increment(systemFee)
              }, { merge: true });
            } else {
              const uRef = window.db.collection('users').doc(x.userId);
              const uSnap = await uRef.get();
              if (!uSnap.exists) throw new Error('Akun user tidak ditemukan.');
              const currSaldo = Number(uSnap.data().saldoUtama || 0);
              if (currSaldo < total) {
                throw new Error(`Saldo Utama user tidak mencukupi (tersedia ${fmtRp(currSaldo)}, butuh ${fmtRp(total)}).`);
              }
              const komisiPerChain = Number(x.komisiPerChain != null ? x.komisiPerChain : 100);
              await uRef.update({
                saldoUtama: firebase.firestore.FieldValue.increment(-total),
                totalItemsBought: firebase.firestore.FieldValue.increment(1),
                lastShoppedAt: Date.now()
              });

              const allUsersSnap = await window.db.collection('users').get();
              const allUsers = allUsersSnap.docs.map(d => ({ id: d.id, ...d.data() }));
              let currId = uSnap.data().parentId || (typeof window.ADMIN_ID !== 'undefined' ? window.ADMIN_ID : '');
              let memberKomisiPaid = 0;
              for (let depth = 1; depth <= 7 && currId && komisiPerChain > 0; depth++) {
                if (typeof window.ADMIN_ID !== 'undefined' && currId === window.ADMIN_ID) {
                  adminKomisiRef += komisiPerChain;
                  break;
                }
                const upline = allUsers.find(u => u.id === currId);
                if (!upline) break;
                await window.db.collection('users').doc(upline.id).update({
                  komisiReferral: firebase.firestore.FieldValue.increment(komisiPerChain)
                });
                memberKomisiPaid += komisiPerChain;
                komisiRecipients.push({ userId: upline.id, userName: upline.name || 'Afiliator', amount: komisiPerChain, chain: depth });
                currId = upline.parentId || (typeof window.ADMIN_ID !== 'undefined' ? window.ADMIN_ID : '');
              }
              totalKomisiDistributed = memberKomisiPaid + adminKomisiRef;
              keuntunganBersihAdmin = total - (nominal + modalFee) - totalKomisiDistributed;
              await window.db.collection('settings').doc('adminSaldo').set({
                saldo: firebase.firestore.FieldValue.increment(keuntunganBersihAdmin),
                komisiReferral: firebase.firestore.FieldValue.increment(adminKomisiRef)
              }, { merge: true });
            }

            const replyMessage =
              `[${brandName}] ✅ Transaksi ${x.provider} ke ${x.targetNumber} BERHASIL.\n` +
              `Nilai: ${fmtRp(nominal)}\nBiaya Admin: ${fmtRp(adminFee)}\nTotal Potong Saldo Utama: ${fmtRp(total)}\n\n` +
              `Hasil Transaksi:\n${rawText}`;

            await window.db.collection('ewalletOrders').doc(id).update({
              nominal,
              biayaAdmin: adminFee,
              totalCharge: total,
              rawResultText: rawText,
              status: 'Berhasil',
              replyMessage,
              komisiRecipients,
              totalKomisiDistributed,
              keuntunganBersihAdmin,
              completedAt: Date.now()
            });

            if (typeof window.sendViaFonnte === 'function' && x.userPhone) {
              window.sendViaFonnte(x.userPhone, replyMessage).catch(() => {});
            }
            if (typeof window.loadAdminEwalletList === 'function') window.loadAdminEwalletList();
          }
        });
      };
    }
  }

  // =====================================================================
  // BAGIAN 2: PEMBAYARAN WIFI & PLN BULANAN (PASCABAYAR)
  // =====================================================================
  let selectedTagihanType = 'PLN Bulanan';
  let tagihanUserUnsub = null;
  let tagihanAdminUnsub = null;

  function injectUserTagihanUI() {
    const qlContainer = document.getElementById('qlBtn_GoPay')?.parentElement;
    if (qlContainer && !document.getElementById('qlBtn_pln_pasca')) {
      const btnPln = document.createElement('button');
      btnPln.type = 'button';
      btnPln.id = 'qlBtn_pln_pasca';
      btnPln.className = 'small';
      btnPln.style.cssText = 'background:#b45309;color:#fff;font-weight:800;padding:12px 8px;border:2px solid #fde047;border-radius:10px;cursor:pointer;';
      btnPln.textContent = '🧾 PLN Bulanan';
      btnPln.onclick = () => openTagihanPanel('PLN Bulanan');

      const btnWifi = document.createElement('button');
      btnWifi.type = 'button';
      btnWifi.id = 'qlBtn_wifi';
      btnWifi.className = 'small';
      btnWifi.style.cssText = 'background:#4338ca;color:#fff;font-weight:800;padding:12px 8px;border:2px solid #a5b4fc;border-radius:10px;cursor:pointer;';
      btnWifi.textContent = '📶 Bayar WiFi';
      btnWifi.onclick = () => openTagihanPanel('WiFi');

      qlContainer.appendChild(btnPln);
      qlContainer.appendChild(btnWifi);
    }

    const anchor = document.getElementById('cardEwalletHistory') || document.getElementById('cardTopupEwallet');
    if (anchor && !document.getElementById('cardTagihanPasca')) {
      const card = document.createElement('div');
      card.id = 'cardTagihanPasca';
      card.className = 'card hidden';
      card.innerHTML = `
        <h2 id="tagihanCardTitle">🧾 Cek &amp; Bayar PLN Bulanan</h2>
        <p style="font-size:12px;color:#64748b;">Masukkan ID Pelanggan untuk pengecekan tagihan. Biaya admin otomatis <b>Rp 2.500</b> ditambahkan setelah hasil cek dikirim centre.</p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0;">
          <button type="button" id="tgTypePln" class="small" style="background:#b45309;color:#fff;font-weight:800;padding:10px;border:3px solid #fde047;border-radius:8px;cursor:pointer;">🧾 PLN Bulanan</button>
          <button type="button" id="tgTypeWifi" class="small" style="background:#4338ca;color:#fff;font-weight:800;padding:10px;border:2px solid transparent;border-radius:8px;cursor:pointer;">📶 Bayar WiFi</button>
        </div>
        <label style="display:block;font-size:12px;font-weight:700;margin-top:6px;">ID Pelanggan (IDPEL)</label>
        <input id="tagihanIdpel" type="text" placeholder="Contoh: 530012345678" style="width:100%;box-sizing:border-box;margin-bottom:8px;">
        <button type="button" id="btnCekTagihanPasca" class="success" style="width:100%;font-weight:800;">🔍 Cek Tagihan</button>
        <div id="tagihanMsg" style="margin-top:8px;"></div>
        <div style="border-top:1px solid #e2e8f0;margin-top:14px;padding-top:10px;">
          <h3 style="margin:0 0 8px;font-size:14px;">Riwayat Cek &amp; Bayar Tagihan</h3>
          <div id="userTagihanHistory"><p style="color:#94a3b8;font-size:12px;">Belum ada riwayat tagihan WiFi / PLN Bulanan.</p></div>
        </div>
      `;
      anchor.insertAdjacentElement('afterend', card);

      document.getElementById('tgTypePln').onclick = () => selectTagihanType('PLN Bulanan');
      document.getElementById('tgTypeWifi').onclick = () => selectTagihanType('WiFi');
      document.getElementById('btnCekTagihanPasca').onclick = ajukanCekTagihan;
    }
  }

  function selectTagihanType(type) {
    selectedTagihanType = type;
    const tPln = document.getElementById('tgTypePln');
    const tWifi = document.getElementById('tgTypeWifi');
    const title = document.getElementById('tagihanCardTitle');
    if (tPln) tPln.style.border = type === 'PLN Bulanan' ? '3px solid #fde047' : '2px solid transparent';
    if (tWifi) tWifi.style.border = type === 'WiFi' ? '3px solid #fde047' : '2px solid transparent';
    if (title) title.textContent = type === 'WiFi' ? '📶 Cek & Bayar WiFi' : '🧾 Cek & Bayar PLN Bulanan';
  }

  function openTagihanPanel(type) {
    injectUserTagihanUI();
    if (typeof window.resetPpobPanelsCollapsed === 'function') window.resetPpobPanelsCollapsed();
    selectTagihanType(type || 'PLN Bulanan');
    const card = document.getElementById('cardTagihanPasca');
    if (card) {
      card.classList.remove('hidden');
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    const foldBtn = document.getElementById('btnPpobFoldAll');
    if (foldBtn) foldBtn.classList.remove('hidden');
    startUserTagihanListener();
  }

  async function ajukanCekTagihan() {
    const msg = document.getElementById('tagihanMsg');
    if (!window.currentUser) {
      if (msg) msg.innerHTML = '<div class="msg err">Silakan masuk akun terlebih dahulu.</div>';
      return;
    }
    const idpel = (document.getElementById('tagihanIdpel')?.value || '').trim();
    if (idpel.length < 4) {
      if (msg) msg.innerHTML = '<div class="msg err">Masukkan ID Pelanggan (IDPEL) yang valid.</div>';
      return;
    }
    const btn = document.getElementById('btnCekTagihanPasca');
    btn.disabled = true;
    btn.textContent = '⏳ Mengirim permintaan...';
    try {
      const ref = await window.db.collection('tagihanOrders').add({
        userId: window.currentUser.id,
        userName: window.currentUser.name || 'Afiliator',
        userPhone: window.currentUser.phone || '',
        jenis: selectedTagihanType,
        idpel,
        status: 'Cek Tagihan',
        biayaAdmin: TAGIHAN_ADMIN_FEE,
        nominalTagihan: 0,
        totalTagihan: 0,
        cekResultText: '',
        bayarResultText: '',
        replyMessage: MSG_CEK_TAGIHAN,
        createdAt: Date.now()
      });
      if (msg) {
        msg.innerHTML = `<div class="msg ok">⏳ <b>${MSG_CEK_TAGIHAN}</b><br><small>${escapeHtml(selectedTagihanType)} IDPEL: <b>${escapeHtml(idpel)}</b></small></div>`;
      }
      document.getElementById('tagihanIdpel').value = '';
      if (typeof window.sendViaFonnte === 'function' && window.currentUser.phone) {
        window.sendViaFonnte(window.currentUser.phone, `[TOKO MODERN] ${MSG_CEK_TAGIHAN} (${selectedTagihanType} IDPEL: ${idpel})`).catch(() => {});
      }
      if (typeof window.triggerTxAlert === 'function') {
        window.triggerTxAlert('ppob', `🧾 Cek Tagihan ${selectedTagihanType}`, `${window.currentUser.name || 'User'} • IDPEL ${idpel}`);
      }
      startUserTagihanListener();
      return ref.id;
    } catch (e) {
      if (msg) msg.innerHTML = `<div class="msg err">Gagal mengirim permintaan: ${escapeHtml(e.message)}</div>`;
    } finally {
      btn.disabled = false;
      btn.textContent = '🔍 Cek Tagihan';
    }
  }

  function startUserTagihanListener() {
    if (!window.currentUser || typeof window.db === 'undefined' || !window.db) return;
    if (tagihanUserUnsub) tagihanUserUnsub();
    tagihanUserUnsub = window.db
      .collection('tagihanOrders')
      .where('userId', '==', window.currentUser.id)
      .onSnapshot(snap => {
        const box = document.getElementById('userTagihanHistory');
        if (!box) return;
        const list = snap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        if (list.length === 0) {
          box.innerHTML = '<p style="color:#94a3b8;font-size:12px;">Belum ada riwayat tagihan WiFi / PLN Bulanan.</p>';
          return;
        }
        const saldo = getUserBalance();
        box.innerHTML = list.slice(0, 30).map(x => {
          const isOk = x.status === 'Berhasil';
          const isWaitPay = x.status === 'Menunggu Bayar';
          const total = Number(x.totalTagihan || 0);
          const cukup = saldo >= total && total > 0;
          const badgeColor = isOk ? '#059669' : (isWaitPay ? '#d97706' : '#0284c7');
          let actionHtml = '';
          if (isWaitPay) {
            if (cukup) {
              actionHtml = `<button type="button" onclick="window._tmBayarTagihan('${x.id}')" style="margin-top:8px;width:100%;background:#059669;color:#fff;border:0;border-radius:8px;padding:9px;font-weight:800;cursor:pointer;">💳 Bayar Sekarang (${fmtRp(total)})</button>`;
            } else {
              actionHtml = `<div style="margin-top:8px;background:#fef2f2;border:1px solid #fca5a5;color:#b91c1c;border-radius:8px;padding:8px;font-size:11.5px;font-weight:700;">Saldo Utama tidak mencukupi (tersedia ${fmtRp(saldo)}, kurang ${fmtRp(Math.max(0, total - saldo))}). Tombol bayar dinonaktifkan hingga saldo cukup.</div>`;
            }
          }
          return `
            <div style="border:1px solid #cbd5e1;border-radius:10px;padding:10px;margin-bottom:8px;font-size:12px;background:#fff;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <b>${escapeHtml(x.jenis)} • ${escapeHtml(x.idpel)}</b>
                <span style="background:${badgeColor};color:#fff;font-size:10px;font-weight:800;padding:3px 8px;border-radius:999px;">${escapeHtml(x.status)}</span>
              </div>
              ${total > 0 ? `<div style="margin-top:4px;color:#0f172a;">Tagihan: <b>${fmtRp(x.nominalTagihan || 0)}</b> + Admin: <b>${fmtRp(x.biayaAdmin || TAGIHAN_ADMIN_FEE)}</b> = <b style="color:#b45309;">${fmtRp(total)}</b></div>` : ''}
              <div style="margin-top:4px;color:#334155;white-space:pre-line;">${escapeHtml(x.replyMessage || '')}</div>
              ${actionHtml}
              <div style="margin-top:4px;color:#94a3b8;font-size:10.5px;">${new Date(x.createdAt || Date.now()).toLocaleString('id-ID')}</div>
            </div>
          `;
        }).join('');
      });
  }

  window._tmBayarTagihan = async function (id) {
    if (!window.currentUser) return;
    const ref = window.db.collection('tagihanOrders').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return;
    const x = snap.data() || {};
    if (x.status !== 'Menunggu Bayar') return;
    const total = Number(x.totalTagihan || 0);
    if (getUserBalance() < total) {
      alert(`Saldo Utama tidak mencukupi. Butuh ${fmtRp(total)}.`);
      return;
    }
    await ref.update({
      status: 'Proses Bayar',
      replyMessage: MSG_PROSES,
      payRequestedAt: Date.now()
    });
    if (typeof window.sendViaFonnte === 'function' && x.userPhone) {
      window.sendViaFonnte(x.userPhone, `[TOKO MODERN] ${MSG_PROSES}`).catch(() => {});
    }
    if (typeof window.triggerTxAlert === 'function') {
      window.triggerTxAlert('ppob', `💳 Bayar ${x.jenis} Diminta!`, `${x.userName || 'User'} • IDPEL ${x.idpel} • Total ${fmtRp(total)}`);
    }
  };

  // =====================================================================
  // PANEL ADMIN TAGIHAN (WIFI & PLN BULANAN)
  // =====================================================================
  function injectAdminTagihanUI() {
    const adminTab = document.getElementById('tabAdminPpob');
    if (!adminTab || document.getElementById('adminTagihanPanel')) return;
    const panel = document.createElement('div');
    panel.id = 'adminTagihanPanel';
    panel.className = 'card';
    panel.style.marginTop = '14px';
    panel.innerHTML = `
      <h2 style="margin-top:0;">🧾 Kelola Tagihan WiFi &amp; PLN Bulanan</h2>
      <p style="font-size:12px;color:#64748b;margin-top:0;">Tahap 1: Paste hasil cek tagihan (sistem otomatis + Rp 2.500). Tahap 2: Setelah user klik Bayar, paste hasil bayar &amp; kirim untuk memotong Saldo Utama otomatis.</p>
      <div id="adminTagihanList" style="overflow-x:auto;"><p style="color:#94a3b8;font-size:12px;">Memuat daftar tagihan...</p></div>
    `;
    adminTab.appendChild(panel);
    startAdminTagihanListener();
  }

  function startAdminTagihanListener() {
    if (typeof window.db === 'undefined' || !window.db || tagihanAdminUnsub) return;
    tagihanAdminUnsub = window.db.collection('tagihanOrders').onSnapshot(snap => {
      const box = document.getElementById('adminTagihanList');
      if (!box) return;
      const orderRank = s => (s === 'Proses Bayar' ? 0 : (s === 'Cek Tagihan' ? 1 : (s === 'Menunggu Bayar' ? 2 : 3)));
      const list = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => {
          const d = orderRank(a.status) - orderRank(b.status);
          if (d !== 0) return d;
          return (b.createdAt || 0) - (a.createdAt || 0);
        });
      if (list.length === 0) {
        box.innerHTML = '<p style="color:#94a3b8;font-size:12px;">Belum ada permintaan cek/bayar tagihan WiFi atau PLN Bulanan.</p>';
        return;
      }
      box.innerHTML = '<table><tr><th>Tanggal</th><th>Pemesan</th><th>Jenis &amp; IDPEL</th><th>Tagihan &amp; Total</th><th>Status</th><th>Aksi Admin</th></tr>' +
        list.map(x => {
          let action = '<small style="color:#64748b;">Menunggu user</small>';
          if (x.status === 'Cek Tagihan') {
            action = `<button type="button" class="small" style="background:#0284c7;color:#fff;font-weight:700;" onclick="window._tmAdminKirimCek('${x.id}')">📋 Paste Hasil Cek</button>`;
          } else if (x.status === 'Proses Bayar') {
            action = `<button type="button" class="success small" onclick="window._tmAdminKirimBayar('${x.id}')">✅ Paste Hasil Bayar</button>`;
          } else if (x.status === 'Berhasil') {
            action = '<small style="color:#059669;font-weight:700;">Lunas &amp; tercatat</small>';
          }
          return `<tr>
            <td>${new Date(x.createdAt || Date.now()).toLocaleString('id-ID')}</td>
            <td><b>${escapeHtml(x.userName || '-')}</b><br><small>${escapeHtml(x.userPhone || '')}</small></td>
            <td><b>${escapeHtml(x.jenis)}</b><br>${escapeHtml(x.idpel)}</td>
            <td>${x.totalTagihan > 0 ? `Tagihan: ${fmtRp(x.nominalTagihan || 0)}<br>Admin: ${fmtRp(x.biayaAdmin || TAGIHAN_ADMIN_FEE)}<br><b>Total: ${fmtRp(x.totalTagihan)}</b>` : '-'}</td>
            <td><b>${escapeHtml(x.status)}</b></td>
            <td>${action}</td>
          </tr>`;
        }).join('') + '</table>';
    });
  }

  window._tmAdminKirimCek = async function (id) {
    const snap = await window.db.collection('tagihanOrders').doc(id).get();
    if (!snap.exists) return;
    const x = snap.data() || {};
    openPasteModal({
      title: `Paste Hasil Cek Tagihan (${x.jenis})`,
      infoHtml: `Pemesan: <b>${escapeHtml(x.userName || '-')}</b><br>Jenis: <b>${escapeHtml(x.jenis)}</b> • IDPEL: <b>${escapeHtml(x.idpel)}</b>`,
      nominalLabel: 'Nominal Tagihan (Rp)',
      totalLabel: 'Total Tagihan (User)',
      initialNominal: Number(x.nominalTagihan || 0),
      adminFee: TAGIHAN_ADMIN_FEE,
      lockAdminFee: true,
      submitLabel: '📤 Kirim Hasil Cek ke User',
      onSubmit: async ({ rawText, nominal, adminFee, total }) => {
        const replyMessage =
          `[TOKO MODERN] Hasil Cek Tagihan ${x.jenis} (${x.idpel}):\n${rawText}\n\n` +
          `Tagihan: ${fmtRp(nominal)}\nBiaya Admin: ${fmtRp(adminFee)}\nTotal Tagihan: ${fmtRp(total)}\n\n` +
          `Silakan klik "Bayar Sekarang" di menu Tagihan jika Saldo Utama mencukupi.`;
        await window.db.collection('tagihanOrders').doc(id).update({
          status: 'Menunggu Bayar',
          nominalTagihan: nominal,
          biayaAdmin: adminFee,
          totalTagihan: total,
          cekResultText: rawText,
          replyMessage,
          checkedAt: Date.now()
        });
        if (typeof window.sendViaFonnte === 'function' && x.userPhone) {
          window.sendViaFonnte(x.userPhone, replyMessage).catch(() => {});
        }
      }
    });
  };

  window._tmAdminKirimBayar = async function (id) {
    const snap = await window.db.collection('tagihanOrders').doc(id).get();
    if (!snap.exists) return;
    const x = snap.data() || {};
    openPasteModal({
      title: `Paste Hasil Bayar ${x.jenis} & Potong Saldo`,
      infoHtml:
        `Pemesan: <b>${escapeHtml(x.userName || '-')}</b><br>` +
        `IDPEL: <b>${escapeHtml(x.idpel)}</b><br>` +
        `Total yang akan dipotong: <b>${fmtRp(x.totalTagihan || 0)}</b>`,
      nominalLabel: 'Nominal Tagihan (Rp)',
      totalLabel: 'Potong Saldo Utama',
      initialNominal: Number(x.nominalTagihan || 0),
      adminFee: Number(x.biayaAdmin || TAGIHAN_ADMIN_FEE),
      lockAdminFee: true,
      submitLabel: '✅ Kirim Bukti & Potong Saldo',
      onSubmit: async ({ rawText, nominal, adminFee, total }) => {
        const uRef = window.db.collection('users').doc(x.userId);
        await window.db.runTransaction(async tx => {
          const uDoc = await tx.get(uRef);
          if (!uDoc.exists) throw new Error('Akun user tidak ditemukan.');
          const saldoNow = Number(uDoc.data().saldoUtama || 0);
          if (saldoNow < total) {
            throw new Error(`Saldo Utama user tidak mencukupi (tersedia ${fmtRp(saldoNow)}, butuh ${fmtRp(total)}).`);
          }
          tx.update(uRef, {
            saldoUtama: firebase.firestore.FieldValue.increment(-total),
            lastShoppedAt: Date.now()
          });
          const replyMessage =
            `[TOKO MODERN] ✅ Pembayaran ${x.jenis} (${x.idpel}) BERHASIL.\n` +
            `Tagihan: ${fmtRp(nominal)}\nBiaya Admin: ${fmtRp(adminFee)}\nTotal Potong Saldo Utama: ${fmtRp(total)}\n\n` +
            `Bukti Transaksi:\n${rawText}`;
          tx.update(window.db.collection('tagihanOrders').doc(id), {
            status: 'Berhasil',
            bayarResultText: rawText,
            replyMessage,
            completedAt: Date.now()
          });
        });
        if (typeof window.sendViaFonnte === 'function' && x.userPhone) {
          window.sendViaFonnte(
            x.userPhone,
            `[TOKO MODERN] ✅ Pembayaran ${x.jenis} (${x.idpel}) BERHASIL. Total potong Saldo Utama: ${fmtRp(total)}.\n\n${rawText}`
          ).catch(() => {});
        }
      }
    });
  };


  // =====================================================================
  // BAGIAN 3: TOMBOL "LANJUT DI BROWSER (TANPA INSTALL)" DI #installGateOverlay
  // =====================================================================
  function injectInstallGateBypass() {
    const overlay = document.getElementById('installGateOverlay');
    if (!overlay) return;
    try {
      if (sessionStorage.getItem('tm_skip_install_gate') === '1' && !overlay.classList.contains('hidden')) {
        overlay.classList.add('hidden');
      }
    } catch (_) {}
    if (document.getElementById('tmBtnBypassInstallGate')) return;
    const primaryBtn = document.getElementById('btnInstallGatePrimary');
    if (!primaryBtn || !primaryBtn.parentElement) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'tmBtnBypassInstallGate';
    btn.className = 'small';
    btn.style.cssText =
      'margin-top:8px;background:rgba(16,185,129,0.22);color:#6ee7b7;border:1.5px solid #10b981;width:100%;padding:10px;font-weight:800;border-radius:10px;cursor:pointer;font-size:13px;';
    btn.textContent = '🌐 Lanjut di Browser (Tanpa Install)';
    btn.onclick = () => {
      try { sessionStorage.setItem('tm_skip_install_gate', '1'); } catch (_) {}
      overlay.classList.add('hidden');
    };
    primaryBtn.insertAdjacentElement('afterend', btn);
  }


  // =====================================================================
  // BAGIAN 4: SEMBUNYIKAN TOMBOL MELAYANG TOOLKIT & WARUNG ONLINE SAAT DI HALAMAN LOGIN
  // =====================================================================
  function syncFloatingButtonsVisibility() {
    const loginPage = document.getElementById('pageLogin');
    const installOverlay = document.getElementById('installGateOverlay');
    const onLogin = loginPage && !loginPage.classList.contains('hidden');
    const onInstallGate = installOverlay && !installOverlay.classList.contains('hidden');
    const shouldHide = Boolean(onLogin || onInstallGate);

    const targets = new Set();
    const tk = document.getElementById('tmToolkitBtn');
    if (tk) targets.add(tk);
    document.querySelectorAll('a[href*="toolkit-afiliator"], a[href*="warung-online"]').forEach(el => targets.add(el));
    // Fallback jika tombol dibuat dengan onclick/button fixed
    document.querySelectorAll('a, button').forEach(el => {
      const style = window.getComputedStyle(el);
      if (style.position === 'fixed') {
        const txt = (el.textContent || '').trim();
        if (txt.includes('Toolkit') || txt.includes('Warung Online')) {
          targets.add(el);
        }
      }
    });

    targets.forEach(el => {
      el.style.display = shouldHide ? 'none' : '';
    });
  }

  function boot() {
    patchEwalletManualFlow();
    injectUserTagihanUI();
    injectAdminTagihanUI();
    injectInstallGateBypass();
    syncFloatingButtonsVisibility();
    // Hook ringan agar UI tetap muncul saat tab berpindah
    setInterval(() => {
      patchEwalletManualFlow();
      injectUserTagihanUI();
      injectAdminTagihanUI();
      injectInstallGateBypass();
      syncFloatingButtonsVisibility();
    }, 600);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
