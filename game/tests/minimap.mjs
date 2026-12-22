import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.location = { port: '5280' };
globalThis.window = {};
const { MiniMap } = await import('../src/ui/minimap.ts');

test('霍特村简称可搜到本图入口和跨图落点，萨伊纳斯可搜到萨伊那斯', () => {
  const floors = { names: {100:'萨伊那斯', 1300:'霍特尔村'},
    warps: [[100,622,193,1300,24,62], [1300,24,62,100,622,193]] };
  const map = Object.create(MiniMap.prototype);
  let floor = 100;
  map.world = { floorsData: () => floors, miniInfo: () => ({floor}) };
  map.renderSearchList = () => {};
  map.searchInput = {value:'霍特村'};
  map.updateSearch();
  assert.equal(map.searchResults[0].label, '霍特尔村');
  assert.equal(map.searchResults[0].x, 622);
  floor = 200;
  map.updateSearch();
  assert.equal(map.searchResults[0].floor, 1300);
  assert.equal(map.searchResults[0].x, 24);
  map.searchInput.value = '萨伊纳斯';
  map.updateSearch();
  assert.equal(map.searchResults[0].floor, 100);
});
