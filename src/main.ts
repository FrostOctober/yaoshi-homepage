import {
  Notice,
  Plugin,
  TFile,
  normalizePath,
  requestUrl,
  setIcon,
  type TAbstractFile,
} from 'obsidian';
import { BING_ARCHIVE_URL, parseBingWallpapers } from './bing';
import {
  addActiveNote,
  dayKey,
  removeActiveNote,
  renameActiveNote,
  sanitizeActivityDays,
  type ActivityDays,
} from './activity';
import {
  FALLBACK_IMAGE_REL,
  MAX_IMAGE_BYTES,
  PLUGIN_ID,
  VIEW_TYPE,
} from './constants';
import {
  makePluginAssetReference,
  parsePluginAssetReference,
  PLUGIN_ASSET_FOLDER,
} from './cover-store';
import {
  IMAGE_EXTENSIONS,
  isImagePath,
  sanitizeSettings,
  type VaultHomeSettings,
} from './settings-model';
import { VaultHomeSettingTab } from './settings-tab';
import { VaultHomeView } from './view';

export interface ResolvedHomeImage {
  url: string;
  label: string;
  isFallback: boolean;
}

interface BingCache {
  fetchedAt: number;
  urls: string[];
}

export default class VaultHomePlugin extends Plugin {
  declare settings: VaultHomeSettings;
  private settingTab!: VaultHomeSettingTab;
  private bingCache: BingCache | null = null;
  private imageRevision = 0;
  private sidebarHomeButton: HTMLButtonElement | null = null;
  private sidebarHomeObserver: MutationObserver | null = null;
  private activityDays: ActivityDays = {};
  private activityReady = false;
  private activityDirty = false;
  private activitySaveTimer: number | null = null;

  override async onload(): Promise<void> {
    this.settings = sanitizeSettings(await this.loadData());
    await this.loadActivityLog();

    this.registerView(VIEW_TYPE, (leaf) => new VaultHomeView(leaf, this));

    this.settingTab = new VaultHomeSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);

    this.addRibbonIcon('house', '打开曜石主页', () => {
      void this.openHome();
    });
    this.mountSidebarHomeButton();
    this.registerEvent(this.app.workspace.on('layout-change', () => this.mountSidebarHomeButton()));

    this.addCommand({
      id: 'open-home',
      name: '打开主页',
      icon: 'house',
      callback: () => {
        void this.openHome();
      },
    });
    this.addCommand({
      id: 'cycle-background',
      name: '切换主页背景',
      icon: 'refresh-cw',
      callback: () => {
        void this.cycleHomeBackground();
      },
    });
    this.addCommand({
      id: 'toggle-background',
      name: '开启或关闭主页背景',
      icon: 'image',
      callback: () => {
        void this.toggleHomeBackground();
      },
    });
    this.addCommand({
      id: 'open-settings',
      name: '打开主页设置',
      icon: 'settings',
      callback: () => {
        this.openPluginSettings();
      },
    });
    // If the user drops a new image over the current vault cover (or replaces it in place),
    // bust the resource cache so the homepage updates immediately.
    const refreshLogo = (file: { path: string }): void => {
      if (this.isCurrentLogoFile(file.path)) this.bumpImageRevision();
    };
    this.registerEvent(this.app.vault.on('modify', refreshLogo));
    this.registerEvent(this.app.vault.on('create', refreshLogo));
    this.registerEvent(
      this.app.vault.on('create', (file) => this.recordActiveFile(file)),
    );
    this.registerEvent(
      this.app.vault.on('modify', (file) => this.recordActiveFile(file)),
    );
    this.registerEvent(
      this.app.vault.on('rename', (file, oldPath) => {
        if (!(file instanceof TFile) || file.extension.toLowerCase() !== 'md') return;
        if (renameActiveNote(this.activityDays, oldPath, file.path)) {
          this.scheduleActivitySave();
          this.notifyActivityChanged();
        }
      }),
    );
    this.registerEvent(
      this.app.vault.on('delete', (file) => {
        if (!(file instanceof TFile) || file.extension.toLowerCase() !== 'md') return;
        if (removeActiveNote(this.activityDays, file.path)) {
          this.scheduleActivitySave();
          this.notifyActivityChanged();
        }
      }),
    );

    this.app.workspace.onLayoutReady(() => {
      this.mountSidebarHomeButton();
      void this.migrateVaultCoverToPlugin();
      void this.initializeActivity();
      if (!this.settings.openOnStartup) return;
      window.setTimeout(() => {
        void this.openHome();
      }, 20);
    });
  }

  override onunload(): void {
    void this.flushActivity();
    this.sidebarHomeObserver?.disconnect();
    this.sidebarHomeObserver = null;
    this.sidebarHomeButton?.remove();
    this.sidebarHomeButton = null;
    this.app.workspace.detachLeavesOfType(VIEW_TYPE);
  }

  /**
   * A persistent house action beside the file list / search / bookmarks icons
   * in the top-left sidebar header. It stays outside Obsidian's tab collection,
   * so clicking it never selects or closes a sidebar leaf.
   */
  private mountSidebarHomeButton(): void {
    if (this.sidebarHomeButton?.isConnected) return;
    const container = document.querySelector<HTMLElement>(
      '.workspace-split.mod-left-split .workspace-tab-header-container',
    );
    if (!container) return;
    const existing = container.querySelector<HTMLButtonElement>(':scope > .yaoshi-home-tab');
    if (existing) {
      this.sidebarHomeButton = existing;
      this.observeSidebarHeader();
      return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'yaoshi-home-tab';
    button.setAttribute('aria-label', '打开曜石主页');
    button.setAttribute('title', '打开曜石主页');
    button.setAttribute('data-tooltip-position', 'bottom');
    setIcon(button, 'house');
    this.registerDomEvent(button, 'click', (evt) => {
      evt.preventDefault();
      void this.openHome();
    });
    const spacer = container.querySelector<HTMLElement>(':scope > .workspace-tab-header-spacer');
    container.insertBefore(button, spacer);
    this.sidebarHomeButton = button;
    this.observeSidebarHeader();
  }

  private observeSidebarHeader(): void {
    if (this.sidebarHomeObserver) return;
    this.sidebarHomeObserver = new MutationObserver(() => {
      if (this.sidebarHomeButton?.isConnected) return;
      this.sidebarHomeButton = null;
      window.setTimeout(() => this.mountSidebarHomeButton(), 0);
    });
    this.sidebarHomeObserver.observe(document.body, { childList: true, subtree: true });
  }

  getHomeTitle(): string {
    return this.settings.titleOverride.trim() || this.app.vault.getName();
  }

  // -------------------------------------------------------------------------
  // Note activity (heatmap + calendar share this local, offline history)
  // -------------------------------------------------------------------------

  private get activityFilePath(): string {
    return normalizePath(`${this.getPluginDir()}/activity.json`);
  }

  private async loadActivityLog(): Promise<void> {
    const adapter = this.app.vault.adapter;
    const path = this.activityFilePath;
    try {
      if (!(await adapter.exists(path))) return;
      const raw: unknown = JSON.parse(await adapter.read(path));
      const days =
        raw && typeof raw === 'object' && 'days' in raw
          ? (raw as { days?: unknown }).days
          : raw;
      this.activityDays = sanitizeActivityDays(days);
    } catch (error) {
      console.warn('[曜石主页] Could not read activity.json; starting an empty log', error);
    }
  }

  private async initializeActivity(): Promise<void> {
    if (this.activityReady) return;
    let changed = false;
    const files = this.app.vault.getMarkdownFiles();
    const existingPaths = new Set(files.map((file) => file.path));
    for (const file of files) {
      const modified = new Date(file.stat.mtime);
      if (Number.isFinite(modified.getTime())) {
        changed = addActiveNote(this.activityDays, dayKey(modified), file.path) || changed;
      }
    }
    // Notes removed while Obsidian was closed must not remain as ghost entries.
    for (const [key, paths] of Object.entries(this.activityDays)) {
      const kept = paths.filter((path) => existingPaths.has(path));
      if (kept.length === paths.length) continue;
      if (kept.length > 0) this.activityDays[key] = kept;
      else delete this.activityDays[key];
      changed = true;
    }
    this.activityReady = true;
    if (changed) this.scheduleActivitySave(80);
    this.notifyActivityChanged();
  }

  private recordActiveFile(file: TAbstractFile): void {
    if (!this.activityReady || !(file instanceof TFile) || file.extension.toLowerCase() !== 'md') {
      return;
    }
    if (addActiveNote(this.activityDays, dayKey(new Date()), file.path)) {
      this.scheduleActivitySave();
      this.notifyActivityChanged();
    }
  }

  private scheduleActivitySave(delay = 180): void {
    this.activityDirty = true;
    if (this.activitySaveTimer !== null) return;
    this.activitySaveTimer = window.setTimeout(() => {
      this.activitySaveTimer = null;
      void this.flushActivity();
    }, delay);
  }

  private async flushActivity(): Promise<void> {
    if (this.activitySaveTimer !== null) {
      window.clearTimeout(this.activitySaveTimer);
      this.activitySaveTimer = null;
    }
    if (!this.activityDirty) return;
    this.activityDirty = false;
    try {
      const payload = `${JSON.stringify({ version: 1, days: this.activityDays }, null, 2)}\n`;
      await this.app.vault.adapter.write(this.activityFilePath, payload);
    } catch (error) {
      this.activityDirty = true;
      console.warn('[曜石主页] Could not save activity.json', error);
    }
  }

  private notifyActivityChanged(): void {
    this.forEachHomeView((view) => view.refreshActivity());
  }

  getActivityDays(): Readonly<ActivityDays> {
    return this.activityDays;
  }

  getActiveNotesForDay(key: string): TFile[] {
    const paths = this.activityDays[key] ?? [];
    const notes: TFile[] = [];
    for (const path of paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile && file.extension.toLowerCase() === 'md') notes.push(file);
    }
    return notes.sort((a, b) => a.basename.localeCompare(b.basename, 'zh-Hans-CN'));
  }

  private appendRevision(url: string): string {
    return `${url}${url.includes('?') ? '&' : '?'}vh=${this.imageRevision}`;
  }

  getFallbackLogoUrl(): string {
    const assetPath = normalizePath(`${this.getPluginDir()}/${FALLBACK_IMAGE_REL}`);
    return this.appendRevision(this.app.vault.adapter.getResourcePath(assetPath));
  }

  private getPluginDir(): string {
    return normalizePath(
      this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${PLUGIN_ID}`,
    );
  }

  isPluginStoredImage(value = this.settings.vaultImage): boolean {
    return parsePluginAssetReference(value) !== null;
  }

  resolveVaultImageUrl(): ResolvedHomeImage {
    const raw = this.settings.vaultImage.trim();
    const pluginRelative = parsePluginAssetReference(raw);
    if (pluginRelative) {
      const assetPath = normalizePath(`${this.getPluginDir()}/${pluginRelative}`);
      return {
        url: this.appendRevision(this.app.vault.adapter.getResourcePath(assetPath)),
        label: `插件文件夹 / ${pluginRelative}`,
        isFallback: false,
      };
    }
    if (/^https?:\/\//i.test(raw)) {
      return { url: raw, label: raw, isFallback: false };
    }
    if (raw) {
      const path = normalizePath(raw.replace(/\\/g, '/'));
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile && isImagePath(file.path)) {
        return {
          url: this.appendRevision(this.app.vault.getResourcePath(file)),
          label: file.path,
          isFallback: false,
        };
      }
    }
    return { url: this.getFallbackLogoUrl(), label: '内置徽标', isFallback: true };
  }

  private isCurrentLogoFile(path: string): boolean {
    const raw = this.settings.vaultImage.trim();
    if (!raw || /^https?:\/\//i.test(raw)) return false;
    return normalizePath(raw.replace(/\\/g, '/')) === normalizePath(path);
  }

  private bumpImageRevision(): void {
    this.imageRevision += 1;
    this.forEachHomeView((view) => view.refreshIdentity());
  }

  private forEachHomeView(callback: (view: VaultHomeView) => void): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof VaultHomeView) callback(leaf.view);
    }
  }

  async updateSettings(patch: Partial<VaultHomeSettings>): Promise<void> {
    const previousCover = this.settings.vaultImage;
    const previousOpeningStage = this.settings.openingStage;
    this.settings = sanitizeSettings({ ...this.settings, ...patch });
    await this.saveData(this.settings);
    if (previousCover !== this.settings.vaultImage) {
      await this.removeStoredPluginCover(previousCover);
    }
    this.forEachHomeView((view) => view.applySettings());
    if (previousOpeningStage !== this.settings.openingStage) {
      this.forEachHomeView((view) => view.jumpToOpeningStage());
    }
  }

  /**
   * Show the homepage. An empty tab is reused; otherwise an existing note is never replaced.
   */
  async openHome(options: { focusSearch?: boolean } = {}): Promise<void> {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      // Read activeLeaf directly. getLeaf(false) is not a getter: on a leaf
      // that cannot navigate (our homepage is one) it creates a new empty tab.
      const active = this.app.workspace.activeLeaf;
      if (active && active.view.getViewType() === 'empty') {
        leaf = active;
      } else {
        leaf = this.app.workspace.getLeaf('tab');
      }
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await this.app.workspace.revealLeaf(leaf);
    // A restored workspace can still consider a sidebar leaf active. Make the
    // homepage the active leaf explicitly so its view scope and focus work.
    this.app.workspace.setActiveLeaf(leaf, { focus: true });

    const shouldFocus = options.focusSearch ?? this.settings.focusSearchOnOpen;
    if (shouldFocus) {
      window.setTimeout(() => {
        // No active-view guard: at cold start the workspace can still be
        // settling when this runs. If the leaf changed in the meantime it is
        // no longer a VaultHomeView and the call is skipped safely.
        if (leaf?.view instanceof VaultHomeView) leaf.view.focusSearch();
      }, 180);
    }
  }

  async cycleHomeBackground(): Promise<void> {
    const edge = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!edge) {
      await this.openHome({ focusSearch: false });
      window.setTimeout(() => this.forEachHomeView((view) => view.cycleBackgroundNow()), 120);
      return;
    }
    await this.app.workspace.revealLeaf(edge);
    this.app.workspace.setActiveLeaf(edge, { focus: true });
    if (edge.view instanceof VaultHomeView) edge.view.cycleBackgroundNow();
  }

  async toggleHomeBackground(): Promise<void> {
    await this.updateSettings({ backgroundEnabled: !this.settings.backgroundEnabled });
  }

  openPluginSettings(): void {
    const holder = this.app as unknown as {
      setting?: { open?: () => void; openTabById?: (id: string) => void };
    };
    holder.setting?.open?.();
    holder.setting?.openTabById?.(this.manifest.id);
  }

  async getBingWallpapers(force = false): Promise<string[]> {
    const oneHour = 60 * 60 * 1000;
    if (!force && this.bingCache && Date.now() - this.bingCache.fetchedAt < oneHour) {
      return this.bingCache.urls;
    }
    const response = await requestUrl({
      url: BING_ARCHIVE_URL,
      method: 'GET',
      headers: { Accept: 'application/json' },
      throw: false,
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Bing returned HTTP ${response.status}`);
    }
    let payload: unknown = null;
    try {
      payload = response.json;
    } catch {
      payload = JSON.parse(response.text);
    }
    const urls = parseBingWallpapers(payload).map((item) => item.url);
    if (urls.length === 0) throw new Error('Bing returned an empty wallpaper list');
    this.bingCache = { fetchedAt: Date.now(), urls };
    return urls;
  }

  getCachedBingWallpapers(): string[] {
    if (!this.bingCache) return [];
    if (Date.now() - this.bingCache.fetchedAt >= 60 * 60 * 1000) return [];
    return this.bingCache.urls;
  }

  /**
   * Open the operating-system picker and save the chosen image inside this
   * plugin's assets folder. Returns a plugin: reference, or null when cancelled.
   */
  async pickAndImportVaultImage(): Promise<string | null> {
    const chosen = await new Promise<File | null>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept =
        'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif,image/bmp';
      input.style.position = 'fixed';
      input.style.left = '-9999px';
      input.style.opacity = '0';
      let finished = false;
      const finish = (file: File | null): void => {
        if (finished) return;
        finished = true;
        input.remove();
        resolve(file);
      };
      input.addEventListener('change', () => finish(input.files?.[0] ?? null));
      input.addEventListener('cancel', () => finish(null));
      document.body.appendChild(input);
      input.click();
    });
    if (!chosen) return null;
    return this.importImageFile(chosen);
  }

  private validateCoverImage(name: string, size: number): string {
    if (size === 0) throw new Error('图片是空文件。');
    if (size > MAX_IMAGE_BYTES) throw new Error('图片不能超过 20 MB。');
    const dot = name.lastIndexOf('.');
    const extension = dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
    if (
      !extension ||
      !(IMAGE_EXTENSIONS as readonly string[]).includes(extension) ||
      !isImagePath(`x.${extension}`)
    ) {
      throw new Error('请选择 PNG、JPG、WebP、GIF、SVG、AVIF 或 BMP 图片。');
    }
    return extension;
  }

  private async pluginAssetDirectory(): Promise<string> {
    const adapter = this.app.vault.adapter;
    const directory = normalizePath(`${this.getPluginDir()}/${PLUGIN_ASSET_FOLDER}`);
    if (!(await adapter.exists(directory))) {
      try {
        await adapter.mkdir(directory);
      } catch (error) {
        if (!(await adapter.exists(directory))) throw error;
      }
    }
    return directory;
  }

  private async storePluginCover(data: ArrayBuffer, extension: string): Promise<string> {
    const directory = await this.pluginAssetDirectory();
    const adapter = this.app.vault.adapter;
    const stamp = Date.now();
    let filename = `vault-cover-${stamp}.${extension}`;
    let destination = normalizePath(`${directory}/${filename}`);
    let suffix = 1;
    while (await adapter.exists(destination)) {
      suffix += 1;
      filename = `vault-cover-${stamp}-${suffix}.${extension}`;
      destination = normalizePath(`${directory}/${filename}`);
    }
    await adapter.writeBinary(destination, data);
    this.imageRevision += 1;
    return makePluginAssetReference(`${PLUGIN_ASSET_FOLDER}/${filename}`);
  }

  /** Copy a chosen local file into the plugin folder. The original file is untouched. */
  async importImageFile(file: File): Promise<string> {
    const extension = this.validateCoverImage(file.name, file.size);
    return this.storePluginCover(await file.arrayBuffer(), extension);
  }

  /** Copy an image already in the vault into the plugin folder without moving the original. */
  async importVaultImageFile(file: TFile): Promise<string> {
    const extension = this.validateCoverImage(file.name, file.stat.size);
    return this.storePluginCover(await this.app.vault.readBinary(file), extension);
  }

  private async removeStoredPluginCover(reference: string): Promise<void> {
    const relative = parsePluginAssetReference(reference);
    if (!relative || relative === FALLBACK_IMAGE_REL) return;
    const adapter = this.app.vault.adapter;
    const target = normalizePath(`${this.getPluginDir()}/${relative}`);
    try {
      if (await adapter.exists(target)) await adapter.remove(target);
    } catch (error) {
      console.warn('[曜石主页] Could not remove superseded plugin cover', error);
    }
  }

  /**
   * One-time, lossless migration for vaults configured by older versions:
   * copy the configured vault image into the plugin assets and update the
   * setting. The original vault file is deliberately left where it was.
   */
  private async migrateVaultCoverToPlugin(): Promise<void> {
    const raw = this.settings.vaultImage.trim();
    if (!raw || /^https?:\/\//i.test(raw) || parsePluginAssetReference(raw)) return;
    const file = this.app.vault.getAbstractFileByPath(normalizePath(raw.replace(/\\/g, '/')));
    if (!(file instanceof TFile) || !isImagePath(file.path)) return;
    try {
      const reference = await this.importVaultImageFile(file);
      await this.updateSettings({ vaultImage: reference });
    } catch (error) {
      console.warn('[曜石主页] 旧库图迁移到插件文件夹失败，将保持原路径', error);
    }
  }

  reportError(prefix: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[曜石主页] ${prefix}`, error);
    new Notice(`${prefix}：${message}`);
  }
}
