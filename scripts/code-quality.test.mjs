import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { transform } from 'esbuild';
import { JSDOM } from 'jsdom';
import { serializeJsonLd } from '../src/lib/jsonLd.ts';
import { fetchSanityWithRetry } from '../src/lib/sanityFetch.ts';

const source = readFileSync(new URL('../src/pages/works/[slug].astro', import.meta.url), 'utf8');
// Exercise the route's actual build hook with a controlled CMS, without
// mounting the browser components or reaching the live content service.
const hook = source.match(/export async function getStaticPaths\(\) \{[\s\S]*?\n\}/)?.[0];
assert.ok(hook, 'the story route exposes its build hook');
const { code } = await transform(hook.replace('export ', ''), { loader: 'ts', target: 'es2022' });

function buildPaths(slugs, index, failures = 0) {
  const calls = [];
  const context = vm.createContext({
    sanityClient: {
      fetch: async (query) => {
        calls.push(query);
        if (query.includes('defined(slug.current)')) return slugs.map((slug) => ({ slug }));
        if (failures-- > 0) throw new Error('temporary CMS failure');
        return index;
      },
    },
    fetchSanityWithRetry: (request) => fetchSanityWithRetry(request, { baseDelayMs: 0 }),
  });
  vm.runInContext(code, context);
  return { run: () => context.getStaticPaths(), calls };
}

test('six story pages share one index read and preserve slug order and index data', async () => {
  const slugs = ['new-york-stories', 'page', 'zion-national-park', 'orlando', 'bryce-canyon-national-park', 'miami'];
  const index = [{ _id: 'miami', name: 'Miami', routeOrder: 1, photoCount: 15 }, { _id: 'empty', photoCount: 0 }];
  const cms = buildPaths(slugs, index);
  const paths = await cms.run();
  assert.deepEqual(Array.from(paths, (path) => path.params.slug), slugs);
  assert.equal(cms.calls.length, 2, 'one slug read and one index read, regardless of story count');
  for (const path of paths) assert.equal(path.props.collectionIndex, index);
  assert.equal(index.length, 2, 'the route, not the fetch layer, still filters empty collections');
});

test('a later build reads a fresh index; empty archives produce no paths', async () => {
  const first = buildPaths(['miami'], [{ name: 'First edition' }]);
  const second = buildPaths(['miami'], [{ name: 'Next edition' }]);
  assert.equal((await first.run())[0].props.collectionIndex[0].name, 'First edition');
  assert.equal((await second.run())[0].props.collectionIndex[0].name, 'Next edition');
  assert.equal((await buildPaths([], []).run()).length, 0);
  await first.run();
  assert.equal(first.calls.length, 4, 'no module cache survives the build hook');
});

test('a transient index failure is still retried before producing all paths', async () => {
  const cms = buildPaths(['miami', 'page'], [{ name: 'Miami' }], 1);
  const paths = await cms.run();
  assert.equal(paths.length, 2);
  assert.equal(cms.calls.length, 3);
});

test('CMS text cannot close its JSON-LD script; parsed metadata retains the original text', () => {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'ImageGallery',
    name: '城市 < 港口 & "光"',
    description: '</ScRiPt><script id="unexpected">window.changed=true</script><!--',
    image: [{ name: 'line\u2028break\u2029and <script>' }],
  };
  const dom = new JSDOM(`<script type="application/ld+json">${serializeJsonLd(schema)}</script><p id="after">Page content</p>`);
  assert.equal(dom.window.document.querySelectorAll('script').length, 1);
  assert.equal(dom.window.document.querySelector('#unexpected'), null);
  assert.deepEqual(JSON.parse(dom.window.document.querySelector('script').textContent), schema);
  assert.equal(dom.window.document.querySelector('#after').textContent, 'Page content');
  dom.window.close();
});

test('ordinary metadata has byte-identical JSON output', () => {
  const schema = { name: 'Ryan Xu', image: ['https://cdn.sanity.io/a.jpg?auto=format&w=400'], year: 2026 };
  assert.equal(serializeJsonLd(schema), JSON.stringify(schema));
});
