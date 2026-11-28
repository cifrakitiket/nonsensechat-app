const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

function syncDesktopVersion(customVersion) {
  const pkgPath = path.join(rootDir, 'electron-desktop', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const target = String(customVersion || pkg.version || '3.1.1').trim();
  if (!/^\d+\.\d+\.\d+$/.test(target)) {
    throw new Error(`Invalid desktop version "${target}". Expected semver like 3.1.1`);
  }

  pkg.version = target;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  console.log(`[Desktop Version] electron-desktop/package.json -> ${target}`);

  const manifestPaths = [
    path.join(rootDir, 'public', 'desktop-version.json'),
    path.join(rootDir, 'electron-desktop', 'public', 'desktop-version.json'),
  ];
  for (const mp of manifestPaths) {
    if (fs.existsSync(mp)) {
      try {
        const data = JSON.parse(fs.readFileSync(mp, 'utf8'));
        data.version = target;
        data.publishedAt = new Date().toISOString();
        fs.writeFileSync(mp, JSON.stringify(data, null, 2) + '\n', 'utf8');
      } catch (_) {}
    }
  }

  return target;
}

if (require.main === module) {
  const arg = process.argv[2];
  syncDesktopVersion(arg);
}

module.exports = { syncDesktopVersion };
