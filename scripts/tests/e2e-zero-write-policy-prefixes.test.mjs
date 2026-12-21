import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

// G4 zero-write policy contract: every backend API prefix exposed by the
// frontend proxy configuration must also be treated as a backend prefix by
// e2e/fixtures/e2e-policy.fixture.ts. Otherwise an unregistered static or
// document request could be forwarded through the frontend proxy to the
// backend instead of being blocked by the zero-write policy.
//
// Static only: reads source/configuration text. Does not import or execute
// application configuration, start a server, or touch the network.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

const FIXTURE = 'e2e/fixtures/e2e-policy.fixture.ts';
const API_PROXY = 'frontend/api-proxy.conf';
const NGINX_CONF = 'frontend/nginx.conf';
const VITE_CONFIG = 'frontend/vite.config.ts';

const EXPECTED_NGINX_INCLUDE = '/etc/nginx/api-proxy.conf';
const SUPPORTED_PROXY_PASS_DESTINATION = 'http://backend:3000';

// Confirmed backend proxy paths that motivated this contract (both are
// declared in frontend/api-proxy.conf but were missing from BACKEND_PREFIXES).
const REQUIRED_CONFIRMED_PREFIXES = ['/messages', '/transactions'];

function normalizeBackendPrefix(path, sourceFile, context) {
  assert.equal(
    typeof path,
    'string',
    `${sourceFile}: backend proxy path for ${context} must be a string`,
  );
  const match = /^\/([A-Za-z0-9._-]+)(?:\/|$)/.exec(path);
  assert.ok(
    match,
    `${sourceFile}: cannot reliably normalize backend proxy path "${path}" for ${context}; extend the parser instead of guessing`,
  );
  return `/${match[1]}`;
}

function extractFixtureBackendPrefixes(source) {
  const block = /const\s+BACKEND_PREFIXES\s*=\s*\[([\s\S]*?)\]\s+as\s+const\s*;/.exec(source);
  assert.ok(block, `${FIXTURE} must declare the BACKEND_PREFIXES array`);
  const prefixes = new Set();
  for (const match of block[1].matchAll(/'(\/[^']+)'/g)) {
    prefixes.add(match[1]);
  }
  assert.ok(prefixes.size > 0, 'BACKEND_PREFIXES must contain literal prefix strings');
  return prefixes;
}

// --- Nginx static parser (comments/strings aware, fail-closed) --------------

function stripNginxComments(source, sourceFile) {
  let out = '';
  let quote = null;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      out += ch;
      if (ch === '\\') {
        assert.ok(i + 1 < source.length, `${sourceFile}: unterminated escape in quoted string`);
        out += source[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '#') {
      while (i < source.length && source[i] !== '\n') i += 1;
      if (i < source.length) out += '\n';
      continue;
    }
    out += ch;
  }
  assert.equal(quote, null, `${sourceFile}: unterminated quoted string in nginx configuration`);
  return out;
}

function tokenizeNginx(source, sourceFile) {
  const text = stripNginxComments(source, sourceFile);
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '{' || ch === '}' || ch === ';') {
      tokens.push({ type: ch, value: ch });
      i += 1;
      continue;
    }
    const start = i;
    let quote = null;
    while (i < text.length) {
      const current = text[i];
      if (quote) {
        if (current === '\\') {
          i += 2;
          continue;
        }
        if (current === quote) {
          quote = null;
          i += 1;
          continue;
        }
        i += 1;
        continue;
      }
      if (current === '"' || current === "'") {
        quote = current;
        i += 1;
        continue;
      }
      if (/\s/.test(current) || current === '{' || current === '}' || current === ';') break;
      i += 1;
    }
    tokens.push({ type: 'word', value: text.slice(start, i) });
  }
  return tokens;
}

function parseNginxConfig(source, sourceFile) {
  const tokens = tokenizeNginx(source, sourceFile);
  let index = 0;

  function parseItems(insideBlock) {
    const items = [];
    let words = [];
    while (index < tokens.length) {
      const token = tokens[index];
      index += 1;
      if (token.type === 'word') {
        words.push(token.value);
        continue;
      }
      if (token.type === ';') {
        if (words.length === 0) {
          assert.fail(`${sourceFile}: empty nginx directive before ';'`);
        }
        items.push({ type: 'directive', name: words[0], args: words.slice(1), words });
        words = [];
        continue;
      }
      if (token.type === '{') {
        if (words.length === 0) {
          assert.fail(`${sourceFile}: nginx block without a directive header before '{'`);
        }
        const header = words;
        words = [];
        const body = parseItems(true);
        items.push({
          type: 'block',
          name: header[0],
          args: header.slice(1),
          header,
          body,
        });
        continue;
      }
      if (token.type === '}') {
        assert.equal(
          words.length,
          0,
          `${sourceFile}: unterminated nginx directive "${words.join(' ')}" before '}'`,
        );
        if (!insideBlock) {
          assert.fail(`${sourceFile}: unexpected '}' in nginx configuration`);
        }
        return items;
      }
    }
    assert.equal(
      words.length,
      0,
      `${sourceFile}: unterminated nginx directive "${words.join(' ')}"`,
    );
    if (insideBlock) {
      assert.fail(`${sourceFile}: unterminated nginx block (missing '}'); extend the parser or fix the configuration`);
    }
    return items;
  }

  return parseItems(false);
}

function findOwnProxyPassDirectives(items) {
  const found = [];
  for (const item of items) {
    if (item.type === 'directive' && item.name === 'proxy_pass') {
      found.push(item);
    } else if (item.type === 'block' && item.name !== 'location') {
      found.push(...findOwnProxyPassDirectives(item.body));
    }
  }
  return found;
}

function parseNginxLocationPath(args, sourceFile, context) {
  if (args.length === 2 && (args[0] === '=' || args[0] === '^~') && args[1].startsWith('/')) {
    return args[1];
  }
  if (args.length === 1 && args[0].startsWith('/')) {
    return args[0];
  }
  assert.fail(
    `${sourceFile}: unsupported nginx location "${context}" contains proxy_pass and cannot be reliably classified; extend the parser`,
  );
}

function validateProxyPassDirective(directive, sourceFile, locationContext) {
  assert.equal(
    directive.args.length,
    1,
    `${sourceFile}: unsupported proxy_pass form "${directive.words.join(' ')}" in ${locationContext}; expected exactly one literal destination`,
  );
  const destination = directive.args[0];
  assert.equal(
    destination,
    SUPPORTED_PROXY_PASS_DESTINATION,
    `${sourceFile}: unsupported proxy_pass destination "${destination}" in ${locationContext}; expected "${SUPPORTED_PROXY_PASS_DESTINATION}" (upstream aliases, variables, or other destinations fail closed and require parser maintenance)`,
  );
}

function extractNginxConfigInfo(source, sourceFile) {
  const items = parseNginxConfig(source, sourceFile);
  const prefixes = new Set();
  const includes = new Set();

  function collect(currentItems, inLocation) {
    for (const item of currentItems) {
      if (item.type === 'directive') {
        if (item.name === 'include') {
          assert.ok(
            item.args.length > 0,
            `${sourceFile}: include directive without a path cannot be accounted for`,
          );
          for (const arg of item.args) {
            includes.add(arg.replace(/^["']|["']$/g, ''));
          }
        }
        if (item.name === 'proxy_pass' && !inLocation) {
          assert.fail(
            `${sourceFile}: proxy_pass outside a location block is unsupported; extend the parser`,
          );
        }
        continue;
      }

      if (item.name === 'location') {
        const context = `location ${item.header.slice(1).join(' ')}`;
        const ownProxyPasses = findOwnProxyPassDirectives(item.body);
        if (ownProxyPasses.length > 0) {
          const locationPath = parseNginxLocationPath(item.args, sourceFile, context);
          for (const directive of ownProxyPasses) {
            validateProxyPassDirective(directive, sourceFile, context);
          }
          prefixes.add(normalizeBackendPrefix(locationPath, sourceFile, context));
        }
        collect(item.body, true);
        continue;
      }

      collect(item.body, inLocation);
    }
  }

  collect(items, false);
  return { prefixes, includes };
}

// --- Vite static parser (comments/strings aware, fail-closed) ---------------

function stripTsComments(source, sourceFile) {
  let out = '';
  let quote = null;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\') {
        assert.ok(i + 1 < source.length, `${sourceFile}: unterminated escape in quoted string`);
        out += source[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i += 1;
      if (i < source.length) out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i += 1;
      }
      assert.ok(i < source.length, `${sourceFile}: unterminated block comment`);
      i += 1;
      continue;
    }
    out += ch;
  }
  assert.equal(quote, null, `${sourceFile}: unterminated quoted string in Vite configuration`);
  return out;
}

function findMatchingBrace(source, openIndex, sourceFile, context) {
  assert.equal(source[openIndex], '{', `${sourceFile}: expected '{' for ${context}`);
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  assert.fail(`${sourceFile}: unterminated block for ${context}; parser requires maintenance`);
}

function findUniqueBlock(source, pattern, sourceFile, description) {
  const matches = [...source.matchAll(pattern)];
  assert.equal(
    matches.length,
    1,
    `${sourceFile}: expected exactly one ${description}; found ${matches.length}; parser requires maintenance`,
  );
  const match = matches[0];
  const openIndex = match.index + match[0].lastIndexOf('{');
  const closeIndex = findMatchingBrace(source, openIndex, sourceFile, description);
  return { body: source.slice(openIndex + 1, closeIndex) };
}

function splitTopLevelEntries(body, sourceFile, context) {
  const entries = [];
  let start = 0;
  let quote = null;
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth -= 1;
    else if (ch === '[') bracketDepth += 1;
    else if (ch === ']') bracketDepth -= 1;
    else if (ch === '{') braceDepth += 1;
    else if (ch === '}') braceDepth -= 1;
    else if (ch === ',' && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      entries.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  assert.equal(quote, null, `${sourceFile}: unterminated string in ${context}; parser requires maintenance`);
  assert.ok(
    parenDepth === 0 && bracketDepth === 0 && braceDepth === 0,
    `${sourceFile}: unbalanced expression in ${context}; parser requires maintenance`,
  );
  entries.push(body.slice(start).trim());
  return entries.filter(Boolean);
}

function parseViteProxyEntry(entry, sourceFile) {
  let i = 0;
  const skipWhitespace = () => {
    while (i < entry.length && /\s/.test(entry[i])) i += 1;
  };

  skipWhitespace();
  const quote = entry[i];
  if (quote !== "'" && quote !== '"') {
    assert.fail(
      `${sourceFile}: unsupported server.proxy entry "${entry}"; expected a quoted literal path key; extend the parser`,
    );
  }
  i += 1;
  const keyStart = i;
  while (i < entry.length && entry[i] !== quote) {
    if (entry[i] === '\\') {
      assert.fail(
        `${sourceFile}: escaped server.proxy key in "${entry}" is unsupported; extend the parser`,
      );
    }
    i += 1;
  }
  if (i >= entry.length) {
    assert.fail(`${sourceFile}: unterminated server.proxy key in "${entry}"`);
  }
  const key = entry.slice(keyStart, i);
  i += 1;
  skipWhitespace();
  assert.equal(
    entry[i],
    ':',
    `${sourceFile}: unsupported server.proxy entry "${entry}"; expected "key: target"; extend the parser`,
  );
  const target = entry.slice(i + 1).trim();
  assert.equal(
    target,
    'backend',
    `${sourceFile}: unsupported server.proxy target "${target}" for key "${key}"; expected the existing "backend" target variable and literal-only entries; extend the parser`,
  );
  if (!key.startsWith('/')) {
    assert.fail(
      `${sourceFile}: unsupported server.proxy key "${key}"; expected an absolute path prefix; extend the parser`,
    );
  }
  return normalizeBackendPrefix(key, sourceFile, `vite server.proxy key "${key}"`);
}

function extractViteProxyPrefixes(source, sourceFile) {
  const code = stripTsComments(source, sourceFile);
  const serverBlock = findUniqueBlock(
    code,
    /\bserver\s*:\s*\{/g,
    sourceFile,
    'server configuration block',
  );
  const proxyBlock = findUniqueBlock(
    serverBlock.body,
    /\bproxy\s*:\s*\{/g,
    sourceFile,
    'server.proxy configuration block',
  );
  const entries = splitTopLevelEntries(
    proxyBlock.body,
    sourceFile,
    'server.proxy configuration block',
  );
  assert.ok(
    entries.length > 0,
    `${sourceFile}: server.proxy block contains no entries; parser requires maintenance`,
  );
  const prefixes = new Set();
  for (const entry of entries) {
    prefixes.add(parseViteProxyEntry(entry, sourceFile));
  }
  assert.ok(
    prefixes.size > 0,
    `${sourceFile}: server.proxy parsing produced no backend prefixes; parser requires maintenance`,
  );
  return prefixes;
}

test('E2E zero-write policy backend prefixes cover frontend proxy configuration', () => {
  const fixture = read(FIXTURE);
  const fixturePrefixes = extractFixtureBackendPrefixes(fixture);
  const apiProxyInfo = extractNginxConfigInfo(read(API_PROXY), API_PROXY);
  const nginxConfInfo = extractNginxConfigInfo(read(NGINX_CONF), NGINX_CONF);
  const vitePrefixes = extractViteProxyPrefixes(read(VITE_CONFIG), VITE_CONFIG);

  assert.ok(
    apiProxyInfo.prefixes.size > 0,
    `${API_PROXY}: parser found no backend proxy locations; parser/config requires maintenance`,
  );
  assert.ok(
    nginxConfInfo.prefixes.size > 0,
    `${NGINX_CONF}: parser found no directly declared backend proxy locations; parser/config requires maintenance`,
  );
  assert.ok(
    nginxConfInfo.includes.has(EXPECTED_NGINX_INCLUDE),
    `${NGINX_CONF}: expected include "${EXPECTED_NGINX_INCLUDE}" so api-proxy.conf is actually part of the nginx configuration; account for this include before changing the parser`,
  );
  assert.ok(
    vitePrefixes.size > 0,
    `${VITE_CONFIG}: parser found no server.proxy entries; parser/config requires maintenance`,
  );

  for (const required of REQUIRED_CONFIRMED_PREFIXES) {
    assert.ok(
      fixturePrefixes.has(required),
      `${FIXTURE} BACKEND_PREFIXES must include ${required}`,
    );
    assert.ok(
      apiProxyInfo.prefixes.has(required),
      `${API_PROXY} must still declare a backend proxy for ${required}`,
    );
  }

  const sources = [
    [API_PROXY, apiProxyInfo.prefixes],
    [NGINX_CONF, nginxConfInfo.prefixes],
    [VITE_CONFIG, vitePrefixes],
  ];

  for (const [sourceFile, prefixes] of sources) {
    const missing = [...prefixes].filter((prefix) => !fixturePrefixes.has(prefix)).sort();
    assert.deepEqual(
      missing,
      [],
      `${FIXTURE} BACKEND_PREFIXES is missing frontend proxy prefix(es) from ${sourceFile}: ${missing.join(', ')}`,
    );
  }

  const requiredByConfig = new Set([
    ...apiProxyInfo.prefixes,
    ...nginxConfInfo.prefixes,
    ...vitePrefixes,
  ]);
  const missingFromFixture = [...requiredByConfig]
    .filter((prefix) => !fixturePrefixes.has(prefix))
    .sort();
  assert.deepEqual(
    missingFromFixture,
    [],
    `${FIXTURE} BACKEND_PREFIXES is missing combined frontend proxy prefix(es): ${missingFromFixture.join(', ')}`,
  );

  assert.match(
    fixture,
    /pathname\.startsWith\(\s*prefix\s*\)/,
    'backend-prefix matching must remain prefix-based so nested paths are blocked too',
  );
});
