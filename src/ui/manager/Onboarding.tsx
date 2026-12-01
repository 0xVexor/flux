import { Bell, Check, FolderDown, Sparkles, X, Zap } from 'lucide-react';
import type { ManagerAPI } from '../../application/contracts';
import type { Snapshot } from '../../domain/model';

/**
 * First-run setup card shown when the user has not completed or dismissed onboarding
 * and has no downloads yet. Matches the surface/border/grid language of manager-ds.css.
 */
export function Onboarding({
  snapshot,
  manager,
  run,
}: {
  snapshot: Snapshot;
  manager: ManagerAPI;
  run: (fn: () => Promise<unknown>) => void;
}) {
  const { settings, destination } = snapshot;
  if (settings.onboardingDone || snapshot.jobs.length > 0) return null;

  const hasFolder = !!destination;
  const hasCapture = settings.interception;
  const hasNotifications = settings.notifications;

  const finish = () => run(() => manager.updateSettings({ ...settings, onboardingDone: true }));

  const enableNotifications = () =>
    run(async () => {
      if (globalThis.chrome?.permissions) {
        const granted = await chrome.permissions.request({ permissions: ['notifications'] });
        if (!granted) throw new Error('Chrome did not grant notification permission.');
      }
      await manager.updateSettings({ ...settings, notifications: true });
    });

  return (
    <section className="onboarding-card" aria-label="Welcome setup">
      <div className="onboarding-head">
        <div className="onboarding-title">
          <Sparkles size={16} aria-hidden="true" />
          <strong>Welcome to Flux</strong>
          <span className="onboarding-sub">Quick setup</span>
        </div>
        <div className="onboarding-actions">
          <button type="button" className="ds-btn is-primary is-small" onClick={finish}>
            Done
          </button>
          <button
            type="button"
            className="ds-icon-btn is-small"
            aria-label="Dismiss setup"
            onClick={finish}
          >
            <X size={16} />
          </button>
        </div>
      </div>
      <div className="onboarding-steps">
        <div className="onboarding-step">
          <div className="onboarding-step-info">
            <span className={`onboarding-status ${hasFolder ? 'is-done' : ''}`}>
              {hasFolder ? <Check size={14} /> : <FolderDown size={14} />}
            </span>
            <div className="onboarding-step-text">
              <strong>Save folder</strong>
              <small>{hasFolder ? destination.name : 'Choose e.g. Downloads/Flux'}</small>
            </div>
          </div>
          {!hasFolder && (
            <button
              type="button"
              className="ds-btn is-outline is-small"
              onClick={() => run(() => manager.chooseDownloadFolder())}
            >
              Choose
            </button>
          )}
        </div>
        <div className="onboarding-step">
          <div className="onboarding-step-info">
            <span className={`onboarding-status ${hasCapture ? 'is-done' : ''}`}>
              {hasCapture ? <Check size={14} /> : <Zap size={14} />}
            </span>
            <div className="onboarding-step-text">
              <strong>Auto capture</strong>
              <small>{hasCapture ? 'Capturing browser links' : 'Intercept download links'}</small>
            </div>
          </div>
          {!hasCapture && (
            <button
              type="button"
              className="ds-btn is-outline is-small"
              onClick={() => run(() => manager.enableAutomaticCapture())}
            >
              Enable
            </button>
          )}
        </div>
        <div className="onboarding-step">
          <div className="onboarding-step-info">
            <span className={`onboarding-status ${hasNotifications ? 'is-done' : ''}`}>
              {hasNotifications ? <Check size={14} /> : <Bell size={14} />}
            </span>
            <div className="onboarding-step-text">
              <strong>Desktop alerts</strong>
              <small>{hasNotifications ? 'Notifications enabled' : 'Notify when finished'}</small>
            </div>
          </div>
          {!hasNotifications && (
            <button
              type="button"
              className="ds-btn is-outline is-small"
              onClick={enableNotifications}
            >
              Enable
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
