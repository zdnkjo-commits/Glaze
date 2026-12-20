'use strict';
// Met l'icône et les infos de version sur GoyNav.exe : node seticon.js <exe> <ico> <version>
const ResEdit = require('resedit');
const PELibrary = require('pe-library');
const fs = require('fs');
const [exePath, icoPath, version = '0.0.0'] = process.argv.slice(2);
const [a, b, c] = version.split('.').map(n => parseInt(n, 10) || 0);
const exe = PELibrary.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = PELibrary.NtExecutableResource.from(exe);
const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groups.length ? groups[0].id : 1, groups.length ? groups[0].lang : 1033, iconFile.icons.map(i => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
vi.setStringValues({ lang: 1033, codepage: 1200 }, {
  ProductName: 'GoyNav', FileDescription: 'GoyNav', CompanyName: 'Jordan Portilla',
  OriginalFilename: 'GoyNav.exe', InternalName: 'GoyNav', LegalCopyright: '© 2026 Jordan Portilla'
});
vi.setFileVersion(a, b, c, 0, 1033);
vi.setProductVersion(a, b, c, 0, 1033);
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('icône et version', version, 'appliquées');
