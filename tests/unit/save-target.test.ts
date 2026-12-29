import { describe, expect, it } from 'vitest';
import { FileHandleTarget, FolderTarget } from '../../src/storage/save-target';

/** A tiny in-memory folder with the parts of the File System Access API the target uses. */
class FakeFile {
  chunks: Uint8Array[] = [];
  aborted = false;
  closed = false;
  constructor(readonly name: string) {}
  async createWritable() {
    return new WritableStream<Uint8Array>({
      write: (chunk) => {
        this.chunks.push(chunk);
      },
      close: () => {
        this.closed = true;
      },
      abort: () => {
        this.aborted = true;
      },
    });
  }
}
class FakeFolder {
  folders = new Map<string, FakeFolder>();
  files = new Map<string, FakeFile>();
  created: string[] = [];
  constructor(readonly name: string) {}
  async getDirectoryHandle(name: string, options?: { create?: boolean }) {
    let folder = this.folders.get(name);
    if (!folder) {
      if (!options?.create) throw new DOMException('missing', 'NotFoundError');
      folder = new FakeFolder(name);
      this.folders.set(name, folder);
    }
    return folder;
  }
  async getFileHandle(name: string, options?: { create?: boolean }) {
    let file = this.files.get(name);
    if (!file) {
      if (!options?.create) throw new DOMException('missing', 'NotFoundError');
      file = new FakeFile(name);
      this.files.set(name, file);
      this.created.push(name);
    }
    return file;
  }
}
const asRoot = (folder: FakeFolder) => folder as unknown as FileSystemDirectoryHandle;
const asFile = (file: FakeFile) => file as unknown as FileSystemFileHandle;
const stream = (...parts: number[][]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(Uint8Array.from(part));
      controller.close();
    },
  });
const bytes = (value: string) => new TextEncoder().encode(value).length;

describe('saving into a chosen folder', () => {
  it('creates the folders it needs and reports the whole path', async () => {
    const root = new FakeFolder('Flux');
    const session = await new FolderTarget(asRoot(root)).begin(['Compressed', 'Work'], 'a.zip');
    expect(session.path).toEqual(['Flux', 'Compressed', 'Work', 'a.zip']);
    expect(root.folders.get('Compressed')?.folders.has('Work')).toBe(true);
  });

  it('writes nothing until it is told to, and then writes every byte', async () => {
    const root = new FakeFolder('Flux');
    const session = await new FolderTarget(asRoot(root)).begin([], 'a.zip');
    expect(root.created).toEqual([]);
    await session.write(stream([1, 2], [3]));
    const file = root.files.get('a.zip')!;
    expect(file.chunks.flatMap((chunk) => [...chunk])).toEqual([1, 2, 3]);
    expect(file.closed).toBe(true);
  });

  it('never overwrites: a taken name gets the next free number', async () => {
    const root = new FakeFolder('Flux');
    for (const name of ['a.zip', 'a (1).zip']) await root.getFileHandle(name, { create: true });
    const session = await new FolderTarget(asRoot(root)).begin([], 'a.zip');
    expect(session.path).toEqual(['Flux', 'a (2).zip']);
  });

  it('keeps the number and the extension when a Persian name is too long', async () => {
    const root = new FakeFolder('Flux');
    const long = 'گ'.repeat(300) + '.pdf';
    await new FolderTarget(asRoot(root)).begin([], long).then((session) => {
      const first = session.path.at(-1)!;
      expect(bytes(first)).toBeLessThanOrEqual(200);
      expect(first.endsWith('.pdf')).toBe(true);
      return root.getFileHandle(first, { create: true });
    });
    const second = await new FolderTarget(asRoot(root)).begin([], long);
    expect(second.path.at(-1)!.endsWith(' (1).pdf')).toBe(true);
    expect(bytes(second.path.at(-1)!)).toBeLessThanOrEqual(200);
  });

  it('leaves a drive root, which has no usable name, out of the path', async () => {
    const root = new FakeFolder('\\');
    const session = await new FolderTarget(asRoot(root)).begin(['Video'], 'a.mp4');
    expect(session.path).toEqual(['Video', 'a.mp4']);
  });

  it('drops a half-written file when the source fails, and can be aborted again safely', async () => {
    const root = new FakeFolder('Flux');
    const session = await new FolderTarget(asRoot(root)).begin([], 'a.zip');
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Uint8Array.from([1]));
        controller.error(new Error('SHA-256 mismatch'));
      },
    });
    await expect(session.write(broken)).rejects.toThrow('SHA-256 mismatch');
    await session.abort();
    await session.abort();
    expect(root.files.get('a.zip')?.aborted).toBe(true);
    expect(root.files.get('a.zip')?.closed).toBe(false);
  });
});

describe('saving with the Save As dialog', () => {
  it('reports only the file name and writes to the handle it was given', async () => {
    const file = new FakeFile('chosen.bin');
    const target = new FileHandleTarget(asFile(file));
    const session = await target.begin(['ignored'], 'ignored.bin');
    expect(session.path).toEqual(['chosen.bin']);
    await session.write(stream([9]));
    expect(file.chunks.flatMap((chunk) => [...chunk])).toEqual([9]);
  });
});
