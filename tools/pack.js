'use strict';
// Regroupe resources/app dans app.asar (démarrage plus rapide) et verrouille l'exécutable (fusibles Electron).
// node pack.js <dossier GoyNav> [exe]
const path = require('path');
const fs = require('fs');
const asar = require('@electron/asar');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
(async () => {
  const root = process.argv[2];
  const exe = process.argv[3] || path.join(root, 'GoyNav.exe');
  const res = path.join(root, 'resources');
  const src = path.join(res, 'app');
  await asar.createPackageWithOptions(src, path.join(res, 'app.asar'), { unpack: '*.node' });
  fs.rmSync(src, { recursive: true, force: true });
  await flipFuses(exe, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,                       // GoyNav.exe ne peut pas servir à lancer du code Node
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,   // pas de débogueur ouvrable de l'extérieur
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false
  });
  console.log('app.asar créé et fusibles appliqués');
})().catch((e) => { console.error(e); process.exit(1); });
