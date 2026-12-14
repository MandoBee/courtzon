import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Read-only structural model for the deployment configuration.
//
// The `yaml` parser is declared as a direct backend devDependency. It is used
// only for parsing deployment files; no runtime dependency is added. If the
// dependency is missing the failure is explicit instead of silently degrading
// to text matching.
const HERE = dirname(fileURLToPath(import.meta.url));

// scripts/tests/helpers -> scripts/tests -> scripts -> repository root
export const ROOT = resolve(HERE, '..', '..', '..');

const requireFromBackend = createRequire(join(ROOT, 'backend', 'package.json'));

// Loads an already-declared backend dependency (for example `yaml` or
// `typescript`). No dependency is installed by the tests.
export function requireBackendModule(name) {
  try {
    return requireFromBackend(name);
  } catch (error) {
    throw new Error(
      `Structural validation requires the backend dependency "${name}". ` +
        'Run `npm ci` in backend/ first. Cause: ' +
        error.message,
    );
  }
}

const YAML = requireBackendModule('yaml');

export const PRODUCTION_SECRET_ROOT = '/etc/courtzon/secrets';
export const SECRET_TARGET = '/run/secrets';

// Services that are allowed to receive a per-service secret directory.
export const SECRET_SERVICES = ['mysql', 'redis', 'backend', 'prometheus', 'grafana'];

// Every service the deployment contract is expected to declare. A missing or
// renamed service must fail loudly instead of silently skipping assertions.
export const EXPECTED_SERVICES = ['mysql', 'redis', 'backend', 'frontend', 'prometheus', 'grafana'];

export function readYaml(relativePath) {
  const absolutePath = join(ROOT, relativePath);
  try {
    return YAML.parse(readFileSync(absolutePath, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot parse deployment file ${relativePath} (${absolutePath}): ${error.message}`);
  }
}

export function loadCompose(relativePath = 'docker-compose.yml') {
  return readYaml(relativePath);
}

export function serviceNames(compose) {
  return Object.keys(compose?.services ?? {});
}

// Returns environment as a plain object. Both list (`- KEY=value`) and mapping
// forms are supported. Unsupported shapes are rejected instead of being spread
// into character-indexed properties.
export function environmentOf(compose, service) {
  const environment = compose?.services?.[service]?.environment;
  if (environment === undefined || environment === null) return {};

  if (Array.isArray(environment)) {
    const entries = {};
    for (const [index, item] of environment.entries()) {
      if (typeof item !== 'string') {
        throw new Error(
          `service ${service}: environment list entry #${index} must be a string (found ${JSON.stringify(item)})`,
        );
      }
      const separator = item.indexOf('=');
      if (separator === -1) entries[item] = null;
      else entries[item.slice(0, separator)] = item.slice(separator + 1);
    }
    return entries;
  }

  if (typeof environment !== 'object') {
    throw new Error(
      `service ${service}: "environment" must be a mapping or a list (found ${typeof environment})`,
    );
  }

  return { ...environment };
}

// env_file entries with their static `required` semantics. Compose allows both
// `env_file: .env` / `env_file: [.env]` and the object form
// `env_file: [{ path: .env, required: false }]`. `required` defaults to true.
//
// Static contract: this only proves how the file is DECLARED. It cannot prove
// that the file exists at runtime; `required: false` explicitly makes the file
// optional and is therefore reported as not enforced.
export function envFileEntriesOf(compose, service) {
  const value = compose?.services?.[service]?.env_file;
  if (value === undefined || value === null) return [];
  const entries = Array.isArray(value) ? value : [value];
  return entries.map((entry, index) => {
    if (typeof entry === 'string') return { path: entry, required: true };
    if (entry && typeof entry === 'object' && typeof entry.path === 'string') {
      return { path: entry.path, required: entry.required !== false };
    }
    throw new Error(
      `service ${service}: env_file entry #${index} must be a path string or an object with a string "path" (found ${JSON.stringify(entry)})`,
    );
  });
}

export function envFileOf(compose, service) {
  return envFileEntriesOf(compose, service).map((entry) => entry.path);
}

export function volumesOf(compose, service) {
  const value = compose?.services?.[service]?.volumes;
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new Error(
      `service ${service}: "volumes" must be a list (found ${typeof value}); refusing to treat it as empty`,
    );
  }
  return value;
}

// Splits a short volume string on colons that are OUTSIDE `${...}` blocks.
// Compose interpolation such as `${VAR:-./default}` contains colons that must
// not be treated as source/target separators. Nested interpolation is tracked
// with a brace depth counter, and `$$` escapes are preserved.
function splitVolumeParts(value) {
  const text = String(value);
  const parts = [];
  let current = '';
  let depth = 0;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (char === '$' && text[index + 1] === '$') {
      current += '$$';
      index += 1;
      continue;
    }
    if (char === '$' && text[index + 1] === '{') {
      depth += 1;
      current += '${';
      index += 1;
      continue;
    }
    if (char === '}' && depth > 0) {
      depth -= 1;
      current += '}';
      continue;
    }
    if (char === ':' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }

  parts.push(current);
  return { parts, balanced: depth === 0 };
}

function classifyShortVolumeSource(source) {
  if (source === null) return 'anonymous';
  // Interpolated paths (`${VAR}/...`) resolve to host paths, so they are binds.
  if (source.startsWith('$')) return 'bind';
  // Absolute, relative, home and Windows drive paths are bind mounts.
  if (/^(?:[A-Za-z]:[\\/]|[\\/]|\.{1,2}[\\/]|~)/.test(source)) return 'bind';
  return 'named';
}

// Parses the short volume syntax `[SOURCE:]TARGET[:MODE]`.
//
// Returns null for malformed or ambiguous shapes (unbalanced interpolation,
// empty segments, more than three segments after Windows drive handling) so the
// caller can fail closed instead of silently treating the mount as absent.
export function parseShortVolume(value) {
  const { parts: rawParts, balanced } = splitVolumeParts(value);
  if (!balanced) return null;

  let parts = rawParts;

  // Windows drive letters (`C:\path` / `C:/path`) add a colon that is part of
  // the source, not a separator. Re-join it before interpreting the segments.
  if (parts.length >= 3 && /^[A-Za-z]$/.test(parts[0]) && /^[\\/]/.test(parts[1])) {
    parts = [parts[0] + ':' + parts[1], ...parts.slice(2)];
  }

  if (parts.some((part) => part === '')) return null;

  if (parts.length === 1) {
    return { source: null, target: parts[0], mode: null, kind: 'anonymous' };
  }
  if (parts.length === 2) {
    return { source: parts[0], target: parts[1], mode: null, kind: classifyShortVolumeSource(parts[0]) };
  }
  if (parts.length === 3) {
    return {
      source: parts[0],
      target: parts[1],
      mode: parts[2],
      kind: classifyShortVolumeSource(parts[0]),
    };
  }
  return null;
}

// tmpfs entries use a different grammar (`TARGET[:OPTIONS]`), so they must not
// be interpreted with the volume parser. Returns null for malformed entries.
export function parseTmpfsEntry(value) {
  const { parts, balanced } = splitVolumeParts(value);
  if (!balanced) return null;
  if (parts.length === 0 || parts[0] === '') return null;
  return { target: parts[0], options: parts.length > 1 ? parts.slice(1).join(':') : null };
}

// Long-syntax mounts that target the in-container secret directory.
export function secretMountsOf(compose, service) {
  return volumesOf(compose, service).filter(
    (volume) => volume && typeof volume === 'object' && volume.target === SECRET_TARGET,
  );
}

// Short-syntax mounts whose parsed target is exactly the secret directory.
export function shortSyntaxSecretMountsOf(compose, service) {
  return volumesOf(compose, service).filter((volume) => {
    if (typeof volume !== 'string') return false;
    const parsed = parseShortVolume(volume);
    return parsed !== null && parsed.target === SECRET_TARGET;
  });
}

// Short-syntax mounts that cannot be parsed safely. Any such entry must fail
// the contract instead of being silently ignored.
export function unparseableShortVolumesOf(compose, service) {
  return volumesOf(compose, service).filter(
    (volume) => typeof volume === 'string' && parseShortVolume(volume) === null,
  );
}

function asList(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

// Service-level Compose `secrets:` also mounts files under /run/secrets and
// would bypass the per-service bind-mount contract.
export function serviceSecretsOf(compose, service) {
  return asList(compose?.services?.[service]?.secrets);
}

export function tmpfsOf(compose, service) {
  return asList(compose?.services?.[service]?.tmpfs).map(String);
}

export function volumesFromOf(compose, service) {
  return asList(compose?.services?.[service]?.volumes_from);
}
