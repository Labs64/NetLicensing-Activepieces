// Bundles the piece into dist/package and packs it as the archive that
// Activepieces installs. All dependencies are inlined, as Activepieces does for
// its own pieces.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const { name, version, description, keywords, license, author, homepage, repository, type, main } = JSON.parse(
  readFileSync('package.json', 'utf8'),
);

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/package/src', { recursive: true });

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/package/src/index.js',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  minify: true,
  // Activepieces recognizes the piece by the name of its class.
  keepNames: true,
  logLevel: 'warning',
});

writeFileSync(
  'dist/package/package.json',
  JSON.stringify(
    {
      name,
      version,
      description,
      keywords,
      license,
      author,
      homepage,
      repository,
      type,
      main,
      dependencies: {},
      // A scoped package is private by default.
      publishConfig: { access: 'public' },
    },
    null,
    2,
  ),
);
for (const file of ['LICENSE', 'README.md']) copyFileSync(file, `dist/package/${file}`);

execFileSync('npm', ['pack', './dist/package', '--pack-destination', 'dist'], { stdio: 'inherit' });
