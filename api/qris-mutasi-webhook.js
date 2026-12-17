const crypto = require('crypto');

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

function parseIndonesianAmount(body) {
  if (body && typeof body.amount === 'number' && body.amount > 0) {
    return Math.round(body.amount);
  }
  if (body && typeof body.amount === 'string') {
    const clean = body.amount.replace(/[^0-9]/g, '');
    if (clean) return parseInt(clean, 10);
  }
  const rawText = String(
    (body && (body.text || body.message || body.notification || body.title)) || ''
  );
  const matches = rawText.match(/(?:rp|idr)?\s*([1-9][0-9]{0,2}(?:[.,][0-9]{3})+|[1-9][0-9]{4,})/gi);
  if (!matches) return 0;
  for (const m of matches) {
    const digits = m.replace(/[^0-9]/g, '');
    const num = parseInt(digits, 10);
    if (num >= 10000) return num;
  }
  return 0;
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

module.exports = async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({ ok: true, service: 'Toko Modern & Master Pulsa QRIS Mutasi Webhook' });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const expectedSecret = process.env.QRIS_WEBHOOK_SECRET || '';
    const providedSecret =
      req.headers['x-webhook-secret'] ||
      (req.query && req.query.secret) ||
      (req.body && req.body.secret) ||
      '';

    if (expectedSecret && providedSecret !== expectedSecret) {
      return res.status(401).json({ ok: false, error: 'Secret tidak valid' });
    }

    const saRaw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!saRaw) {
      return res.status(500).json({ ok: false, error: 'FIREBASE_SERVICE_ACCOUNT belum disetel di Vercel' });
    }
    const sa = JSON.parse(saRaw);
    const projectId = sa.project_id;

    const paidAmount = parseIndonesianAmount(req.body || {});
    if (!paidAmount || paidAmount < 10000) {
      return res.status(400).json({ ok: false, error: 'Nominal pembayaran tidak terbaca', received: req.body });
    }

    const accessToken = await getGoogleAccessToken(sa);
    const baseFirestore = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;

    const queryRes = await fetch(`${baseFirestore}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'topups' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'pending' }
            }
          }
        }
      })
    });

    const rows = await queryRes.json();
    const now = Date.now();
    let matchedDoc = null;

    for (const row of rows) {
      if (!row.document) continue;
      const fields = row.document.fields || {};
      const exactAmount = readNumField(fields.exactAmount) || readNumField(fields.amount);
      const expiresAt = readNumField(fields.expiresAt);
      if (exactAmount === paidAmount && (!expiresAt || expiresAt > now)) {
        matchedDoc = row.document;
        break;
      }
    }

    if (!matchedDoc) {
      return res.status(200).json({
        ok: false,
        matched: false,
        paidAmount,
        message: 'Tidak ada tagihan pending dengan nominal persis tersebut'
      });
    }

    const topupPath = matchedDoc.name;
    const fields = matchedDoc.fields || {};
    const userId = readStrField(fields.userId);
    const userName = readStrField(fields.userName);
    const source = readStrField(fields.source);
    const userBrand = readStrField(fields.userBrand) || userName;
    const isMasterPulsa = source === 'master_pulsa';

    if (!userId) {
      return res.status(400).json({ ok: false, error: 'userId kosong pada dokumen topup' });
    }

    const targetCollection = isMasterPulsa ? 'mpUsers' : 'users';
    const targetSaldoField = isMasterPulsa ? 'depositSaldo' : 'saldoUtama';
    const transferType = isMasterPulsa ? 'Top Up QRIS Otomatis (Master Pulsa)' : 'Top Up QRIS Otomatis';
    const transferNote = isMasterPulsa
      ? `Verifikasi otomatis mutasi QRIS — ${userBrand}`
      : 'Verifikasi otomatis mutasi QRIS';

    const userPath = `projects/${projectId}/databases/(default)/documents/${targetCollection}/${userId}`;
    const transferDocId = `auto_qris_${now}_${Math.floor(Math.random() * 10000)}`;
    const transferPath = `projects/${projectId}/databases/(default)/documents/transfers/${transferDocId}`;

    const commitRes = await fetch(`${baseFirestore}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: topupPath,
              fields: {
                ...fields,
                status: { stringValue: 'approved' },
                approvedAt: { integerValue: String(now) },
                approvedBy: { stringValue: 'auto_webhook' }
              }
            },
            updateMask: { fieldPaths: ['status', 'approvedAt', 'approvedBy'] }
          },
          {
            transform: {
              document: userPath,
              fieldTransforms: [
                {
                  fieldPath: targetSaldoField,
                  increment: { integerValue: String(paidAmount) }
                }
              ]
            }
          },
          {
            update: {
              name: transferPath,
              fields: {
                type: { stringValue: transferType },
                toUserId: { stringValue: userId },
                toUserName: { stringValue: isMasterPulsa ? userBrand : userName },
                amount: { integerValue: String(paidAmount) },
                note: { stringValue: transferNote },
                createdAt: { integerValue: String(now) }
              }
            }
          }
        ]
      })
    });

    const commitData = await commitRes.json();
    if (!commitRes.ok) {
      return res.status(500).json({ ok: false, error: 'Gagal update Firestore', detail: commitData });
    }

    return res.status(200).json({
      ok: true,
      matched: true,
      source: isMasterPulsa ? 'master_pulsa' : 'toko_modern',
      userId,
      userName: isMasterPulsa ? userBrand : userName,
      paidAmount,
      message: isMasterPulsa
        ? 'Saldo Deposit Master/Agen Pulsa berhasil ditambahkan otomatis!'
        : 'Saldo Utama berhasil ditambahkan otomatis!'
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
