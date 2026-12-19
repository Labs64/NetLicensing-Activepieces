// Installs the built archive into Activepieces, replacing an installed one.
import { openAsBlob, readFileSync } from 'node:fs';
import { AP_URL, signIn } from './api.mjs';

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
const archive = `dist/${name.replace('@', '').replace('/', '-')}-${version}.tgz`;

const { api } = await signIn();

const installed = (await api('GET', 'pieces?includeHidden=true')).find((p) => p.name === name);
if (installed) {
  const { id } = await api('GET', `pieces/${encodeURIComponent(name)}`);
  await api('DELETE', `pieces/${id}`);
}

const form = new FormData();
form.set('packageType', 'ARCHIVE');
form.set('scope', 'PLATFORM');
form.set('pieceName', name);
form.set('pieceVersion', version);
form.set('pieceArchive', await openAsBlob(archive), archive.split('/').pop());
const piece = await api('POST', 'pieces', { form });

console.log(`Installed ${piece.name} ${piece.version} into ${AP_URL}`);
