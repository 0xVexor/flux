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
