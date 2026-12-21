import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const scripts = join(__dirname, '..', 'scripts');
const directory = mkdtempSync(join(tmpdir(), 'netlicensing-scripts-'));
afterAll(() => rmSync(directory, { recursive: true, force: true }));

/** The environment of the developer's shell, without the variables these scripts read. */
const environment = (extra: Record<string, string>) => {
  const { AP_URL: _url, AP_PORT: _port, ...rest } = process.env;
  return { ...rest, ...extra };
};

describe('the local setup follows AP_PORT', () => {
  it('writes the address of the instance with that port', () => {
    const folder = mkdtempSync(join(directory, 'env-'));
    execFileSync(process.execPath, [join(scripts, 'env.mjs')], { cwd: folder, env: environment({ AP_PORT: '9090' }) });
    expect(readFileSync(join(folder, '.env'), 'utf8')).toContain('AP_FRONTEND_URL=http://localhost:9090\n');
  });

  it('keeps 8080 when the port is not set', () => {
    const folder = mkdtempSync(join(directory, 'env-'));
    execFileSync(process.execPath, [join(scripts, 'env.mjs')], { cwd: folder, env: environment({}) });
    expect(readFileSync(join(folder, '.env'), 'utf8')).toContain('AP_FRONTEND_URL=http://localhost:8080\n');
  });

  it('reaches the instance on that port', () => {
    const show = (extra: Record<string, string>) =>
      execFileSync(
        process.execPath,
        ['--input-type=module', '-e', `import { AP_URL } from ${JSON.stringify(join(scripts, 'api.mjs'))}; console.log(AP_URL)`],
        { cwd: directory, env: environment(extra), encoding: 'utf8' },
      ).trim();
    expect(show({ AP_PORT: '9090' })).toBe('http://localhost:9090');
    expect(show({})).toBe('http://localhost:8080');
    expect(show({ AP_PORT: '9090', AP_URL: 'https://ap.example/' })).toBe('https://ap.example');
  });
});
