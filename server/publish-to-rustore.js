const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const API_BASE = 'https://public-api.rustore.ru';

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) {
      process.env[k] = v;
    }
  }
}

function normalizePrivateKeyPem(rawKey) {
  if (!rawKey) throw new Error('RUSTORE_PRIVATE_KEY пустой.');
  let s = String(rawKey).trim().replace(/\\n/g, '\n');
  if (s.includes('BEGIN PRIVATE KEY') || s.includes('BEGIN RSA PRIVATE KEY')) {
    return crypto.createPrivateKey(s);
  }
  const b64 = s.replace(/\s+/g, '');
  const der = Buffer.from(b64, 'base64');
  if (der.length >= 4 && der[0] === 0x30 && der[1] === 0x82) {
    const expectedLen = 4 + ((der[2] << 8) | der[3]);
    if (der.length < expectedLen) {
      throw new Error(
        `Приватный ключ обрезан: получено ${der.length} байт, а полный RSA PKCS#8 ключ должен быть ${expectedLen} байт. ` +
          `Нажмите «Скопировать и закрыть» в консоли RuStore и вставьте весь ключ полностью в .env.rustore.`
      );
    }
  }
  const wrapped = `-----BEGIN PRIVATE KEY-----\n${b64.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----`;
  return crypto.createPrivateKey(wrapped);
}

function buildIsoTimestampPlus3() {
  const now = new Date(Date.now() + 3 * 3600 * 1000);
  return now.toISOString().replace('Z', '+03:00');
}

function signAuthPayload(keyId, timestamp, privateKey) {
  const msg = Buffer.from(`${keyId}${timestamp}`, 'utf8');
  return crypto.sign('sha512', msg, privateKey).toString('base64');
}

async function rustoreJson(endpoint, opts = {}) {
  const url = `${API_BASE}${endpoint}`;
  const res = await fetch(url, opts);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {}
  if (!res.ok || (json && json.code && json.code !== 'OK')) {
    throw new Error(`RuStore API ${endpoint} -> HTTP ${res.status}: ${json ? JSON.stringify(json) : text}`);
  }
  return json;
}

async function authenticate(keyId, privateKey) {
  const timestamp = buildIsoTimestampPlus3();
  const signature = signAuthPayload(keyId, timestamp, privateKey);
  const res = await rustoreJson('/public/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keyId: String(keyId), timestamp, signature }),
  });
  const token = res?.body?.jwe;
  if (!token) throw new Error('Не получен JWE Public-Token от /public/auth');
  return token;
}

function validateListing(listing) {
  if (!listing.packageName) throw new Error('packageName обязателен');
  if (!listing.appName || listing.appName.length > 50) {
    throw new Error(`appName должен быть 1..50 символов (сейчас ${listing.appName?.length || 0})`);
  }
  if (!['MAIN', 'GAMES'].includes(listing.appType)) {
    throw new Error(`appType должен быть MAIN или GAMES`);
  }
  if (!listing.shortDescription || listing.shortDescription.length > 80) {
    throw new Error(`shortDescription должен быть 1..80 символов (сейчас ${listing.shortDescription?.length || 0})`);
  }
  if (!listing.fullDescription || listing.fullDescription.length > 4000) {
    throw new Error(`fullDescription должен быть 1..4000 символов (сейчас ${listing.fullDescription?.length || 0})`);
  }
  if (listing.whatsNew && listing.whatsNew.length > 5000) {
    throw new Error(`whatsNew должен быть <= 5000 символов`);
  }
}

async function runSelfTest() {
  const listingPath = path.join(ROOT_DIR, 'rustore', 'store-listing.json');
  const listing = JSON.parse(fs.readFileSync(listingPath, 'utf8'));
  validateListing(listing);

  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const stripped = privateKey.replace(/-----.*?-----|\s+/g, '');
  const parsedPriv = normalizePrivateKeyPem(stripped);
  const ts = buildIsoTimestampPlus3();
  const keyId = '1275328';
  const sig = signAuthPayload(keyId, ts, parsedPriv);
  const ok = crypto.verify('sha512', Buffer.from(`${keyId}${ts}`, 'utf8'), publicKey, Buffer.from(sig, 'base64'));
  if (!ok) throw new Error('RSA-SHA512 self-test verification failed');

  const apkPath = path.join(ROOT_DIR, 'dist-rustore', 'NonsenseChat-rustore.apk');
  const aabPath = path.join(ROOT_DIR, 'dist-rustore', 'NonsenseChat-rustore.aab');
  const iconPath = path.join(ROOT_DIR, 'dist-rustore', 'icon-512x512.png');

  console.log('[RuStore Self-Test] store-listing.json validation: OK');
  console.log('[RuStore Self-Test] RSA-SHA512 (/public/auth) sign & verify: OK');
  console.log(`[RuStore Self-Test] APK ready: ${fs.existsSync(apkPath)} (${apkPath})`);
  console.log(`[RuStore Self-Test] AAB ready: ${fs.existsSync(aabPath)} (${aabPath})`);
  console.log(`[RuStore Self-Test] 512x512 icon ready: ${fs.existsSync(iconPath)} (${iconPath})`);
}

async function publish() {
  loadEnvFile(path.join(ROOT_DIR, '.env.rustore'));
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    await runSelfTest();
    return;
  }

  const keyId = process.env.RUSTORE_KEY_ID;
  const rawKey = process.env.RUSTORE_PRIVATE_KEY;
  if (!keyId || !rawKey) {
    throw new Error(
      'Не заданы RUSTORE_KEY_ID и RUSTORE_PRIVATE_KEY. Заполните .env.rustore (скопируйте из .env.rustore.example).'
    );
  }
  const privateKey = normalizePrivateKeyPem(rawKey);
  const listing = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'rustore', 'store-listing.json'), 'utf8'));
  validateListing(listing);

  const packageName = process.env.RUSTORE_PACKAGE_NAME || listing.packageName;
  const useAab = args.includes('--aab');
  const draftOnly = args.includes('--draft-only');
  const replaceDraft = args.includes('--replace-draft');
  const uploadIcon = args.includes('--upload-icon');
  const priIdx = args.indexOf('--priority');
  const priorityUpdate = priIdx >= 0 ? Math.max(0, Math.min(5, parseInt(args[priIdx + 1], 10) || 0)) : 2;

  const customBin = useAab
    ? path.join(ROOT_DIR, 'dist-rustore', 'NonsenseChat-rustore.aab')
    : path.join(ROOT_DIR, 'dist-rustore', 'NonsenseChat-rustore.apk');
  if (!fs.existsSync(customBin)) {
    throw new Error(`Файл сборки не найден: ${customBin}. Сначала запустите build-rustore.bat.`);
  }

  console.log('[RuStore Publish] Authenticating...');
  const token = await authenticate(keyId, privateKey);
  const authHeaders = { 'Public-Token': token };

  if (replaceDraft) {
    try {
      const existing = await rustoreJson(
        `/public/v1/application/${encodeURIComponent(packageName)}/version?versionStatus=DRAFT`,
        { headers: authHeaders }
      );
      const list = existing?.body?.content || existing?.body || [];
      for (const v of Array.isArray(list) ? list : []) {
        if (v?.versionId) {
          console.log(`[RuStore Publish] Deleting previous draft versionId=${v.versionId}...`);
          await rustoreJson(
            `/public/v1/application/${encodeURIComponent(packageName)}/version/${v.versionId}`,
            { method: 'DELETE', headers: authHeaders }
          );
        }
      }
    } catch (_) {}
  }

  console.log('[RuStore Publish] Creating draft version...');
  const draftRes = await rustoreJson(
    `/public/v1/application/${encodeURIComponent(packageName)}/version`,
    {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appName: listing.appName,
        appType: listing.appType,
        categories: listing.categories,
        ageLegal: listing.ageLegal,
        shortDescription: listing.shortDescription,
        fullDescription: listing.fullDescription,
        whatsNew: listing.whatsNew,
        moderInfo: listing.moderInfo,
      }),
    }
  );
  const versionId = draftRes?.body?.versionId;
  if (!versionId) throw new Error('Не получен versionId при создании черновика.');
  console.log(`[RuStore Publish] Draft created: versionId=${versionId}`);

  const binBuf = fs.readFileSync(customBin);
  const form = new FormData();
  form.append('file', new Blob([binBuf]), path.basename(customBin));
  const uploadEndpoint = useAab
    ? `/public/v1/application/${encodeURIComponent(packageName)}/version/${versionId}/aab`
    : `/public/v1/application/${encodeURIComponent(packageName)}/version/${versionId}/apk?isMainApk=true`;

  console.log(`[RuStore Publish] Uploading ${path.basename(customBin)} (${(binBuf.length / 1048576).toFixed(2)} MiB)...`);
  await rustoreJson(uploadEndpoint, {
    method: 'POST',
    headers: authHeaders,
    body: form,
  });
  console.log('[RuStore Publish] Binary uploaded.');

  if (uploadIcon) {
    const iconFile = path.join(ROOT_DIR, 'dist-rustore', 'icon-512x512.png');
    if (fs.existsSync(iconFile)) {
      const iconForm = new FormData();
      iconForm.append('file', new Blob([fs.readFileSync(iconFile)]), 'icon-512x512.png');
      await rustoreJson(
        `/public/v1/application/${encodeURIComponent(packageName)}/version/${versionId}/image/icon`,
        { method: 'POST', headers: authHeaders, body: iconForm }
      );
      console.log('[RuStore Publish] 512x512 icon uploaded.');
    }
  }

  if (!draftOnly) {
    console.log(`[RuStore Publish] Submitting versionId=${versionId} for moderation...`);
    await rustoreJson(
      `/public/v1/application/${encodeURIComponent(packageName)}/version/${versionId}/commit?priorityUpdate=${priorityUpdate}`,
      { method: 'POST', headers: { ...authHeaders, accept: 'application/json' } }
    );
    console.log('[RuStore Publish] SUCCESS! Version submitted for RuStore moderation.');
  } else {
    console.log(`[RuStore Publish] Draft saved (draft-only mode), versionId=${versionId}.`);
  }
}

publish().catch((err) => {
  console.error('[RuStore Publish ERROR]', err?.message || err);
  process.exit(1);
});
