const crypto = require('crypto');

const DEFAULT_CENTER = '6282229999020';
const ADMIN_ID = 'ADMIN';
const DEFAULT_PPOB_COMMISSION = 100;

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getGoogleAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600
    })
  );
  const signInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signInput);
  const signature = base64UrlEncode(signer.sign(sa.private_key));
  const jwt = `${signInput}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  });
  const tokenData = await tokenRes.json();
  if (!tokenData.access_token) {
    throw new Error('Gagal mendapatkan access_token Google: ' + JSON.stringify(tokenData));
  }
  return tokenData.access_token;
}

function normalizePhoneDigits(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('62')) return '0' + digits.slice(2);
  if (digits.startsWith('0')) return digits;
  return digits;
}

function normalize62(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('62')) return digits;
  return '62' + digits;
}

function readNumField(field) {
  if (!field) return 0;
  if (field.integerValue !== undefined) return parseInt(field.integerValue, 10);
  if (field.doubleValue !== undefined) return Math.round(Number(field.doubleValue));
  return 0;
}

function readStrField(field) {
  return (field && field.stringValue) ? field.stringValue : '';
}

function formatRupiah(n) {
  return 'Rp ' + Number(n || 0).toLocaleString('id-ID');
}

function parseNjPulsaReply(message) {
  const msg = String(message || '').trim();
  const isFail = /\b(gagal|failed|salah|gangguan|batal|dibatalkan|refund|close|ditolak|kosong|tidak cukup|tidak valid|terblokir|kadaluarsa|error|tidak dapat|sudah pernah|double|duplikat)\b/i.test(msg);
  const isSuccess = !isFail && /\b(sukses|berhasil|success|terkirim|selesai)\b/i.test(msg);
  const isNjFormat = /(?:^R#|SN\/Ref|S\/N|\bSN\b|\bHrg\b|\bSaldo\b|\bPOIN\b)/i.test(msg);
  const snMatch = msg.match(/(?:SN\/Ref|S\/N|SN|Ref|Token)\s*[:=\-]?\s*([A-Za-z0-9\-]+)/i);
  const sn = snMatch ? snMatch[1].trim() : '';
  const numbers = (msg.match(/(?:\+?62|0)?8[0-9]{7,12}|[0-9]{10,13}/g) || [])
    .map(n => normalizePhoneDigits(n))
    .filter(Boolean);
  return { isSuccess, isFail, isNjFormat, sn, numbers, raw: msg };
}

async function firestoreGetDoc(baseUrl, headers, path) {
  const res = await fetch(`${baseUrl}/documents/${path}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore GET ${path} error: ${await res.text()}`);
  return res.json();
}

async function firestoreRunQuery(baseUrl, headers, structuredQuery) {
  const res = await fetch(`${baseUrl}/documents:runQuery`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery })
  });
  if (!res.ok) throw new Error(`Firestore runQuery error: ${await res.text()}`);
  const rows = await res.json();
  return Array.isArray(rows) ? rows.filter(r => r.document).map(r => r.document) : [];
}

async function firestoreCommit(baseUrl, headers, writes) {
  const res = await fetch(`${baseUrl}/documents:commit`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ writes })
  });
  if (!res.ok) throw new Error(`Firestore commit error: ${await res.text()}`);
  return res.json();
}

async function writeWebhookLog(baseUrl, docPrefix, headers, info) {
  try {
    await firestoreCommit(baseUrl, headers, [
      {
        update: {
          name: `${docPrefix}/settings/ppobWebhookLog`,
          fields: {
            lastAt: { integerValue: String(Date.now()) },
            lastSender: { stringValue: String(info.sender || '').slice(0, 60) },
            lastMessage: { stringValue: String(info.message || '').slice(0, 300) },
            lastResult: { stringValue: String(info.result || '').slice(0, 200) }
          }
        },
        updateMask: {
          fieldPaths: ['lastAt', 'lastSender', 'lastMessage', 'lastResult']
        }
      }
    ]);
  } catch (_) {}
}

module.exports = async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({ ok: true, service: 'Toko Modern PPOB Fonnte Webhook v2' });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const saRaw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!saRaw) {
      return res.status(500).json({ ok: false, error: 'ENV FIREBASE_SERVICE_ACCOUNT belum diatur di Vercel.' });
    }
    const sa = JSON.parse(saRaw);
    const projectId = sa.project_id;
    const accessToken = await getGoogleAccessToken(sa);
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)`;
    const docPrefix = `projects/${projectId}/databases/(default)/documents`;
    const headers = { Authorization: `Bearer ${accessToken}` };

    let body = req.body || {};
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch (_) {
        try {
          body = Object.fromEntries(new URLSearchParams(body));
        } catch (__) {
          body = {};
        }
      }
    }

    const sender62 = normalize62(body.sender || body.pengirim || '');
    const message = String(body.message || body.pesan || '').trim();
    if (!sender62 || !message) {
      await writeWebhookLog(baseUrl, docPrefix, headers, {
        sender: sender62 || '-',
        message: message || '-',
        result: 'ignored: No sender or message'
      });
      return res.status(200).json({ ok: true, ignored: true, reason: 'No sender or message' });
    }

    const gwDoc = await firestoreGetDoc(baseUrl, headers, 'settings/waGateway');
    const configuredCenter = normalize62(readStrField(gwDoc?.fields?.centerNumber) || DEFAULT_CENTER) || DEFAULT_CENTER;

    const parsed = parseNjPulsaReply(message);
    const isFromCenter = sender62 === configuredCenter;
    if (!isFromCenter && !parsed.isNjFormat) {
      const reason = `Sender ${sender62} bukan Center NJ Pulsa (${configuredCenter})`;
      await writeWebhookLog(baseUrl, docPrefix, headers, {
        sender: sender62,
        message,
        result: `ignored: ${reason}`
      });
      return res.status(200).json({ ok: true, ignored: true, reason });
    }

    if (!parsed.isSuccess && !parsed.isFail) {
      await writeWebhookLog(baseUrl, docPrefix, headers, {
        sender: sender62,
        message,
        result: 'ignored: Pesan bukan status Sukses/Gagal'
      });
      return res.status(200).json({ ok: true, ignored: true, reason: 'Pesan bukan status Sukses/Gagal', message });
    }

    const pendingDocs = await firestoreRunQuery(baseUrl, headers, {
      from: [{ collectionId: 'ppobOrders' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'Pending' }
        }
      },
      limit: 50
    });

    if (pendingDocs.length === 0) {
      await writeWebhookLog(baseUrl, docPrefix, headers, {
        sender: sender62,
        message,
        result: 'matched:false (Tidak ada pesanan PPOB Pending)'
      });
      return res.status(200).json({ ok: true, matched: false, reason: 'Tidak ada pesanan PPOB Pending' });
    }

    pendingDocs.sort((a, b) => readNumField(a.fields?.createdAt) - readNumField(b.fields?.createdAt));

    const msgUpper = message.toUpperCase();
    const matchedDoc = pendingDocs.find(doc => {
      const targetNorm = normalizePhoneDigits(readStrField(doc.fields?.targetNumber));
      if (targetNorm && parsed.numbers.includes(targetNorm)) return true;
      const waCode = readStrField(doc.fields?.waCode).split('.')[0].toUpperCase();
      if (waCode && targetNorm && msgUpper.includes(waCode) && message.includes(targetNorm.slice(-6))) return true;
      return false;
    });

    if (!matchedDoc) {
      await writeWebhookLog(baseUrl, docPrefix, headers, {
        sender: sender62,
        message,
        result: `matched:false (Nomor ${parsed.numbers.join(',')} tidak cocok order Pending)`
      });
      return res.status(200).json({
        ok: true,
        matched: false,
        reason: 'Nomor tujuan pada balasan WA tidak cocok dengan order Pending mana pun',
        numbers: parsed.numbers
      });
    }

    const orderName = matchedDoc.name;
    const f = matchedDoc.fields || {};
    const orderType = readStrField(f.type);
    const productName = readStrField(f.productName) || (orderType === 'pln' ? 'Token PLN' : (orderType === 'data' ? 'Paket Data' : 'Pulsa'));
    const targetNumber = readStrField(f.targetNumber);
    const userId = readStrField(f.userId);
    const sellPrice = readNumField(f.harga);
    const modalPrice = readNumField(f.modalPrice);
    const komisiPerChain = f.komisiPerChain !== undefined ? readNumField(f.komisiPerChain) : DEFAULT_PPOB_COMMISSION;
    const nowMs = Date.now();

    if (parsed.isFail) {
      const replyMessage = `Transaksi ${productName} ke ${targetNumber} Gagal. Saldo Anda tidak terpotong.`;
      await firestoreCommit(baseUrl, headers, [
        {
          update: {
            name: orderName,
            fields: {
              status: { stringValue: 'Gagal' },
              replyMessage: { stringValue: replyMessage },
              completedAt: { integerValue: String(nowMs) },
              autoCompletedBy: { stringValue: 'fonnte-webhook' }
            }
          },
          updateMask: {
            fieldPaths: ['status', 'replyMessage', 'completedAt', 'autoCompletedBy']
          }
        }
      ]);
      await writeWebhookLog(baseUrl, docPrefix, headers, {
        sender: sender62,
        message,
        result: `AUTO GAGAL: ${productName} (${targetNumber})`
      });
      return res.status(200).json({ ok: true, matched: true, status: 'Gagal', orderId: orderName.split('/').pop() });
    }

    const userDoc = await firestoreGetDoc(baseUrl, headers, `users/${userId}`);
    if (!userDoc) {
      await writeWebhookLog(baseUrl, docPrefix, headers, {
        sender: sender62,
        message,
        result: `error: User ${userId} tidak ditemukan`
      });
      return res.status(200).json({ ok: false, error: `User ${userId} tidak ditemukan` });
    }
    const currentSaldo = readNumField(userDoc.fields?.saldoUtama);
    if (currentSaldo < sellPrice) {
      await writeWebhookLog(baseUrl, docPrefix, headers, {
        sender: sender62,
        message,
        result: `error: Saldo user tidak cukup (${currentSaldo} < ${sellPrice})`
      });
      return res.status(200).json({ ok: false, error: `Saldo user ${userId} tidak cukup (${currentSaldo} < ${sellPrice})` });
    }

    const allUserDocs = await firestoreRunQuery(baseUrl, headers, {
      from: [{ collectionId: 'users' }],
      limit: 5000
    });
    const userMap = new Map();
    for (const u of allUserDocs) {
      const uid = u.name.split('/').pop();
      userMap.set(uid, u);
    }

    let currId = readStrField(userDoc.fields?.parentId) || ADMIN_ID;
    let memberKomisiPaid = 0;
    let adminKomisiRef = 0;
    const komisiRecipients = [];
    const writes = [];

    writes.push({
      update: {
        name: `${docPrefix}/users/${userId}`,
        fields: { lastShoppedAt: { integerValue: String(nowMs) } }
      },
      updateMask: { fieldPaths: ['lastShoppedAt'] },
      updateTransforms: [
        { fieldPath: 'saldoUtama', increment: { integerValue: String(-sellPrice) } },
        { fieldPath: 'totalItemsBought', increment: { integerValue: '1' } }
      ]
    });

    for (let depth = 1; depth <= 7 && currId && komisiPerChain > 0; depth++) {
      if (currId === ADMIN_ID) {
        adminKomisiRef += komisiPerChain;
        break;
      }
      const uplineDoc = userMap.get(currId);
      if (!uplineDoc) break;
      const uplineName = readStrField(uplineDoc.fields?.name) || 'Afiliator';
      writes.push({
        transform: {
          document: `${docPrefix}/users/${currId}`,
          fieldTransforms: [
            { fieldPath: 'komisiReferral', increment: { integerValue: String(komisiPerChain) } }
          ]
        }
      });
      memberKomisiPaid += komisiPerChain;
      komisiRecipients.push({
        mapValue: {
          fields: {
            userId: { stringValue: currId },
            userName: { stringValue: uplineName },
            amount: { integerValue: String(komisiPerChain) },
            chain: { integerValue: String(depth) }
          }
        }
      });
      currId = readStrField(uplineDoc.fields?.parentId) || ADMIN_ID;
    }

    const totalKomisiDistributed = memberKomisiPaid + adminKomisiRef;
    const keuntunganBersih = sellPrice - modalPrice - totalKomisiDistributed;

    writes.push({
      transform: {
        document: `${docPrefix}/settings/adminSaldo`,
        fieldTransforms: [
          { fieldPath: 'saldo', increment: { integerValue: String(keuntunganBersih) } },
          { fieldPath: 'komisiReferral', increment: { integerValue: String(adminKomisiRef) } }
        ]
      }
    });

    const snPart = parsed.sn ? ` SN/Token: ${parsed.sn}` : '';
    const replyMessage = `Transaksi ${productName} Harga ${formatRupiah(sellPrice)} ke ${targetNumber} Telah berhasil. Saldo otomatis berkurang ${formatRupiah(sellPrice)}.${snPart}`;

    writes.push({
      update: {
        name: orderName,
        fields: {
          status: { stringValue: 'Berhasil' },
          replyMessage: { stringValue: replyMessage },
          komisiRecipients: { arrayValue: { values: komisiRecipients } },
          totalKomisiDistributed: { integerValue: String(totalKomisiDistributed) },
          keuntunganBersih: { integerValue: String(keuntunganBersih) },
          completedAt: { integerValue: String(nowMs) },
          autoCompletedBy: { stringValue: 'fonnte-webhook' }
        }
      },
      updateMask: {
        fieldPaths: [
          'status',
          'replyMessage',
          'komisiRecipients',
          'totalKomisiDistributed',
          'keuntunganBersih',
          'completedAt',
          'autoCompletedBy'
        ]
      }
    });

    await firestoreCommit(baseUrl, headers, writes);
    await writeWebhookLog(baseUrl, docPrefix, headers, {
      sender: sender62,
      message,
      result: `AUTO BERHASIL: ${productName} (${targetNumber})`
    });

    return res.status(200).json({
      ok: true,
      matched: true,
      status: 'Berhasil',
      orderId: orderName.split('/').pop(),
      targetNumber,
      sn: parsed.sn || null,
      keuntunganBersih,
      totalKomisiDistributed
    });
  } catch (err) {
    console.error('ppob-fonnte-webhook error:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
};
