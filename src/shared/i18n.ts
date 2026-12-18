export type Language = 'en' | 'fa';

const fa: Record<string, string> = {
  // Navigation & Sidebar
  'nav.downloads': 'دانلودها',
  'nav.all': 'همه دانلودها',
  'nav.downloading': 'در حال دانلود',
  'nav.queued': 'در صف',
  'nav.completed': 'تکمیل‌شده',
  'nav.failed': 'ناموفق',
  'nav.fileTypes': 'نوع فایل‌ها',
  'nav.Documents': 'اسناد',
  'nav.Archives': 'فشرده',
  'nav.Videos': 'ویدیو',
  'nav.Audio': 'صوتی',
  'nav.Images': 'تصاویر',
  'nav.Software': 'نرم‌افزار',
  'nav.Other': 'سایر',
  'nav.settings': 'تنظیمات',
  'nav.localEngine': 'موتور محلی',
  'nav.idle': 'آماده',
  'nav.active': 'فعال',

  // Manager Header & Stats
  'mgr.searchPlaceholder': 'جستجو',
  'mgr.addDownload': 'افزودن دانلود',
  'mgr.addMultiple': 'افزودن چند لینک',
  'mgr.currentSpeed': 'سرعت فعلی',
  'mgr.readyWhenYouAre': 'آماده شروع دانلود',
  'mgr.inProgress': 'در حال انجام',
  'mgr.completed': 'تکمیل‌شده',
  'mgr.localStorage': 'فضای موقت مرورگر',
  'mgr.yourDownloads': 'لیست دانلودها',
  'mgr.viewOptions': 'نمایش',
  'mgr.pauseAll': 'توقف همه',
  'mgr.resumeAll': 'ادامه همه',
  'mgr.searchDownloads': 'جستجو در دانلودها…',
  'mgr.allQueues': 'همه صف‌ها',
  'mgr.allStatuses': 'همه وضعیت‌ها',
  'mgr.newestFirst': 'جدیدترین',
  'mgr.oldestFirst': 'قدیمی‌ترین',
  'mgr.largestFirst': 'بزرگ‌ترین',
  'mgr.nameAZ': 'نام (الف–ی)',
  'mgr.noDownloads': 'هنوز دانلودی وجود ندارد',
  'mgr.setupWizard': 'راهنمای راه‌اندازی',

  // Popup
  'pop.noDownloads': 'هنوز دانلودی وجود ندارد',
  'pop.openManager': 'باز کردن منیجر',
  'pop.addDownload': 'افزودن دانلود',
  'pop.pause': 'توقف',
  'pop.resume': 'ادامه',
  'pop.retry': 'تلاش مجدد',
  'pop.captureOff': 'شکار خودکار لینک غیرفعال است',
  'pop.enable': 'فعال‌سازی',

  // Notices
  'notice.saved': 'دانلود کامل شد',
  'notice.ready': 'آماده ذخیره',
  'notice.failed': 'دانلود ناموفق بود',
  'notice.queue': 'صف به پایان رسید',
  'notice.savedIn': 'ذخیره شد در {folder}',
  'notice.savedDefault': 'در پوشه دانلود شما ذخیره شد',
  'notice.readyDetail': 'بررسی شد و منتظر ذخیره توسط شماست',
  'notice.failedDetail': 'مشکلی پیش آمد',
  'notice.queueDetail': '{count} فایل بررسی شد و آماده ذخیره است',

  // Onboarding
  'ob.skip': 'رد کردن راهنما',
  'ob.stepOf': 'مرحله {step} از {total}',
  'ob.back': 'قبلی',
  'ob.continue': 'ادامه',
  'ob.finish': 'ورود به دانلود منیجر',
  'ob.s1.title': 'محل ذخیره فایل‌ها را انتخاب کنید',
  'ob.s1.desc':
    'یک پوشه (مثلاً Downloads/Flux) انتخاب کنید تا فایل‌های دانلودشده به‌صورت خودکار و بدون سؤال تکراری ذخیره شوند.',
  'ob.s1.descFirefox': 'فایل‌های تکمیل‌شده به‌صورت خودکار در پوشه Downloads مرورگر ذخیره می‌شوند.',
  'ob.s1.choose': 'انتخاب پوشه دانلود',
  'ob.s1.change': 'تغییر پوشه',
  'ob.s1.savingTo': 'ذخیره در {name}',
  'ob.s1.savingBrowser': 'ذخیره در پوشه Downloads مرورگر',
  'ob.s2.title': 'فعال‌سازی شکار خودکار لینک و ویدیو',
  'ob.s2.desc':
    'اجازه دهید Flux لینک‌های دانلود را بگیرد و دکمه شناور دانلود ویدیو را روی پلیر سایت‌ها نمایش دهد.',
  'ob.s2.enable': 'فعال‌سازی شکار خودکار',
  'ob.s2.active': 'شکار خودکار دانلود فعال است',
  'ob.s3.title': 'اتصال هلپر سیستم (اختیاری)',
  'ob.s3.desc':
    'برای نمایش فایل در پوشه (Show in folder) و دانلود ویدیوهای استریم با انتخاب کیفیت.',
  'ob.s3.descStore':
    'برای نمایش مستقیم فایل‌های ذخیره‌شده در Finder / Explorer و ابزارهای پوشه سیستم.',
  'ob.s3.step1': '۱. نصاب را یک‌بار دانلود و اجرا کنید:',
  'ob.s3.dlMac': 'دانلود نصاب مک (.pkg)',
  'ob.s3.dlWin': 'دانلود نصاب ویندوز (.exe)',
  'ob.s3.connect': 'اتصال هلپر',
  'ob.s3.check': 'بررسی اتصال',
  'ob.s3.notDetected':
    'مجوز داده شد اما هلپر هنوز شناسایی نشد. نصب را کامل کنید و روی بررسی اتصال بزنید.',
  'ob.s4.title': 'اعلان پایان دانلود',
  'ob.s4.desc': 'وقتی دانلودی کامل شد یا نیاز به توجه داشت، نوتیفیکیشن دسکتاپ دریافت کنید.',
  'ob.s4.enable': 'فعال‌سازی نوتیفیکیشن',
  'ob.s4.enabled': 'نوتیفیکیشن دسکتاپ فعال است',

  // Add Download
  'add.videoQuality': 'کیفیت ویدیو',
  'add.checkingQualities': 'در حال بررسی کیفیت‌های موجود…',
  'add.bestAuto': 'بهترین کیفیت موجود (خودکار)',
  'add.audioOnly': 'فقط صدا (M4A)',
  'add.singleVideo': 'تک ویدیو',
  'add.playlist': 'پلی‌لیست',
  'add.selectAll': 'انتخاب همه',
  'add.deselectAll': 'لغو انتخاب همه',
  'add.loadingPlaylist': 'در حال دریافت لیست ویدیوهای پلی‌لیست…',
  'add.selectedCount': '{selected} از {total} انتخاب شده',
  'add.cancel': 'انصراف',
  'add.addPaused': 'افزودن در حالت مکث',
  'add.startDownload': 'شروع دانلود',
  'add.working': 'در حال انجام…',
  'add.openHelperSettings': 'تنظیمات هلپر',

  // Settings
  'set.language': 'زبان رابط کاربری (Language)',
  'set.updateYtdlp': 'به‌روزرسانی موتور ویدیو (yt-dlp)',
  'set.updatingYtdlp': 'در حال به‌روزرسانی…',
};

const en: Record<string, string> = {
  'nav.downloads': 'Downloads',
  'nav.all': 'All downloads',
  'nav.downloading': 'Downloading',
  'nav.queued': 'Queued',
  'nav.completed': 'Completed',
  'nav.failed': 'Failed',
  'nav.fileTypes': 'File types',
  'nav.Documents': 'Documents',
  'nav.Archives': 'Archives',
  'nav.Videos': 'Videos',
  'nav.Audio': 'Audio',
  'nav.Images': 'Images',
  'nav.Software': 'Software',
  'nav.Other': 'Other',
  'nav.settings': 'Settings',
  'nav.localEngine': 'Local engine',
  'nav.idle': 'Idle',
  'nav.active': 'Active',

  'mgr.searchPlaceholder': 'Search',
  'mgr.addDownload': 'Add download',
  'mgr.addMultiple': 'Add multiple links',
  'mgr.currentSpeed': 'Current speed',
  'mgr.readyWhenYouAre': 'Ready when you are',
  'mgr.inProgress': 'In progress',
  'mgr.completed': 'Completed',
  'mgr.localStorage': 'Local storage',
  'mgr.yourDownloads': 'Your downloads',
  'mgr.viewOptions': 'View options',
  'mgr.pauseAll': 'Pause all',
  'mgr.resumeAll': 'Resume all',
  'mgr.searchDownloads': 'Search downloads...',
  'mgr.allQueues': 'All queues',
  'mgr.allStatuses': 'All statuses',
  'mgr.newestFirst': 'Newest first',
  'mgr.oldestFirst': 'Oldest first',
  'mgr.largestFirst': 'Largest first',
  'mgr.nameAZ': 'Name A–Z',
  'mgr.noDownloads': 'No downloads yet',
  'mgr.setupWizard': 'Setup guide',

  'pop.noDownloads': 'No downloads yet',
  'pop.openManager': 'Open manager',
  'pop.addDownload': 'Add download',
  'pop.pause': 'Pause',
  'pop.resume': 'Resume',
  'pop.retry': 'Retry',
  'pop.captureOff': 'Automatic capture is off',
  'pop.enable': 'Enable',

  'notice.saved': 'Download complete',
  'notice.ready': 'Ready to save',
  'notice.failed': 'Download failed',
  'notice.queue': 'Queue finished',
  'notice.savedIn': 'Saved in {folder}',
  'notice.savedDefault': 'Saved to your download folder',
  'notice.readyDetail': 'Verified and waiting for you to save it',
  'notice.failedDetail': 'Something went wrong',
  'notice.queueDetail': '{count} files verified and waiting to save',

  'ob.skip': 'Skip setup',
  'ob.stepOf': 'Step {step} of {total}',
  'ob.back': 'Back',
  'ob.continue': 'Continue',
  'ob.finish': 'Open Download Manager',
  'ob.s1.title': 'Choose where Flux saves your downloads',
  'ob.s1.desc':
    'Pick a folder (such as Downloads/Flux) so completed downloads save automatically without asking every time.',
  'ob.s1.descFirefox':
    'Your browser saves completed downloads directly into your Downloads folder automatically.',
  'ob.s1.choose': 'Choose download folder',
  'ob.s1.change': 'Change folder',
  'ob.s1.savingTo': 'Saving to {name}',
  'ob.s1.savingBrowser': 'Saving to browser Downloads',
  'ob.s2.title': 'Enable automatic link & video capture',
  'ob.s2.desc':
    'Let Flux intercept download links and show the floating Download video button on web players.',
  'ob.s2.enable': 'Enable automatic capture',
  'ob.s2.active': 'Automatic download capture is active',
  'ob.s3.title': 'Connect Companion Helper (optional)',
  'ob.s3.desc':
    'Needed for streaming quality downloads and opening saved files with Show in folder.',
  'ob.s3.descStore':
    'Needed for opening saved files directly in Finder / Explorer and OS folder tools.',
  'ob.s3.step1': '1. Download and run the installer once:',
  'ob.s3.dlMac': 'Download macOS Installer (.pkg)',
  'ob.s3.dlWin': 'Download Windows Installer (.exe)',
  'ob.s3.connect': 'Connect helper',
  'ob.s3.check': 'Check connection',
  'ob.s3.notDetected':
    'Permission granted, but the helper was not detected yet. Finish running the installer above, then click Check connection.',
  'ob.s4.title': 'Desktop completion alerts',
  'ob.s4.desc':
    'Get a desktop notification when a download finishes or needs attention, then open your Download Manager.',
  'ob.s4.enable': 'Enable desktop alerts',
  'ob.s4.enabled': 'Desktop notifications enabled',

  'add.videoQuality': 'Video quality',
  'add.checkingQualities': 'Video quality (checking available…)',
  'add.bestAuto': 'Best available (Auto)',
  'add.audioOnly': 'Audio only (M4A)',
  'add.singleVideo': 'Single video',
  'add.playlist': 'Playlist',
  'add.selectAll': 'Select all',
  'add.deselectAll': 'Deselect all',
  'add.loadingPlaylist': 'Loading playlist videos…',
  'add.selectedCount': '{selected} of {total} selected',
  'add.cancel': 'Cancel',
  'add.addPaused': 'Add paused',
  'add.startDownload': 'Start download',
  'add.working': 'Working…',
  'add.openHelperSettings': 'Open helper settings',

  'set.language': 'Interface language',
  'set.updateYtdlp': 'Update video engine',
  'set.updatingYtdlp': 'Updating…',
};

export function tr(
  lang: Language | undefined,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const dict = lang === 'fa' ? fa : en;
  let text = dict[key] ?? en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function applyDocumentLanguage(lang: Language | undefined) {
  if (typeof document === 'undefined') return;
  const resolved = lang === 'fa' ? 'fa' : 'en';
  document.documentElement.lang = resolved;
  document.documentElement.dir = resolved === 'fa' ? 'rtl' : 'ltr';
}
