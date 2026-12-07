import test from 'node:test';
import assert from 'node:assert/strict';

const store = {};
global.localStorage = {
  getItem: (key) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null),
  setItem: (key, value) => {
    store[key] = String(value);
  },
  removeItem: (key) => {
    delete store[key];
  },
  clear: () => {
    Object.keys(store).forEach((k) => delete store[k]);
  },
};

const { SubcategoryService } = await import('../src/services/SubcategoryService.js');

test('SubcategoryService should start empty and add sorted subcategories per normalized category', async () => {
  localStorage.clear();

  assert.deepEqual(SubcategoryService.getSubcategoriesForCategory('Comida'), []);

  const first = await SubcategoryService.addSubcategory('🍕 Comida', 'Restaurante');
  assert.equal(first.categoryName, 'Comida');
  assert.equal(first.name, 'Restaurante');
  assert.equal(first.created, true);

  const second = await SubcategoryService.addSubcategory('Comida', 'Delivery');
  assert.equal(second.created, true);

  assert.deepEqual(SubcategoryService.getSubcategoriesForCategory('Comida'), ['Delivery', 'Restaurante']);
  assert.deepEqual(SubcategoryService.getSubcategoriesForCategory('🍕 Comida'), ['Delivery', 'Restaurante']);
});

test('SubcategoryService should deduplicate subcategories case-insensitively', async () => {
  localStorage.clear();

  await SubcategoryService.addSubcategory('Carro', 'Combustível');
  const duplicate = await SubcategoryService.addSubcategory('🚗 Carro', '  combustível  ');

  assert.equal(duplicate.created, false);
  assert.equal(duplicate.name, 'Combustível');
  assert.deepEqual(SubcategoryService.getSubcategoriesForCategory('Carro'), ['Combustível']);
});

test('SubcategoryService should delete subcategories and clean empty category buckets', async () => {
  localStorage.clear();

  await SubcategoryService.addSubcategory('Estudos', 'Cursos');
  await SubcategoryService.addSubcategory('Estudos', 'Livros');

  await SubcategoryService.deleteSubcategory('📝 Estudos', 'Cursos');
  assert.deepEqual(SubcategoryService.getSubcategoriesForCategory('Estudos'), ['Livros']);

  await SubcategoryService.deleteSubcategory('Estudos', 'Livros');
  assert.deepEqual(SubcategoryService.getSubcategoriesForCategory('Estudos'), []);
  assert.deepEqual(SubcategoryService.getCachedMap(), {});
});

test('SubcategoryService should discover subcategories from loaded transactions', () => {
  localStorage.clear();

  const discovered = SubcategoryService.registerFromTransactions([
    { category: '🍕 Comida', subcategory: 'Padaria' },
    { category: '🍕 Comida', subcategory: 'padaria' },
    { category: '🚗 Carro', subcategory: 'Seguro' },
    { category: '🛒 Mercado', subcategory: null },
  ]);

  assert.equal(discovered.length, 2);
  assert.deepEqual(SubcategoryService.getSubcategoriesForCategory('Comida'), ['Padaria']);
  assert.deepEqual(SubcategoryService.getSubcategoriesForCategory('Carro'), ['Seguro']);
  assert.deepEqual(SubcategoryService.getSubcategoriesForCategory('Mercado'), []);
});
