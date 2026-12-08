import { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Copy,
  Download,
  FolderDown,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import type { ManagerAPI } from '../../application/contracts';
import type { Snapshot } from '../../domain/model';

interface HelperStatus {
  permission: boolean;
  connected: boolean;
  version?: string;
  platform?: string;
  ytdlp?: boolean;
  extensionId?: string;
}

/**
 * Full-screen step-by-step first-run setup wizard.
 * Shown on initial install (#welcome) or when onboarding is incomplete with no jobs yet,
 * then lands on the Download Manager once completed or skipped.
 */
export function Onboarding({
  snapshot,
  manager,
  run,
  error,
  onClearError,
}: {
  snapshot: Snapshot;
  manager: ManagerAPI;
  run: (fn: () => Promise<unknown>) => void;
  error?: string;
  onClearError?: () => void;
}) {
  const { settings, destination } = snapshot;
  const supportsPicker =
    typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
  const [step, setStep] = useState(0);
  const [helper, setHelper] = useState<HelperStatus | null>(null);
  const [copied, setCopied] = useState(false);

  const checkHelper = async () => {
    if (!globalThis.chrome?.runtime?.id) return;
    const res = (await chrome.runtime
      .sendMessage({ type: 'native-helper-status' })
      .catch(() => null)) as HelperStatus | null;
    if (res) setHelper(res);
  };

  useEffect(() => {
    void checkHelper();
    const onFocus = () => void checkHelper();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const hasFolder = !supportsPicker || !!destination;
  const hasCapture = settings.interception;
  const hasHelper = !!helper?.connected;
  const hasNotifications = settings.notifications;

  const finish = () => run(() => manager.updateSettings({ ...settings, onboardingDone: true }));

  const enableNotifications = () =>
    run(async () => {
      if (globalThis.chrome?.permissions) {
        const granted = await chrome.permissions.request({ permissions: ['notifications'] });
        if (!granted) throw new Error('Browser did not grant notification permission.');
      }
      await manager.updateSettings({ ...settings, notifications: true });
    });

  const connectHelper = () =>
    run(async () => {
      if (globalThis.chrome?.permissions) {
        const granted = await chrome.permissions.request({ permissions: ['nativeMessaging'] });
        if (!granted) throw new Error('Browser did not grant native messaging permission.');
      }
      await checkHelper();
    });

  const extId = helper?.extensionId ?? globalThis.chrome?.runtime?.id ?? '<extension-id>';
  const installCmd = `node native-host/install.mjs --extension-id ${extId}`;
  const isWin = typeof navigator !== 'undefined' && navigator.userAgent.includes('Windows');
  const isMac = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac');
  const macPkgUrl =
    'https://github.com/0xVexor/flux/releases/latest/download/Flux-Helper-macOS.pkg';
  const winExeUrl =
    'https://github.com/0xVexor/flux/releases/latest/download/Flux-Helper-Windows.exe';

  const downloadInstaller = () => {
    window.open(isMac ? macPkgUrl : winExeUrl, '_blank', 'noopener,noreferrer');
  };

  const totalSteps = 4;

  return (
    <main className="onboarding-screen" aria-label="Flux setup wizard">
      <div className="onboarding-panel">
        <header className="onboarding-screen-head">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <Zap size={18} />
            </span>
            <span className="brand-word">
              flux<span className="brand-dot">.</span>
            </span>
          </div>
          <button
            type="button"
            className="ds-btn is-ghost is-small"
            onClick={finish}
            aria-label="Skip setup and open Download Manager"
          >
            Skip setup <X size={14} />
          </button>
        </header>

        <div className="onboarding-progress" aria-label={`Step ${step + 1} of ${totalSteps}`}>
          <div className="onboarding-progress-meta">
            <span>
              Step {step + 1} of {totalSteps}
            </span>
            <div className="onboarding-dots" aria-hidden="true">
              {[hasFolder, hasCapture, hasHelper, hasNotifications].map((done, idx) => (
                <span
                  key={idx}
                  className={`onboarding-dot ${idx === step ? 'is-active' : ''} ${done ? 'is-done' : ''}`}
                />
              ))}
            </div>
          </div>
          <div className="onboarding-progress-track">
            <div
              className="onboarding-progress-fill"
              style={{ width: `${((step + 1) / totalSteps) * 100}%` }}
            />
          </div>
        </div>

        <div className="onboarding-stage">
          {error && (
            <div className="ds-notice is-error" role="alert" style={{ marginBottom: '12px' }}>
              <CircleAlert size={16} aria-hidden="true" />
              <span className="ds-notice-text">{error}</span>
              {onClearError && (
                <button
                  type="button"
                  className="ds-icon-btn is-small"
                  aria-label="Dismiss error"
                  onClick={onClearError}
                >
                  <X size={16} />
                </button>
              )}
            </div>
          )}
          {step === 0 && (
            <div className="onboarding-stage-body">
              <span className={`onboarding-stage-icon ${hasFolder ? 'is-done' : ''}`}>
                {hasFolder ? <Check size={22} /> : <FolderDown size={22} />}
              </span>
              <h1>Choose where Flux saves your downloads</h1>
              <p>
                {supportsPicker
                  ? 'Pick a folder (such as Downloads/Flux) so completed downloads save automatically without asking every time.'
                  : 'Your browser saves completed downloads directly into your Downloads folder automatically.'}
              </p>
              {hasFolder && (
                <div className="ds-notice">
                  <Check size={16} />{' '}
                  {destination ? `Saving to ${destination.name}` : 'Saving to browser Downloads'}
                </div>
              )}
              {supportsPicker && (
                <div className="onboarding-stage-cta">
                  <button
                    type="button"
                    className={`ds-btn ${hasFolder ? 'is-outline' : 'is-primary'}`}
                    onClick={() => run(() => manager.chooseDownloadFolder())}
                  >
                    <FolderDown size={16} />
                    {hasFolder ? 'Change folder' : 'Choose download folder'}
                  </button>
                </div>
              )}
            </div>
          )}

          {step === 1 && (
            <div className="onboarding-stage-body">
              <span className={`onboarding-stage-icon ${hasCapture ? 'is-done' : ''}`}>
                {hasCapture ? <Check size={22} /> : <Zap size={22} />}
              </span>
              <h1>Enable automatic link & video capture</h1>
              <p>
                Let Flux intercept download links and show the floating Download video button on web
                players.
              </p>
              {hasCapture ? (
                <div className="ds-notice">
                  <Check size={16} /> Automatic download capture is active
                </div>
              ) : (
                <div className="onboarding-stage-cta">
                  <button
                    type="button"
                    className="ds-btn is-primary"
                    onClick={() => run(() => manager.enableAutomaticCapture())}
                  >
                    <Zap size={16} /> Enable automatic capture
                  </button>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="onboarding-stage-body">
              <span className={`onboarding-stage-icon ${hasHelper ? 'is-done' : ''}`}>
                {hasHelper ? <Check size={22} /> : <Terminal size={22} />}
              </span>
              <h1>Connect Companion Helper (optional)</h1>
              <p>
                Needed for YouTube / streaming quality downloads and opening saved files with Show
                in folder.
              </p>
              {hasHelper ? (
                <div className="ds-notice">
                  <Check size={16} /> Connected (v{helper?.version ?? '1.1.0'}
                  {helper?.ytdlp ? ' · yt-dlp ready' : ''})
                </div>
              ) : (
                <div className="onboarding-helper-box">
                  <div className="onboarding-helper-step">
                    <strong>1. Download and run the installer once:</strong>
                    <div className="onboarding-cmd-row">
                      {(isMac || isWin) && (
                        <button
                          type="button"
                          className="ds-btn is-primary"
                          onClick={downloadInstaller}
                        >
                          <Download size={16} />
                          {isMac ? 'Download macOS Installer (.pkg)' : 'Download Windows Installer'}
                        </button>
                      )}
                      <button type="button" className="ds-btn is-outline" onClick={connectHelper}>
                        {helper?.permission ? 'Check connection' : 'Connect helper'}
                      </button>
                    </div>
                    {helper?.permission && !helper.connected && (
                      <span className="small muted">
                        Permission granted, but the helper was not detected yet. Finish running the
                        installer above, then click Check connection.
                      </span>
                    )}
                    {(isMac || isWin) && (
                      <span className="small muted">
                        {isMac
                          ? 'If macOS shows a security prompt, right-click the .pkg and choose Open.'
                          : 'If Windows SmartScreen appears, choose More info → Run anyway.'}
                      </span>
                    )}
                  </div>
                  <details className="onboarding-helper-step">
                    <summary className="small muted" style={{ cursor: 'pointer' }}>
                      Developer / Terminal install
                    </summary>
                    <div className="onboarding-cmd-row">
                      <code>{installCmd}</code>
                      <button
                        type="button"
                        className="ds-btn is-outline is-small"
                        onClick={() => {
                          void navigator.clipboard?.writeText(installCmd).then(() => {
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                          });
                        }}
                      >
                        <Copy size={14} /> {copied ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </details>
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="onboarding-stage-body">
              <span className={`onboarding-stage-icon ${hasNotifications ? 'is-done' : ''}`}>
                {hasNotifications ? <Check size={22} /> : <Bell size={22} />}
              </span>
              <h1>Desktop completion alerts</h1>
              <p>
                Get a desktop notification when a download finishes or needs attention, then open
                your Download Manager.
              </p>
              {hasNotifications ? (
                <div className="ds-notice">
                  <Check size={16} /> Desktop notifications enabled
                </div>
              ) : (
                <div className="onboarding-stage-cta">
                  <button type="button" className="ds-btn is-outline" onClick={enableNotifications}>
                    <Bell size={16} /> Enable desktop alerts
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="onboarding-screen-foot">
          <div>
            {step > 0 && (
              <button
                type="button"
                className="ds-btn is-outline"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
              >
                <ChevronLeft size={16} /> Back
              </button>
            )}
          </div>
          <div className="onboarding-wizard-actions">
            {step < totalSteps - 1 ? (
              <button
                type="button"
                className="ds-btn is-primary"
                onClick={() => setStep((s) => Math.min(totalSteps - 1, s + 1))}
              >
                Continue <ChevronRight size={16} />
              </button>
            ) : (
              <button type="button" className="ds-btn is-primary" onClick={finish}>
                Open Download Manager <ChevronRight size={16} />
              </button>
            )}
          </div>
        </footer>
      </div>
    </main>
  );
}
