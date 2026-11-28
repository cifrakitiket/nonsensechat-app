const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const GITHUB_RELEASES_URL = 'https://api.github.com/repos/cifrakitiket/nonsensechat-app/releases?per_page=5';
const VK_CLOUD_MANIFEST_URL = 'https://hb.vkcs.cloud/noname/desktop-version.json';
const FIREBASE_HOSTING_MANIFEST_URL = 'https://nonsensechattm-e5d18.web.app/desktop-version.json';
const RTDB_MANIFEST_URL = 'https://nonsensechattm-e5d18-default-rtdb.firebaseio.com/app_config/desktop_update.json';

function parseSemver(input) {
  const m = String(input || '').trim().match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return [parseInt(m[1], 10) || 0, parseInt(m[2], 10) || 0, parseInt(m[3], 10) || 0];
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

function formatVersion(v) {
  const p = parseSemver(v);
  return p ? `${p[0]}.${p[1]}.${p[2]}` : String(v || '');
}

function requestJson(urlStr, timeoutMs = 6000, redirectsLeft = 4) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch (e) {
      return reject(e);
    }
    const client = parsed.protocol === 'http:' ? http : https;
    const req = client.get(
      parsed,
      {
        headers: {
          'User-Agent': 'NonsenseChat-Desktop-Updater/1.0',
          Accept: 'application/json',
          'Cache-Control': 'no-cache'
        }
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          return resolve(requestJson(nextUrl, timeoutMs, redirectsLeft - 1));
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
          if (raw.length > 2 * 1024 * 1024) {
            req.destroy(new Error('Manifest too large'));
          }
        });
        res.on('end', () => {
          try {
            const data = raw.trim() ? JSON.parse(raw) : null;
            resolve(data);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Request timeout')));
    req.on('error', reject);
  });
}

function downloadWithProgress(urlStr, destPath, expectedSha256, onProgress, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch (e) {
      return reject(e);
    }
    const client = parsed.protocol === 'http:' ? http : https;
    const req = client.get(
      parsed,
      {
        headers: {
          'User-Agent': 'NonsenseChat-Desktop-Updater/1.0',
          Accept: 'application/octet-stream'
        }
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          return resolve(downloadWithProgress(nextUrl, destPath, expectedSha256, onProgress, redirectsLeft - 1));
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error(`Download failed: HTTP ${res.statusCode}`));
        }

        const totalBytes = Number(res.headers['content-length']) || 0;
        let downloadedBytes = 0;
        let lastEmit = 0;
        let speedSampleAt = Date.now();
        let speedSampleBytes = 0;
        let currentSpeed = 0;

        const hash = crypto.createHash('sha256');
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        const ws = fs.createWriteStream(destPath);

        res.on('data', (chunk) => {
          downloadedBytes += chunk.length;
          hash.update(chunk);
          const now = Date.now();
          if (now - speedSampleAt >= 600) {
            currentSpeed = Math.round(((downloadedBytes - speedSampleBytes) * 1000) / (now - speedSampleAt));
            speedSampleAt = now;
            speedSampleBytes = downloadedBytes;
          }
          if (now - lastEmit >= 160) {
            lastEmit = now;
            const progress = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes * 100) / totalBytes)) : 0;
            onProgress?.({ downloadedBytes, totalBytes, progress, speedBps: currentSpeed });
          }
        });

        res.pipe(ws);
        ws.on('finish', () => {
          ws.close(() => {
            if (downloadedBytes < 10240) {
              try { fs.unlinkSync(destPath); } catch (_) {}
              return reject(new Error('Downloaded file looks corrupted or empty'));
            }
            const actualSha = hash.digest('hex').toLowerCase();
            if (expectedSha256) {
              const cleanExpected = String(expectedSha256).replace(/^sha256:/i, '').trim().toLowerCase();
              if (cleanExpected && cleanExpected !== actualSha) {
                try { fs.unlinkSync(destPath); } catch (_) {}
                return reject(new Error('SHA-256 verification failed'));
              }
            }
            onProgress?.({ downloadedBytes, totalBytes: totalBytes || downloadedBytes, progress: 100, speedBps: currentSpeed });
            resolve({ filePath: destPath, size: downloadedBytes, sha256: actualSha });
          });
        });
        ws.on('error', (err) => {
          try { fs.unlinkSync(destPath); } catch (_) {}
          reject(err);
        });
        res.on('error', (err) => {
          ws.destroy();
          try { fs.unlinkSync(destPath); } catch (_) {}
          reject(err);
        });
      }
    );
    req.setTimeout(30000, () => req.destroy(new Error('Download timeout')));
    req.on('error', reject);
  });
}

function normalizeManifest(raw, isPackagedAsar) {
  if (!raw || typeof raw !== 'object' || !raw.version) return null;
  const ver = formatVersion(raw.version);
  if (!parseSemver(ver)) return null;

  let kind = '';
  let downloadUrl = '';
  let sha256 = '';

  const preferAsar = isPackagedAsar && !raw.requireFull && raw.asarUrl;
  if (preferAsar) {
    kind = 'asar';
    downloadUrl = raw.asarUrl;
    sha256 = raw.asarSha256 || raw.sha256 || '';
  } else if (raw.zipUrl) {
    kind = 'zip';
    downloadUrl = raw.zipUrl;
    sha256 = raw.zipSha256 || raw.sha256 || '';
  } else if (raw.setupUrl || raw.exeUrl || raw.url) {
    const candidate = raw.setupUrl || raw.exeUrl || raw.url;
    const lower = String(candidate).toLowerCase();
    kind = lower.endsWith('.asar') ? 'asar' : lower.endsWith('.zip') ? 'zip' : 'exe';
    downloadUrl = candidate;
    sha256 = raw.setupSha256 || raw.sha256 || '';
  }

  const sizeForKind =
    kind === 'asar'
      ? Number(raw.asarSize || raw.fileSize || raw.size || 0)
      : kind === 'zip'
      ? Number(raw.zipSize || raw.fileSize || raw.size || 0)
      : Number(raw.setupSize || raw.fileSize || raw.size || 0);

  if (!downloadUrl || !String(downloadUrl).startsWith('http')) return null;
  return {
    version: ver,
    kind,
    downloadUrl: String(downloadUrl),
    sha256: String(sha256 || ''),
    fileSize: sizeForKind,
    notes: String(raw.notes || raw.releaseNotes || ''),
    publishedAt: String(raw.publishedAt || '')
  };
}

function normalizeGitHubReleases(list, isPackagedAsar) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const rel of list) {
    if (!rel || rel.draft || rel.prerelease) continue;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    if (assets.length === 0) continue;

    let ver = parseSemver(rel.tag_name) ? formatVersion(rel.tag_name) : null;
    if (!ver && parseSemver(rel.name)) ver = formatVersion(rel.name);
    if (!ver) {
      for (const a of assets) {
        if (parseSemver(a.name)) {
          ver = formatVersion(a.name);
          break;
        }
      }
    }
    if (!ver) continue;

    const asarAsset = assets.find((a) => /\.asar$/i.test(a.name || ''));
    const zipAsset = assets.find((a) => /(win|portable|desktop).*\.zip$/i.test(a.name || ''));
    const exeAsset = assets.find((a) => /\.exe$/i.test(a.name || ''));

    const picked = (isPackagedAsar && asarAsset) || zipAsset || exeAsset;
    if (!picked || !picked.browser_download_url) continue;

    const lower = (picked.name || '').toLowerCase();
    const kind = lower.endsWith('.asar') ? 'asar' : lower.endsWith('.zip') ? 'zip' : 'exe';
    out.push({
      version: ver,
      kind,
      downloadUrl: picked.browser_download_url,
      sha256: picked.digest ? String(picked.digest) : '',
      fileSize: Number(picked.size || 0),
      notes: String(rel.body || rel.name || ''),
      publishedAt: String(rel.published_at || '')
    });
  }
  return out;
}

function resolveInstalledVersion(app, overrideVersion) {
  const candidates = [];
  if (overrideVersion) candidates.push(formatVersion(overrideVersion));
  try {
    const appVer = app.getVersion();
    if (appVer) candidates.push(formatVersion(appVer));
  } catch (_) {}
  try {
    // On Windows Electron app.getVersion() reads EXE PE ProductVersion even after delta app.asar swap
    const pkgRaw = fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8');
    const pkgVer = JSON.parse(pkgRaw)?.version;
    if (pkgVer) candidates.push(formatVersion(pkgVer));
  } catch (_) {}
  const valid = candidates.filter((v) => parseSemver(v));
  if (valid.length === 0) return '3.1.0';
  valid.sort((a, b) => compareSemver(b, a));
  return valid[0];
}

class DesktopAutoUpdater {
  constructor(options) {
    this.app = options.app;
    this.currentVersion = resolveInstalledVersion(this.app, options.currentVersion);
    this.onStateChange = options.onStateChange || (() => {});
    this.onNotify = options.onNotify || (() => {});
    this.onBeforeQuitForInstall = options.onBeforeQuitForInstall || (() => {});

    this.userDataDir = this.app.getPath('userData');
    this.updatesDir = path.join(this.userDataDir, 'updates');
    this.configPath = path.join(this.userDataDir, 'updater-config.json');
    fs.mkdirSync(this.updatesDir, { recursive: true });

    const savedCfg = this._readConfig();
    const updatedArg = process.argv.find((a) => a.startsWith('--updated='));
    const justUpdatedTo = updatedArg ? updatedArg.slice('--updated='.length) : '';

    this.state = {
      status: 'idle',
      currentVersion: this.currentVersion,
      availableVersion: '',
      notes: '',
      publishedAt: '',
      kind: '',
      downloadUrl: '',
      sha256: '',
      fileSize: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      progress: 0,
      speedBps: 0,
      autoDownload: savedCfg.autoDownload !== false,
      lastCheckedAt: savedCfg.lastCheckedAt || 0,
      readyFilePath: '',
      error: '',
      justUpdated: Boolean(justUpdatedTo),
      justUpdatedVersion: justUpdatedTo
    };

    this._pendingManifest = null;
    this._checkingPromise = null;
    this._downloadingPromise = null;
    this._checkInterval = null;
    this._notifiedDownloadedFor = '';
  }

  _readConfig() {
    try {
      if (fs.existsSync(this.configPath)) {
        return JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
      }
    } catch (_) {}
    return { autoDownload: true, lastCheckedAt: 0 };
  }

  _writeConfig() {
    try {
      fs.writeFileSync(
        this.configPath,
        JSON.stringify({ autoDownload: this.state.autoDownload, lastCheckedAt: this.state.lastCheckedAt }, null, 2),
        'utf8'
      );
    } catch (_) {}
  }

  _emit(patch = {}) {
    this.state = { ...this.state, ...patch };
    this.onStateChange(this.getPublicState());
  }

  getPublicState() {
    const { readyFilePath, sha256, downloadUrl, ...rest } = this.state;
    return { ...rest, hasReadyPackage: Boolean(readyFilePath && fs.existsSync(readyFilePath)) };
  }

  setAutoDownload(enabled) {
    this._emit({ autoDownload: Boolean(enabled) });
    this._writeConfig();
    if (Boolean(enabled) && this.state.status === 'available' && this._pendingManifest) {
      this.downloadUpdate().catch(() => {});
    }
    return this.getPublicState();
  }

  startBackgroundLoop() {
    if (this.state.justUpdated) {
      setTimeout(() => {
        this.onNotify({
          title: `NonsenseChat обновлён до v${this.state.justUpdatedVersion || this.currentVersion}`,
          body: 'Новые функции и улучшения уже готовы к работе.'
        });
      }, 2200);
      this._cleanupOldArtifacts();
    }

    setTimeout(() => {
      this.checkForUpdates(true).catch(() => {});
    }, 4500);

    if (!this._checkInterval) {
      this._checkInterval = setInterval(() => {
        this.checkForUpdates(true).catch(() => {});
      }, 2 * 60 * 60 * 1000);
    }
  }

  stop() {
    if (this._checkInterval) {
      clearInterval(this._checkInterval);
      this._checkInterval = null;
    }
  }

  _cleanupOldArtifacts() {
    try {
      const files = fs.readdirSync(this.updatesDir);
      for (const f of files) {
        if (f === 'apply.log') continue;
        if (!f.endsWith('.ready') || this.state.justUpdated) {
          try { fs.unlinkSync(path.join(this.updatesDir, f)); } catch (_) {}
        }
      }
    } catch (_) {}
  }

  _isAsarPackaged() {
    return this.app.isPackaged && fs.existsSync(path.join(process.resourcesPath || '', 'app.asar'));
  }

  async checkForUpdates(silent = false) {
    if (this.state.status === 'downloading' || this.state.status === 'downloaded') {
      return this.getPublicState();
    }
    if (this._checkingPromise) return this._checkingPromise;

    this._checkingPromise = (async () => {
      this._emit({ status: 'checking', error: '' });
      const isPackagedAsar = this._isAsarPackaged();
      const bust = `?t=${Date.now()}`;

      const results = await Promise.allSettled([
        requestJson(`${VK_CLOUD_MANIFEST_URL}${bust}`, 6000).then((d) => [normalizeManifest(d, isPackagedAsar)].filter(Boolean)),
        requestJson(`${RTDB_MANIFEST_URL}${bust}`, 6000).then((d) => [normalizeManifest(d, isPackagedAsar)].filter(Boolean)),
        requestJson(`${FIREBASE_HOSTING_MANIFEST_URL}${bust}`, 6000).then((d) => [normalizeManifest(d, isPackagedAsar)].filter(Boolean)),
        requestJson(GITHUB_RELEASES_URL, 6000).then((d) => normalizeGitHubReleases(d, isPackagedAsar))
      ]);

      const candidates = [];
      let anySuccess = false;
      for (const res of results) {
        if (res.status === 'fulfilled') {
          anySuccess = true;
          for (const item of res.value) {
            if (item && compareSemver(item.version, this.currentVersion) > 0) {
              candidates.push(item);
            }
          }
        }
      }

      const now = Date.now();
      this._writeConfig();

      if (!anySuccess && candidates.length === 0) {
        this._emit({
          status: silent ? 'idle' : 'error',
          lastCheckedAt: now,
          error: silent ? '' : 'Не удалось подключиться к серверу обновлений'
        });
        return this.getPublicState();
      }

      if (candidates.length === 0) {
        this._emit({
          status: 'up-to-date',
          lastCheckedAt: now,
          availableVersion: '',
          error: ''
        });
        return this.getPublicState();
      }

      candidates.sort((a, b) => compareSemver(b.version, a.version));
      const best = candidates[0];
      this._pendingManifest = best;

      // Reuse already downloaded artifact if matching version exists in updatesDir
      const readyExt = best.kind === 'asar' ? '.asar' : best.kind === 'zip' ? '.zip' : '.exe';
      const readyPath = path.join(this.updatesDir, `NonsenseChat-${best.version}${readyExt}.ready`);
      if (fs.existsSync(readyPath) && fs.statSync(readyPath).size > 10240) {
        this._emit({
          status: 'downloaded',
          lastCheckedAt: now,
          availableVersion: best.version,
          notes: best.notes,
          publishedAt: best.publishedAt,
          kind: best.kind,
          downloadUrl: best.downloadUrl,
          sha256: best.sha256,
          fileSize: fs.statSync(readyPath).size,
          downloadedBytes: fs.statSync(readyPath).size,
          totalBytes: fs.statSync(readyPath).size,
          progress: 100,
          readyFilePath: readyPath,
          error: ''
        });
        return this.getPublicState();
      }

      this._emit({
        status: 'available',
        lastCheckedAt: now,
        availableVersion: best.version,
        notes: best.notes,
        publishedAt: best.publishedAt,
        kind: best.kind,
        downloadUrl: best.downloadUrl,
        sha256: best.sha256,
        fileSize: best.fileSize,
        downloadedBytes: 0,
        totalBytes: best.fileSize,
        progress: 0,
        readyFilePath: '',
        error: ''
      });

      if (this.state.autoDownload) {
        this.downloadUpdate().catch(() => {});
      }

      return this.getPublicState();
    })();

    try {
      return await this._checkingPromise;
    } finally {
      this._checkingPromise = null;
    }
  }

  async downloadUpdate() {
    if (this._downloadingPromise) return this._downloadingPromise;
    const manifest = this._pendingManifest;
    if (!manifest || !manifest.downloadUrl) {
      throw new Error('Нет доступного пакета обновления');
    }

    const readyExt = manifest.kind === 'asar' ? '.asar' : manifest.kind === 'zip' ? '.zip' : '.exe';
    const partPath = path.join(this.updatesDir, `NonsenseChat-${manifest.version}${readyExt}.part`);
    const readyPath = path.join(this.updatesDir, `NonsenseChat-${manifest.version}${readyExt}.ready`);

    this._downloadingPromise = (async () => {
      this._emit({
        status: 'downloading',
        downloadedBytes: 0,
        totalBytes: manifest.fileSize || 0,
        progress: 0,
        speedBps: 0,
        error: ''
      });

      try {
        const res = await downloadWithProgress(
          manifest.downloadUrl,
          partPath,
          manifest.sha256,
          (prog) => {
            this._emit({
              status: 'downloading',
              downloadedBytes: prog.downloadedBytes,
              totalBytes: prog.totalBytes,
              progress: prog.progress,
              speedBps: prog.speedBps
            });
          }
        );

        try { if (fs.existsSync(readyPath)) fs.unlinkSync(readyPath); } catch (_) {}
        fs.renameSync(partPath, readyPath);

        this._emit({
          status: 'downloaded',
          downloadedBytes: res.size,
          totalBytes: res.size,
          fileSize: res.size,
          progress: 100,
          speedBps: 0,
          readyFilePath: readyPath,
          error: ''
        });

        if (this._notifiedDownloadedFor !== manifest.version) {
          this._notifiedDownloadedFor = manifest.version;
          this.onNotify({
            title: `Доступно обновление v${manifest.version}`,
            body: 'Обновление загружено и готово к установке. Нажмите «Обновить» в меню.'
          });
        }
        return this.getPublicState();
      } catch (err) {
        this._emit({
          status: 'error',
          speedBps: 0,
          error: err.message || 'Ошибка загрузки обновления'
        });
        throw err;
      }
    })();

    try {
      return await this._downloadingPromise;
    } finally {
      this._downloadingPromise = null;
    }
  }

  installAndRestart() {
    const { readyFilePath, kind, availableVersion } = this.state;
    if (!readyFilePath || !fs.existsSync(readyFilePath)) {
      throw new Error('Файл обновления не найден. Повторите загрузку.');
    }
    if (!this.app.isPackaged) {
      throw new Error('Автоустановка работает в собранном приложении Nonsense Chat.exe');
    }

    const exePath = this._execPathOverride || process.execPath;
    const resourcesDir = this._resourcesPathOverride || process.resourcesPath;
    const appDir = path.dirname(exePath);
    const pid = process.pid;
    const ver = availableVersion || 'new';
    const stamp = Date.now();
    const cmdPath = path.join(this.updatesDir, `nc_apply_update_${stamp}.cmd`);
    const vbsPath = path.join(this.updatesDir, `nc_launch_update_${stamp}.vbs`);
    const logPath = path.join(this.updatesDir, 'apply.log');

    const lines = [
      '@echo off',
      'chcp 65001 >nul',
      `echo [%DATE% %TIME%] Start update to v${ver} (kind=${kind}, pid=${pid}) > "${logPath}"`,
      'for /L %%w in (1,1,24) do (',
      `  tasklist /FI "PID eq ${pid}" 2>nul | find "${pid}" >nul || goto :NC_PROC_EXITED`,
      '  ping 127.0.0.1 -n 2 >nul',
      ')',
      ':NC_PROC_EXITED',
      'ping 127.0.0.1 -n 2 >nul'
    ];

    if (kind === 'exe') {
      const setupDest = path.join(this.updatesDir, `NonsenseChat-Setup-${ver}.exe`);
      lines.push(
        `copy /Y "${readyFilePath}" "${setupDest}" >> "${logPath}" 2>&1`,
        `call "${setupDest}" /S >> "${logPath}" 2>&1`,
        `echo [%DATE% %TIME%] setup exit=%ERRORLEVEL% >> "${logPath}"`,
        `if exist "${exePath}" start "" "${exePath}" --updated=${ver}`
      );
    } else if (kind === 'zip') {
      const extractDir = path.join(this.updatesDir, `extracted_${stamp}`);
      const psCmd = `if (Test-Path '${extractDir}') { Remove-Item -Recurse -Force '${extractDir}' }; Expand-Archive -LiteralPath '${readyFilePath}' -DestinationPath '${extractDir}' -Force`;
      lines.push(
        `powershell -NoProfile -ExecutionPolicy Bypass -Command "${psCmd}" >> "${logPath}" 2>&1`,
        `robocopy "${extractDir}" "${appDir}" /E /IS /IT /R:5 /W:1 >nul 2>>"${logPath}"`,
        `rmdir /S /Q "${extractDir}" >nul 2>&1`,
        `del /F /Q "${readyFilePath}" >nul 2>&1`,
        `start "" "${exePath}" --updated=${ver}`
      );
    } else {
      const targetAsar = path.join(resourcesDir, 'app.asar');
      const bakAsar = path.join(resourcesDir, 'app.asar.bak');
      lines.push(
        `set "TARGET=${targetAsar}"`,
        `set "READY=${readyFilePath}"`,
        `set "BAK=${bakAsar}"`,
        'for /L %%i in (1,1,30) do (',
        '  if exist "%TARGET%" copy /Y "%TARGET%" "%BAK%" >nul 2>>"' + logPath + '"',
        '  move /Y "%READY%" "%TARGET%" >nul 2>>"' + logPath + '" && goto :NC_ASAR_DONE',
        '  copy /Y "%READY%" "%TARGET%" >nul 2>>"' + logPath + '" && (',
        '    del /F /Q "%READY%" >nul 2>&1',
        '    goto :NC_ASAR_DONE',
        '  )',
        '  ping 127.0.0.1 -n 2 >nul',
        ')',
        ':NC_ASAR_DONE',
        'if not exist "%TARGET%" if exist "%BAK%" copy /Y "%BAK%" "%TARGET%" >nul 2>>"' + logPath + '"',
        `echo [%DATE% %TIME%] Swap finished (readyExists=%ERRORLEVEL%), launching exe >> "${logPath}"`,
        `start "" "${exePath}" --updated=${ver}`
      );
    }

    lines.push(`del /F /Q "${vbsPath}" >nul 2>&1`);
    fs.writeFileSync(cmdPath, lines.join('\r\n') + '\r\n', 'utf8');

    const vbsEscapedCmd = cmdPath.replace(/"/g, '""');
    const vbsText = `CreateObject("WScript.Shell").Run "cmd.exe /c ""${vbsEscapedCmd}""", 0, False\r\n`;
    const vbsBuf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(vbsText, 'utf16le')]);
    fs.writeFileSync(vbsPath, vbsBuf);

    let quitStarted = false;
    const triggerQuit = () => {
      if (quitStarted) return;
      quitStarted = true;
      try { this.onBeforeQuitForInstall(); } catch (_) {}
      try { this.app.releaseSingleInstanceLock?.(); } catch (_) {}
      setTimeout(() => {
        try { this.app.quit(); } catch (_) {}
      }, 60);
    };

    try {
      const child = spawn('wscript.exe', ['//B', '//Nologo', vbsPath], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
      child.once('exit', triggerQuit);
      child.once('error', triggerQuit);
      child.unref();
    } catch (_) {
      triggerQuit();
    }
    setTimeout(triggerQuit, 700);

    return { restarting: true };
  }
}

module.exports = {
  DesktopAutoUpdater,
  parseSemver,
  compareSemver,
  normalizeManifest,
  normalizeGitHubReleases
};
