import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
/**
 * Build-time fallback version, kept in sync with package.json (asserted by
 * test/version.test.ts). Used only when the runtime package.json cannot be
 * located — e.g. a host loader that virtualizes module URLs so the usual
 * walk-up relative to `import.meta.url` fails. Without this fallback the
 * diagnostic tools report `vunknown` for GitHub-installed copies.
 */
export const FALLBACK_PACKAGE_VERSION = '0.2.2';
let cachedVersion;
function readValidPackageVersion(candidate) {
    try {
        if (!candidate || !fs.existsSync(candidate))
            return undefined;
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
        if ((parsed.name === 'dsh-graphify-workbench' || parsed.name === 'dsh-graphify') &&
            typeof parsed.version === 'string' &&
            /^\d+\.\d+\.\d+/.test(parsed.version)) {
            return parsed.version;
        }
    }
    catch {
        // Try the next candidate.
    }
    return undefined;
}
/**
 * Returns the package version of dsh-graphify-workbench.
 *
 * Resolution order:
 * 1. `package.json` walking up from this module (repo checkout, regular install);
 * 2. Node package self-resolution (`dsh-graphify-workbench/package.json`);
 * 3. the active DSH profile's installed copy (`DSH_PROFILE_DIR` / `DSH_HOME`);
 * 4. the build-time fallback constant.
 *
 * Only successful lookups are cached, so a transient early lookup can never
 * poison the version for the lifetime of the host process.
 */
export function getPackageVersion() {
    if (cachedVersion !== undefined)
        return cachedVersion;
    const candidates = [];
    try {
        let current = path.dirname(fileURLToPath(import.meta.url));
        for (let i = 0; i < 6; i++) {
            candidates.push(path.join(current, 'package.json'));
            const parent = path.dirname(current);
            if (parent === current)
                break;
            current = parent;
        }
    }
    catch {
        // import.meta.url may not be a file URL under some host loaders.
    }
    try {
        const require = createRequire(import.meta.url);
        candidates.push(require.resolve('dsh-graphify-workbench/package.json'));
    }
    catch {
        // Self-resolution unavailable (older Node or a loader without package exports).
    }
    try {
        const envProfile = typeof process.env.DSH_PROFILE_DIR === 'string' ? process.env.DSH_PROFILE_DIR.trim() : '';
        const envHome = typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : '';
        const envName = typeof process.env.DSH_PROFILE === 'string' && process.env.DSH_PROFILE.trim() ? process.env.DSH_PROFILE.trim() : 'desktop';
        const profileDir = envProfile || path.join(envHome || path.join(os.homedir(), '.dsh'), 'profiles', envName);
        candidates.push(path.join(profileDir, 'node_modules', 'dsh-graphify-workbench', 'package.json'));
    }
    catch {
        // Environment inspection failed; fall through to the constant.
    }
    for (const candidate of candidates) {
        const version = readValidPackageVersion(candidate);
        if (version !== undefined) {
            cachedVersion = version;
            return version;
        }
    }
    return FALLBACK_PACKAGE_VERSION;
}
