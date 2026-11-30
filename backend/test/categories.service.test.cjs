const assert = require('node:assert/strict');
const { test } = require('node:test');
const { CategoriesService } = require('../dist/modules/categories/categories.service.js');

test('category tree preserves parent-child relationships', async () => {
  const repository = { list: async () => [
    { id: '1', name: 'Xe', parent_id: null },
    { id: '2', name: 'Xe đạp', parent_id: '1' },
  ] };
  const tree = await new CategoriesService(repository).tree();
  assert.equal(tree.length, 1);
  assert.equal(tree[0].children[0].parentId, '1');
});

test('category tree refuses a cycle instead of hiding categories', async () => {
  const repository = { list: async () => [
    { id: '1', name: 'A', parent_id: '2' },
    { id: '2', name: 'B', parent_id: '1' },
  ] };
  await assert.rejects(new CategoriesService(repository).tree(),
    /unreachable nodes/);
});
