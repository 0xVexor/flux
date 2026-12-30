export const states = [
  'QUEUED',
  'PROBING',
  'DOWNLOADING',
  'PAUSING',
  'PAUSED',
  'RETRYING',
  'WAITING_FOR_NETWORK',
  'ASSEMBLING',
  'EXPORTING',
  'COMPLETED',
  'FAILED',
  'CANCELED',
] as const;
export type JobState = (typeof states)[number];
export type Category =
  'Documents' | 'Archives' | 'Videos' | 'Audio' | 'Images' | 'Software' | 'Other';
export interface Resource {
  finalUrl: string;
  size: number | null;
  ranges: boolean;
  etag: string | null;
  modified: string | null;
  mime: string;
  filename: string;
  reason?: string;
}
export interface Segment {
  start: number;
  end: number;
  hash: string;
}
export interface Timeline {
  at: number;
  event: string;
}
export interface DownloadJob {
  id: string;
  /** A received page file has no replayable network URL. */
  pageFile?: boolean;
  useBrowserCookies?: boolean;
  engine?: 'flux' | 'browser';
  browser?: {
    id: number;
    canResume: boolean;
    danger: string;
    sourceKind: 'http' | 'blob' | 'data';
    startedAt: string;
    referrer?: string;
    missing?: boolean;
    erased?: boolean;
  };
  media?: {
    kind: 'hls' | 'dash';
    recording?: { maxSeconds: number; snapshot?: string; finished?: boolean };
    dash?: { videoId: string; audioId?: string };
    transport?: 'mp4' | 'mpegts';
    initializationBytes?: number;
    initializationHash?: string;
    sourceInitializationHashes?: Record<string, string>;
    planHash?: string;
    playlistUrl?: string;
    audioUrl?: string;
    audioLabel?: string;
    sourceTrackIds?: { video: number; audio: number };
    trackStarts?: Record<string, number>;
    duration?: number;
    parts?: number;
    completed?: number;
    originSeconds?: number;
    currentEpoch?: number;
    epochOffset?: number;
    trackEnds?: Record<string, number>;
  };
  queueId?: string;
  url: string;
  filename: string;
  category: Category;
  /** Set when this one download should go to its own folder inside the download folder. */
  saveSubfolder?: string;
  state: JobState;
  createdAt: number;
  updatedAt: number;
  priority: number;
  order: number;
  scheduledAt: number | null;
  speedLimit: number;
  maxConnections: number;
  mode: 'auto' | 'manual';
  resource: Resource | null;
  segments: Segment[];
  downloaded: number;
  total: number | null;
  speed: number;
  averageSpeed: number;
  connections: number;
  connectionSpeeds: number[];
  retries: number;
  error: string | null;
  note: string | null;
  sha256: string | null;
  expectedHash: string | null;
  timeline: Timeline[];
  exported: boolean;
  exportedAt: number | null;
  /** The temporary verified copy was deleted after saving, so the file cannot be saved again. */
  stagedRemoved?: boolean;
  /** Where the file was saved: the download folder, any folders inside it, then the file name. */
  savedPath?: string[];
  /** Chrome download id of the automatic save into the Downloads folder. */
  savedDownloadId?: number | null;
  /** Exact path on disk when downloaded by the optional Companion Helper. */
  helperPath?: string | null;
  /** True when the transfer is managed by the optional Companion Helper. */
  helperJob?: boolean;
  /** Persistent transfer options so paused/failed helper jobs can resume or retry. */
  helperMeta?: {
    quality?: string;
    referer?: string;
    folderName?: string;
    outTemplate?: string;
  };
  activeMs: number;
  permissionOrigin?: string | null;
  capturePending?: boolean;
  budgetResumeAt?: number | null;
  queueRetries?: number;
  queueRetryAt?: number | null;
  retryFailure?: { at: number; notBefore: number } | null;
}
export interface DownloadQueue {
  id: string;
  name: string;
  maxActive: number;
  paused: boolean;
  /** Started manually: runs now regardless of the schedule, cleared when the queue finishes. */
  manualRun?: boolean;
  windowStart: string;
  windowEnd: string;
  speedLimit: number;
  days?: number[];
  startsAt?: number | null;
  stopsAt?: number | null;
  notifyOnComplete?: boolean;
  stopOnComplete?: boolean;
  repeatMinutes?: number;
  nextRunAt?: number | null;
  retryAttempts?: number;
  retryDelaySeconds?: number;
}
export interface Settings {
  queues: DownloadQueue[];
  /** Schedule of the main queue. Absent until the main queue is scheduled. */
  defaultQueue?: DownloadQueue;
  /** The queue new downloads join when none is chosen. Absent or "default" is the main queue. */
  newQueueId?: string;
  /** Ask in the toolbar popup which queue a captured download joins (when named queues exist). */
  askQueue: boolean;
  /** Show the Add Download dialog in the toolbar popup before a captured download starts. */
  confirmCapture: boolean;
  autoSave: boolean;
  saveByCategory: boolean;
  /** downloads = Chrome's Downloads folder (no picker needed); folder = a folder chosen with the picker. */
  saveLocation: 'downloads' | 'folder';
  /** Optional relative folder inside Chrome's Downloads folder, e.g. "Flux". */
  downloadsSubfolder: string;
  categoryFolders: Record<Category, string>;
  settingsVersion?: number;
  completionSound: boolean;
  trafficLimit: number;
  trafficPeriodHours: number;
  retryAttempts: number;
  retryDelaySeconds: number;
  maxActive: number;
  perHost: number;
  maxConnections: number;
  mode: 'auto' | 'manual';
  globalLimit: number;
  theme: 'dark' | 'light' | 'system';
  language?: 'en' | 'fa';
  notifications: boolean;
  interception: boolean;
  videoBar: boolean;
  onboardingDone?: boolean;
  excludedHosts: string[];
  fileExtensions: string[];
  retentionDays: number;
  /** Keep the temporary verified copy after saving so Save again works (uses extra disk space). */
  keepStagedCopy: boolean;
  recovery: 'ask' | 'auto';
  windowStart: string;
  windowEnd: string;
  categories: boolean;
}
export const defaultSettings: Settings = {
  queues: [],
  askQueue: true,
  confirmCapture: true,
  autoSave: true,
  saveByCategory: true,
  saveLocation: 'folder',
  downloadsSubfolder: '',
  categoryFolders: {
    Documents: 'Documents',
    Archives: 'Compressed',
    Videos: 'Video',
    Audio: 'Music',
    Images: 'Images',
    Software: 'Programs',
    Other: 'General',
  },
  settingsVersion: 3,
  completionSound: false,
  trafficLimit: 0,
  trafficPeriodHours: 24,
  retryAttempts: 0,
  retryDelaySeconds: 60,
  maxActive: 2,
  perHost: 8,
  maxConnections: 8,
  mode: 'auto',
  globalLimit: 0,
  theme: 'light',
  language: 'en',
  notifications: false,
  interception: false,
  videoBar: true,
  excludedHosts: [],
  fileExtensions: [
    'zip',
    'rar',
    '7z',
    'tar',
    'gz',
    'bz2',
    'xz',
    'iso',
    'bin',
    'pdf',
    'doc',
    'docx',
    'xls',
    'xlsx',
    'ppt',
    'pptx',
    'epub',
    'csv',
    'mp4',
    'mkv',
    'webm',
    'mov',
    'avi',
    'mp3',
    'wav',
    'flac',
    'aac',
    'ogg',
    'exe',
    'msi',
    'dmg',
    'pkg',
    'deb',
    'rpm',
    'apk',
    'png',
    'jpg',
    'jpeg',
    'webp',
    'gif',
    'avif',
  ],
  retentionDays: 90,
  keepStagedCopy: false,
  recovery: 'ask',
  windowStart: '',
  windowEnd: '',
  categories: true,
};
export interface NewDownload {
  url: string;
  useBrowserCookies?: boolean;
  media?: 'hls' | 'dash';
  recordingSeconds?: number;
  dash?: { videoId: string; audioId?: string };
  audioUrl?: string;
  audioLabel?: string;
  queueId?: string;
  startPaused?: boolean;
  filename?: string;
  priority?: number;
  scheduledAt?: number | null;
  speedLimit?: number;
  expectedHash?: string;
  /** Overrides the category guessed from the file name. */
  category?: Category;
  /** A folder inside the chosen download folder, used instead of the category folder. */
  saveSubfolder?: string;
  /** Per-download connection count (1, 2, 4, 8 or 16) and strategy. */
  maxConnections?: number;
  mode?: 'auto' | 'manual';
}
export interface Snapshot {
  traffic?: { used: number; limit: number; resetsAt: number };
  destination?: { name: string; authorized: boolean };
  helperConnected?: boolean;
  jobs: DownloadJob[];
  settings: Settings;
  ready: boolean;
  error: string | null;
  storage?: { usage: number; quota: number };
}
export const runningStates = new Set<JobState>([
  'PROBING',
  'DOWNLOADING',
  'PAUSING',
  'RETRYING',
  'ASSEMBLING',
  'EXPORTING',
]);
