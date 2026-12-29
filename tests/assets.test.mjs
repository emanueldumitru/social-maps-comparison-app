// The page's files: one download each, whoever asks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { file } from '../src/assets.js';

test('a file is downloaded once, however many parts of the page want it', async () => {
  const asked = [], real = globalThis.fetch; let down = true;
  globalThis.fetch = async (url) => { asked.push(url); return down && url.includes('ROU') ? new Response('', { status: 500 }) : new Response(`body of ${url}`); };
  try {
    const [a, b] = await Promise.all([file('geo/p/ITA.bin'), file('geo/p/ITA.bin')]);
    assert.equal(await a.text(), await b.text());
    assert.equal(asked.length, 1, 'two parts share it');

    await assert.rejects(file('geo/p/ROU.bin'));
    down = false;
    assert.ok((await file('geo/p/ROU.bin')).ok, 'a failed one is asked for again');
    assert.equal(asked.length, 3);

    globalThis.early = { 'geo/world.bin': Promise.resolve(new Response('early')) };
    assert.equal(await (await file('geo/world.bin')).text(), 'early', 'the head of the page had started this one');
    assert.equal(asked.length, 3);
    assert.equal(await (await file('geo/world.bin')).text(), 'body of ./geo/world.bin');
  } finally { globalThis.fetch = real; delete globalThis.early; }
});
