/**
 * Build-time fallback version, kept in sync with package.json (asserted by
 * test/version.test.ts). Used only when the runtime package.json cannot be
 * located — e.g. a host loader that virtualizes module URLs so the usual
 * walk-up relative to `import.meta.url` fails. Without this fallback the
 * diagnostic tools report `vunknown` for GitHub-installed copies.
 */
export declare const FALLBACK_PACKAGE_VERSION = "0.2.2";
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
export declare function getPackageVersion(): string;
