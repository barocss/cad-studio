import test from 'node:test';
import assert from 'node:assert/strict';
import {
  browserProject,
  browserProjects,
  deleteBrowserProject,
  lastBrowserProject,
  rememberBrowserProject,
  sortBrowserProjectsByRecent,
} from '../src/storage/access';

interface MockDirNode {
  kind: 'directory';
  name: string;
  children: Map<string, MockDirNode>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<MockDirNode>;
  getFileHandle(name: string): Promise<never>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  entries(): AsyncIterable<[string, MockDirNode]>;
}

function makeMockDir(name: string): MockDirNode {
  const children = new Map<string, MockDirNode>();
  const dir: MockDirNode = {
    kind: 'directory',
    name,
    children,
    async getDirectoryHandle(childName: string, options?: { create?: boolean }) {
      const existing = children.get(childName);
      if (existing) return existing;
      if (options?.create) {
        const created = makeMockDir(childName);
        children.set(childName, created);
        return created;
      }
      const err = new Error(`Not found: ${childName}`);
      err.name = 'NotFoundError';
      throw err;
    },
    async getFileHandle(childName: string): Promise<never> {
      const err = new Error(`File not found: ${childName}`);
      err.name = 'NotFoundError';
      throw err;
    },
    async removeEntry(childName: string) {
      if (!children.has(childName)) {
        const err = new Error(`Not found: ${childName}`);
        err.name = 'NotFoundError';
        throw err;
      }
      children.delete(childName);
    },
    async *entries() {
      for (const entry of children.entries()) yield entry;
    },
  };
  return dir;
}

function installMockStorageAndLocalStorage() {
  const store = new Map<string, string>();
  const prevLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const root = makeMockDir('opfs-root');

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => { store.clear(); },
    },
  });

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      storage: {
        persist: async () => true,
        getDirectory: async () => root,
      },
    },
  });

  return () => {
    if (prevLocalStorage) Object.defineProperty(globalThis, 'localStorage', prevLocalStorage);
    else delete (globalThis as Record<string, unknown>).localStorage;
    if (prevNavigator) Object.defineProperty(globalThis, 'navigator', prevNavigator);
    else delete (globalThis as Record<string, unknown>).navigator;
  };
}

test('sortBrowserProjectsByRecent pins last used first and sorts the rest alphabetically', () => {
  assert.deepEqual(sortBrowserProjectsByRecent(['Rover', 'Bracket', 'Drone', 'Bracket'], 'Drone'), [
    'Drone',
    'Bracket',
    'Rover',
  ]);
  assert.deepEqual(sortBrowserProjectsByRecent(['Rover', 'Bracket'], null), ['Bracket', 'Rover']);
  assert.deepEqual(sortBrowserProjectsByRecent(['Rover', 'Bracket'], 'Deleted'), ['Bracket', 'Rover']);
});

test('OPFS browser projects create, remember, list, and delete cleanly', async t => {
  const restore = installMockStorageAndLocalStorage();
  t.after(restore);

  assert.equal(lastBrowserProject(), null);
  assert.deepEqual(await browserProjects(), []);

  await browserProject('Alpha Mount');
  await browserProject('Sensor Housing');
  assert.equal(lastBrowserProject(), 'Sensor Housing');
  assert.deepEqual(await browserProjects(), ['Alpha Mount', 'Sensor Housing']);
  assert.deepEqual(sortBrowserProjectsByRecent(await browserProjects(), lastBrowserProject()), [
    'Sensor Housing',
    'Alpha Mount',
  ]);

  await deleteBrowserProject('Sensor Housing');
  assert.deepEqual(await browserProjects(), ['Alpha Mount']);
  assert.equal(lastBrowserProject(), null);

  // Deleting an already-absent project is a clean no-op.
  await assert.doesNotReject(() => deleteBrowserProject('Missing Project'));

  rememberBrowserProject('Alpha Mount');
  assert.equal(lastBrowserProject(), 'Alpha Mount');
  rememberBrowserProject(null);
  assert.equal(lastBrowserProject(), null);
});
