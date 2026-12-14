import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

async function isolatedConfig(t, initial = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-api-config-'));
  const filename = path.join(directory, 'settings.json');
  const keys = ['WORKBENCH_CONFIG', 'WORKBENCH_CODEX_API_KEY', 'WORKBENCH_AGY_API_KEY'];
  const environment = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  process.env.WORKBENCH_CONFIG = filename;
  delete process.env.WORKBENCH_CODEX_API_KEY;
  delete process.env.WORKBENCH_AGY_API_KEY;
  fs.writeFileSync(filename, JSON.stringify(initial));
  t.after(() => {
    for (const [key, value] of Object.entries(environment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return {
    filename,
    config: await import('./config.js?isolated=' + encodeURIComponent(filename)),
  };
}

test('legacy client settings require explicit API setup and expose no client paths', async t => {
  const { config } = await isolatedConfig(t, {
    courseRoot: 'sample-course',
    codexPath: 'old-client',
    agyPath: 'old-client',
    codexModel: 'old-client-only-model',
    agyModel: 'old-client-only-model',
    codexEffort: 'high',
    proxyUrl: 'old-proxy',
    atriEnabled: false,
  });
  const value = config.loadConfig();
  assert.equal(value.courseRoot, 'sample-course');
  assert.equal(value.atriEnabled, false);
  assert.equal(value.aiTransport, 'api');
  assert.equal(value.codexModel, '');
  assert.equal(value.agyModel, '');
  assert.equal(value.codexEffort, '');
  assert.equal('codexPath' in value, false);
  assert.equal('agyPath' in value, false);
  assert.equal('proxyUrl' in value, false);
});

test('API key replacement, blank preservation, explicit clearing, and public redaction', async t => {
  const { config, filename } = await isolatedConfig(t);
  const key = 'test-secret-value';
  config.saveConfig({ codexApiKey: key, codexModel: 'service-model', codexApiProtocol: 'chat-completions' });
  config.saveConfig({ codexApiKey: '', agyModel: 'custom-lecture-model' });
  assert.equal(config.getApiConnection(config.loadConfig(), 'codex').apiKey, key);
  const visible = config.publicConfig();
  assert.equal(visible.codexApiKeyConfigured, true);
  assert.equal(visible.codexModel, 'service-model');
  assert.equal(visible.agyModel, 'custom-lecture-model');
  assert.equal(JSON.stringify(visible).includes(key), false);
  assert.equal('codexApiKey' in visible, false);
  config.saveConfig({ codexApiKeyClear: true });
  assert.equal(config.publicConfig().codexApiKeyConfigured, false);
  assert.equal(JSON.parse(fs.readFileSync(filename)).codexApiKey, '');
  assert.equal(fs.readdirSync(path.dirname(filename)).length, 1);
});

test('invalid API addresses do not overwrite saved settings and dedicated environment keys stay private', async t => {
  const { config, filename } = await isolatedConfig(t);
  config.saveConfig({ codexApiBaseUrl: 'http://127.0.0.1:8888/v1/' });
  const before = fs.readFileSync(filename, 'utf8');
  assert.throws(() => config.saveConfig({ codexApiBaseUrl: 'https://user:password@example.test/v1' }));
  assert.throws(() => config.saveConfig({ agyApiProtocol: 'unknown' }));
  assert.equal(fs.readFileSync(filename, 'utf8'), before);
  process.env.WORKBENCH_AGY_API_KEY = 'test-env-secret';
  assert.equal(config.publicConfig().agyApiKeyConfigured, true);
  assert.equal(JSON.stringify(config.publicConfig()).includes('test-env-secret'), false);
  assert.equal(config.getApiConnection(config.loadConfig(), 'antigravity').apiKey, 'test-env-secret');
});

test('Anthropic protocol preserves custom endpoint and model IDs while keeping the key private', async t => {
  const { config, filename } = await isolatedConfig(t);
  config.saveConfig({
    codexApiProtocol: 'anthropic',
    codexApiBaseUrl: 'https://api.example.test/v1/',
    codexApiKey: 'test-anthropic-key',
    codexModel: 'claude-opus-5-5',
    agyApiProtocol: 'anthropic',
    agyApiBaseUrl: 'https://api.example.test/v1',
    agyModel: 'claude-opus-5-5',
    agyTutorModel: 'claude-opus-5-5',
  });
  const saved = config.loadConfig();
  assert.equal(saved.codexApiProtocol, 'anthropic');
  assert.equal(saved.agyApiProtocol, 'anthropic');
  assert.equal(saved.codexApiBaseUrl, 'https://api.example.test/v1');
  assert.equal(saved.codexModel, 'claude-opus-5-5');
  assert.equal(saved.agyModel, 'claude-opus-5-5');
  assert.equal(saved.agyTutorModel, 'claude-opus-5-5');
  assert.equal(config.getApiConnection(saved).apiKey, 'test-anthropic-key');
  assert.equal(config.publicConfig(saved).codexApiKeyConfigured, true);
  assert.equal(JSON.stringify(config.publicConfig(saved)).includes('test-anthropic-key'), false);
  assert.equal(JSON.parse(fs.readFileSync(filename)).codexApiProtocol, 'anthropic');
});
