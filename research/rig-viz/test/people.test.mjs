import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const serverFile = fileURLToPath(new URL('../server.mjs', import.meta.url));
const peopleSource = readFileSync(new URL('people.mjs', root), 'utf8');
const hasLocalModels = existsSync(new URL('models/people/anims.glb', root));

async function startServer(t) {
  const child = spawn(process.execPath, [serverFile], {
    env: { ...process.env, RIG_PORT: '0', RIG_IDN_PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const finished = once(child, 'exit');
  t.after(async () => {
    child.kill();
    await finished;
  });
  for await (const line of createInterface({ input: child.stdout })) {
    const match = line.match(/http:\/\/127\.0\.0\.1:\d+/);
    if (match) return match[0];
  }
  throw new Error('The rig server exited before listening.');
}

test('people.mjs keeps deterministic rules and required API export', () => {
  assert.ok(!peopleSource.includes('Math.random'), 'people.mjs must not use Math.random');
  assert.match(peopleSource, /export function createPeople\(scene, specs, room\)/);
});

const committedAssets = [
  ['/people.mjs', 'text/javascript'],
  ['/vendor/three/loaders/GLTFLoader.js', 'text/javascript'],
  ['/vendor/three/utils/SkeletonUtils.js', 'text/javascript'],
  ['/vendor/three/utils/BufferGeometryUtils.js', 'text/javascript'],
];

const localModelAssets = [
  ['/models/people/anims.glb', 'model/gltf-binary'],
  ['/models/people/eric.glb', 'model/gltf-binary'],
  ['/models/people/carla.glb', 'model/gltf-binary'],
  ['/models/people/claudia.glb', 'model/gltf-binary'],
  ['/models/people/sophia.glb', 'model/gltf-binary'],
  ['/models/people/manuel.glb', 'model/gltf-binary'],
  ['/models/people/nathan.glb', 'model/gltf-binary'],
];

test('rig server serves people module, loaders and GLB assets with expected MIME types', async (t) => {
  const origin = await startServer(t);
  for (const [assetPath, expectedType] of committedAssets) {
    await t.test(assetPath, async () => {
      const response = await fetch(origin + assetPath, {
        method: 'HEAD',
        signal: AbortSignal.timeout(5_000),
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), expectedType);
    });
  }
  for (const [assetPath, expectedType] of localModelAssets) {
    await t.test(assetPath, { skip: !hasLocalModels && 'local gitignored models/people/*.glb not present' }, async () => {
      const response = await fetch(origin + assetPath, {
        method: 'HEAD',
        signal: AbortSignal.timeout(5_000),
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), expectedType);
    });
  }
});

const glbContracts = [
  ['anims.glb', 0, ['idle', 'dance']],
  ['eric.glb', 1, []],
  ['carla.glb', 1, []],
  ['claudia.glb', 1, []],
  ['sophia.glb', 1, []],
  ['manuel.glb', 1, []],
  ['nathan.glb', 1, []],
];

test('crowd GLB files contain valid skins and expected animation clips', { skip: !hasLocalModels && 'local gitignored models/people/*.glb not present' }, async (t) => {
  for (const [file, minMeshes, expectedClips] of glbContracts) {
    await t.test(file, () => {
      const bytes = readFileSync(new URL('models/people/' + file, root));
      assert.equal(bytes.subarray(0, 4).toString('ascii'), 'glTF');
      const jsonLen = bytes.readUInt32LE(12);
      const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLen).toString('utf8'));
      assert.equal(gltf.skins?.[0]?.joints?.length, 88);
      assert.ok((gltf.meshes?.length ?? 0) >= minMeshes);
      const clipNames = (gltf.animations ?? []).map((a) => a.name);
      for (const clip of expectedClips) {
        assert.ok(clipNames.includes(clip), `${file} missing clip ${clip}`);
      }
    });
  }
});
