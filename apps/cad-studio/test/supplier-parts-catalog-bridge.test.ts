import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMUNITY_SUPPLIER_PLUGIN_TEMPLATE,
  SupplierCatalogRegistry,
  buildMateConnectorInsertPayload,
  defaultSupplierCatalogRegistry,
  parseExternalStepImportUrl,
  type PartCatalogProvider,
} from '../src/catalog/supplierPartCatalogBridge.ts';

test('built-in supplier catalog providers support search, category, and parametric size filters', () => {
  const providers = defaultSupplierCatalogRegistry.listProviders();
  assert.equal(providers.length, 3);

  const m4Fasteners = defaultSupplierCatalogRegistry.searchAll({
    category: 'fastener',
    sizeCode: 'M4',
  });
  assert.equal(m4Fasteners.length, 1);
  assert.equal(m4Fasteners[0].sku, '91292A120');
  assert.ok(m4Fasteners[0].standard.includes('ISO 4762'));

  const extrusions = defaultSupplierCatalogRegistry.searchAll({
    category: 'extrusion',
    query: '4040',
  });
  assert.equal(extrusions.length, 1);
  assert.equal(extrusions[0].supplierName, '80/20 Inc.');
});

test('1-click Mate Connector insert payload preserves BOM SKU, supplier reference, and mass', () => {
  const part = defaultSupplierCatalogRegistry.resolvePart('traceparts-608-2rs');
  assert.ok(part);

  const payload = buildMateConnectorInsertPayload(part, 'mc-bearing-seat-1', [25, 0, 10]);
  assert.equal(payload.mateConnectorId, 'mc-bearing-seat-1');
  assert.equal(payload.bom.sku, 'SKF-608-2RSH');
  assert.equal(payload.bom.supplierName, 'TraceParts');
  assert.equal(payload.bom.supplierRef, 'catalog://traceparts/SKF-608-2RSH');
  assert.equal(payload.bom.massGrams, 12);
  assert.deepEqual(payload.originMm, [25, 0, 10]);
});

test('external STEP URL import and custom community PartCatalogProvider plugins work seamlessly', () => {
  const imported = parseExternalStepImportUrl('http://localhost:5173/misumi/parts/LMFU12.step');
  assert.ok(imported);
  assert.equal(imported.sku, 'LMFU12');
  assert.equal(imported.standard, 'ISO 10303 STEP AP214');
  assert.equal(parseExternalStepImportUrl('not-a-url'), null);

  assert.ok(COMMUNITY_SUPPLIER_PLUGIN_TEMPLATE.includes('PartCatalogProvider'));

  const customRegistry = new SupplierCatalogRegistry();
  const customProvider: PartCatalogProvider = {
    id: 'community-actuator',
    displayName: 'Community Actuators',
    supportsStepUrlImport: true,
    search: (filter) => {
      if (filter.query && !'nema17'.includes(filter.query.toLowerCase())) return [];
      return [
        {
          id: 'nema17-42mm',
          providerId: 'community-actuator',
          supplierName: 'Community Catalog',
          sku: 'NEMA17-42',
          title: 'NEMA 17 Stepper Motor (42mm)',
          standard: 'NEMA 17',
          category: 'hardware',
          sizeCode: 'NEMA17',
          massGrams: 280,
          material: 'Aluminum / Steel',
          supplierRef: 'catalog://community/NEMA17-42',
          thumbnailKind: 'hardware',
        },
      ];
    },
    resolvePart: () => null,
  };

  customRegistry.registerProvider(customProvider);
  const hits = customRegistry.searchAll({ query: 'NEMA17' });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].sku, 'NEMA17-42');
});
