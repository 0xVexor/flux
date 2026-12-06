import { eligibleLink, excludedHost } from '../shared/capture';
import { PAGE_CHUNK_BYTES, PAGE_FILE_LIMIT } from '../application/page-transfer';
(() => {
  const scope = globalThis as typeof globalThis & {
    __fluxCaptureInstalled?: boolean | { dispose(): void };
  };
  if (typeof scope.__fluxCaptureInstalled === 'object') scope.__fluxCaptureInstalled.dispose();
  // An invalidated Chrome context can throw synchronously instead of returning a rejected Promise.
  // Keep that failure on the same fallback path as ordinary messaging rejection.
  const send = async (message: object) => chrome.runtime.sendMessage(message);
  const blobChunk = PAGE_CHUNK_BYTES;
  let disposed = false;
  let config: {
    enabled: boolean;
    videoBar?: boolean;
    excludedHosts: string[];
    extensions: string[];
  } | null = null;
  const reload = async () => {
    try {
      const reply = await send({ type: 'offer-settings' });
      if (!disposed) config = reply;
    } catch {
      config = null;
    }
  };
  void reload();
  const messageListener: Parameters<typeof chrome.runtime.onMessage.addListener>[0] = (
    message,
    _sender,
    respond,
  ) => {
    if (
      message?.type === 'fetch-blob' &&
      typeof message.url === 'string' &&
      message.url.startsWith(`blob:${location.origin}/`)
    ) {
      // Chrome already started this download (script-triggered); Flux takes the bytes instead.
      const blobPromise = fetch(message.url).then((response) => response.blob());
      blobPromise.catch(() => undefined);
      streamToFlux(
        blobPromise,
        typeof message.filename === 'string' ? message.filename : 'download',
      ).then(
        () => respond({ ok: true }),
        () => respond({ ok: false }),
      );
      return true;
    }
    if (message?.type === 'capture-config-changed') {
      void reload().then(() => respond({ ok: true }));
      return true;
    }
  };
  chrome.runtime.onMessage.addListener(messageListener);
  /** Hands the page's own bytes to the Flux manager in chunks; throws if Flux cannot take them. */
  const streamToFlux = async (blobPromise: Promise<Blob>, filename: string) => {
    const blob = await blobPromise;
    if (blob.size > PAGE_FILE_LIMIT)
      throw new Error('Use Chrome for page files larger than 1 GiB.');
    const reply = await send({ type: 'begin-blob', size: blob.size });
    const token = reply?.token;
    if (typeof token !== 'string') throw new Error('Flux cannot take this download.');
    try {
      for (let offset = 0, index = 0; offset < blob.size; offset += blobChunk, index++) {
        const bytes = new Uint8Array(await blob.slice(offset, offset + blobChunk).arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000)
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const ack = await send({ type: 'blob-chunk', token, index, data: btoa(binary) });
        if (!ack?.ok) throw new Error(ack?.error ?? 'Flux rejected the data.');
      }
      const done = await send({
        type: 'blob-done',
        token,
        size: blob.size,
        mime: blob.type,
        filename,
      });
      if (!done?.ok) throw new Error(done?.error ?? 'Flux could not save the data.');
    } catch (error) {
      await send({ type: 'blob-abort', token }).catch(() => undefined);
      throw error;
    }
  };
  const click = (event: MouseEvent) => {
    if (!globalThis.chrome?.runtime?.id) {
      config = null;
      return;
    }
    if (
      !config?.enabled ||
      !event.isTrusted ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.shiftKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    if (excludedHost(location.hostname, config.excludedHosts)) return;
    const anchor = event.composedPath().find((node) => node instanceof HTMLAnchorElement) as
      HTMLAnchorElement | undefined;
    if (anchor && anchor.hasAttribute('download') && ['blob:', 'data:'].includes(anchor.protocol)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const original = anchor.cloneNode(false) as HTMLAnchorElement;
      const start = (prefix = '') => {
        original.download = prefix + (anchor.getAttribute('download') || 'download');
        original.style.display = 'none';
        document.documentElement.append(original);
        original.click();
        original.remove();
      };
      const kind = anchor.protocol.slice(0, -1);
      // Read the bytes now: pages often revoke the blob URL right after the click.
      const blobPromise = fetch(anchor.href).then((response) => response.blob());
      blobPromise.catch(() => undefined);
      const viaChrome = () =>
        void send({ type: 'prepare-browser-link', kind }).then(
          (reply) =>
            start(
              typeof reply?.prefix === 'string' && /^flux-[a-f\d-]{36}--$/.test(reply.prefix)
                ? reply.prefix
                : '',
            ),
          () => start(),
        );
      void streamToFlux(blobPromise, anchor.getAttribute('download') || 'download').catch(
        viaChrome,
      );
      return;
    }
    if (
      !anchor ||
      !eligibleLink(
        anchor.href,
        { excludedHosts: config.excludedHosts, fileExtensions: config.extensions },
        anchor.hasAttribute('download'),
      )
    )
      return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const original = anchor.cloneNode(false) as HTMLAnchorElement;
    const useBrowser = () => {
      original.style.display = 'none';
      document.documentElement.append(original);
      original.click();
      original.remove();
    };
    void send({
      type: 'capture-link',
      url: anchor.href,
      explicitDownload: anchor.hasAttribute('download'),
      filename: anchor.getAttribute('download') || undefined,
    })
      .then((reply) => {
        if (!reply?.ok) useBrowser();
      })
      .catch(useBrowser);
  };
  document.addEventListener('click', click, true);

  // Floating IDM-style video download pill over large <video> players.
  let videoBarDismissed = false;
  let videoHost: HTMLDivElement | null = null;
  let activeVideo: HTMLVideoElement | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let hoverPill = false;

  const noiseMediaRe =
    /preview|trailer|thumb|sprite|teaser|bumper|preroll|midroll|vast|vmap|_sfw|init\.mp4|seg[-_]?\d|chunk[-_]?\d|frag[-_]?\d|[?&](range|bytestart|byteend|start)=/i;

  const findDirectVideoUrl = (video: HTMLVideoElement): string | null => {
    if (
      /(^|\.)youtube\.com$|(^|\.)youtu\.be$/i.test(location.hostname) &&
      (location.pathname.startsWith('/watch') || location.pathname.startsWith('/shorts/'))
    )
      return location.href;
    if (Number.isFinite(video.duration) && video.duration > 0 && video.duration < 8) return null;
    const direct = [video.currentSrc, video.src]
      .concat(Array.from(video.querySelectorAll('source')).map((s) => s.src))
      .find((u) => typeof u === 'string' && /^https?:\/\//i.test(u) && !noiseMediaRe.test(u));
    return direct ?? null;
  };

  const findPerfMediaUrl = (): string | null => {
    try {
      const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const manifests: string[] = [];
      const videos: string[] = [];
      for (let i = entries.length - 1; i >= 0; i--) {
        const name = entries[i]?.name;
        if (typeof name !== 'string' || !/^https?:\/\//i.test(name) || noiseMediaRe.test(name))
          continue;
        if (/\.(m3u8|mpd)(?:$|[?#])/i.test(name)) manifests.push(name);
        else if (/\.(mp4|webm|mkv)(?:$|[?#])/i.test(name)) videos.push(name);
      }
      const master = manifests.find((u) => /master|playlist|index/i.test(u));
      return master ?? manifests[0] ?? videos[0] ?? null;
    } catch {
      return null;
    }
  };

  const removeVideoBar = () => {
    clearTimeout(hideTimer);
    videoHost?.remove();
    videoHost = null;
    activeVideo = null;
  };

  const positionVideoBar = (video: HTMLVideoElement) => {
    if (!videoHost) return;
    const rect = video.getBoundingClientRect();
    if (rect.width < 200 || rect.height < 120 || rect.bottom < 0 || rect.top > innerHeight) {
      removeVideoBar();
      return;
    }
    videoHost.style.top = `${Math.max(8, Math.round(rect.top + 10))}px`;
    videoHost.style.right = `${Math.max(8, Math.round(innerWidth - rect.right + 10))}px`;
  };

  const showVideoBar = async (video: HTMLVideoElement) => {
    if (disposed || videoBarDismissed || !config?.videoBar) return;
    if (excludedHost(location.hostname, config.excludedHosts)) return;
    let url = findDirectVideoUrl(video);
    if (!url) {
      const reply = (await send({ type: 'tab-media-urls' }).catch(() => null)) as {
        urls?: string[];
      } | null;
      const list = reply?.urls;
      if (Array.isArray(list) && list.length) url = list[0] ?? null;
    }
    if (!url) url = findPerfMediaUrl();
    if (!url || disposed || videoBarDismissed) return;
    clearTimeout(hideTimer);
    if (activeVideo === video && videoHost) {
      positionVideoBar(video);
      return;
    }
    removeVideoBar();
    activeVideo = video;
    const host = document.createElement('div');
    host.style.cssText =
      'all:initial;direction:ltr;position:fixed;z-index:2147483646;pointer-events:auto;';
    const root = host.attachShadow({ mode: 'closed' });
    const wrap = document.createElement('div');
    wrap.style.cssText =
      'display:inline-flex;align-items:center;gap:4px;padding:4px 6px 4px 10px;' +
      'border:1px solid #263742;border-radius:8px;background:rgba(17,28,37,0.94);' +
      "color:#eef5fc;box-shadow:0 8px 24px rgba(0,0,0,0.32);font:500 12px/16px system-ui,-apple-system,'Segoe UI',sans-serif;";
    const dlBtn = document.createElement('button');
    dlBtn.type = 'button';
    dlBtn.textContent = 'Download video';
    dlBtn.style.cssText =
      'display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;' +
      'color:#00cfb0;font:inherit;cursor:pointer;padding:2px 4px;';
    dlBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void (async () => {
        let current = findDirectVideoUrl(video);
        if (!current) {
          const reply = (await send({ type: 'tab-media-urls' }).catch(() => null)) as {
            urls?: string[];
          } | null;
          if (Array.isArray(reply?.urls) && reply.urls.length) current = reply.urls[0] ?? null;
        }
        await send({
          type: 'open-video-download',
          url: current ?? url,
          referer: location.href,
        });
      })().catch(() => undefined);
    });
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Hide video download button');
    closeBtn.textContent = '×';
    closeBtn.style.cssText =
      'border:0;background:transparent;color:#a1b6c8;font:600 14px/16px system-ui,sans-serif;' +
      'cursor:pointer;padding:2px 6px;border-radius:4px;';
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      videoBarDismissed = true;
      removeVideoBar();
    });
    wrap.append(dlBtn, closeBtn);
    root.appendChild(wrap);
    host.addEventListener('mouseenter', () => {
      hoverPill = true;
      clearTimeout(hideTimer);
    });
    host.addEventListener('mouseleave', () => {
      hoverPill = false;
      hideTimer = setTimeout(() => {
        if (!hoverPill) removeVideoBar();
      }, 1500);
    });
    document.documentElement.appendChild(host);
    videoHost = host;
    positionVideoBar(video);
  };

  let moveScheduled = false;
  const onPointerMove = (event: MouseEvent) => {
    if (moveScheduled || disposed || videoBarDismissed || !config?.videoBar) return;
    moveScheduled = true;
    requestAnimationFrame(() => {
      moveScheduled = false;
      const videos = document.querySelectorAll('video');
      let hit: HTMLVideoElement | null = null;
      for (const video of videos) {
        const rect = video.getBoundingClientRect();
        if (
          rect.width >= 200 &&
          rect.height >= 120 &&
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom
        ) {
          hit = video;
          break;
        }
      }
      if (hit) void showVideoBar(hit);
      else if (videoHost && !hoverPill) {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
          if (!hoverPill) removeVideoBar();
        }, 1200);
      }
    });
  };
  const onScrollOrResize = () => {
    if (activeVideo && videoHost) positionVideoBar(activeVideo);
  };
  document.addEventListener('mousemove', onPointerMove, { passive: true });
  window.addEventListener('scroll', onScrollOrResize, { passive: true, capture: true });
  window.addEventListener('resize', onScrollOrResize, { passive: true });

  scope.__fluxCaptureInstalled = {
    dispose() {
      disposed = true;
      config = null;
      removeVideoBar();
      document.removeEventListener('click', click, true);
      document.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      try {
        chrome.runtime.onMessage.removeListener(messageListener);
      } catch {
        /* The previous extension context may already be invalid. */
      }
    },
  };
})();
