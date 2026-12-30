import { clampFilename, numberedFilename } from '../shared/files';

/**
 * Where a verified file is saved. Flux asks a target for a place, writes the file there, and
 * records the path the target reports. Today the only targets are folders the user picked in
 * the browser; a helper program that writes anywhere on the disk would be another target
 * behind the same two interfaces, and the engine and the interface would not change.
 */
export interface SaveSession {
  /** Where the file will end up: the folder's name, any folders inside it, then the file name. */
  readonly path: string[];
  /** Absolute path on disk when known (e.g. reported by the Companion Helper). */
  readonly fullPath?: string;
  /** Writes the whole stream. Only when this resolves is the file in place. */
  write(source: ReadableStream<Uint8Array>): Promise<void>;
  /** Drops a partly written file. Safe to call at any time, also after a failure. */
  abort(): Promise<void>;
}

export interface SaveTarget {
  /** The target's own name, for messages. */
  readonly label: string;
  /**
   * Prepares a new file inside `folders` (created when missing) without touching an existing
   * one: a taken name gets a numbered suffix. Nothing is written until `write` is called.
   */
  begin(folders: string[], filename: string): Promise<SaveSession>;
}

const notFound = (error: unknown) =>
  error instanceof DOMException && error.name === 'NotFoundError';

class FileSession implements SaveSession {
  private writable: FileSystemWritableFileStream | null = null;
  constructor(
    readonly path: string[],
    private readonly open: () => Promise<FileSystemFileHandle>,
  ) {}
  async write(source: ReadableStream<Uint8Array>) {
    const handle = await this.open();
    this.writable = await handle.createWritable();
    await source.pipeTo(this.writable);
    this.writable = null;
  }
  async abort() {
    const writable = this.writable;
    this.writable = null;
    if (writable) await writable.abort().catch(() => undefined);
  }
}

/** A folder the user chose with the browser's folder picker. */
export class FolderTarget implements SaveTarget {
  constructor(private readonly root: FileSystemDirectoryHandle) {}
  get label() {
    return this.root.name;
  }
  async begin(folders: string[], filename: string): Promise<SaveSession> {
    // A drive root has no usable name ("\\" or "/"), so it is left out of the path shown.
    const shown = [this.root.name].filter((part) => part && part !== '/' && part !== '\\');
    let directory = this.root;
    for (const part of folders) {
      directory = await directory.getDirectoryHandle(part, { create: true });
      shown.push(part);
    }
    // Older names may be short in characters but too long in bytes for Linux and macOS.
    let name = clampFilename(filename, 200);
    for (let taken = 0; taken < 10000; taken++) {
      try {
        await directory.getFileHandle(name);
        name = numberedFilename(filename, taken + 1);
      } catch (error) {
        if (notFound(error)) break;
        throw error;
      }
      if (taken === 9999) throw new Error('Too many files share this filename. Use Save As.');
    }
    const parent = directory;
    return new FileSession([...shown, name], () => parent.getFileHandle(name, { create: true }));
  }
}

/** One file the user named in the browser's Save As dialog. */
export class FileHandleTarget implements SaveTarget {
  constructor(private readonly handle: FileSystemFileHandle) {}
  get label() {
    return this.handle.name;
  }
  // The dialog already chose the folder and the name, so both arguments are ignored.
  async begin(_folders: string[] = [], _filename = ''): Promise<SaveSession> {
    // Save As tells us the file's own name, not the folder it is in.
    return new FileSession([this.handle.name], async () => this.handle);
  }
}

export interface NativePort {
  postMessage(message: Record<string, unknown>): void;
  disconnect(): void;
  onMessage: { addListener(listener: (message: Record<string, unknown>) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
}

const NATIVE_CHUNK_BYTES = 256 * 1024;
const splitPath = (value: string) => value.split(/[\\/]+/).filter(Boolean);

function encodeBase64(bytes: Uint8Array) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

class NativeHelperSession implements SaveSession {
  path: string[];
  fullPath?: string;
  private aborted = false;
  private committed = false;
  private pending: {
    resolve: (msg: Record<string, unknown>) => void;
    reject: (error: Error) => void;
  } | null = null;

  constructor(
    private readonly id: string,
    private readonly port: NativePort,
    dir: string,
    filename: string,
  ) {
    this.path = [...splitPath(dir), filename];
    port.onMessage.addListener((msg) => {
      if (!msg || msg.id !== this.id || !this.pending) return;
      const waiter = this.pending;
      this.pending = null;
      if (msg.ok === false) waiter.reject(new Error(String(msg.error || 'Helper save failed.')));
      else waiter.resolve(msg);
    });
    port.onDisconnect.addListener(() => {
      const waiter = this.pending;
      this.pending = null;
      if (waiter) {
        const reason = globalThis.chrome?.runtime?.lastError?.message;
        waiter.reject(new Error(reason || 'Companion Helper disconnected while saving.'));
      }
    });
  }

  private request(message: Record<string, unknown>) {
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      if (this.pending) {
        reject(new Error('Concurrent native save request.'));
        return;
      }
      this.pending = { resolve, reject };
      try {
        this.port.postMessage({ ...message, id: this.id });
      } catch (error) {
        this.pending = null;
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private closePort() {
    try {
      this.port.disconnect();
    } catch {
      /* already closed */
    }
  }

  async write(source: ReadableStream<Uint8Array>) {
    const reader = source.getReader();
    let carry: Uint8Array = new Uint8Array(0);
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value?.byteLength) continue;
        if (carry.length === 0) {
          carry = value;
        } else {
          const merged = new Uint8Array(carry.length + value.length);
          merged.set(carry, 0);
          merged.set(value, carry.length);
          carry = merged;
        }
        while (carry.length >= NATIVE_CHUNK_BYTES) {
          const slice = carry.subarray(0, NATIVE_CHUNK_BYTES);
          carry = carry.subarray(NATIVE_CHUNK_BYTES);
          await this.request({ type: 'save-chunk', data: encodeBase64(slice) });
        }
      }
      if (carry.length > 0) {
        await this.request({ type: 'save-chunk', data: encodeBase64(carry) });
      }
      const reply = await this.request({ type: 'save-commit' });
      this.committed = true;
      if (typeof reply.path === 'string' && reply.path) {
        this.fullPath = reply.path;
        this.path = splitPath(reply.path);
      } else if (typeof reply.filename === 'string' && reply.filename) {
        this.path = [...this.path.slice(0, -1), reply.filename];
      }
      this.closePort();
    } finally {
      reader.releaseLock();
    }
  }

  async abort() {
    if (this.aborted) return;
    this.aborted = true;
    if (!this.committed) {
      await this.request({ type: 'save-abort' }).catch(() => undefined);
    }
    this.closePort();
  }
}

/**
 * Saves directly through the optional Companion Helper so Chrome never asks to re-allow
 * folder access after a browser restart.
 */
export class NativeHelperTarget implements SaveTarget {
  constructor(
    private readonly folderName?: string,
    private readonly connect: () => NativePort = () =>
      chrome.runtime.connectNative('com.flux.downloader') as unknown as NativePort,
  ) {}

  get label() {
    return this.folderName || 'Downloads/Flux';
  }

  async begin(folders: string[], filename: string): Promise<SaveSession> {
    const id = `save-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
    const port = this.connect();
    const reply = await new Promise<Record<string, unknown>>((resolve, reject) => {
      let settled = false;
      const done = (fn: () => void) => {
        if (settled) return;
        settled = true;
        fn();
      };
      port.onMessage.addListener((msg) => {
        if (!msg || msg.id !== id) return;
        done(() => {
          if (msg.ok === false) reject(new Error(String(msg.error || 'Helper save failed.')));
          else resolve(msg);
        });
      });
      port.onDisconnect.addListener(() => {
        done(() => {
          const reason = globalThis.chrome?.runtime?.lastError?.message;
          reject(new Error(reason || 'Companion Helper is not available.'));
        });
      });
      try {
        port.postMessage({
          type: 'save-begin',
          id,
          folderName: this.folderName,
          subfolders: folders,
          filename,
        });
      } catch (error) {
        done(() => reject(error instanceof Error ? error : new Error(String(error))));
      }
    }).catch((error) => {
      try {
        port.disconnect();
      } catch {
        /* ignore */
      }
      throw error;
    });
    const dir = typeof reply.dir === 'string' ? reply.dir : this.label;
    const name = typeof reply.filename === 'string' ? reply.filename : filename;
    return new NativeHelperSession(id, port, dir, name);
  }
}
