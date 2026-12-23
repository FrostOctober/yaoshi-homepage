import { ItemView, Notice, Scope, TFile, setIcon, type WorkspaceLeaf } from 'obsidian';
import { VIEW_TYPE } from './constants';
import {
  ACTIVITY_GOAL,
  activityLevel,
  buildHeatmap,
  buildMonthCalendar,
  dayKey,
  parseDayKey,
  type ActivityDays,
  type CalendarCell,
  type HeatmapCell,
} from './activity';
import { searchNoteFromFile } from './notes';
import { palettesFor, pickStartingPaletteIndex, type Palette, type Tone } from './palettes';
import {
  mergeRanges,
  parseQuery,
  searchNotes,
  type Range,
  type SearchField,
  type SearchHit,
  type SearchNote,
} from './search';
import {
  clampInterval,
  pickWallpaperPaths,
  shuffleCopy,
  type ActivityView,
} from './settings-model';
import type VaultHomePlugin from './main';

const FIELD_LABEL: Record<SearchField, string> = {
  title: '位置',
  alias: '别名',
  heading: '小标题',
  path: '路径',
  tag: '标签',
};

const FIELD_ICON: Record<SearchField, string> = {
  title: 'file-text',
  alias: 'bookmark',
  heading: 'heading',
  path: 'folder',
  tag: 'hash',
};

export class VaultHomeView extends ItemView {
  private readonly plugin: VaultHomePlugin;
  private ready = false;

  private sceneEl!: HTMLElement;
  private stageEl!: HTMLElement;
  private heroEl!: HTMLElement;
  private identityEl!: HTMLElement;
  private rightEl!: HTMLElement;
  private nowEl!: HTMLElement;
  private nowDateEl!: HTMLElement;
  private nowTimeEl!: HTMLElement;
  private scrollHintEl!: HTMLButtonElement;
  private scrollHintLabelEl!: HTMLElement;
  private layers!: [HTMLElement, HTMLElement];
  private logoBtn!: HTMLButtonElement;
  private logoImg!: HTMLImageElement;
  private clockEl!: HTMLElement;
  private clockTextEl!: HTMLElement;
  private titleEl!: HTMLElement;
  private searchArea!: HTMLElement;
  private formEl!: HTMLFormElement;
  private inputEl!: HTMLInputElement;
  private clearBtn!: HTMLButtonElement;
  private submitBtn!: HTMLButtonElement;
  private resultsEl!: HTMLElement;
  private resultsListEl!: HTMLElement;
  private fulltextLabelEl!: HTMLElement;
  private fulltextBtn!: HTMLButtonElement;
  private bgToggleBtn!: HTMLButtonElement;
  private bgToggleIconEl!: HTMLElement;
  private trayToggleBtn!: HTMLButtonElement;
  private trayOpen = true;
  private modLabel = 'Ctrl';

  private activityEl!: HTMLElement;
  private activitySummaryEl!: HTMLElement;
  private activityPanelEls!: Record<ActivityView, HTMLElement>;
  private activityTabEls: Partial<Record<ActivityView, HTMLButtonElement>> = {};
  private selectedDayKey = '';
  private calendarMonth = new Date();
  private activityTodayKey = '';

  /** 0: only cover+name centred; 1: current centred layout; 2: split layout. */
  private stageIndex = 0;
  private stageTransitioning = false;
  private wheelLocked = false;
  private wheelIdleTimer: number | null = null;
  private stageAnimations: Animation[] = [];

  private clockTimer: number | null = null;
  private searchTimer: number | null = null;
  private bgTimer: number | null = null;
  private themeObserver: MutationObserver | null = null;
  private logoUsingFallback = false;

  private bgGeneration = 0;
  private bgSignature = '';
  private activeLayerIndex = -1;
  private bgKind: 'flow' | 'image' | null = null;
  private flowPalettes: readonly Palette[] = [];
  private paletteCursor = 0;
  private imageUrls: string[] = [];
  private imageCursor = -1;

  private notesCache: SearchNote[] | null = null;
  private hits: SearchHit[] = [];
  private resultEls: HTMLButtonElement[] = [];
  private activeIndex = 0;
  private resultsDismissed = false;
  private composing = false;

  constructor(leaf: WorkspaceLeaf, plugin: VaultHomePlugin) {
    super(leaf);
    this.plugin = plugin;
    this.navigation = false;
  }

  override getViewType(): string {
    return VIEW_TYPE;
  }

  override getDisplayText(): string {
    return '主页';
  }

  override getIcon(): string {
    return 'house';
  }

  override async onOpen(): Promise<void> {
    await super.onOpen();
    this.contentEl.empty();
    this.contentEl.addClass('vh-root');
    this.modLabel = /Mac|iPhone|iPad/i.test(navigator.platform) ? '⌘' : 'Ctrl';
    this.buildUi();
    this.ready = true;
    this.applyStage(this.plugin.settings.openingStage);
    this.updateClock();
    this.applySettings();
    this.clockTimer = window.setInterval(() => this.updateClock(), 1000);

    this.registerDomEvent(document, 'pointerdown', (evt) => this.onDocumentPointerDown(evt));
    this.registerDomEvent(document, 'keydown', (evt) => this.onGlobalKeyDown(evt), {
      capture: true,
    });

    // A view scope wins over the app-level keymap. This keeps Ctrl/⌘ + K and
    // Ctrl/⌘ + Enter working even though Obsidian binds Ctrl + K globally.
    this.scope = new Scope(this.app.scope);
    this.scope.register(['Mod'], 'K', (evt) => {
      evt.preventDefault();
      this.focusSearch();
      return false;
    });
    this.scope.register(['Mod'], 'Enter', (evt) => {
      if (!this.inputEl.value.trim()) return true;
      evt.preventDefault();
      void this.openFullTextSearch();
      return false;
    });

    // Switching back to the homepage tab should feel the same as opening it.
    this.registerEvent(
      this.app.workspace.on('active-leaf-change', (leaf) => {
        if (leaf !== this.leaf || !this.ready || !this.plugin.settings.focusSearchOnOpen) return;
        window.setTimeout(() => {
          // activeLeaf is a plain property. Do not use getLeaf(false) here:
          // it creates a fresh tab when the active leaf cannot navigate.
          if (this.ready && this.app.workspace.activeLeaf === this.leaf) this.focusSearch();
        }, 60);
      }),
    );

    // Search index invalidation. It is rebuilt lazily on the next query.
    const invalidateNotes = (): void => {
      this.notesCache = null;
    };
    this.registerEvent(this.app.metadataCache.on('changed', invalidateNotes));
    this.registerEvent(this.app.metadataCache.on('resolved', invalidateNotes));
    this.registerEvent(this.app.vault.on('create', invalidateNotes));
    this.registerEvent(this.app.vault.on('delete', invalidateNotes));
    this.registerEvent(this.app.vault.on('rename', invalidateNotes));

    const onWallpaperLibraryChanged = (): void => {
      if (
        this.ready &&
        this.plugin.settings.backgroundEnabled &&
        this.plugin.settings.backgroundMode === 'local'
      ) {
        this.startBackground(true);
      }
    };
    this.registerEvent(this.app.vault.on('create', onWallpaperLibraryChanged));
    this.registerEvent(this.app.vault.on('delete', onWallpaperLibraryChanged));
    this.registerEvent(this.app.vault.on('rename', onWallpaperLibraryChanged));

    this.themeObserver = new MutationObserver(() => {
      if (!this.ready) return;
      const nextTone = this.currentTone();
      if (this.sceneEl.getAttribute('data-vh-tone') !== nextTone) this.startBackground(false);
    });
    this.themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  }

  override async onClose(): Promise<void> {
    this.ready = false;
    if (this.clockTimer !== null) {
      window.clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    if (this.searchTimer !== null) {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    if (this.wheelIdleTimer !== null) {
      window.clearTimeout(this.wheelIdleTimer);
      this.wheelIdleTimer = null;
    }
    this.stageAnimations.forEach((animation) => animation.cancel());
    this.stageAnimations = [];
    this.stageTransitioning = false;
    this.stopBgTimer();
    this.bgGeneration += 1;
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    await super.onClose();
  }

  private buildUi(): void {
    const scene = this.contentEl.createDiv({ cls: 'vh-scene' });
    this.sceneEl = scene;
    scene.setAttribute('data-vh-tone', 'light');
    scene.setAttribute('data-vh-bg', 'flow');
    scene.setAttribute('data-vh-reduce-motion', 'false');
    scene.setAttribute('data-vh-act', '0');

    const layerA = scene.createDiv({ cls: 'vh-bg-layer', attr: { 'aria-hidden': 'true' } });
    const layerB = scene.createDiv({ cls: 'vh-bg-layer', attr: { 'aria-hidden': 'true' } });
    this.layers = [layerA, layerB];
    scene.createDiv({ cls: 'vh-grain', attr: { 'aria-hidden': 'true' } });
    scene.createDiv({ cls: 'vh-scrim', attr: { 'aria-hidden': 'true' } });

    const bgToggle = scene.createEl('button', {
      cls: 'vh-bg-toggle',
      attr: {
        type: 'button',
        'aria-pressed': 'true',
        'aria-label': '关闭背景',
        title: '关闭背景（变为纯色页面）',
      },
    });
    this.bgToggleBtn = bgToggle;
    this.bgToggleIconEl = bgToggle.createSpan({
      cls: 'vh-bg-toggle-icon',
      attr: { 'aria-hidden': 'true' },
    });
    this.registerDomEvent(bgToggle, 'click', (evt) => {
      evt.stopPropagation();
      this.toggleBackground();
    });

    const stage = scene.createDiv({ cls: 'vh-stage' });
    this.stageEl = stage;
    const hero = stage.createDiv({ cls: 'vh-hero' });
    this.heroEl = hero;
    const identity = hero.createDiv({ cls: 'vh-identity' });
    this.identityEl = identity;

    const logoBtn = identity.createEl('button', {
      cls: 'vh-logo-btn',
      attr: {
        type: 'button',
        title: '点击更换库图 · 也可以把图片拖到这里',
        'aria-label': '更换库图',
      },
    });
    this.logoBtn = logoBtn;
    const logoImg = logoBtn.createEl('img', {
      cls: 'vh-logo-img',
      attr: { alt: '库图', draggable: 'false' },
    });
    this.logoImg = logoImg;
    logoImg.draggable = false;
    logoImg.addEventListener('error', () => {
      if (this.logoUsingFallback) return;
      this.logoUsingFallback = true;
      logoImg.src = this.plugin.getFallbackLogoUrl();
    });
    const overlay = logoBtn.createSpan({ cls: 'vh-logo-overlay', attr: { 'aria-hidden': 'true' } });
    setIcon(overlay, 'image-plus');

    const clock = logoBtn.createSpan({ cls: 'vh-clock', attr: { title: '当前时间' } });
    this.clockEl = clock;
    this.clockTextEl = clock.createSpan({ cls: 'vh-clock-text' });

    this.registerDomEvent(logoBtn, 'click', () => {
      void this.pickLogoFromDevice();
    });
    this.registerDomEvent(logoBtn, 'dragover', (evt) => {
      if (!evt.dataTransfer) return;
      evt.preventDefault();
      evt.dataTransfer.dropEffect = 'copy';
      logoBtn.addClass('is-dragging');
    });
    this.registerDomEvent(logoBtn, 'dragleave', () => logoBtn.removeClass('is-dragging'));
    this.registerDomEvent(logoBtn, 'drop', (evt) => {
      evt.preventDefault();
      logoBtn.removeClass('is-dragging');
      const file = evt.dataTransfer?.files?.[0];
      if (file) void this.importDroppedLogo(file);
    });

    const title = identity.createEl('h1', { cls: 'vh-title', attr: { 'aria-live': 'polite' } });
    this.titleEl = title;

    const right = hero.createDiv({ cls: 'vh-right' });
    this.rightEl = right;
    this.nowEl = right.createDiv({
      cls: 'vh-now',
      attr: { 'aria-label': '当前日期和时间' },
    });
    this.nowDateEl = this.nowEl.createDiv({ cls: 'vh-now-date' });
    this.nowTimeEl = this.nowEl.createDiv({ cls: 'vh-now-time' });

    const area = right.createDiv({ cls: 'vh-search-area is-tray-open' });
    this.searchArea = area;
    this.trayOpen = true;
    const uid = Math.random().toString(36).slice(2, 9);
    const trayId = `vh-tray-${uid}`;

    const form = area.createEl('form', {
      cls: 'vh-search-shell',
      attr: { role: 'search', autocomplete: 'off' },
    });
    this.formEl = form;

    const searchMain = form.createDiv({ cls: 'vh-search-main' });

    const input = searchMain.createEl('input', {
      cls: 'vh-search-input',
      attr: {
        type: 'search',
        placeholder: '搜索笔记…',
        'aria-label': '搜索库中的笔记',
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
        enterkeyhint: 'search',
        role: 'combobox',
        'aria-autocomplete': 'list',
        'aria-expanded': 'false',
        'aria-keyshortcuts': 'Control+K Meta+K',
      },
    });
    this.inputEl = input;

    const clearBtn = searchMain.createEl('button', {
      cls: 'vh-clear-btn',
      attr: { type: 'button', 'aria-label': '清空查询', title: '清空查询 (Esc)' },
    });
    this.clearBtn = clearBtn;
    setIcon(clearBtn, 'x');

    const toolbar = form.createDiv({ cls: 'vh-search-toolbar' });
    const lead = toolbar.createDiv({ cls: 'vh-search-lead' });
    const trayToggle = lead.createEl('button', {
      cls: 'vh-tray-toggle',
      attr: {
        type: 'button',
        'aria-label': '显示或隐藏搜索筛选',
        'aria-expanded': 'true',
        'aria-controls': trayId,
        title: '显示或隐藏搜索筛选',
      },
    });
    this.trayToggleBtn = trayToggle;
    setIcon(trayToggle, 'plus');
    lead.createSpan({ cls: 'vh-search-mode', text: '即时搜索' });

    const actions = toolbar.createDiv({ cls: 'vh-search-actions' });
    actions.createSpan({ cls: 'vh-search-sort', text: '最相关' });
    const submitBtn = actions.createEl('button', {
      cls: 'vh-submit-btn',
      attr: { type: 'button', 'aria-label': '打开第一条结果', title: '打开第一条结果 (Enter)' },
    });
    this.submitBtn = submitBtn;
    submitBtn.disabled = true;
    setIcon(submitBtn, 'arrow-up');

    // A tucked strip of real query prefixes, modeled after Notion's connector tray.
    const tray = area.createDiv({
      cls: 'vh-search-tray',
      attr: { id: trayId, 'aria-label': '搜索筛选' },
    });
    tray.createSpan({ cls: 'vh-tray-label', text: '用字段缩小范围' });
    const trayChips = tray.createDiv({ cls: 'vh-tray-chips' });
    const chipDefinitions = [
      { prefix: 'tag:', label: '标签', color: 'tag', icon: 'hash' },
      { prefix: 'path:', label: '路径', color: 'path', icon: 'folder' },
      { prefix: 'title:', label: '标题', color: 'title', icon: 'heading' },
      { prefix: 'file:', label: '文件名', color: 'file', icon: 'file-text' },
    ];
    for (const chipDefinition of chipDefinitions) {
      const chip = trayChips.createEl('button', {
        cls: 'vh-tray-chip',
        attr: {
          type: 'button',
          title: `添加 ${chipDefinition.prefix} 按${chipDefinition.label}搜索`,
        },
      });
      const chipIcon = chip.createSpan({
        cls: `vh-tray-icon is-${chipDefinition.color}`,
        attr: { 'aria-hidden': 'true' },
      });
      setIcon(chipIcon, chipDefinition.icon);
      chip.createSpan({ cls: 'vh-tray-chip-label', text: chipDefinition.label });
      chip.addEventListener('click', () => this.applySearchPrefix(chipDefinition.prefix));
    }
    const trayClose = tray.createEl('button', {
      cls: 'vh-tray-close',
      attr: { type: 'button', 'aria-label': '收起搜索筛选', title: '收起搜索筛选' },
    });
    setIcon(trayClose, 'x');
    trayClose.addEventListener('click', () => {
      this.setTrayOpen(false);
      this.inputEl.focus({ preventScroll: true });
    });

    // The list is deliberately a popover: results never push the hero up or down.
    const results = area.createDiv({ cls: 'vh-results', attr: { 'aria-label': '搜索结果' } });
    this.resultsEl = results;
    const resultsList = results.createDiv({
      cls: 'vh-results-list',
      attr: { role: 'listbox', 'aria-label': '笔记结果' },
    });
    this.resultsListEl = resultsList;
    resultsList.id = `vh-results-${Math.random().toString(36).slice(2, 9)}`;
    input.setAttribute('aria-controls', resultsList.id);

    const fulltextBtn = results.createEl('button', {
      cls: 'vh-fulltext-btn',
      attr: {
        type: 'button',
        title: '用 Obsidian 核心搜索查找笔记全文 (Ctrl / ⌘ + Enter)',
      },
    });
    this.fulltextBtn = fulltextBtn;
    const ftIcon = fulltextBtn.createSpan({ cls: 'vh-fulltext-icon', attr: { 'aria-hidden': 'true' } });
    setIcon(ftIcon, 'text-search');
    this.fulltextLabelEl = fulltextBtn.createSpan({ cls: 'vh-fulltext-label' });
    fulltextBtn.createEl('kbd', {
      cls: 'vh-fulltext-kbd',
      text: `${this.modLabel} ↵`,
      attr: { 'aria-hidden': 'true' },
    });

    this.registerDomEvent(input, 'compositionstart', () => {
      this.composing = true;
    });
    this.registerDomEvent(input, 'compositionend', () => {
      this.composing = false;
      this.onSearchInput();
    });
    this.registerDomEvent(input, 'input', () => this.onSearchInput());
    this.registerDomEvent(input, 'keydown', (evt) => this.onInputKeyDown(evt));
    this.registerDomEvent(input, 'focus', () => {
      area.addClass('is-focused');
      if (this.inputEl.value.trim() && this.resultsDismissed) {
        this.resultsDismissed = false;
        this.runSearch();
      }
    });
    this.registerDomEvent(input, 'blur', () => area.removeClass('is-focused'));
    this.registerDomEvent(form, 'submit', (evt) => {
      evt.preventDefault();
      this.submitQuery();
    });
    this.registerDomEvent(trayToggle, 'click', () => {
      this.setTrayOpen(!this.trayOpen);
      this.inputEl.focus({ preventScroll: true });
    });
    this.registerDomEvent(clearBtn, 'click', () => this.clearQuery(true));
    this.registerDomEvent(submitBtn, 'click', () => this.submitQuery());
    this.registerDomEvent(fulltextBtn, 'click', () => {
      void this.openFullTextSearch();
    });

    this.buildActivityUi(hero);
    this.buildScrollHint(scene);
    this.registerDomEvent(scene, 'wheel', (evt) => this.onStageWheel(evt), {
      passive: false,
    });
  }

  // -------------------------------------------------------------------------
  // Three-stage cover: centred cover -> current layout -> split layout
  // -------------------------------------------------------------------------

  private buildScrollHint(scene: HTMLElement): void {
    const hint = scene.createEl('button', {
      cls: 'vh-scroll-hint',
      attr: { type: 'button', 'aria-label': '向下滚动查看搜索栏' },
    });
    this.scrollHintEl = hint;
    this.scrollHintLabelEl = hint.createSpan({ cls: 'vh-scroll-hint-label', text: '向下滚动' });
    const icon = hint.createSpan({ cls: 'vh-scroll-hint-icon', attr: { 'aria-hidden': 'true' } });
    setIcon(icon, 'chevron-down');
    this.registerDomEvent(hint, 'click', () => {
      if (this.stageTransitioning) return;
      void this.setStage(Math.min(2, this.stageIndex + 1), true);
    });
  }

  private updateScrollHint(): void {
    if (!this.scrollHintEl) return;
    const first = this.stageIndex === 0;
    this.scrollHintLabelEl.setText(first ? '向下滚动' : '继续向下滚动');
    this.scrollHintEl.setAttribute(
      'aria-label',
      first ? '向下滚动查看搜索栏' : '继续向下滚动查看分栏布局',
    );
  }

  private applyStage(next: number): void {
    this.stageIndex = next;
    this.sceneEl.setAttribute('data-vh-act', String(next));
    this.updateScrollHint();
  }

  /** Apply a changed opening-stage setting to an already mounted homepage. */
  jumpToOpeningStage(): void {
    if (!this.ready) return;
    if (this.wheelIdleTimer !== null) {
      window.clearTimeout(this.wheelIdleTimer);
      this.wheelIdleTimer = null;
    }
    this.stageAnimations.forEach((animation) => animation.cancel());
    this.stageAnimations = [];
    this.stageTransitioning = false;
    this.wheelLocked = false;
    this.stageEl.scrollTop = 0;
    this.applyStage(this.plugin.settings.openingStage);
  }

  private wheelOverNestedScroll(target: EventTarget | null, deltaY: number): boolean {
    let element = target instanceof Element ? target : null;
    while (element && element !== this.stageEl) {
      if (element instanceof HTMLElement && element.scrollHeight > element.clientHeight + 1) {
        const maxScroll = element.scrollHeight - element.clientHeight;
        if (
          (deltaY < 0 && element.scrollTop > 0) ||
          (deltaY > 0 && element.scrollTop < maxScroll - 1)
        ) {
          return true;
        }
      }
      element = element.parentElement;
    }
    return false;
  }

  private onStageWheel(evt: WheelEvent): void {
    if (!this.ready || evt.ctrlKey || evt.deltaY === 0) return;
    if (Math.abs(evt.deltaY) <= Math.abs(evt.deltaX)) return;
    const direction = Math.sign(evt.deltaY);
    const next = this.stageIndex + direction;
    if (next < 0 || next > 2) return;
    if (this.wheelOverNestedScroll(evt.target, evt.deltaY)) return;

    evt.preventDefault();
    if (this.wheelLocked || this.stageTransitioning) {
      this.armWheelAfterQuiet();
      return;
    }
    this.wheelLocked = true;
    void this.setStage(next, true).finally(() => this.armWheelAfterQuiet());
  }

  /** Wait for a gesture to go quiet; trackpad inertia should not skip a stage. */
  private armWheelAfterQuiet(): void {
    if (this.wheelIdleTimer !== null) window.clearTimeout(this.wheelIdleTimer);
    this.wheelIdleTimer = window.setTimeout(() => {
      this.wheelIdleTimer = null;
      if (!this.stageTransitioning) this.wheelLocked = false;
    }, 180);
  }

  private prefersReducedStageMotion(): boolean {
    return this.plugin.settings.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private trackStageAnimation(animation: Animation | null): Animation | null {
    if (animation) this.stageAnimations.push(animation);
    return animation;
  }

  private flipStageElement(
    element: HTMLElement,
    before: DOMRect,
    duration: number,
    delay = 0,
  ): Animation | null {
    const after = element.getBoundingClientRect();
    if (after.width <= 0 || after.height <= 0) return null;
    const computed = getComputedStyle(this.heroEl) as CSSStyleDeclaration & { zoom?: string };
    const zoom = Number.parseFloat(computed.zoom ?? '1') || 1;
    const dx = (before.left - after.left) / zoom;
    const dy = (before.top - after.top) / zoom;
    const scaleX = before.width / after.width;
    const scaleY = before.height / after.height;
    const moved = Math.abs(dx) >= 0.25 || Math.abs(dy) >= 0.25;
    const resized = Math.abs(scaleX - 1) >= 0.005 || Math.abs(scaleY - 1) >= 0.005;
    if (!moved && !resized) return null;
    const from = `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`;
    return this.trackStageAnimation(
      element.animate(
        [
          { transform: from, transformOrigin: 'top left' },
          { transform: 'translate(0px, 0px) scale(1, 1)', transformOrigin: 'top left' },
        ],
        {
          duration,
          delay,
          easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
          fill: 'both',
        },
      ),
    );
  }

  private fadeStageElementIn(
    element: HTMLElement,
    offsetY: number,
    duration: number,
    delay = 0,
  ): Animation | null {
    const targetOpacity = getComputedStyle(element).opacity;
    return this.trackStageAnimation(
      element.animate(
        [
          { opacity: '0', transform: `translateY(${offsetY}px)` },
          { opacity: targetOpacity, transform: 'translateY(0px)' },
        ],
        {
          duration,
          delay,
          easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
          fill: 'both',
        },
      ),
    );
  }

  private fadeStageElementOut(
    element: HTMLElement,
    offsetY: number,
    duration: number,
  ): Animation | null {
    const fromOpacity = getComputedStyle(element).opacity;
    return this.trackStageAnimation(
      element.animate(
        [
          { opacity: fromOpacity, transform: 'translateY(0px)' },
          { opacity: '0', transform: `translateY(${offsetY}px)` },
        ],
        { duration, easing: 'ease-in', fill: 'both' },
      ),
    );
  }

  private async waitForStageAnimations(animations: Array<Animation | null>): Promise<void> {
    await Promise.all(
      animations
        .filter((animation): animation is Animation => animation !== null)
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  }

  private async setStage(next: number, animate: boolean): Promise<void> {
    next = Math.max(0, Math.min(2, Math.round(next)));
    if (next === this.stageIndex || this.stageTransitioning) return;
    const previous = this.stageIndex;
    this.stageTransitioning = true;
    const local: Array<Animation | null> = [];
    try {
      if (!animate || this.prefersReducedStageMotion()) {
        this.applyStage(next);
        return;
      }

      if (previous === 0 && next === 1) {
        const beforeLogo = this.logoBtn.getBoundingClientRect();
        const beforeTitle = this.titleEl.getBoundingClientRect();
        this.applyStage(1);
        local.push(this.flipStageElement(this.logoBtn, beforeLogo, 900));
        local.push(this.flipStageElement(this.titleEl, beforeTitle, 900));
        local.push(this.fadeStageElementIn(this.searchArea, 24, 560, 380));
        local.push(this.fadeStageElementIn(this.activityEl, 24, 540, 430));
      } else if (previous === 1 && next === 0) {
        const beforeLogo = this.logoBtn.getBoundingClientRect();
        const beforeTitle = this.titleEl.getBoundingClientRect();
        const fadeOut = [
          this.fadeStageElementOut(this.searchArea, 16, 180),
          this.fadeStageElementOut(this.activityEl, 16, 180),
        ];
        local.push(...fadeOut);
        await this.waitForStageAnimations(fadeOut);
        this.applyStage(0);
        local.push(this.flipStageElement(this.logoBtn, beforeLogo, 900));
        local.push(this.flipStageElement(this.titleEl, beforeTitle, 900));
      } else if (previous === 1 && next === 2) {
        const beforeLogo = this.logoBtn.getBoundingClientRect();
        const beforeTitle = this.titleEl.getBoundingClientRect();
        const beforeSearch = this.searchArea.getBoundingClientRect();
        const beforeActivity = this.activityEl.getBoundingClientRect();
        this.applyStage(2);
        local.push(this.fadeStageElementIn(this.nowEl, -8, 360, 600));
        local.push(this.flipStageElement(this.logoBtn, beforeLogo, 840));
        local.push(this.flipStageElement(this.titleEl, beforeTitle, 840));
        local.push(this.flipStageElement(this.searchArea, beforeSearch, 760, 160));
        local.push(this.flipStageElement(this.activityEl, beforeActivity, 740, 240));
      } else if (previous === 2 && next === 1) {
        const fadeOutNow = this.fadeStageElementOut(this.nowEl, -8, 180);
        local.push(fadeOutNow);
        await this.waitForStageAnimations([fadeOutNow]);
        const beforeLogo = this.logoBtn.getBoundingClientRect();
        const beforeTitle = this.titleEl.getBoundingClientRect();
        const beforeSearch = this.searchArea.getBoundingClientRect();
        const beforeActivity = this.activityEl.getBoundingClientRect();
        this.applyStage(1);
        local.push(this.flipStageElement(this.logoBtn, beforeLogo, 840));
        local.push(this.flipStageElement(this.titleEl, beforeTitle, 840));
        local.push(this.flipStageElement(this.searchArea, beforeSearch, 760));
        local.push(this.flipStageElement(this.activityEl, beforeActivity, 740, 60));
      } else {
        this.applyStage(next);
        return;
      }

      await this.waitForStageAnimations(local);
    } finally {
      for (const animation of local) animation?.cancel();
      this.stageAnimations = this.stageAnimations.filter((animation) => !local.includes(animation));
      this.stageTransitioning = false;
    }
  }

  // -------------------------------------------------------------------------
  // Note activity: heatmap and month calendar share the same local history
  // -------------------------------------------------------------------------

  private buildActivityUi(hero: HTMLElement): void {
    const now = new Date();
    this.activityTodayKey = dayKey(now);
    this.selectedDayKey = this.activityTodayKey;
    this.calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1, 12);

    const section = hero.createEl('section', {
      cls: 'vh-activity',
      attr: { 'aria-label': '笔记活跃度' },
    });
    this.activityEl = section;
    const head = section.createDiv({ cls: 'vh-activity-head' });
    const mark = head.createSpan({ cls: 'vh-activity-mark', attr: { 'aria-hidden': 'true' } });
    setIcon(mark, 'flame');
    const heading = head.createDiv({ cls: 'vh-activity-heading' });
    heading.createSpan({ cls: 'vh-activity-title', text: '笔记活跃度' });
    this.activitySummaryEl = heading.createSpan({ cls: 'vh-activity-summary' });
    const switcher = head.createDiv({
      cls: 'vh-activity-switch',
      attr: { role: 'tablist', 'aria-label': '笔记活跃度视图' },
    });

    const uid = Math.random().toString(36).slice(2, 9);
    const panels: Partial<Record<ActivityView, HTMLElement>> = {};
    const definitions: Array<{ view: ActivityView; label: string; icon: string }> = [
      { view: 'heatmap', label: '热力图', icon: 'flame' },
      { view: 'calendar', label: '日历', icon: 'calendar-days' },
    ];
    for (const definition of definitions) {
      const tab = switcher.createEl('button', {
        cls: 'vh-activity-tab',
        attr: {
          type: 'button',
          role: 'tab',
          id: `vh-activity-tab-${definition.view}-${uid}`,
          'aria-selected': 'false',
          'aria-controls': `vh-activity-panel-${definition.view}-${uid}`,
        },
      });
      const icon = tab.createSpan({ cls: 'vh-activity-tab-icon', attr: { 'aria-hidden': 'true' } });
      setIcon(icon, definition.icon);
      tab.createSpan({ cls: 'vh-activity-tab-label', text: definition.label });
      tab.tabIndex = -1;
      tab.addEventListener('click', () => {
        void this.setActivityView(definition.view);
      });
      this.activityTabEls[definition.view] = tab;
      const panel = section.createDiv({
        cls: 'vh-activity-panel',
        attr: {
          id: `vh-activity-panel-${definition.view}-${uid}`,
          role: 'tabpanel',
          'aria-labelledby': `vh-activity-tab-${definition.view}-${uid}`,
        },
      });
      panels[definition.view] = panel;
    }
    this.activityPanelEls = panels as Record<ActivityView, HTMLElement>;
    this.refreshActivity();
  }

  private async setActivityView(view: ActivityView): Promise<void> {
    if (this.plugin.settings.activityView === view) {
      this.refreshActivity();
      return;
    }
    try {
      await this.plugin.updateSettings({ activityView: view });
    } catch (error) {
      this.plugin.reportError('切换活跃度视图失败', error);
    }
  }

  /** Called by the plugin when activity changes or settings are applied. */
  refreshActivity(): void {
    if (!this.ready || !this.activityEl) return;
    const now = new Date();
    const nextToday = dayKey(now);
    if (
      this.activityTodayKey &&
      nextToday !== this.activityTodayKey &&
      this.selectedDayKey === this.activityTodayKey
    ) {
      this.selectedDayKey = nextToday;
      this.calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1, 12);
    }
    this.activityTodayKey = nextToday;
    const view = this.plugin.settings.activityView;
    this.activityEl.setAttribute('data-view', view);
    for (const candidate of ['heatmap', 'calendar'] as const) {
      const tab = this.activityTabEls[candidate];
      if (!tab) continue;
      const active = candidate === view;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      this.activityPanelEls[candidate].hidden = !active;
    }
    if (view === 'heatmap') this.renderHeatmap();
    else this.renderCalendar();
  }

  private activityDays(): ActivityDays {
    return this.plugin.getActivityDays() as ActivityDays;
  }

  private dayLabel(date: Date): string {
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }

  private notePreview(notes: TFile[]): string {
    const names = notes.map((note) => note.basename);
    if (names.length > 5) return `${names.slice(0, 5).join('、')} 等 ${names.length} 篇`;
    return names.join('、');
  }

  private activityLegend(parent: HTMLElement, showGoal: boolean): void {
    const footer = parent.createDiv({ cls: 'vh-heatmap-footer' });
    const legend = footer.createDiv({ cls: 'vh-activity-legend', attr: { 'aria-hidden': 'true' } });
    legend.createSpan({ cls: 'vh-activity-legend-word', text: '少' });
    for (let level = 0; level <= ACTIVITY_GOAL; level += 1) {
      legend.createSpan({ cls: `vh-heat-swatch is-level-${level}` });
    }
    legend.createSpan({ cls: 'vh-activity-legend-word', text: '多' });
    if (showGoal) footer.createSpan({ cls: 'vh-activity-goal', text: '每天 4 篇为满格' });
  }

  private renderHeatmap(): void {
    const now = new Date();
    const weeks = buildHeatmap(now, this.activityDays());
    const flat = weeks.flat();
    const total = flat.reduce((sum, cell) => sum + cell.count, 0);
    // Douban-style title: just the year at the top-left. The nature of the
    // activity is exposed through the grid's accessible label and help note.
    this.activitySummaryEl.setText(String(now.getFullYear()));
    const panel = this.activityPanelEls.heatmap;
    panel.empty();

    const wrap = panel.createDiv({ cls: 'vh-heatmap-wrap' });
    const weekdays = wrap.createDiv({ cls: 'vh-heatmap-weekdays', attr: { 'aria-hidden': 'true' } });
    for (const label of ['日', '一', '二', '三', '四', '五', '六']) {
      weekdays.createSpan({ text: label });
    }
    const column = wrap.createDiv({ cls: 'vh-heatmap-column' });
    const months = column.createDiv({ cls: 'vh-heatmap-months', attr: { 'aria-hidden': 'true' } });
    const labels = new Map<number, string>();
    let previousMonth = '';
    weeks.forEach((week, index) => {
      const anchor = index === 0 ? now : week[0]?.date;
      if (!anchor) return;
      const monthId = `${anchor.getFullYear()}-${anchor.getMonth()}`;
      if (index === 0 || monthId !== previousMonth) {
        labels.set(index, `${anchor.getMonth() + 1}月`);
      }
      previousMonth = monthId;
    });
    for (let index = 0; index < weeks.length; index += 1) {
      months.createSpan({ text: labels.get(index) ?? '' });
    }

    const gridLabelId = `vh-heatmap-label-${Math.random().toString(36).slice(2, 9)}`;
    column.createSpan({
      cls: 'vh-visually-hidden',
      text: `最近半年每日笔记活跃度，共活跃 ${total} 次`,
      attr: { id: gridLabelId },
    });
    const grid = column.createDiv({
      cls: 'vh-heatmap',
      attr: { role: 'grid', 'aria-labelledby': gridLabelId },
    });
    for (const week of weeks) {
      for (const cell of week) grid.appendChild(this.createHeatmapCell(cell));
    }
    const footer = panel.createDiv({ cls: 'vh-heatmap-footer is-heatmap-only' });
    footer.createSpan({
      cls: 'vh-heat-help',
      text: '?',
      attr: {
        role: 'note',
        tabindex: '0',
        'aria-label': `活跃度图例：0 篇为空格，1、2、3 篇逐级加深，4 篇及以上为满格主题色。近半年共活跃 ${total} 次。`,
      },
    });
  }

  private createHeatmapCell(cell: HeatmapCell): HTMLElement {
    if (cell.isFuture) {
      const placeholder = document.createElement('span');
      placeholder.className = 'vh-heat-cell is-future';
      placeholder.setAttribute('aria-hidden', 'true');
      return placeholder;
    }
    const label = this.dayLabel(cell.date);
    const countText = cell.count > 0 ? `活跃 ${cell.count} 篇笔记` : '没有活跃笔记';
    const button = document.createElement('button');
    button.type = 'button';
    const selected = cell.key === this.selectedDayKey;
    button.className = `vh-heat-cell is-level-${cell.level}${selected ? ' is-selected' : ''}${
      cell.key === this.activityTodayKey ? ' is-today' : ''
    }`;
    button.setAttribute('aria-pressed', String(selected));
    // Give assistive tech the date/count without aria-label or title, which
    // Obsidian would otherwise turn into a hover bubble over the grid.
    const accessibleName = document.createElement('span');
    accessibleName.className = 'vh-visually-hidden';
    accessibleName.textContent = `${label}，${countText}${selected ? '，已选中' : ''}${
      cell.key === this.activityTodayKey ? '，今天' : ''
    }`;
    button.appendChild(accessibleName);
    button.addEventListener('click', () => {
      void this.openDayInCalendar(cell.key);
    });
    return button;
  }

  private async openDayInCalendar(key: string): Promise<void> {
    const date = parseDayKey(key);
    if (!date) return;
    this.selectedDayKey = key;
    this.calendarMonth = new Date(date.getFullYear(), date.getMonth(), 1, 12);
    await this.setActivityView('calendar');
  }

  private calendarButton(
    parent: HTMLElement,
    icon: string,
    label: string,
  ): HTMLButtonElement {
    const button = parent.createEl('button', {
      cls: 'vh-calendar-nav-btn',
      attr: { type: 'button', 'aria-label': label, title: label },
    });
    setIcon(button, icon);
    return button;
  }

  private renderCalendar(): void {
    const now = new Date();
    const year = this.calendarMonth.getFullYear();
    const month = this.calendarMonth.getMonth();
    const weeks = buildMonthCalendar(year, month, now, this.activityDays());
    const cells = weeks.flat();
    const monthTotal = cells
      .filter((cell) => cell.inMonth)
      .reduce((sum, cell) => sum + cell.count, 0);
    this.activitySummaryEl.setText(`${year}年${month + 1}月 · 活跃 ${monthTotal} 次`);
    const panel = this.activityPanelEls.calendar;
    panel.empty();

    const toolbar = panel.createDiv({ cls: 'vh-calendar-toolbar' });
    const nav = toolbar.createDiv({ cls: 'vh-calendar-nav' });
    const previous = this.calendarButton(nav, 'chevron-left', '上个月');
    previous.addEventListener('click', () => {
      this.calendarMonth = new Date(year, month - 1, 1, 12);
      this.selectedDayKey = dayKey(this.calendarMonth);
      this.refreshActivity();
    });
    nav.createDiv({
      cls: 'vh-calendar-month-title',
      text: `${year}年${month + 1}月`,
      attr: { 'aria-live': 'polite' },
    });
    const next = this.calendarButton(nav, 'chevron-right', '下个月');
    const canGoNext =
      year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth());
    next.disabled = !canGoNext;
    next.addEventListener('click', () => {
      if (!canGoNext) return;
      this.calendarMonth = new Date(year, month + 1, 1, 12);
      this.selectedDayKey = dayKey(this.calendarMonth);
      this.refreshActivity();
    });
    const todayButton = toolbar.createEl('button', {
      cls: 'vh-calendar-today-btn',
      text: '今天',
      attr: { type: 'button', title: '回到今天', 'aria-label': '回到今天' },
    });
    todayButton.addEventListener('click', () => {
      this.calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1, 12);
      this.selectedDayKey = this.activityTodayKey;
      this.refreshActivity();
    });

    const weekdays = panel.createDiv({ cls: 'vh-calendar-weekdays', attr: { 'aria-hidden': 'true' } });
    for (const label of ['一', '二', '三', '四', '五', '六', '日']) {
      weekdays.createSpan({ text: label });
    }
    const grid = panel.createDiv({
      cls: 'vh-calendar-grid',
      attr: { role: 'grid', 'aria-label': `${year}年${month + 1}月每日笔记活跃度` },
    });
    for (const cell of cells) grid.appendChild(this.createCalendarCell(cell));
    this.renderActivityDetails(panel);
    this.activityLegend(panel, false);
  }

  private createCalendarCell(cell: CalendarCell): HTMLElement {
    const notes = cell.count > 0 ? this.plugin.getActiveNotesForDay(cell.key) : [];
    const label = `${cell.date.getFullYear()}年${cell.date.getMonth() + 1}月${cell.day}日`;
    const countText = cell.count > 0 ? `活跃 ${cell.count} 篇笔记` : '没有活跃笔记';
    const button = document.createElement('button');
    button.type = 'button';
    const classes = ['vh-calendar-day', `is-level-${cell.level}`];
    if (!cell.inMonth) classes.push('is-outside');
    if (cell.isToday) classes.push('is-today');
    if (cell.isFuture) classes.push('is-future');
    if (cell.key === this.selectedDayKey) classes.push('is-selected');
    button.className = classes.join(' ');
    button.setAttribute('aria-label', `${label}，${countText}`);
    button.setAttribute('aria-pressed', String(cell.key === this.selectedDayKey));
    let title = `${cell.date.getMonth() + 1}月${cell.day}日 · ${countText}`;
    if (cell.isToday) title += ' · 今天';
    if (notes.length > 0) title += `\n${this.notePreview(notes)}`;
    button.title = title;
    button.createSpan({ cls: 'vh-calendar-day-number', text: String(cell.day) });
    if (cell.count > 0) {
      button.createSpan({ cls: 'vh-calendar-day-count', text: `${cell.count} 篇` });
    }
    button.addEventListener('click', () => {
      const date = parseDayKey(cell.key);
      if (!date) return;
      this.selectedDayKey = cell.key;
      if (!cell.inMonth) this.calendarMonth = new Date(date.getFullYear(), date.getMonth(), 1, 12);
      this.refreshActivity();
    });
    return button;
  }

  private renderActivityDetails(parent: HTMLElement): void {
    const date = parseDayKey(this.selectedDayKey) ?? new Date();
    const notes = this.plugin.getActiveNotesForDay(this.selectedDayKey);
    const details = parent.createDiv({ cls: 'vh-activity-details', attr: { 'aria-live': 'polite' } });
    const head = details.createDiv({ cls: 'vh-activity-detail-head' });
    const weekday = ['日', '一', '二', '三', '四', '五', '六'][date.getDay()];
    head.createSpan({
      cls: 'vh-activity-detail-date',
      text: `${date.getMonth() + 1}月${date.getDate()}日 · 周${weekday}${
        this.selectedDayKey === this.activityTodayKey ? ' · 今天' : ''
      }`,
    });
    head.createSpan({
      cls: `vh-activity-detail-count${notes.length === 0 ? ' is-empty' : ''}`,
      text: notes.length > 0 ? `活跃 ${notes.length} 篇` : '没有活跃笔记',
    });
    if (notes.length === 0) {
      details.createDiv({ cls: 'vh-activity-empty', text: '这一天没有新建或修改过的 Markdown 笔记。' });
      return;
    }
    const list = details.createEl('ul', { cls: 'vh-activity-note-list' });
    for (const note of notes) {
      const item = list.createEl('li', { cls: 'vh-activity-note' });
      const icon = item.createSpan({ cls: 'vh-activity-note-icon', attr: { 'aria-hidden': 'true' } });
      setIcon(icon, 'file-text');
      const copy = item.createDiv({ cls: 'vh-activity-note-copy' });
      copy.createSpan({ cls: 'vh-activity-note-title', text: note.basename });
      copy.createSpan({ cls: 'vh-activity-note-path', text: note.path });
    }
  }

  applySettings(): void {
    if (!this.ready) return;
    this.refreshIdentity();
    this.sceneEl.setAttribute('data-vh-reduce-motion', String(this.plugin.settings.reduceMotion));
    this.clockEl.hidden = !this.plugin.settings.showClock;
    this.refreshBackgroundToggle();
    this.updateClock();
    this.refreshActivity();
    this.startBackground(false);
  }

  private refreshBackgroundToggle(): void {
    const enabled = this.plugin.settings.backgroundEnabled;
    this.bgToggleBtn.setAttribute('aria-pressed', String(enabled));
    this.bgToggleBtn.setAttribute('aria-label', enabled ? '关闭背景' : '开启背景');
    this.bgToggleBtn.setAttribute(
      'title',
      enabled ? '关闭背景（变为纯色页面）' : '开启背景',
    );
    setIcon(this.bgToggleIconEl, enabled ? 'image' : 'image-off');
  }

  private toggleBackground(): void {
    const next = !this.plugin.settings.backgroundEnabled;
    void this.plugin
      .updateSettings({ backgroundEnabled: next })
      .catch((error) => this.plugin.reportError('切换背景失败', error));
  }

  refreshIdentity(): void {
    if (!this.ready) return;
    const title = this.plugin.getHomeTitle();
    this.titleEl.setText(title);
    this.titleEl.setAttribute('title', title);
    const resolved = this.plugin.resolveVaultImageUrl();
    this.logoUsingFallback = resolved.isFallback;
    this.logoImg.src = resolved.url;
    this.logoImg.alt = `${title} 的库图`;
    this.logoBtn.setAttribute('aria-label', `更换库图 · 当前：${resolved.label}`);
    this.logoBtn.setAttribute('title', `当前库图：${resolved.label}\n点击更换，或把图片拖到这里`);
  }

  private updateClock(): void {
    const now = new Date();
    const text = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    this.clockTextEl.setText(text);
    this.clockEl.setAttribute('aria-label', `当前时间 ${text}`);
    const dateText = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 · 星期${
      ['日', '一', '二', '三', '四', '五', '六'][now.getDay()]
    }`;
    this.nowDateEl.setText(dateText);
    this.nowTimeEl.setText(text);
    this.nowEl.setAttribute('aria-label', `当前日期和时间：${dateText} ${text}`);
    if (this.ready && dayKey(now) !== this.activityTodayKey) this.refreshActivity();
  }

  private async pickLogoFromDevice(): Promise<void> {
    try {
      const path = await this.plugin.pickAndImportVaultImage();
      if (!path) return;
      await this.plugin.updateSettings({ vaultImage: path });
      new Notice('库图已保存到插件文件夹。');
    } catch (error) {
      this.plugin.reportError('更换库图失败', error);
    }
  }

  private async importDroppedLogo(file: File): Promise<void> {
    try {
      const path = await this.plugin.importImageFile(file);
      await this.plugin.updateSettings({ vaultImage: path });
      new Notice('库图已保存到插件文件夹。');
    } catch (error) {
      this.plugin.reportError('更换库图失败', error);
    }
  }

  // ---------------------------------------------------------------------------
  // Living background
  // ---------------------------------------------------------------------------

  private currentTone(): Tone {
    return document.body.classList.contains('theme-dark') ? 'dark' : 'light';
  }

  private stopBgTimer(): void {
    if (this.bgTimer !== null) {
      window.clearInterval(this.bgTimer);
      this.bgTimer = null;
    }
  }

  private clearActiveLayers(): void {
    for (const layer of this.layers) {
      layer.classList.remove('is-active', 'is-image');
      layer.removeAttribute('style');
      layer.removeAttribute('data-vh-kind');
      layer.removeAttribute('data-vh-palette');
    }
    this.activeLayerIndex = -1;
    this.sceneEl.removeAttribute('data-vh-palette');
    this.sceneEl.style.removeProperty('--vh-accent');
  }

  private startBackground(force: boolean): void {
    if (!this.ready) return;
    const settings = this.plugin.settings;
    const tone = this.currentTone();
    this.sceneEl.setAttribute('data-vh-tone', tone);
    const signature = [
      tone,
      settings.backgroundEnabled ? 'background-on' : 'background-off',
      settings.backgroundMode,
      clampInterval(settings.backgroundInterval),
      settings.backgroundMode === 'local' ? settings.wallpaperFolder : '',
      settings.backgroundMode !== 'flow' && settings.wallpaperShuffle ? '1' : '0',
    ].join('|');
    if (!force && signature === this.bgSignature) return;

    this.bgSignature = signature;
    const generation = (this.bgGeneration += 1);
    this.stopBgTimer();
    this.clearActiveLayers();

    if (!settings.backgroundEnabled) {
      this.bgKind = null;
      this.sceneEl.setAttribute('data-vh-bg', 'off');
      this.sceneEl.removeAttribute('data-vh-palette');
      this.sceneEl.removeAttribute('data-vh-image');
      return;
    }

    if (settings.backgroundMode === 'local') {
      const excluded = settings.vaultImage &&
        !/^https?:\/\//i.test(settings.vaultImage) &&
        !this.plugin.isPluginStoredImage(settings.vaultImage)
        ? [settings.vaultImage.replace(/\\/g, '/').replace(/^\/+/, '')]
        : [];
      const files = pickWallpaperPaths(this.app.vault.getFiles(), settings.wallpaperFolder, excluded);
      const urls = files.map((file) => this.app.vault.getResourcePath(file));
      if (urls.length > 0) {
        this.startImageCycle(urls, settings.wallpaperShuffle);
      } else {
        this.startFlowCycle(tone);
        new Notice('没有找到可轮播的图片，已暂用内置流光背景。');
      }
      return;
    }

    if (settings.backgroundMode === 'bing') {
      const cached = this.plugin.getCachedBingWallpapers();
      if (cached.length > 0) {
        this.startImageCycle(cached, settings.wallpaperShuffle);
        return;
      }
      // Stay alive with the offline background while the online list is on its way.
      this.startFlowCycle(tone);
      void this.plugin
        .getBingWallpapers()
        .then((urls) => {
          if (generation !== this.bgGeneration || !this.ready) return;
          if (this.plugin.settings.backgroundMode !== 'bing') return;
          this.startImageCycle(urls, this.plugin.settings.wallpaperShuffle);
        })
        .catch((error) => {
          if (generation !== this.bgGeneration || !this.ready) return;
          console.warn('[曜石主页] Bing wallpaper fetch failed', error);
          new Notice('未能获取每日壁纸，已使用内置流光背景。');
        });
      return;
    }

    this.startFlowCycle(tone);
  }

  private startFlowCycle(tone: Tone): void {
    this.stopBgTimer();
    this.bgKind = 'flow';
    this.sceneEl.setAttribute('data-vh-bg', 'flow');
    this.sceneEl.removeAttribute('data-vh-image');
    this.flowPalettes = palettesFor(tone);
    this.paletteCursor = pickStartingPaletteIndex(new Date().getHours(), this.flowPalettes.length);
    const first = this.flowPalettes[this.paletteCursor];
    if (!first) return;
    this.showFlowPalette(first);

    const intervalMs = clampInterval(this.plugin.settings.backgroundInterval) * 1000;
    this.bgTimer = window.setInterval(() => {
      if (this.bgKind !== 'flow' || document.hidden || this.flowPalettes.length < 2) return;
      this.paletteCursor = (this.paletteCursor + 1) % this.flowPalettes.length;
      const next = this.flowPalettes[this.paletteCursor];
      if (next) this.showFlowPalette(next);
    }, intervalMs);
  }

  private showFlowPalette(palette: Palette): void {
    const nextIndex = this.activeLayerIndex === -1 ? 0 : (this.activeLayerIndex + 1) % 2;
    const target = this.layers[nextIndex];
    const previous = this.layers[this.activeLayerIndex];
    if (!target) return;
    target.classList.remove('is-image');
    target.style.backgroundImage = '';
    target.style.setProperty('--vh-base', palette.base);
    target.style.setProperty('--vh-base2', palette.base2);
    target.style.setProperty('--vh-c1', palette.c1);
    target.style.setProperty('--vh-c2', palette.c2);
    target.style.setProperty('--vh-c3', palette.c3);
    target.setAttribute('data-vh-kind', 'flow');
    target.setAttribute('data-vh-palette', palette.id);
    this.sceneEl.style.setProperty('--vh-accent', palette.accent);
    this.sceneEl.setAttribute('data-vh-palette', palette.id);
    this.sceneEl.setAttribute('data-vh-bg', 'flow');

    // Commit the new layer at opacity 0 first so its fade-in is always animated.
    void target.offsetWidth;
    target.classList.add('is-active');
    previous?.classList.remove('is-active');
    this.activeLayerIndex = nextIndex;
  }

  private startImageCycle(urls: readonly string[], shuffle: boolean): void {
    if (urls.length === 0) return;
    this.stopBgTimer();
    this.bgKind = 'image';
    this.imageUrls = shuffle ? shuffleCopy(urls) : [...urls];
    this.imageCursor = -1;
    this.sceneEl.setAttribute('data-vh-bg', 'image');
    this.sceneEl.removeAttribute('data-vh-palette');
    this.sceneEl.style.removeProperty('--vh-accent');
    this.showNextImage();

    if (this.imageUrls.length > 1) {
      const intervalMs = clampInterval(this.plugin.settings.backgroundInterval) * 1000;
      this.bgTimer = window.setInterval(() => {
        if (this.bgKind !== 'image' || document.hidden) return;
        this.showNextImage();
      }, intervalMs);
    }
  }

  private showNextImage(): void {
    if (this.imageUrls.length === 0) return;
    this.imageCursor = (this.imageCursor + 1) % this.imageUrls.length;
    const url = this.imageUrls[this.imageCursor];
    if (!url) return;
    this.showImageLayer(url);
    this.sceneEl.setAttribute('data-vh-image', String(this.imageCursor + 1));
  }

  private showImageLayer(url: string): void {
    const nextIndex = this.activeLayerIndex === -1 ? 0 : (this.activeLayerIndex + 1) % 2;
    const target = this.layers[nextIndex];
    const previous = this.layers[this.activeLayerIndex];
    if (!target) return;
    const escaped = url.replace(/["\\\n\r]/g, (character) => `\\${character}`);
    target.style.backgroundImage = `url("${escaped}")`;
    target.classList.add('is-image');
    target.setAttribute('data-vh-kind', 'image');
    target.removeAttribute('data-vh-palette');
    this.sceneEl.setAttribute('data-vh-bg', 'image');

    void target.offsetWidth;
    target.classList.add('is-active');
    previous?.classList.remove('is-active');
    this.activeLayerIndex = nextIndex;
  }

  cycleBackgroundNow(): void {
    if (!this.ready) return;
    if (this.bgKind === 'flow' && this.flowPalettes.length > 1) {
      this.paletteCursor = (this.paletteCursor + 1) % this.flowPalettes.length;
      const next = this.flowPalettes[this.paletteCursor];
      if (next) this.showFlowPalette(next);
      return;
    }
    if (this.bgKind === 'image' && this.imageUrls.length > 1) this.showNextImage();
  }

  // ---------------------------------------------------------------------------
  // Query bar
  // ---------------------------------------------------------------------------

  focusSearch(): void {
    if (!this.ready) return;
    this.resultsDismissed = false;
    this.inputEl.focus({ preventScroll: true });
    this.inputEl.select();
    if (this.inputEl.value.trim()) this.runSearch();
  }

  private setTrayOpen(open: boolean): void {
    this.trayOpen = open;
    this.searchArea.classList.toggle('is-tray-open', open);
    this.trayToggleBtn.setAttribute('aria-expanded', String(open));
    this.trayToggleBtn.setAttribute('aria-label', open ? '收起搜索筛选' : '显示搜索筛选');
    this.trayToggleBtn.setAttribute('title', open ? '收起搜索筛选' : '显示搜索筛选');
  }

  private applySearchPrefix(prefix: string): void {
    const current = this.inputEl.value.trimStart();
    const alreadyPrefixed = current.toLocaleLowerCase().startsWith(prefix);
    if (!alreadyPrefixed) this.inputEl.value = `${prefix}${current}`;
    const caret = Math.min(prefix.length, this.inputEl.value.length);
    this.inputEl.focus({ preventScroll: true });
    this.inputEl.setSelectionRange(caret, this.inputEl.value.length);
    this.onSearchInput();
  }

  private getSearchNotes(): SearchNote[] {
    if (!this.notesCache) {
      this.notesCache = this.app.vault
        .getMarkdownFiles()
        .map((file) => searchNoteFromFile(file, this.app.metadataCache.getFileCache(file)));
    }
    return this.notesCache;
  }

  private updateQueryState(): void {
    const raw = this.inputEl.value;
    const hasText = raw.length > 0;
    const hasQuery = parseQuery(raw).length > 0;
    this.searchArea.classList.toggle('has-query', hasText);
    this.submitBtn.disabled = !hasQuery;
    if (!hasQuery) {
      if (this.searchTimer !== null) {
        window.clearTimeout(this.searchTimer);
        this.searchTimer = null;
      }
      this.hits = [];
      this.resultEls = [];
      this.activeIndex = 0;
      this.resultsDismissed = false;
      this.resultsListEl.empty();
      this.closeResults();
    }
  }

  private onSearchInput(): void {
    if (this.composing) return;
    this.updateQueryState();
    const query = this.inputEl.value.trim();
    if (!query) return;
    this.resultsDismissed = false;
    if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
    this.searchTimer = window.setTimeout(() => {
      this.searchTimer = null;
      if (this.inputEl.value.trim()) this.runSearch();
    }, 55);
  }

  private runSearch(): void {
    if (this.searchTimer !== null) {
      window.clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    const query = this.inputEl.value.trim();
    if (!query || parseQuery(query).length === 0) {
      this.hits = [];
      this.resultEls = [];
      this.activeIndex = 0;
      this.resultsListEl.empty();
      this.closeResults();
      return;
    }
    this.hits = searchNotes(query, this.getSearchNotes(), 8);
    this.activeIndex = 0;
    this.resultsDismissed = false;
    this.renderResults(query);
    this.openResults();
  }

  private openResults(): void {
    this.searchArea.classList.add('is-results-open');
    this.inputEl.setAttribute('aria-expanded', 'true');
    this.updateActiveResult(false);
  }

  private closeResults(): void {
    this.searchArea.classList.remove('is-results-open');
    this.inputEl.setAttribute('aria-expanded', 'false');
    this.inputEl.removeAttribute('aria-activedescendant');
  }

  private renderResults(query: string): void {
    this.resultsListEl.empty();
    this.resultEls = [];

    if (this.hits.length === 0) {
      const empty = this.resultsListEl.createDiv({ cls: 'vh-results-empty' });
      empty.createDiv({ cls: 'vh-results-empty-title', text: '没有找到匹配的笔记' });
      empty.createDiv({
        cls: 'vh-results-empty-hint',
        text: '换个关键词试试；也可以在全文里继续查找。',
      });
    } else {
      for (const [index, hit] of this.hits.entries()) {
        this.resultEls.push(this.createResultElement(hit, index));
      }
    }

    const short = query.length > 22 ? `${query.slice(0, 22)}…` : query;
    this.fulltextLabelEl.setText(`在全文搜索中查找 “${short}”`);
    this.fulltextBtn.setAttribute(
      'title',
      `用 Obsidian 核心搜索查找「${query}」的全文（${this.modLabel} + Enter）`,
    );
  }

  private createResultElement(hit: SearchHit, index: number): HTMLButtonElement {
    const item = this.resultsListEl.createEl('button', {
      cls: 'vh-result',
      attr: {
        type: 'button',
        role: 'option',
        'aria-selected': index === this.activeIndex ? 'true' : 'false',
        id: `${this.resultsListEl.id}-option-${index}`,
      },
    });
    item.tabIndex = -1;

    const iconEl = item.createSpan({ cls: 'vh-result-icon', attr: { 'aria-hidden': 'true' } });
    setIcon(iconEl, FIELD_ICON[hit.field]);

    const main = item.createDiv({ cls: 'vh-result-main' });
    const titleEl = main.createDiv({ cls: 'vh-result-title' });
    this.appendHighlighted(titleEl, hit.title, hit.titleRanges);
    const metaEl = main.createDiv({ cls: 'vh-result-meta' });
    metaEl.createSpan({ cls: 'vh-result-kind', text: FIELD_LABEL[hit.field] });
    metaEl.createSpan({ cls: 'vh-result-dot', text: '·' });
    metaEl.createSpan({ cls: 'vh-result-context', text: hit.context });

    const hint = item.createSpan({ cls: 'vh-result-open', attr: { 'aria-hidden': 'true' } });
    setIcon(hint, 'corner-down-left');

    // Keep keyboard focus in the query input while the pointer picks a result.
    item.addEventListener('pointerdown', (evt) => evt.preventDefault());
    item.addEventListener('pointerenter', () => this.setActive(index, false));
    item.addEventListener('click', (evt) => {
      void this.openHit(index, evt);
    });
    return item;
  }

  private appendHighlighted(container: HTMLElement, text: string, ranges: readonly Range[]): void {
    const merged = mergeRanges(ranges);
    if (merged.length === 0) {
      container.setText(text);
      return;
    }
    let cursor = 0;
    for (const [rawStart, rawEnd] of merged) {
      const start = Math.max(0, Math.min(text.length, rawStart));
      const end = Math.max(start, Math.min(text.length, rawEnd));
      if (start > cursor) container.appendText(text.slice(cursor, start));
      if (end > start) container.createEl('mark', { text: text.slice(start, end) });
      cursor = Math.max(cursor, end);
    }
    if (cursor < text.length) container.appendText(text.slice(cursor));
  }

  private setActive(index: number, scroll: boolean): void {
    if (this.hits.length === 0) return;
    this.activeIndex = ((index % this.hits.length) + this.hits.length) % this.hits.length;
    this.updateActiveResult(scroll);
  }

  private updateActiveResult(scroll: boolean): void {
    for (const [index, element] of this.resultEls.entries()) {
      const selected = index === this.activeIndex;
      element.classList.toggle('is-active', selected);
      element.setAttribute('aria-selected', selected ? 'true' : 'false');
    }
    const active = this.resultEls[this.activeIndex];
    if (active) {
      this.inputEl.setAttribute('aria-activedescendant', active.id);
      if (scroll) active.scrollIntoView({ block: 'nearest' });
    } else {
      this.inputEl.removeAttribute('aria-activedescendant');
    }
  }

  private moveActive(delta: number): void {
    if (!this.searchArea.classList.contains('is-results-open') || this.hits.length === 0) {
      this.runSearch();
      return;
    }
    this.setActive(this.activeIndex + delta, true);
  }

  private onInputKeyDown(evt: KeyboardEvent): void {
    if (evt.isComposing || this.composing || evt.keyCode === 229) return;
    switch (evt.key) {
      case 'ArrowDown':
        evt.preventDefault();
        this.moveActive(1);
        break;
      case 'ArrowUp':
        evt.preventDefault();
        this.moveActive(-1);
        break;
      case 'Enter': {
        evt.preventDefault();
        const query = this.inputEl.value.trim();
        if (!query || parseQuery(query).length === 0) return;
        if (evt.ctrlKey || evt.metaKey) {
          void this.openFullTextSearch();
          return;
        }
        if (!this.searchArea.classList.contains('is-results-open')) this.runSearch();
        if (this.hits.length > 0) {
          void this.openHit(this.activeIndex, evt);
        } else {
          void this.openFullTextSearch();
        }
        break;
      }
      case 'Escape': {
        evt.preventDefault();
        if (this.searchArea.classList.contains('is-results-open')) {
          this.resultsDismissed = true;
          this.closeResults();
        } else if (this.inputEl.value.length > 0) {
          this.clearQuery(true);
        }
        break;
      }
      default:
        break;
    }
  }

  private submitQuery(): void {
    const query = this.inputEl.value.trim();
    if (!query || parseQuery(query).length === 0) {
      this.inputEl.focus({ preventScroll: true });
      return;
    }
    if (!this.searchArea.classList.contains('is-results-open')) this.runSearch();
    if (this.hits.length > 0) {
      void this.openHit(this.activeIndex);
    } else {
      void this.openFullTextSearch();
    }
  }

  private clearQuery(refocus: boolean): void {
    this.inputEl.value = '';
    this.updateQueryState();
    if (refocus) this.inputEl.focus({ preventScroll: true });
  }

  private onDocumentPointerDown(evt: PointerEvent): void {
    if (!this.ready) return;
    const target = evt.target;
    if (target instanceof Node && this.searchArea.contains(target)) return;
    if (this.searchArea.classList.contains('is-results-open')) {
      this.resultsDismissed = true;
      this.closeResults();
    }
  }

  private onGlobalKeyDown(evt: KeyboardEvent): void {
    if (!this.ready) return;
    if (this.app.workspace.getActiveViewOfType(VaultHomeView) !== this) return;
    const mod = evt.ctrlKey || evt.metaKey;
    if (mod && !evt.altKey && !evt.shiftKey && evt.key.toLowerCase() === 'k') {
      evt.preventDefault();
      evt.stopPropagation();
      this.focusSearch();
    }
  }

  private async openHit(index: number, evt?: MouseEvent | KeyboardEvent): Promise<void> {
    const hit = this.hits[index];
    if (!hit) return;
    const file = this.app.vault.getAbstractFileByPath(hit.path);
    if (!(file instanceof TFile)) {
      new Notice('找不到这篇笔记，它可能已经被移动或删除。');
      this.notesCache = null;
      this.runSearch();
      return;
    }
    const mouse = evt instanceof MouseEvent ? evt : null;
    const inNewTab = Boolean(
      evt && (evt.ctrlKey || evt.metaKey || evt.altKey || mouse?.button === 1),
    );
    this.closeResults();
    if (inNewTab) {
      const target = this.app.workspace.getLeaf('tab');
      await target.openFile(file, { active: true });
      await this.app.workspace.revealLeaf(target);
    } else {
      await this.leaf.openFile(file, { active: true });
    }
  }

  private async openFullTextSearch(): Promise<void> {
    const query = this.inputEl.value.trim();
    if (!query) {
      this.focusSearch();
      return;
    }

    type GlobalSearchPlugin = { openGlobalSearch?: (query: string) => void };
    const internal = (
      this.app as unknown as {
        internalPlugins?: { getEnabledPluginById?: (id: string) => unknown };
      }
    ).internalPlugins;
    const core = internal?.getEnabledPluginById?.('global-search') as GlobalSearchPlugin | null;
    if (core && typeof core.openGlobalSearch === 'function') {
      this.resultsDismissed = true;
      this.closeResults();
      core.openGlobalSearch(query);
      return;
    }

    // Fallback for unusual builds: ask the command system, then seed the search leaf state.
    const commandApi = (
      this.app as unknown as {
        commands?: {
          commands?: Record<string, unknown>;
          executeCommandById?: (id: string) => boolean | Promise<boolean>;
        };
      }
    ).commands;
    if (commandApi?.commands?.['global-search:open'] && commandApi.executeCommandById) {
      await commandApi.executeCommandById('global-search:open');
      const leaf = this.app.workspace.getLeavesOfType('search')[0];
      if (leaf) {
        await this.app.workspace.revealLeaf(leaf);
        await leaf.loadIfDeferred();
        const view = leaf.view as unknown as { setQuery?: (q: string) => void };
        if (typeof view.setQuery === 'function') {
          view.setQuery(query);
          this.resultsDismissed = true;
          this.closeResults();
          return;
        }
        const state = leaf.getViewState();
        await leaf.setViewState({
          ...state,
          state: { ...(state.state ?? {}), query },
        });
        this.resultsDismissed = true;
        this.closeResults();
        return;
      }
    }
    new Notice('没有找到可用的全文搜索，请在“核心插件”中启用“搜索”。');
  }
}
