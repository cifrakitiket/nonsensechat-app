const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function loadEnvMap(rootDir) {
  const envPath = path.join(rootDir, '.env');
  const out = {};
  if (!fs.existsSync(envPath)) return out;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

function getS3Config(rootDir) {
  const envMap = loadEnvMap(rootDir);
  const cfg = {
    endpoint: (process.env.VK_S3_ENDPOINT || envMap.VK_S3_ENDPOINT || 'https://hb.vkcs.cloud').replace(/\/+$/, ''),
    bucket: process.env.VK_S3_BUCKET || envMap.VK_S3_BUCKET || 'noname',
    region: process.env.VK_S3_REGION || envMap.VK_S3_REGION || 'ru-msk',
    access: process.env.VK_S3_ACCESS || envMap.VK_S3_ACCESS || '',
    secret: process.env.VK_S3_SECRET || envMap.VK_S3_SECRET || '',
  };
  if (!cfg.access || !cfg.secret) {
    throw new Error('Missing VK_S3_ACCESS / VK_S3_SECRET in .env or environment');
  }
  return cfg;
}

function hmac(key, str) {
  return crypto.createHmac('sha256', key).update(str, 'utf8').digest();
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function uploadFileToS3(cfg, key, data, contentType, cacheControl) {
  const host = new URL(cfg.endpoint).host;
  const now = new Date();
  const date = now.toISOString().slice(0, 10).replace(/-/g, '');
  const datetime = date + 'T' + now.toISOString().slice(11, 19).replace(/:/g, '') + 'Z';

  const payloadHash = sha256Hex(data);
  const encodedKey = encodeURIComponent(key).replace(/%2F/g, '/');
  const reqPath = '/' + cfg.bucket + '/' + encodedKey;
  const credentialScope = date + '/' + cfg.region + '/s3/aws4_request';

  const canonicalHeaders =
    'host:' + host + '\n' +
    'x-amz-content-sha256:' + payloadHash + '\n' +
    'x-amz-date:' + datetime + '\n';
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'PUT',
    reqPath,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    datetime,
    credentialScope,
    sha256Hex(Buffer.from(canonicalRequest, 'utf8')),
  ].join('\n');

  const kDate = hmac('AWS4' + cfg.secret, date);
  const kRegion = hmac(kDate, cfg.region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    'AWS4-HMAC-SHA256 ' +
    'Credential=' + cfg.access + '/' + credentialScope + ', ' +
    'SignedHeaders=' + signedHeaders + ', ' +
    'Signature=' + signature;

  const url = cfg.endpoint + reqPath;
  console.log(`[S3 Upload] Uploading ${key} (${(data.length / (1024 * 1024)).toFixed(2)} MB) to: ${url}`);

  const headers = {
    Host: host,
    'Content-Type': contentType,
    'Content-Length': String(data.length),
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': datetime,
    Authorization: authorization,
  };
  if (cacheControl) headers['Cache-Control'] = cacheControl;

  const res = await fetch(url, {
    method: 'PUT',
    headers,
    body: data,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`S3 upload failed ${res.status}: ${text}`);
  }
  console.log(`[S3 Upload] Success! ${key} -> ${url}`);
  return url;
}

function packFallbackAsar(edDir, outAsarPath) {
  const stageDir = path.join(edDir, 'dist', '_stage_asar');
  if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  for (const f of ['main.js', 'preload.js', 'toast-preload.js', 'updater.js', 'package.json']) {
    fs.copyFileSync(path.join(edDir, f), path.join(stageDir, f));
  }
  fs.cpSync(path.join(edDir, 'server'), path.join(stageDir, 'server'), { recursive: true });
  fs.cpSync(path.join(edDir, 'public'), path.join(stageDir, 'public'), {
    recursive: true,
    filter: (src) => {
      const lower = src.toLowerCase();
      if (lower.endsWith('.apk') || lower.endsWith('.zip') || lower.endsWith('.exe')) return false;
      if (lower.includes(`${path.sep}.claude`)) return false;
      return true;
    },
  });

  const asarCmd = path.join(edDir, 'node_modules', '.bin', process.platform === 'win32' ? 'asar.cmd' : 'asar');
  execFileSync(asarCmd, ['pack', stageDir, outAsarPath], { stdio: 'inherit', shell: process.platform === 'win32' });
  fs.rmSync(stageDir, { recursive: true, force: true });
}

function findSetupInstaller(edDir, version) {
  const installerDir = path.join(edDir, 'dist-installer');
  if (!fs.existsSync(installerDir)) return '';
  const exact = path.join(installerDir, `Nonsense Chat Setup ${version}.exe`);
  if (fs.existsSync(exact)) return exact;
  const candidates = fs
    .readdirSync(installerDir)
    .filter((f) => /setup.*\.exe$/i.test(f) && !f.startsWith('__'))
    .map((f) => path.join(installerDir, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return candidates[0] || '';
}

async function main() {
  const rootDir = path.resolve(__dirname, '..');
  const edDir = path.join(rootDir, 'electron-desktop');
  const cfg = getS3Config(rootDir);

  const pkg = JSON.parse(fs.readFileSync(path.join(edDir, 'package.json'), 'utf8'));
  const argv = process.argv.slice(2);
  let asarOnly = false;
  let customVer = '';
  const noteParts = [];

  for (const a of argv) {
    if (a === '--asar-only') {
      asarOnly = true;
    } else if (!customVer && /^\d+\.\d+\.\d+$/.test(a)) {
      customVer = a;
    } else if (a.startsWith('--notes=')) {
      noteParts.push(a.slice('--notes='.length));
    } else {
      noteParts.push(a);
    }
  }

  const version = customVer || String(pkg.version || '3.1.1').trim();
  const relDir = path.join(edDir, 'dist', 'release');
  fs.mkdirSync(relDir, { recursive: true });

  // Prefer electron-builder's win-unpacked/resources/app.asar (matches Setup EXE exactly)
  const unpackedAsar = path.join(edDir, 'dist-installer', 'win-unpacked', 'resources', 'app.asar');
  const portableAsar = path.join(edDir, 'dist', 'Nonsense Chat-win32-x64', 'resources', 'app.asar');
  const releaseAsar = path.join(relDir, `NonsenseChat-${version}.asar`);

  if (fs.existsSync(unpackedAsar)) {
    fs.copyFileSync(unpackedAsar, releaseAsar);
  } else if (fs.existsSync(portableAsar)) {
    fs.copyFileSync(portableAsar, releaseAsar);
  } else {
    console.log('[Desktop Release] Packing fresh app.asar...');
    packFallbackAsar(edDir, releaseAsar);
  }

  const asarBuf = fs.readFileSync(releaseAsar);
  const asarSha256 = sha256Hex(asarBuf).toLowerCase();
  const asarUrl = `${cfg.endpoint}/${cfg.bucket}/nonsensechat-desktop.asar`;

  const setupPath = findSetupInstaller(edDir, version);
  let setupSha256 = '';
  let setupSize = 0;
  let setupUrl = '';

  if (setupPath && fs.existsSync(setupPath)) {
    const setupBuf = fs.readFileSync(setupPath);
    setupSize = setupBuf.length;
    setupSha256 = sha256Hex(setupBuf).toLowerCase();
    setupUrl = `${cfg.endpoint}/${cfg.bucket}/NonsenseChat-Setup.exe`;
    if (!asarOnly) {
      await uploadFileToS3(cfg, 'NonsenseChat-Setup.exe', setupBuf, 'application/vnd.microsoft.portable-executable');
    } else {
      console.log('[Desktop Release] --asar-only specified: skipping Setup.exe upload (kept metadata hash).');
    }
  }

  await uploadFileToS3(cfg, 'nonsensechat-desktop.asar', asarBuf, 'application/octet-stream');

  const releaseNotes =
    noteParts.join(' ').trim() ||
    [
      '• Групповые голосовые и видеозвонки WebRTC Mesh (общие комнаты с веб-версией)',
      '• Умные контекстные окна: появляются рядом с сообщением, не перекрывая текст',
      '• Мини-редактор текста в стиле Telegram: спойлеры с анимацией, зачёркивание, код, цитаты и ссылки',
      '• Прямые автообновления ПК-версии через VK Cloud S3 как в Android',
    ].join('\n');

  const manifest = {
    version,
    asarUrl,
    asarSha256,
    asarSize: asarBuf.length,
    setupUrl: setupUrl || undefined,
    setupSha256: setupSha256 || undefined,
    setupSize: setupSize || undefined,
    fileSize: asarBuf.length,
    notes: releaseNotes,
    releaseNotes,
    publishedAt: new Date().toISOString(),
  };

  const manifestBuf = Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  await uploadFileToS3(cfg, 'desktop-version.json', manifestBuf, 'application/json; charset=utf-8', 'no-cache, max-age=0');

  fs.writeFileSync(path.join(relDir, 'desktop-version.json'), manifestBuf);
  fs.writeFileSync(path.join(rootDir, 'public', 'desktop-version.json'), manifestBuf);
  fs.writeFileSync(path.join(edDir, 'public', 'desktop-version.json'), manifestBuf);

  console.log('\n=========================================');
  console.log(`NonsenseChat Desktop v${version} UPLOADED TO VK CLOUD S3!`);
  console.log(`Manifest JSON: ${cfg.endpoint}/${cfg.bucket}/desktop-version.json`);
  console.log(`Delta ASAR:    ${asarUrl} (${asarBuf.length} bytes)`);
  if (setupUrl) console.log(`NSIS Setup:    ${setupUrl} (${setupSize} bytes)`);
  console.log('=========================================\n');
}

main().catch((err) => {
  console.error('Fatal error during Desktop upload:', err);
  process.exit(1);
});
