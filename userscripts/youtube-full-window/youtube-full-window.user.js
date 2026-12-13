// ==UserScript==
// @name         YouTube Full Window
// @namespace    Leftium.com
// @author       Leftium
// @version      0.1.0
// @description  Resizes YouTube videos to full window size, hides redundant theater button, and adds a left-docked, dark-themed, resizable, zero-jump Transcript/Chapters side panel.
// @match        https://www.youtube.com/*
// @exclude      https://www.youtube.com/embed/*
// @noframes
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  if (window.__ytfwLoaded) return;
  window.__ytfwLoaded = true;

  const CONFIG = {
    storageWidthKey: 'ytfw_panel_width',
    defaultWidth: 400,
    minWidth: 260,
    maxWidthRatio: 0.6,
    enableOnLoad: true,
    curtainColdMs: 2500,
    curtainBootMs: 800,
    curtainNavMs: 600,
    toggleCode: 'KeyW'
  };

  const root = document.documentElement;
  const PANEL_SEL = 'ytd-engagement-panel-section-list-renderer';
  const PANEL_TAG = PANEL_SEL.toUpperCase();
  const EXPANDED_VIS = 'ENGAGEMENT_PANEL_VISIBILITY_EXPANDED';
  const HIDDEN_VIS = 'ENGAGEMENT_PANEL_VISIBILITY_HIDDEN';
  const CLOSE_BTN_SEL =
    '#visibility-button button, :is(ytd-engagement-panel-title-header-renderer, panel-header-view-model, yt-panel-header-view-model) button[aria-label*="Close" i]';
  const PANEL_TAB_SEL = ':is(#header, #subheader) :is([role="tab"], chip-view-model button, yt-chip-cloud-chip-renderer)';
  const SELECTED_TAB_SEL =
    '[aria-selected="true"], [aria-pressed="true"], [selected]:not([selected="false"]), .ytChipShapeActive, .iron-selected';
  const TRANSCRIPT_SEL =
    'ytd-transcript-renderer, ytd-transcript-segment-renderer, transcript-segment-view-model, ytd-transcript-search-panel-renderer';
  const CHAPTERS_SEL =
    'ytd-macro-markers-list-renderer, ytd-macro-markers-list-item-renderer, macro-markers-list-item-view-model, timeline-chapter-view-model';
  const DOCKABLE_ID_RE = /transcript|macro-markers|chapters|timeline/;
  const NON_DOCKABLE_ID_RE = /description|comment|chat|clip|product|shopping|merch|ads|info-panel|sponsor|playlist/;
  const SCROLL_KEYS = new Set(['PageDown', 'PageUp', 'Home', 'End', 'ArrowDown', 'ArrowUp', ' ']);

  const readSavedWidth = () => {
    try {
      const parsed = parseInt(localStorage.getItem(CONFIG.storageWidthKey), 10);
      return Number.isFinite(parsed) && parsed > 0 ? Math.max(CONFIG.minWidth, parsed) : CONFIG.defaultWidth;
    } catch {
      return CONFIG.defaultWidth;
    }
  };
  const saveWidth = (w) => {
    try {
      localStorage.setItem(CONFIG.storageWidthKey, String(w));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  };

  let savedWidth = readSavedWidth();
  let userEnabled = CONFIG.enableOnLoad;
  let isWatchPage = false;
  let activeVideoId = null;
  let activePanel = null;
  let untrappedAncestors = [];
  let untrappedChain = [];
  let untrappedForPanel = null;
  let cachedPanels = null;
  let controlBtn = null;
  let panelHasTaggedInput = false;
  let isViewingVideo = false;
  let resizeTimer = null;
  let syncQueued = false;
  let isDispatchingResize = false;

  // Curtain & anti-jump timers
  let curtainTimer = null;
  let scrollGuardActive = false;
  let scrollGuardTimer = null;
  let scrollGuardLockedY = 0;
  let navFinishTimer = null;
  let popstateTimer = null;
  let expandDescTimer = null;
  let postOpenTimers = [];
  const hookedScrollPanels = new WeakSet();
  const panelScrollerCache = new WeakMap();

  // Cache CSS custom property writes to avoid redundant style recalcs
  const rootVarCache = Object.create(null);
  function setRootVar(prop, val) {
    if (rootVarCache[prop] !== val) {
      rootVarCache[prop] = val;
      root.style.setProperty(prop, val);
    }
  }

  function clampWidth(width, vw = root.clientWidth) {
    if (vw <= 0) return Math.max(CONFIG.minWidth, width);
    const maxWidth = Math.max(CONFIG.minWidth, Math.floor(vw * CONFIG.maxWidthRatio));
    return Math.min(maxWidth, Math.max(CONFIG.minWidth, width));
  }

  function updatePanelWidthVar() {
    const vw = root.clientWidth;
    if (vw > 0) setRootVar('--ytfw-panel-width', `${clampWidth(savedWidth, vw)}px`);
  }

  function getPanelsRoot() {
    if (cachedPanels?.isConnected && !cachedPanels.closest('[hidden]')) return cachedPanels;
    const el =
      document.querySelector('ytd-watch-flexy:not([hidden]) #panels, ytd-watch-grid:not([hidden]) #panels') ||
      document.getElementById('panels');
    cachedPanels = el && !el.closest('[hidden]') ? el : null;
    return cachedPanels;
  }

  const getTargetId = (el) =>
    `${el.getAttribute('target-id') || ''} ${el.getAttribute('data-target-id') || ''}`.toLowerCase();
  const getLabel = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim().toLowerCase();

  // --- 1. Route, Cookie & Curtain Helpers ---
  function parseWatchRoute(pathname = location.pathname, search = location.search) {
    const videoId =
      pathname === '/watch'
        ? new URLSearchParams(search).get('v') || null
        : pathname.startsWith('/live/')
          ? pathname.split('/')[2] || null
          : /^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)\/live\/?$/.test(pathname)
            ? pathname
            : null;
    return { isWatch: Boolean(videoId), videoId };
  }

  function extractTargetUrlFromNavEvent(e) {
    const raw =
      e?.detail?.url || e?.detail?.endpoint?.commandMetadata?.webCommandMetadata?.url;
    if (!raw) return null;
    try {
      return new URL(raw, location.origin);
    } catch {
      return null;
    }
  }

  // Clear wide=1 so YouTube doesn't reparent #movie_player into Theater mode on reload
  function clearWideCookie() {
    if (/(?:^|;\s*)wide=1(?:;|$)/.test(document.cookie)) {
      document.cookie = 'wide=0; path=/; domain=.youtube.com; SameSite=Lax';
      document.cookie = 'wide=0; path=/; SameSite=Lax';
    }
  }

  function armCurtainTimer(ms) {
    clearTimeout(curtainTimer);
    if (!document.hidden) curtainTimer = setTimeout(endCurtain, ms);
  }

  function endCurtain() {
    clearTimeout(curtainTimer);
    root.classList.remove('ytfw-curtain');
  }

  function activateWithCurtain(ms) {
    clearWideCookie();
    isViewingVideo = true;
    root.classList.add('ytfw-active', 'ytfw-viewing-video', 'ytfw-curtain');
    armCurtainTimer(ms);
  }

  // --- 2. Inject Styles IMMEDIATELY at document-start ---
  const style = document.createElement('style');
  style.id = 'ytfw-style';
  style.textContent = `
    :root {
      --ytfw-panel-width: ${savedWidth}px;
      --ytfw-side-width: 0px;
    }

    html.ytfw-curtain:not(.ytfw-fullscreen)::before {
      content: "";
      position: fixed;
      inset: 0;
      background: #000;
      z-index: 2147483647;
      pointer-events: none;
    }

    .ytfw-transcript-btn {
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      vertical-align: top !important;
      color: #fff !important;
      &[aria-pressed="true"] svg { fill: #3ea6ff !important; }
    }

    .ytfw-collapse-icon { display: none !important; }

    #ytfw-resizer {
      display: none;
      position: absolute;
      top: 0;
      left: var(--ytfw-panel-width);
      width: 8px;
      height: 100vh;
      cursor: ew-resize;
      z-index: 2060;
      background: transparent;
      touch-action: none;
      &::before {
        content: "";
        position: absolute;
        inset: 0 auto 0 -1px;
        width: 3px;
        background: transparent;
        pointer-events: none;
        transition: background 0.15s;
      }
      &:hover::before, &.dragging::before { background: rgba(62, 166, 255, 0.85); }
    }

    /* ======================== WINDOW PLAYER MODE ======================== */
    html.ytfw-active:not(.ytfw-fullscreen) {
      background: var(--yt-spec-base-background, #fff) linear-gradient(#000, #000) no-repeat 0 0 / 100% 100vh !important;
      overflow-x: clip !important;

      &, & body { scrollbar-width: none !important; }
      &::-webkit-scrollbar, & body::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
      &.ytfw-scroll-lock, &.ytfw-scroll-lock body { overflow-y: hidden !important; }

      /* Hide SSR top-menu & non-player watch skeletons */
      & #masthead-skeleton,
      & #watch-page-skeleton:not(:has(#player, #movie_player)),
      & #watch-page-skeleton > :not(#player):not(:has(#movie_player)) { display: none !important; }

      /* Keep watch-page ancestors static so player & docked panel anchor to (0, 0) */
      & :is(ytd-app, #content.ytd-app, #page-manager.ytd-app, #watch-page-skeleton, ytd-watch-flexy, ytd-watch-grid,
            :is(ytd-watch-flexy, ytd-watch-grid) :is(#columns, #primary, #primary-inner)) {
        position: static !important;
      }

      & #page-manager.ytd-app {
        margin-top: 0 !important;
        padding-top: var(--ytd-masthead-height, var(--ytd-toolbar-height, 56px)) !important;
      }

      /* Collapse outer Polymer player wrappers around #player-container */
      & :is(ytd-watch-flexy, ytd-watch-grid) :is(
        #full-bleed-container, #player-full-bleed-container, #player-wide-container,
        #player-theater-container, #player, #player-container-outer, #player-container-inner
      ):has(#movie_player) {
        position: static !important;
        width: auto !important;
        max-width: none !important;
        height: 0 !important;
        min-height: 0 !important;
        max-height: 0 !important;
        padding: 0 !important;
        margin: 0 !important;
        overflow: visible !important;
        transition: none !important;
      }

      /* Full-window player layout (skipped when Enhancer for YouTube mini/pinned player is active) */
      & body:not(.efyt-mini-player):not(.enhancer-for-youtube-pinned-player) {
        position: static !important;
        margin-top: 0 !important;
        padding-top: 100vh !important;
        background: transparent none !important;

        /* Pin SSR #player.skeleton + Polymer #player-container */
        & #player.skeleton,
        & #player:has(> #player-wrap #movie_player),
        & :is(ytd-watch-flexy, ytd-watch-grid) #player-container:has(#movie_player) {
          position: absolute !important;
          inset: 0 auto auto var(--ytfw-side-width) !important;
          width: calc(100% - var(--ytfw-side-width)) !important;
          min-width: 0 !important;
          max-width: calc(100% - var(--ytfw-side-width)) !important;
          height: 100vh !important;
          min-height: 100vh !important;
          max-height: 100vh !important;
          margin: 0 !important;
          padding: 0 !important;
          border-radius: 0 !important;
          background-color: #000 !important;
          transition: none !important;
          z-index: 10 !important;
        }

        /* Fill player container immediately (SSR skeleton + Polymer) */
        & :is(#player.skeleton, #player:has(> #player-wrap #movie_player)) :is(#player-wrap, #player-api) {
          position: static !important;
        }
        & :is(#player.skeleton, #player:has(> #player-wrap #movie_player)) :is(#player-wrap, #player-api),
        & :is(ytd-watch-flexy, ytd-watch-grid) :is(ytd-player#ytd-player, #container.ytd-player):has(#movie_player),
        & #movie_player {
          display: block !important;
          width: 100% !important;
          min-width: 0 !important;
          max-width: 100% !important;
          height: 100% !important;
          min-height: 100% !important;
          max-height: 100% !important;
          margin: 0 !important;
          padding: 0 !important;
          top: 0 !important;
          left: 0 !important;
          border-radius: 0 !important;
          transition: none !important;
        }
      }

      & #movie_player {
        background-color: #000 !important;
        & .ytp-size-button { display: none !important; }

        & .html5-video-container, & video.html5-main-video {
          top: 0 !important; left: 0 !important; width: 100% !important; height: 100% !important;
          margin: 0 !important; padding: 0 !important; transition: none !important;
        }
        & video.html5-main-video {
          max-width: 100% !important; max-height: 100% !important; object-fit: contain !important;
        }
        & .ytp-chrome-bottom {
          width: calc(100% - 24px) !important; max-width: calc(100% - 24px) !important; left: 12px !important;
        }
      }

      & .ytp-cued-thumbnail-overlay { z-index: 10; }
      & .ytp-cued-thumbnail-overlay-image { background-size: contain !important; }
      & .html5-video-player :is(.ad-container-single-media-element-annotations, .ytp-upnext),
      & button.ytp-button.ytp-cards-button { top: 0; }
      & #error-screen { z-index: 11; }

      /* Masthead & Guide */
      & #skip-navigation.ytd-masthead { top: -150vh; }
      &.ytfw-viewing-video #masthead-container {
        position: absolute !important; top: 100vh !important; left: 0 !important; right: 0 !important;
        z-index: 0 !important; transition: none !important;
      }
      &.ytfw-viewing-video tp-yt-app-drawer#guide { top: 100vh !important; }

      /* ============== LEFT-DOCKED TRANSCRIPT & CHAPTERS PANEL ============== */
      &.ytfw-docked {
        & #ytfw-resizer { display: block; }

        & .ytfw-untrap,
        & :is(ytd-watch-flexy, ytd-watch-grid) :is(#below, #secondary, #secondary-inner, #panels) {
          position: static !important;
          transform: none !important;
          filter: none !important;
          perspective: none !important;
          contain: none !important;
          container-type: normal !important;
          will-change: auto !important;
          overflow: visible !important;
          content-visibility: visible !important;
          z-index: auto !important;
        }

        & .ytfw-panel {
          position: absolute !important;
          inset: 0 auto auto 0 !important;
          width: var(--ytfw-panel-width) !important;
          min-width: var(--ytfw-panel-width) !important;
          max-width: var(--ytfw-panel-width) !important;
          height: 100vh !important;
          max-height: 100vh !important;
          margin: 0 !important;
          padding: 0 !important;
          display: flex !important;
          flex-direction: column !important;
          border-radius: 0 !important;
          border: none !important;
          border-right: 1px solid rgba(255, 255, 255, 0.12) !important;
          z-index: 2050 !important;
          box-sizing: border-box !important;
          opacity: 1 !important;
          visibility: visible !important;
          pointer-events: auto !important;
          content-visibility: visible !important;
          contain: strict !important;
          transition: none !important;
          color-scheme: dark !important;
          scrollbar-color: #484848 #181818;
          scrollbar-width: thin;
          background: #181818 !important;
          color: #f1f1f1 !important;

          /* Scoped true YouTube Dark Mode tokens */
          --yt-spec-base-background: #181818;
          --yt-spec-raised-background: #212121;
          --yt-spec-menu-background: #282828;
          --yt-spec-inverted-background: #f1f1f1;
          --yt-spec-additive-background: rgba(255, 255, 255, 0.1);
          --yt-spec-outline: rgba(255, 255, 255, 0.15);
          --yt-spec-10-percent-layer: rgba(255, 255, 255, 0.1);
          --yt-spec-text-primary: #f1f1f1;
          --yt-spec-text-primary-inverse: #0f0f0f;
          --yt-spec-text-secondary: #aaaaaa;
          --yt-spec-text-disabled: #717171;
          --yt-spec-call-to-action: #3ea6ff;
          --yt-spec-call-to-action-inverse: #065fd4;
          --yt-spec-suggested-action: #263850;
          --yt-spec-suggested-action-hover: #2c4361;
          --yt-spec-icon-active-other: #f1f1f1;
          --yt-spec-icon-inactive: #aaaaaa;
          --yt-spec-icon-disabled: #606060;
          --yt-spec-badge-chip-background: rgba(255, 255, 255, 0.1);
          --yt-spec-button-chip-background-hover: rgba(255, 255, 255, 0.2);
          --yt-spec-touch-response: #ffffff;
          --yt-spec-touch-response-inverse: #000000;
          --ytd-searchbox-background: #2f2f2f;
          --ytd-searchbox-text-color: #f1f1f1;
          --ytd-searchbox-legacy-border-color: rgba(255, 255, 255, 0.12);
          --primary-text-color: #f1f1f1;
          --secondary-text-color: #aaaaaa;

          & :where(#content, #body, #scroll-container, #contents, ytd-item-section-renderer, yt-item-section-renderer) {
            scrollbar-width: thin;
          }

          & > #header, & > #subheader, & > #content, & > #footer {
            width: 100% !important; max-width: 100% !important; box-sizing: border-box !important;
            margin-inline: 0 !important;
          }

          /* Transcript/chapters on top; tab bar + collapse button on a single compact bottom row */
          & > #content { order: 1 !important; }
          & > #footer { order: 2 !important; }
          & > #subheader { order: 3 !important; }
          & > #header {
            order: 4 !important;
            flex: 0 0 auto !important;
            position: relative !important;
            z-index: 20 !important;
            padding: 6px 8px 6px 12px !important;
            min-height: 44px !important;
            background: #212121 none !important;
            border-top: 1px solid rgba(255, 255, 255, 0.1) !important;
            border-bottom: none !important;
          }

          & > #header,
          & > #header :is(ytd-engagement-panel-title-header-renderer, panel-header-view-model, yt-panel-header-view-model) {
            display: flex !important;
            flex-direction: row !important;
            align-items: center !important;
            justify-content: flex-end !important;
            flex-wrap: nowrap !important;
            gap: 4px !important;
            width: 100% !important;
            box-sizing: border-box !important;
          }
          & > #header :is(ytd-engagement-panel-title-header-renderer, panel-header-view-model, yt-panel-header-view-model) {
            padding: 0 !important;
            min-height: 0 !important;
            background: transparent !important;
          }

          /* Hide redundant "In this video" / panel title heading */
          & .ytfw-hidden-title { display: none !important; }

          /* Tabs on the left, menu/collapse actions on the right of the bottom row */
          & .ytfw-bottom-tabs {
            order: 1 !important;
            flex: 1 1 auto !important;
            min-width: 0 !important;
            width: auto !important;
            padding: 0 !important;
            margin: 0 !important;
            border: none !important;
            background: transparent !important;
          }
          & .ytfw-bottom-actions {
            order: 2 !important;
            flex: 0 0 auto !important;
            width: auto !important;
            padding: 0 !important;
            margin: 0 !important;
            min-height: 0 !important;
            background: transparent !important;
          }
          & > #header :is(chip-bar-view-model, yt-chip-cloud-renderer, #chips-wrapper, [class*="ChipBar" i]) {
            padding-block: 0 !important;
            margin-block: 0 !important;
            background: transparent !important;
          }

          /* Move transcript search input to bottom (above tab bar) as one unified full-width bottom bar */
          &.ytfw-has-search > #content {
            padding-inline: 0 !important;
            padding-bottom: 0 !important;
          }
          & .ytfw-search-host {
            display: flex !important;
            flex-direction: column-reverse !important;
            padding: 0 !important;
            margin: 0 !important;
            & > :not(.ytfw-search-row) { padding-bottom: 8px !important; }
          }
          & .ytfw-search-row {
            flex: 0 0 auto !important;
            position: relative !important;
            z-index: 15 !important;
            width: 100% !important;
            max-width: 100% !important;
            box-sizing: border-box !important;
            margin: 0 !important;
            padding: 8px 12px 4px !important;
            background: #212121 none !important;
            border: none !important;
            border-top: 1px solid rgba(255, 255, 255, 0.1) !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            & > :not(.ytfw-search-pill):not(button) {
              margin-inline: 0 !important;
              border: none !important;
              box-shadow: none !important;
              background: transparent !important;
            }
          }
          &.ytfw-has-search > #header {
            border-top: none !important;
            padding-top: 4px !important;
          }

          /* Replace native close X with left-collapse icon while docked */
          & .ytfw-collapse-btn {
            position: relative !important;
            & :is(yt-icon, .yt-icon-shape, svg:not(.ytfw-collapse-icon)) { opacity: 0 !important; }
            & > .ytfw-collapse-icon {
              display: block !important;
              position: absolute !important;
              inset: 0 !important;
              margin: auto !important;
              color: #f1f1f1 !important;
              fill: none !important;
              pointer-events: none !important;
            }
          }

          /* Prevent Chrome from skipping/culling inner lists */
          & :where(#header, #subheader, #content, #body, #contents, ytd-section-list-renderer,
                   ytd-item-section-renderer, yt-item-section-renderer, ytd-transcript-renderer,
                   ytd-transcript-segment-list-renderer, ytd-macro-markers-list-renderer) {
            content-visibility: visible !important;
            visibility: visible !important;
          }

          /* Base dark surfaces (:where lets specific component rules win cleanly) */
          & :where(#subheader, #content, #body, #scroll-container, chip-bar-view-model, yt-chip-cloud-renderer,
                   ytd-section-list-renderer, ytd-item-section-renderer, yt-item-section-renderer,
                   ytd-transcript-renderer, ytd-transcript-search-panel-renderer,
                   ytd-transcript-segment-list-renderer, ytd-macro-markers-list-renderer,
                   [class*="ChipBar" i], [class*="SearchHeader" i]) {
            background: #181818 none !important;
            color: #f1f1f1 !important;
            border-color: rgba(255, 255, 255, 0.1) !important;
          }

          & :where(#header, #header-container, #title-container, ytd-engagement-panel-title-header-renderer,
                   panel-header-view-model, yt-panel-header-view-model, [class*="PanelHeader" i], [class*="HeaderViewModel" i]) {
            background: #212121 none !important;
            color: #f1f1f1 !important;
            border-color: rgba(255, 255, 255, 0.1) !important;
          }

          & :where(#header > *:not(button):not([role="tab"]):not(.ytfw-search-pill),
                   #subheader > *:not(button):not([role="tab"]):not(.ytfw-search-pill)) {
            background-color: transparent !important;
            border-color: rgba(255, 255, 255, 0.1) !important;
          }

          & :where(#header, ytd-engagement-panel-title-header-renderer, panel-header-view-model, yt-panel-header-view-model)
            :where(h1, h2, h3, #title-text, #title, yt-formatted-string, .yt-core-attributed-string, yt-icon, .yt-icon-shape, svg) {
            color: #f1f1f1 !important;
            fill: currentColor !important;
          }

          /* Keep outer chip wrappers transparent (no dual square/rounded corners) */
          & :is(chip-view-model, chip-view-model button:has(.ytChipShapeChip), [role="tab"]:has(.ytChipShapeChip), .ytChipShapeButtonReset) {
            background: transparent !important;
            border: none !important;
            box-shadow: none !important;
          }

          /* Chapters / Transcript tab chips — Inactive, Hover, Active */
          & :is(.ytChipShapeChip, yt-chip-cloud-chip-renderer:not(:has(.ytChipShapeChip)), [role="tab"]:not(:has(.ytChipShapeChip))) {
            background-color: rgba(255, 255, 255, 0.1) !important;
            border-color: transparent !important;
            border-radius: 8px !important;
            &, & * { color: #f1f1f1 !important; }
            &:hover { background-color: rgba(255, 255, 255, 0.2) !important; }
          }
          & button:hover > .ytChipShapeChip {
            background-color: rgba(255, 255, 255, 0.2) !important;
          }
          & :is([aria-selected="true"] .ytChipShapeChip, [aria-pressed="true"] .ytChipShapeChip,
                .ytChipShapeChip.ytChipShapeActive, .ytChipShapeChip[aria-selected="true"],
                .iron-selected .ytChipShapeChip, [role="tab"][aria-selected="true"]:not(:has(.ytChipShapeChip)),
                yt-chip-cloud-chip-renderer[selected]:not([selected="false"]):not(:has(.ytChipShapeChip))) {
            background-color: #f1f1f1 !important;
            &, & * { color: #0f0f0f !important; }
          }

          /* Search transcript pill & clear button */
          & .ytfw-search-pill {
            background-color: #2f2f2f !important;
            border: 1px solid rgba(255, 255, 255, 0.08) !important;
            border-radius: 9999px !important;
            color: #f1f1f1 !important;
            box-shadow: none !important;
            transition: background-color 0.15s, border-color 0.15s;
            &:focus-within, &:focus {
              background-color: #383838 !important;
              border-color: rgba(255, 255, 255, 0.28) !important;
            }
          }
          & :is(.ytfw-search-row, .ytfw-search-pill) {
            & :is(svg, yt-icon, .yt-icon-shape, button) {
              color: #aaaaaa !important;
              fill: currentColor !important;
            }
            & button:hover {
              color: #f1f1f1 !important;
              & :is(svg, yt-icon, .yt-icon-shape) { color: #f1f1f1 !important; }
            }
          }
          & :is(input, textarea) {
            color: #f1f1f1 !important;
            -webkit-text-fill-color: #f1f1f1 !important;
            caret-color: #f1f1f1 !important;
          }
          & .ytfw-search-input {
            background: transparent !important; border: none !important; outline: none !important;
            color: #f1f1f1 !important; -webkit-text-fill-color: #f1f1f1 !important; caret-color: #f1f1f1 !important;
          }
          & :is(input, textarea)::placeholder {
            color: #9e9e9e !important;
            -webkit-text-fill-color: #9e9e9e !important;
            opacity: 1 !important;
          }
          & .ytfw-dup-placeholder { opacity: 0 !important; pointer-events: none !important; }
          & .ytfw-search-label { color: #9e9e9e !important; }

          /* Chapter headings inside transcript */
          & :is(ytd-transcript-section-header-renderer, transcript-section-header-view-model, [class*="SectionHeader" i]) {
            &, & * { color: #f1f1f1 !important; }
          }

          /* Inactive timestamp badges */
          & :is(.segment-timestamp, #time, [class*="Timestamp" i], [class*="TimeRange" i]) {
            background-color: rgba(255, 255, 255, 0.1) !important;
            border-radius: 9999px !important;
            &, & * { color: #aaaaaa !important; }
          }

          /* Transcript & Chapters rows (default, hover, active) */
          & :is(transcript-segment-view-model, ytd-transcript-segment-renderer,
                timeline-chapter-view-model, ytd-macro-markers-list-item-renderer, macro-markers-list-item-view-model) {
            border-radius: 8px !important;
            & :is(span, p, div, a, yt-formatted-string, .yt-core-attributed-string) { color: #aaaaaa !important; }
            & :is(h1, h2, h3, h4, [class*="Title" i]) { color: #f1f1f1 !important; }

            &:hover {
              background-color: rgba(255, 255, 255, 0.06) !important;
              & :is(span, p, div, a, yt-formatted-string, .yt-core-attributed-string) {
                color: #f1f1f1 !important;
              }
            }

            &:is([active]:not([active="false"]), [aria-current="true"], .active, [class*="Active"], [class*="-active"]),
            & > :is([active]:not([active="false"]), [aria-current="true"], .active, [class*="Active"], [class*="-active"], [class*="highlight" i]) {
              background-color: rgba(255, 255, 255, 0.09) !important;
              border-radius: 8px !important;
              & :is(span, p, div, a, yt-formatted-string, .yt-core-attributed-string) {
                color: #f1f1f1 !important;
              }
              & :is(.segment-timestamp, #time, [class*="Timestamp" i], [class*="TimeRange" i]) {
                background-color: #263850 !important;
                &, & * { color: #3ea6ff !important; }
              }
            }
          }

          /* Floating "Sync to video time" pill button — lift above bottom tab bar (+ search bar when present) */
          & :is(.ytSectionListRendererSyncContainer, #sync-container) {
            pointer-events: none !important;
            & button { pointer-events: auto !important; }
          }
          & :where(#content, #footer) :where(button.ytSpecButtonShapeNextHost, button.yt-spec-button-shape-next--mono.yt-spec-button-shape-next--filled) {
            translate: 0 -50px !important;
          }
          &.ytfw-has-search :where(#content, #footer) :where(button.ytSpecButtonShapeNextHost, button.yt-spec-button-shape-next--mono.yt-spec-button-shape-next--filled) {
            translate: 0 -106px !important;
          }
          &.ytfw-panel :is(transcript-segment-view-model, ytd-transcript-segment-renderer, timeline-chapter-view-model,
                ytd-macro-markers-list-item-renderer, macro-markers-list-item-view-model,
                .ytfw-search-row, .ytfw-search-pill, ytd-transcript-search-box-renderer) button {
            translate: none !important;
          }
          & .yt-spec-button-shape-next--mono.yt-spec-button-shape-next--filled {
            background-color: #f1f1f1 !important;
            &, & * { color: #0f0f0f !important; }
            &:hover { background-color: #d9d9d9 !important; }
          }

          /* Stretch inner scroll area + contain scroll ONLY on real scrollers */
          & > #content, & #body.ytd-transcript-renderer {
            flex: 1 1 auto !important;
            min-height: 0 !important;
            max-height: none !important;
            height: auto !important;
            overflow-y: auto !important;
            overscroll-behavior-y: contain !important;
          }
        }
      }
    }
  `;
  (document.head || root).appendChild(style);

  // Apply watch-page classes + basic curtain BEFORE first paint on cold load
  const initialRoute = parseWatchRoute();
  isWatchPage = initialRoute.isWatch;
  activeVideoId = initialRoute.videoId;
  if (isWatchPage && userEnabled) activateWithCurtain(CONFIG.curtainColdMs);

  document.addEventListener(
    'playing',
    (e) => {
      if (
        root.classList.contains('ytfw-curtain') &&
        e.target instanceof HTMLVideoElement &&
        e.target.closest('#movie_player')
      ) {
        requestAnimationFrame(endCurtain);
      }
    },
    true
  );

  // If opened in a background tab, lift immediately if already loaded, else arm short timer
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && root.classList.contains('ytfw-curtain')) {
      if (document.readyState === 'complete' || document.querySelector('#movie_player')) {
        requestAnimationFrame(endCurtain);
      } else {
        armCurtainTimer(CONFIG.curtainBootMs);
      }
    }
  });

  document.addEventListener('fullscreenchange', () => {
    const isFs = Boolean(document.fullscreenElement);
    root.classList.toggle('ytfw-fullscreen', isFs);
    if (!isFs) {
      requestAnimationFrame(() => {
        updatePanelWidthVar();
        schedulePlayerResize(30);
      });
    }
  });

  // --- 3. Window-Player State ---
  const isWindowPlayerActive = () => root.classList.contains('ytfw-active');

  function updateViewingVideoClass() {
    const next = isWatchPage && isWindowPlayerActive() && window.scrollY < window.innerHeight;
    if (next !== isViewingVideo) {
      isViewingVideo = next;
      root.classList.toggle('ytfw-viewing-video', next);
    }
  }

  function syncWindowPlayerState() {
    isWatchPage = parseWatchRoute().isWatch;
    const unavailEl = document.querySelector('[player-unavailable]');
    const unavailable = Boolean(unavailEl && !unavailEl.closest('[hidden]'));
    const shouldActivate = isWatchPage && userEnabled && !unavailable;
    const wasActive = isWindowPlayerActive();

    root.classList.toggle('ytfw-active', shouldActivate);
    updateViewingVideoClass();

    if (shouldActivate) {
      document
        .querySelector('input#search[autofocus], input[name="search_query"][autofocus]')
        ?.removeAttribute('autofocus');
    } else {
      cancelScrollGuard();
      endCurtain();
    }

    if (shouldActivate !== wasActive) {
      if (!shouldActivate) setRootVar('--ytfw-side-width', '0px');
      schedulePlayerResize(40);
    }
  }

  function toggleWindowPlayer() {
    if (!isWatchPage) return;
    userEnabled = !userEnabled;
    syncWindowPlayerState();
    syncDockState();
  }

  // --- 4. Anti-Jump Scroll & Focus Guards ---
  function isEditableTarget(target) {
    return (
      target instanceof Element &&
      Boolean(target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]'))
    );
  }

  function cancelScrollGuard() {
    scrollGuardActive = false;
    clearTimeout(scrollGuardTimer);
    root.classList.remove('ytfw-scroll-lock');
  }

  function armScrollGuard(duration = 1400, lockCurrentScroll = true) {
    if (lockCurrentScroll) scrollGuardLockedY = window.scrollY;
    scrollGuardActive = true;
    if (scrollGuardLockedY <= 1) root.classList.add('ytfw-scroll-lock');
    clearTimeout(scrollGuardTimer);
    scrollGuardTimer = setTimeout(cancelScrollGuard, duration);
  }

  function getParentCrossingShadow(node) {
    if (node.parentElement) return node.parentElement;
    const rootNode = node.getRootNode?.();
    return rootNode instanceof ShadowRoot ? rootNode.host : null;
  }

  function isInsideActivePanel(node) {
    if (!activePanel || !(node instanceof Node)) return false;
    for (let curr = node; curr; ) {
      if (activePanel.contains(curr)) return true;
      const rootNode = curr.getRootNode?.();
      curr = rootNode instanceof ShadowRoot ? rootNode.host : null;
    }
    return false;
  }

  function scrollElementWithinPanelOnly(el, arg) {
    if (!activePanel || el === activePanel) return;
    const elRect = el.getBoundingClientRect();
    if (elRect.height === 0 && elRect.width === 0) return;

    let scroller = panelScrollerCache.get(activePanel);
    if (!scroller || !scroller.isConnected || !scroller.contains(el) || scroller.scrollHeight <= scroller.clientHeight + 2) {
      scroller = null;
      for (let curr = getParentCrossingShadow(el); curr && curr !== activePanel; curr = getParentCrossingShadow(curr)) {
        if (curr.scrollHeight > curr.clientHeight + 2 && /^(auto|scroll|overlay)$/.test(getComputedStyle(curr).overflowY)) {
          scroller = curr;
          panelScrollerCache.set(activePanel, scroller);
          break;
        }
      }
    }
    if (!scroller) return;

    const block = arg === false ? 'end' : arg && typeof arg === 'object' && arg.block ? arg.block : 'start';
    const behavior = arg && typeof arg === 'object' && arg.behavior === 'smooth' ? 'smooth' : 'auto';
    const scRect = scroller.getBoundingClientRect();
    const relTop = elRect.top - scRect.top + scroller.scrollTop;
    const bottomAligned = relTop - (scroller.clientHeight - elRect.height);

    let targetTop = relTop;
    if (block === 'center') targetTop = relTop - (scroller.clientHeight - elRect.height) / 2;
    else if (block === 'end') targetTop = bottomAligned;
    else if (block === 'nearest') {
      if (elRect.top < scRect.top) targetTop = relTop;
      else if (elRect.bottom > scRect.bottom) targetTop = bottomAligned;
      else return;
    }

    origElScrollTo.call(scroller, { top: Math.max(0, targetTop), behavior });
  }

  const origWindowScrollTo = window.scrollTo;
  const origElScrollTo = Element.prototype.scrollTo;
  const patchScroll = (target, shouldBlock) => {
    for (const fn of ['scrollTo', 'scroll', 'scrollBy']) {
      const orig = target[fn];
      if (typeof orig === 'function') {
        target[fn] = function () {
          if (scrollGuardActive && shouldBlock(this)) return;
          return orig.apply(target === window ? window : this, arguments);
        };
      }
    }
  };
  patchScroll(window, () => true);
  patchScroll(Element.prototype, (el) => el === root || el === document.body);

  const scrollTopDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
  if (scrollTopDesc?.set) {
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      enumerable: scrollTopDesc.enumerable,
      get: scrollTopDesc.get,
      set(val) {
        if (scrollGuardActive && (this === root || this === document.body)) return;
        return scrollTopDesc.set.call(this, val);
      }
    });
  }

  for (const [fn, mapArg] of [
    ['scrollIntoView', (a) => a],
    ['scrollIntoViewIfNeeded', (c = true) => ({ block: c ? 'center' : 'nearest', behavior: 'auto' })]
  ]) {
    const orig = Element.prototype[fn];
    if (typeof orig === 'function') {
      Element.prototype[fn] = function (arg) {
        if (scrollGuardActive) return;
        if (activePanel && this instanceof Node && this.contains(activePanel)) return;
        if (isInsideActivePanel(this)) return scrollElementWithinPanelOnly(this, mapArg(arg));
        return orig.apply(this, arguments);
      };
    }
  }

  // Block programmatic focus during panel open and for non-editable elements in the docked panel
  const origFocus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (options) {
    if (scrollGuardActive) return;
    if (isInsideActivePanel(this)) {
      if (!isEditableTarget(this)) return;
      const safeOptions = options && typeof options === 'object' ? { ...options, preventScroll: true } : { preventScroll: true };
      return origFocus.call(this, safeOptions);
    }
    return origFocus.apply(this, arguments);
  };

  function scrollToTopSmooth() {
    cancelScrollGuard();
    if (window.scrollY > 0) {
      origWindowScrollTo.call(window, { left: 0, top: 0, behavior: 'smooth' });
    }
  }

  // --- 5. Left-Docked Resize Handle (Pointer Capture + rAF) ---
  function initResizer() {
    if (!document.body) return;
    const resizer = document.createElement('div');
    resizer.id = 'ytfw-resizer';
    resizer.title = 'Drag to resize panel';
    document.body.appendChild(resizer);

    let isDragging = false;
    let dragRaf = 0;
    let dragOffset = 0;
    let pendingClientX = 0;
    const applyDragWidth = () => {
      savedWidth = clampWidth(Math.round(pendingClientX - dragOffset));
      setRootVar('--ytfw-panel-width', `${savedWidth}px`);
    };

    resizer.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      isDragging = true;
      dragOffset = e.clientX - clampWidth(savedWidth);
      resizer.setPointerCapture(e.pointerId);
      resizer.classList.add('dragging');
      document.body.style.userSelect = 'none';
    });

    resizer.addEventListener('pointermove', (e) => {
      if (!isDragging) return;
      pendingClientX = e.clientX;
      if (dragRaf) return;
      dragRaf = requestAnimationFrame(() => {
        dragRaf = 0;
        if (!isDragging) return;
        applyDragWidth();
        schedulePlayerResize(30);
      });
    });

    const finishDrag = (e) => {
      if (!isDragging) return;
      isDragging = false;
      if (dragRaf) {
        cancelAnimationFrame(dragRaf);
        dragRaf = 0;
        applyDragWidth();
      }
      if (e && resizer.hasPointerCapture(e.pointerId)) resizer.releasePointerCapture(e.pointerId);
      resizer.classList.remove('dragging');
      if (document.body) document.body.style.userSelect = '';
      saveWidth(savedWidth);
      schedulePlayerResize(0);
    };

    resizer.addEventListener('pointerup', finishDrag);
    resizer.addEventListener('pointercancel', finishDrag);
    resizer.addEventListener('lostpointercapture', finishDrag);
  }

  function schedulePlayerResize(delay = 50) {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      isDispatchingResize = true;
      try {
        window.dispatchEvent(new Event('resize'));
      } finally {
        isDispatchingResize = false;
      }
    }, delay);
  }

  function nudgePanelRender(panel) {
    if (!panel) return;
    void panel.offsetHeight;
    for (const el of panel.querySelectorAll('#content, #body, #scroll-container, #contents, ytd-item-section-renderer')) {
      if (el.id === 'content' || el.scrollHeight > el.clientHeight + 2) {
        el.dispatchEvent(new Event('scroll'));
      }
    }
  }

  // --- 6. Panel Detection, Tab Helpers, Dark Mode & Safe Scroll Containment ---
  function getPanelTabs(panel) {
    if (!panel) return [];
    const candidates = Array.from(panel.querySelectorAll(PANEL_TAB_SEL));
    return candidates.filter((el) => !candidates.some((other) => other !== el && el.contains(other)));
  }

  function isTabSelected(tab) {
    if (!tab) return false;
    return Boolean(
      tab.matches(SELECTED_TAB_SEL) ||
        tab.parentElement?.matches(SELECTED_TAB_SEL) ||
        tab.closest('yt-chip-cloud-chip-renderer, chip-view-model')?.matches(SELECTED_TAB_SEL) ||
        tab.querySelector(SELECTED_TAB_SEL)
    );
  }

  function hasVisibleMatch(panel, selector) {
    for (const el of panel.querySelectorAll(selector)) {
      if (!el.hidden && el.offsetParent !== null) return true;
    }
    return false;
  }

  function getTranscriptTabInfo(panel) {
    const tabs = getPanelTabs(panel);
    const labeledTab = tabs.find((t) => getLabel(t) === 'transcript') || null;
    return { tabs, labeledTab };
  }

  function isShowingTranscript(panel, info = getTranscriptTabInfo(panel)) {
    if (!panel) return false;
    if (info.labeledTab) return isTabSelected(info.labeledTab);
    if (info.tabs.length > 0) {
      if (hasVisibleMatch(panel, TRANSCRIPT_SEL)) return true;
      if (hasVisibleMatch(panel, CHAPTERS_SEL)) return false;
    }
    return getTargetId(panel).includes('transcript') || Boolean(panel.querySelector(TRANSCRIPT_SEL));
  }

  function findTranscriptTab(panel) {
    const info = getTranscriptTabInfo(panel);
    if (info.labeledTab) return info.labeledTab;
    // Locale-independent fallback: in a 2-tab panel currently showing Chapters, pick the unselected tab
    if (info.tabs.length === 2 && !isShowingTranscript(panel, info)) {
      return info.tabs.find((t) => !isTabSelected(t)) || null;
    }
    return null;
  }

  function hookRealScrollers(panel) {
    if (!panel || hookedScrollPanels.has(panel)) return;
    hookedScrollPanels.add(panel);
    panel.addEventListener(
      'scroll',
      (e) => {
        if (e.target instanceof HTMLElement && e.target !== panel && e.target.style.overscrollBehaviorY !== 'contain') {
          e.target.style.overscrollBehaviorY = 'contain';
        }
      },
      { capture: true, passive: true }
    );

    const recheckDupPlaceholder = () => {
      tagSearchInputs(panel, true);
      requestAnimationFrame(() => tagSearchInputs(panel, true));
    };
    const onSearchReset = (e) => {
      if ((e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) && !e.target.value) {
        recheckDupPlaceholder();
      }
    };
    panel.addEventListener('input', onSearchReset, { passive: true });
    panel.addEventListener('focusout', onSearchReset, { passive: true });
    panel.addEventListener(
      'click',
      (e) => {
        if (
          e.target instanceof Element &&
          e.target.closest('button') &&
          e.target.closest('.ytfw-search-pill, .ytfw-search-row')
        ) {
          recheckDupPlaceholder();
          setTimeout(() => tagSearchInputs(panel, true), 60);
        }
      },
      { capture: true, passive: true }
    );
  }

  function createSvgIcon(size, pathData, stroke = false) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    if (stroke) {
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.8');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
    } else {
      svg.setAttribute('fill', 'currentColor');
    }
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', pathData);
    svg.appendChild(path);
    return svg;
  }

  function replaceCloseIcon(panel) {
    const btn = panel?.querySelector(CLOSE_BTN_SEL);
    if (!btn || btn.querySelector('.ytfw-collapse-icon')) return;
    const svg = createSvgIcon(
      20,
      'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm4 0v16M16 9l-3 3 3 3',
      true
    );
    svg.classList.add('ytfw-collapse-icon');
    svg.setAttribute('aria-hidden', 'true');
    btn.classList.add('ytfw-collapse-btn');
    btn.appendChild(svg);
    btn.title = 'Collapse panel';
  }

  function syncDockLayoutClasses(panel) {
    const header = panel.querySelector(':scope > #header');
    if (header) {
      for (const el of header.querySelectorAll(
        '#title-container, #title, #title-text, #contextual-info, [class*="TitleContainer" i], [class*="PanelHeader" i] :is(h1, h2, h3)'
      )) {
        if (!el.querySelector('button, [role="tab"], chip-view-model, yt-chip-cloud-chip-renderer, input')) {
          el.classList.add('ytfw-hidden-title');
        }
      }

      const containers = [
        header,
        ...header.querySelectorAll('ytd-engagement-panel-title-header-renderer, panel-header-view-model, yt-panel-header-view-model')
      ];
      for (const container of containers) {
        for (const child of container.children) {
          const hasTabs = Boolean(child.querySelector('[role="tab"], chip-view-model, yt-chip-cloud-chip-renderer'));
          const hasClose = Boolean(child.querySelector('button[aria-label*="Close" i], #visibility-button'));
          child.classList.toggle('ytfw-bottom-tabs', hasTabs && !hasClose);
          child.classList.toggle('ytfw-bottom-actions', hasClose && !hasTabs);
        }
      }
    }

    let hasVisibleSearch = false;
    for (const host of panel.querySelectorAll('.ytSectionListRendererHost')) {
      const input = host.querySelector('input, textarea');
      const isSearchHost = Boolean(input);
      host.classList.toggle('ytfw-search-host', isSearchHost);
      for (const child of host.children) {
        child.classList.toggle('ytfw-search-row', isSearchHost && (child === input || child.contains(input)));
      }
      if (isSearchHost && !host.closest('[hidden]')) hasVisibleSearch = true;
    }
    panel.classList.toggle('ytfw-has-search', hasVisibleSearch);
  }

  function tagSearchInputs(panel, forceRecheck = false) {
    if (!panel) return;
    const sel = forceRecheck ? ':is(input, textarea)' : ':is(input, textarea):not([data-ytfw-dup-checked])';
    for (const input of panel.querySelectorAll(sel)) {
      let pillTarget = input.closest('.ytfw-search-pill');
      if (!pillTarget) {
        pillTarget = input;
        if ((parseFloat(getComputedStyle(input).borderRadius) || 0) < 6) {
          let curr = input.parentElement;
          for (let d = 0; d < 3 && curr && curr !== panel; d++, curr = curr.parentElement) {
            if ((parseFloat(getComputedStyle(curr).borderRadius) || 0) >= 6) {
              pillTarget = curr;
              break;
            }
          }
          if (pillTarget === input && input.parentElement && input.parentElement !== panel) {
            pillTarget = input.parentElement;
          }
        }
        pillTarget.classList.add('ytfw-search-pill');
        if (pillTarget !== input) input.classList.add('ytfw-search-input');
      }

      const placeholderText = (input.getAttribute('placeholder') || '').trim().toLowerCase();
      const searchScope = pillTarget.parentElement && pillTarget.parentElement !== panel ? pillTarget.parentElement : pillTarget;

      let matchedDupOrLabel = false;
      for (const el of searchScope.querySelectorAll('label, span, div, yt-formatted-string')) {
        if (el === input || el === pillTarget || el.contains(input) || el.querySelector('button, svg, yt-icon, input, textarea')) {
          continue;
        }
        const elText = (el.textContent || '').trim().toLowerCase();
        if (!elText) continue;
        if (placeholderText && elText === placeholderText) {
          el.classList.add('ytfw-dup-placeholder');
          matchedDupOrLabel = true;
        } else if (!placeholderText && el.tagName === 'LABEL') {
          el.classList.add('ytfw-search-label');
          matchedDupOrLabel = true;
        }
      }

      if (placeholderText || matchedDupOrLabel) {
        input.dataset.ytfwDupChecked = '1';
      }
    }
  }

  function isDockablePanel(panel) {
    const targetId = getTargetId(panel);
    if (DOCKABLE_ID_RE.test(targetId)) return true;
    if (NON_DOCKABLE_ID_RE.test(targetId)) return false;
    if (panel.querySelector(`${TRANSCRIPT_SEL}, ${CHAPTERS_SEL}`)) return true;

    if (getPanelTabs(panel).some((t) => /^(transcript|chapters)$/.test(getLabel(t)))) return true;
    const title = (panel.querySelector('#header :is(#title-text, h2)')?.textContent || '').trim().toLowerCase();
    return /^(in this video|transcript|chapters)$/.test(title);
  }

  function getActiveDockablePanel() {
    const panelsRoot = getPanelsRoot();
    const scope = panelsRoot || document;
    for (const panel of scope.querySelectorAll(`${PANEL_SEL}[visibility="${EXPANDED_VIS}"]:not([hidden])`)) {
      if (isDockablePanel(panel)) return panel;
    }

    if (panelsRoot) {
      for (const panel of panelsRoot.querySelectorAll(
        `${PANEL_SEL}:not([visibility="${HIDDEN_VIS}"]):not([visibility="${EXPANDED_VIS}"]):not([hidden])`
      )) {
        if (!isDockablePanel(panel) || panel.offsetParent === null) continue;
        const rect = panel.getBoundingClientRect();
        if (rect.width > 50 && rect.height > 50) return panel;
      }
    }
    return null;
  }

  function clearAncestors() {
    for (const el of untrappedAncestors) el.classList.remove('ytfw-untrap');
    untrappedAncestors = [];
    untrappedChain = [];
    untrappedForPanel = null;
  }

  function isSameAncestorChain(panel) {
    if (untrappedForPanel !== panel) return false;
    let i = 0;
    for (let curr = panel.parentElement; curr && curr !== document.body && curr !== root; curr = curr.parentElement) {
      if (untrappedChain[i++] !== curr) return false;
    }
    return i === untrappedChain.length;
  }

  function untrapAncestors(panel, force = false) {
    if (!force && isSameAncestorChain(panel)) return;
    clearAncestors();
    untrappedForPanel = panel;
    for (let curr = panel.parentElement; curr && curr !== document.body && curr !== root; curr = curr.parentElement) {
      untrappedChain.push(curr);
      const cs = getComputedStyle(curr);
      const trapsLayout =
        cs.position !== 'static' ||
        cs.transform !== 'none' ||
        cs.filter !== 'none' ||
        cs.perspective !== 'none' ||
        cs.overflowX !== 'visible' ||
        cs.overflowY !== 'visible' ||
        (cs.willChange && cs.willChange !== 'auto') ||
        (cs.contain && cs.contain !== 'none' && cs.contain !== 'style') ||
        (cs.containerType && cs.containerType !== 'normal') ||
        (cs.contentVisibility && cs.contentVisibility !== 'visible') ||
        (cs.zIndex !== 'auto' && parseInt(cs.zIndex, 10) < 2050);

      if (trapsLayout) {
        curr.classList.add('ytfw-untrap');
        untrappedAncestors.push(curr);
      }
    }
  }

  function syncDockState() {
    try {
      const windowMode = isWatchPage && isWindowPlayerActive();
      const openPanel = isWatchPage ? getActiveDockablePanel() : null;
      const foundPanel = windowMode ? openPanel : null;
      const panelChanged = foundPanel !== activePanel;

      if (activePanel && panelChanged) activePanel.classList.remove('ytfw-panel', 'ytfw-has-search');

      const wasDocked = root.classList.contains('ytfw-docked');
      const shouldDock = Boolean(foundPanel);

      if (foundPanel) {
        hookRealScrollers(foundPanel);
        untrapAncestors(foundPanel);
        foundPanel.classList.add('ytfw-panel');
        replaceCloseIcon(foundPanel);
        syncDockLayoutClasses(foundPanel);
        tagSearchInputs(foundPanel);
        panelHasTaggedInput = Boolean(foundPanel.querySelector('[data-ytfw-dup-checked="1"]'));
      } else {
        panelHasTaggedInput = false;
        clearAncestors();
      }

      activePanel = foundPanel;
      root.classList.toggle('ytfw-docked', shouldDock);
      setRootVar('--ytfw-side-width', shouldDock ? 'var(--ytfw-panel-width)' : '0px');

      if (foundPanel && (!wasDocked || panelChanged)) {
        updatePanelWidthVar();
        requestAnimationFrame(() => {
          if (activePanel !== foundPanel) return;
          replaceCloseIcon(foundPanel);
          syncDockLayoutClasses(foundPanel);
          tagSearchInputs(foundPanel);
          panelHasTaggedInput = Boolean(foundPanel.querySelector('[data-ytfw-dup-checked="1"]'));
          nudgePanelRender(foundPanel);
        });
      }

      if (!controlBtn?.isConnected) controlBtn = document.querySelector('#movie_player .ytfw-transcript-btn');
      if (controlBtn) {
        const pressed = String(Boolean(openPanel && isShowingTranscript(openPanel)));
        if (controlBtn.getAttribute('aria-pressed') !== pressed) controlBtn.setAttribute('aria-pressed', pressed);
      }

      if (shouldDock !== wasDocked) schedulePlayerResize(30);
    } catch (err) {
      console.error('[ytfw] syncDockState error:', err);
    }
  }

  function queueSync() {
    if (syncQueued) return;
    syncQueued = true;
    requestAnimationFrame(() => {
      syncQueued = false;
      injectControlButton();
      syncDockState();
    });
  }

  function schedulePostOpenSync(delays = [120, 450, 1000]) {
    for (const t of postOpenTimers) clearTimeout(t);
    postOpenTimers = delays.map((ms) => setTimeout(queueSync, ms));
  }

  // --- 7. Transcript Open / Switch / Close ---
  function isTranscriptButtonEl(btn) {
    if (!btn) return false;
    if (btn.closest('ytd-video-description-transcript-section-renderer') || getTargetId(btn).includes('transcript')) {
      return true;
    }
    if (btn.closest('ytd-watch-metadata, #description')) {
      const label = getLabel(btn);
      return label.includes('show transcript') || label === 'transcript';
    }
    return false;
  }

  const isNativeTranscriptButton = (el) => el instanceof Element && isTranscriptButtonEl(el.closest('button'));

  function findNativeTranscriptButton() {
    const direct = document.querySelector(
      'ytd-video-description-transcript-section-renderer button, ytd-watch-metadata button[target-id*="transcript" i], ytd-watch-metadata button[data-target-id*="transcript" i]'
    );
    if (direct) return direct;
    for (const btn of document.querySelectorAll('ytd-watch-metadata button, #description button')) {
      if (isTranscriptButtonEl(btn)) return btn;
    }
    return null;
  }

  function closePanel(panel, guardAndSync = true) {
    if (!panel) return;
    if (guardAndSync && isWindowPlayerActive()) armScrollGuard(700);
    const closeBtn = panel.querySelector(CLOSE_BTN_SEL);
    if (closeBtn) closeBtn.click();
    else panel.setAttribute('visibility', HIDDEN_VIS);
    if (guardAndSync) queueSync();
  }

  function switchToTranscriptTab(panel, tab, guardScroll = true) {
    if (guardScroll && isWindowPlayerActive()) armScrollGuard(1200);
    tab.click();
    queueSync();
    requestAnimationFrame(() => nudgePanelRender(panel));
    schedulePostOpenSync([120, 450, 900]);
  }

  function openExistingTranscriptPanel(currentOpenPanel = null) {
    const existing = (getPanelsRoot() || document).querySelector(
      `${PANEL_SEL}[target-id*="transcript" i], ${PANEL_SEL}[data-target-id*="transcript" i]`
    );
    if (!existing || existing.hidden || existing === currentOpenPanel || !existing.querySelector(TRANSCRIPT_SEL)) return false;
    if (isWindowPlayerActive()) armScrollGuard(1200, !scrollGuardActive);
    if (currentOpenPanel) closePanel(currentOpenPanel, false);
    existing.setAttribute('visibility', EXPANDED_VIS);
    syncDockState();
    schedulePostOpenSync([120, 450]);
    return true;
  }

  function triggerNativeTranscriptLoad(onFail, currentOpenPanel = null) {
    clearTimeout(expandDescTimer);
    const clickNative = (btn, lockScroll) => {
      if (isWindowPlayerActive()) armScrollGuard(1800, lockScroll);
      btn.click();
      syncDockState();
      schedulePostOpenSync();
    };

    const nativeBtn = findNativeTranscriptButton();
    if (nativeBtn) {
      clickNative(nativeBtn, true);
      return true;
    }

    const expandDesc = document.querySelector('#description-inline-expander #expand');
    if (expandDesc && expandDesc.offsetParent !== null) {
      if (isWindowPlayerActive()) armScrollGuard(2200);
      expandDesc.click();
      expandDescTimer = setTimeout(() => {
        const delayedBtn = findNativeTranscriptButton();
        if (delayedBtn) clickNative(delayedBtn, false);
        else if (!openExistingTranscriptPanel(currentOpenPanel) && onFail) onFail();
      }, 150);
      return true;
    }

    return openExistingTranscriptPanel(currentOpenPanel);
  }

  function toggleTranscript() {
    clearTimeout(expandDescTimer);
    const openPanel = getActiveDockablePanel();
    if (openPanel) {
      if (isShowingTranscript(openPanel)) {
        closePanel(openPanel);
        return;
      }

      // Panel is open on Chapters: switch to Transcript instead of closing
      const transcriptTab = findTranscriptTab(openPanel);
      if (transcriptTab) {
        switchToTranscriptTab(openPanel, transcriptTab);
        return;
      }

      // Separate legacy Chapters panel: open native Transcript; fall back to closing if none exists
      const closeChapters = () => {
        if (getActiveDockablePanel() === openPanel) closePanel(openPanel);
      };
      if (triggerNativeTranscriptLoad(closeChapters, openPanel)) return;
      closeChapters();
      return;
    }

    triggerNativeTranscriptLoad();
  }

  // --- 8. Player Control Button (Trusted Types Safe) ---
  function injectControlButton() {
    try {
      if (!isWatchPage || (controlBtn && controlBtn.isConnected)) return;
      const player = document.querySelector('#movie_player');
      if (!player) return;

      const existing = player.querySelector('.ytfw-transcript-btn');
      if (existing) {
        controlBtn = existing;
        return;
      }

      const anchor = player.querySelector('.ytp-subtitles-button, .ytp-settings-button');
      const container = anchor?.parentElement || player.querySelector('.ytp-right-controls-left, .ytp-right-controls');
      if (!container) return;

      const svg = createSvgIcon(
        22,
        'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm0 2v12h16V6H4zm2 2h12v2H6V8zm0 4h12v2H6v-2zm0 4h8v2H6v-2z'
      );

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ytp-button ytfw-transcript-btn';
      btn.title = 'Toggle Transcript';
      btn.setAttribute('aria-label', 'Toggle Transcript');
      btn.appendChild(svg);
      btn.addEventListener('click', toggleTranscript);

      if (anchor && anchor.parentElement === container) container.insertBefore(btn, anchor);
      else container.prepend(btn);
      controlBtn = btn;
    } catch (err) {
      console.error('[ytfw] injectControlButton error:', err);
    }
  }

  // --- 9. Event Listeners & Scoped Observer ---
  function handleToggleKey(e) {
    if (e.code !== CONFIG.toggleCode || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (!isWatchPage || isEditableTarget(e.composedPath?.()[0] || e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'keydown' && !e.repeat) toggleWindowPlayer();
  }

  window.addEventListener('keydown', handleToggleKey, true);
  window.addEventListener('keyup', handleToggleKey, true);

  window.addEventListener(
    'scroll',
    () => {
      if (scrollGuardActive && Math.abs(window.scrollY - scrollGuardLockedY) > 1) {
        origWindowScrollTo.call(window, { left: 0, top: scrollGuardLockedY, behavior: 'instant' });
        return;
      }
      updateViewingVideoClass();
    },
    { passive: true }
  );

  const cancelScrollGuardOutsidePanel = (e) => {
    if (!scrollGuardActive) return;
    if (e.type === 'wheel' && e.deltaMode === 0 && Math.abs(e.deltaY) < 4) return;
    if (!activePanel || !(e.target instanceof Node) || !activePanel.contains(e.target)) cancelScrollGuard();
  };
  window.addEventListener('wheel', cancelScrollGuardOutsidePanel, { passive: true, capture: true });
  window.addEventListener('touchstart', cancelScrollGuardOutsidePanel, { passive: true, capture: true });
  window.addEventListener(
    'keydown',
    (e) => {
      if (scrollGuardActive && SCROLL_KEYS.has(e.key) && !isEditableTarget(e.composedPath?.()[0] || e.target)) {
        cancelScrollGuard();
      }
    },
    { passive: true, capture: true }
  );

  let resizeUntrapRaf = 0;
  window.addEventListener('resize', () => {
    if (isDispatchingResize) return;
    updateViewingVideoClass();
    updatePanelWidthVar();
    if (activePanel && !resizeUntrapRaf) {
      resizeUntrapRaf = requestAnimationFrame(() => {
        resizeUntrapRaf = 0;
        if (activePanel) untrapAncestors(activePanel, true);
      });
    }
  });

  document.addEventListener(
    'click',
    (e) => {
      if (!(e.target instanceof Element) || !isWindowPlayerActive() || !e.isTrusted) return;

      if (activePanel?.contains(e.target)) {
        if (e.target.closest(CLOSE_BTN_SEL)) armScrollGuard(700);
        else if (e.target.closest(PANEL_TAB_SEL)) {
          armScrollGuard(1200);
          schedulePostOpenSync([120, 450, 900]);
        }
        return;
      }

      if (isNativeTranscriptButton(e.target)) {
        const openPanel = getActiveDockablePanel();
        if (openPanel) {
          if (isShowingTranscript(openPanel)) {
            e.preventDefault();
            e.stopPropagation();
            scrollToTopSmooth();
            return;
          }
          const tab = findTranscriptTab(openPanel);
          if (tab) {
            e.preventDefault();
            e.stopPropagation();
            switchToTranscriptTab(openPanel, tab, false);
            scrollToTopSmooth();
            return;
          }
        }
        schedulePostOpenSync([120, 400]);
        requestAnimationFrame(scrollToTopSmooth);
        return;
      }

      if (e.target.closest('.ytp-chapter-container')) {
        armScrollGuard(activePanel ? 600 : 1200);
        schedulePostOpenSync([120, 400]);
      }
    },
    true
  );

  function clearAsyncNavTimers() {
    clearTimeout(navFinishTimer);
    clearTimeout(popstateTimer);
    clearTimeout(expandDescTimer);
    for (const t of postOpenTimers) clearTimeout(t);
    postOpenTimers = [];
  }

  function onNavigateStart(e) {
    cancelScrollGuard();
    clearAsyncNavTimers();

    const targetUrl = extractTargetUrlFromNavEvent(e);
    if (!targetUrl) return;
    const targetRoute = parseWatchRoute(targetUrl.pathname, targetUrl.search);

    if (targetRoute.isWatch && userEnabled) {
      if (!isWatchPage || (targetRoute.videoId && targetRoute.videoId !== activeVideoId)) {
        activateWithCurtain(CONFIG.curtainNavMs);
      } else {
        clearWideCookie();
      }
    } else {
      endCurtain();
    }
  }

  function onNavigateFinish() {
    clearTimeout(popstateTimer);
    cachedPanels = null;

    const { videoId } = parseWatchRoute();
    const videoChanged = videoId !== activeVideoId;
    activeVideoId = videoId;

    syncWindowPlayerState();
    if (!isWatchPage) {
      syncDockState();
      return;
    }
    queueSync();

    const vidEl = document.querySelector('#movie_player video.html5-main-video');
    if (vidEl && !vidEl.paused && vidEl.readyState >= 2) requestAnimationFrame(endCurtain);

    if (videoChanged) {
      if (isWindowPlayerActive()) schedulePlayerResize(40);
      clearTimeout(navFinishTimer);
      navFinishTimer = setTimeout(() => {
        syncWindowPlayerState();
        queueSync();
      }, 250);
    }
  }

  window.addEventListener('yt-navigate-start', onNavigateStart);
  window.addEventListener('yt-navigate-finish', onNavigateFinish);
  window.addEventListener('yt-navigate-error', () => {
    endCurtain();
    syncWindowPlayerState();
    syncDockState();
  });
  window.addEventListener('popstate', () => {
    clearTimeout(popstateTimer);
    popstateTimer = setTimeout(onNavigateFinish, 350);
  });

  // Returns 0 = ignore, 1 = dock sync, 2 = window-state + dock sync
  function classifyMutations(mutations) {
    if (!isWatchPage) return 0;
    const needsButton = !controlBtn || !controlBtn.isConnected;
    const panels = getPanelsRoot();
    let result = 0;

    for (const m of mutations) {
      const target = m.target;
      if (!(target instanceof Element)) continue;

      if (m.type === 'attributes' && m.attributeName === 'player-unavailable') {
        return 2;
      }

      if (result) continue;

      if (panels && (target === panels || panels.contains(target))) {
        if (m.type === 'attributes') {
          if (
            target.tagName === PANEL_TAG ||
            m.attributeName === 'aria-selected' ||
            m.attributeName === 'aria-pressed' ||
            m.attributeName === 'selected'
          ) {
            result = 1;
          }
        } else if (
          target === panels ||
          target.tagName === PANEL_TAG ||
          (target.id === 'content' && target.parentElement?.tagName === PANEL_TAG) ||
          target.closest('#header, #subheader, ytd-transcript-search-box-renderer')
        ) {
          result = 1;
        } else if (activePanel && !panelHasTaggedInput && activePanel.contains(target)) {
          for (const n of m.addedNodes) {
            if (
              n instanceof Element &&
              (n.tagName === 'INPUT' ||
                n.tagName === 'TEXTAREA' ||
                n.getElementsByTagName('input').length > 0 ||
                n.getElementsByTagName('textarea').length > 0)
            ) {
              result = 1;
              break;
            }
          }
        }
        continue;
      }

      if (m.type === 'childList') {
        if (!panels && (/^(secondary|secondary-inner)$/.test(target.id) || /^YTD-WATCH-(FLEXY|GRID)$/.test(target.tagName))) {
          result = 1;
        } else if (
          needsButton &&
          (target.id === 'movie_player' || target.id === 'player-container' || target.closest('#movie_player'))
        ) {
          result = 1;
        }
      }
    }
    return result;
  }

  // --- 10. Boot Once DOM Is Ready ---
  function boot() {
    initResizer();
    updatePanelWidthVar();
    syncWindowPlayerState();
    if (root.classList.contains('ytfw-curtain')) armCurtainTimer(CONFIG.curtainBootMs);

    const observer = new MutationObserver((mutations) => {
      const level = classifyMutations(mutations);
      if (level === 2) syncWindowPlayerState();
      if (level) queueSync();
    });
    observer.observe(document.querySelector('ytd-page-manager') || document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'visibility',
        'hidden',
        'target-id',
        'data-target-id',
        'aria-selected',
        'aria-pressed',
        'selected',
        'player-unavailable'
      ]
    });

    queueSync();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
