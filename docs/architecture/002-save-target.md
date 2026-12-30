# Save targets

Flux writes finished downloads through a `SaveTarget` (`src/storage/save-target.ts`), so the
engine and the interface do not depend on how a file reaches the disk.

```ts
interface SaveTarget {
  label: string;
  begin(folders: string[], filename: string): Promise<SaveSession>;
}
interface SaveSession {
  path: string[]; // folder name, sub-folders, file name; shown as "Saved to"
  write(source: ReadableStream<Uint8Array>): Promise<void>;
  abort(): Promise<void>; // drops a partly written file; safe to repeat
}
```

## Contract

- `begin` creates missing folders and picks a free name (`name (1).ext`); it never overwrites.
  Nothing is written until `write` is called.
- `write` resolves only when the whole stream, including the SHA-256 check, has been written.
- On any failure the caller calls `abort`, then removes the staged copy as before.
- `path` is recorded on the job as `savedPath` and used by the list, the details panel and the
  "saved" notice.

## Targets today

| Target               | Used for                                                   |
| -------------------- | ---------------------------------------------------------- |
| `FolderTarget`       | The folder chosen in Settings (autosave)                   |
| `FileHandleTarget`   | A file chosen in the Save As dialog                        |
| `NativeHelperTarget` | Optional Companion Helper (writes without browser prompts) |

## Adding a target (for example a native helper)

1. Implement `SaveTarget` in `src/storage/` and report the real absolute path in `path`.
2. Choose it where `client.ts` builds the target (`saveToDestination` / Save As).
3. Keep the contract above: no overwriting, verified stream, `abort` on failure.

Flux's default stays install-free; a helper would be an optional extra, not a requirement.
