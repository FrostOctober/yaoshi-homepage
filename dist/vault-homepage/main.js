"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => VaultHomePlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian3 = require("obsidian");

// src/bing.ts
var BING_ARCHIVE_URL = "https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=zh-CN";
function parseBingWallpapers(payload) {
  if (!payload || typeof payload !== "object") return [];
  const images = payload.images;
  if (!Array.isArray(images)) return [];
  const result = [];
  const seen = /* @__PURE__ */ new Set();
  for (const entry of images) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry;
    const rawUrl = typeof item.url === "string" ? item.url : "";
    if (!rawUrl) continue;
    let url;
    try {
      url = new URL(rawUrl, "https://www.bing.com/");
    } catch {
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    const href = url.toString();
    if (seen.has(href)) continue;
    seen.add(href);
    result.push({
      url: href,
      title: typeof item.title === "string" ? item.title : "",
      copyright: typeof item.copyright === "string" ? item.copyright : "",
      date: typeof item.startdate === "string" ? item.startdate : ""
    });
  }
  return result;
}

// src/activity.ts
var ACTIVITY_GOAL = 4;
var HEATMAP_WEEKS = 26;
function pad2(value) {
  return String(value).padStart(2, "0");
}
function dayKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}
function parseDayKey(key) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day, 12);
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) {
    return null;
  }
  return date;
}
function shiftLocalDay(date, delta) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta, 12);
}
function startOfHeatmapWeek(date) {
  return shiftLocalDay(date, -date.getDay());
}
function activityLevel(count) {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.min(ACTIVITY_GOAL, Math.floor(count));
}
function sanitizeActivityDays(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result = {};
  for (const key of Object.keys(raw)) {
    if (!parseDayKey(key)) continue;
    const candidate = raw[key];
    if (!Array.isArray(candidate)) continue;
    const paths = candidate.filter((value) => typeof value === "string" && value.trim().length > 0).map((value) => value.trim());
    if (paths.length > 0) result[key] = [...new Set(paths)];
  }
  return result;
}
function addActiveNote(days, key, path) {
  if (!parseDayKey(key) || !path) return false;
  const existing = days[key];
  if (existing?.includes(path)) return false;
  if (existing) existing.push(path);
  else days[key] = [path];
  return true;
}
function renameActiveNote(days, oldPath, newPath) {
  if (!oldPath || !newPath || oldPath === newPath) return false;
  let changed = false;
  for (const [key, paths] of Object.entries(days)) {
    const index = paths.indexOf(oldPath);
    if (index === -1) continue;
    const next = paths.slice();
    next[index] = newPath;
    days[key] = [...new Set(next)];
    changed = true;
  }
  return changed;
}
function removeActiveNote(days, path) {
  let changed = false;
  for (const [key, paths] of Object.entries(days)) {
    if (!paths.includes(path)) continue;
    const next = paths.filter((candidate) => candidate !== path);
    if (next.length > 0) days[key] = next;
    else delete days[key];
    changed = true;
  }
  return changed;
}
function buildHeatmap(today, days, weeks = HEATMAP_WEEKS) {
  const todayKey = dayKey(today);
  const currentWeekStart = startOfHeatmapWeek(today);
  return Array.from({ length: weeks }, (_, column) => {
    const weekStart = shiftLocalDay(currentWeekStart, -7 * column);
    return Array.from({ length: 7 }, (_2, weekday) => {
      const date = shiftLocalDay(weekStart, weekday);
      const key = dayKey(date);
      const count = days[key]?.length ?? 0;
      return {
        key,
        date,
        count,
        level: activityLevel(count),
        isFuture: key > todayKey
      };
    });
  });
}
function buildMonthCalendar(year, month, today, days) {
  const first = new Date(year, month, 1, 12);
  const firstOffset = (first.getDay() + 6) % 7;
  const nextMonth = new Date(year, month + 1, 1, 12);
  const daysInMonth = Math.round((nextMonth.getTime() - first.getTime()) / 864e5);
  const weekCount = Math.ceil((firstOffset + daysInMonth) / 7);
  const gridStart = shiftLocalDay(first, -firstOffset);
  const todayKey = dayKey(today);
  const cells = [];
  for (let index = 0; index < weekCount * 7; index += 1) {
    const date = shiftLocalDay(gridStart, index);
    const key = dayKey(date);
    const count = days[key]?.length ?? 0;
    cells.push({
      key,
      date,
      day: date.getDate(),
      inMonth: date.getFullYear() === year && date.getMonth() === month,
      isToday: key === todayKey,
      isFuture: key > todayKey,
      count,
      level: activityLevel(count)
    });
  }
  const weeks = [];
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7));
  }
  return weeks;
}

// src/constants.ts
var PLUGIN_ID = "vault-homepage";
var VIEW_TYPE = "vault-homepage-view";
var FALLBACK_IMAGE_REL = "assets/default-vault-mark.svg";
var MAX_IMAGE_BYTES = 20 * 1024 * 1024;

// src/settings-model.ts
var DEFAULT_SETTINGS = Object.freeze({
  vaultImage: "",
  titleOverride: "",
  backgroundMode: "flow",
  backgroundEnabled: true,
  backgroundInterval: 24,
  wallpaperFolder: "",
  wallpaperShuffle: true,
  openOnStartup: true,
  focusSearchOnOpen: true,
  showClock: true,
  reduceMotion: false,
  activityView: "heatmap",
  openingStage: 0
});
var IMAGE_EXTENSIONS = [
  "bmp",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "svg",
  "webp",
  "avif"
];
var WALLPAPER_EXTENSIONS = [...IMAGE_EXTENSIONS];
var MIN_INTERVAL_SECONDS = 5;
var MAX_INTERVAL_SECONDS = 600;
var IMAGE_EXTENSION_SET = new Set(IMAGE_EXTENSIONS);
var WALLPAPER_EXTENSION_SET = new Set(WALLPAPER_EXTENSIONS);
var BACKGROUND_MODES = /* @__PURE__ */ new Set(["flow", "local", "bing"]);
var ACTIVITY_VIEWS = /* @__PURE__ */ new Set(["heatmap", "calendar"]);
var OPENING_STAGES = /* @__PURE__ */ new Set([0, 1, 2]);
function asString(value, fallback) {
  return typeof value === "string" ? value : fallback;
}
function asBoolean(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}
function extensionOf(path) {
  const clean = path.split(/[?#]/, 1)[0] ?? path;
  const base = clean.replace(/\\/g, "/").split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot === -1 ? "" : base.slice(dot + 1).toLowerCase();
}
function isImagePath(path) {
  return IMAGE_EXTENSION_SET.has(extensionOf(path));
}
function isWallpaperPath(path) {
  return WALLPAPER_EXTENSION_SET.has(extensionOf(path));
}
function clampInterval(value, fallback = DEFAULT_SETTINGS.backgroundInterval) {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(MAX_INTERVAL_SECONDS, Math.max(MIN_INTERVAL_SECONDS, Math.round(numeric)));
}
function sanitizeSettings(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const mode = source.backgroundMode;
  const activityView = source.activityView;
  const openingStage = source.openingStage;
  return {
    vaultImage: asString(source.vaultImage, DEFAULT_SETTINGS.vaultImage).trim(),
    titleOverride: asString(source.titleOverride, DEFAULT_SETTINGS.titleOverride).trim(),
    backgroundMode: typeof mode === "string" && BACKGROUND_MODES.has(mode) ? mode : DEFAULT_SETTINGS.backgroundMode,
    backgroundEnabled: asBoolean(source.backgroundEnabled, DEFAULT_SETTINGS.backgroundEnabled),
    backgroundInterval: clampInterval(source.backgroundInterval, DEFAULT_SETTINGS.backgroundInterval),
    wallpaperFolder: asString(source.wallpaperFolder, DEFAULT_SETTINGS.wallpaperFolder).trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, ""),
    wallpaperShuffle: asBoolean(source.wallpaperShuffle, DEFAULT_SETTINGS.wallpaperShuffle),
    openOnStartup: asBoolean(source.openOnStartup, DEFAULT_SETTINGS.openOnStartup),
    focusSearchOnOpen: asBoolean(source.focusSearchOnOpen, DEFAULT_SETTINGS.focusSearchOnOpen),
    showClock: asBoolean(source.showClock, DEFAULT_SETTINGS.showClock),
    reduceMotion: asBoolean(source.reduceMotion, DEFAULT_SETTINGS.reduceMotion),
    activityView: typeof activityView === "string" && ACTIVITY_VIEWS.has(activityView) ? activityView : DEFAULT_SETTINGS.activityView,
    openingStage: typeof openingStage === "number" && OPENING_STAGES.has(openingStage) ? openingStage : DEFAULT_SETTINGS.openingStage
  };
}
function pickWallpaperPaths(files, folder, excluded = []) {
  const normalizedFolder = folder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const excludedPaths = new Set(
    excluded.map((path) => path.replace(/\\/g, "/").replace(/^\/+/, ""))
  );
  return files.filter((file) => {
    const path = file.path.replace(/\\/g, "/");
    if (excludedPaths.has(path.replace(/^\/+/, ""))) return false;
    const ext = (file.extension ?? extensionOf(path)).toLowerCase();
    if (!isWallpaperPath(`x.${ext}`)) return false;
    if (path.split("/").some((segment) => segment.startsWith("."))) return false;
    if (!normalizedFolder) return true;
    return path === normalizedFolder || path.startsWith(`${normalizedFolder}/`);
  });
}
function shuffleCopy(items, rng = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const swap = result[i];
    result[i] = result[j];
    result[j] = swap;
  }
  return result;
}

// src/cover-store.ts
var PLUGIN_ASSET_PREFIX = "plugin:";
var PLUGIN_ASSET_FOLDER = "assets";
function makePluginAssetReference(relativePath) {
  return `${PLUGIN_ASSET_PREFIX}${relativePath.replace(/\\/g, "/").replace(/^\/+/, "")}`;
}
function parsePluginAssetReference(value) {
  const raw = value.trim();
  if (!raw.startsWith(PLUGIN_ASSET_PREFIX)) return null;
  const relative = raw.slice(PLUGIN_ASSET_PREFIX.length).replace(/\\/g, "/");
  if (!relative.startsWith(`${PLUGIN_ASSET_FOLDER}/`)) return null;
  if (relative.startsWith("/") || /[\0?#]/.test(relative)) return null;
  const segments = relative.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return null;
  if (!isImagePath(relative)) return null;
  return relative;
}

// src/settings-tab.ts
var import_obsidian = require("obsidian");
var VaultImagePickerModal = class extends import_obsidian.FuzzySuggestModal {
  constructor(app, files, onPick) {
    super(app);
    this.files = files;
    this.onPick = onPick;
    this.setPlaceholder("搜索库内图片…");
  }
  getItems() {
    return this.files;
  }
  getItemText(item) {
    return item.path;
  }
  renderSuggestion(match, el) {
    el.addClass("vh-image-suggestion");
    const thumb = el.createEl("img", {
      cls: "vh-image-suggestion-thumb",
      attr: { src: this.app.vault.getResourcePath(match.item), alt: "" }
    });
    thumb.setAttribute("aria-hidden", "true");
    const text = el.createDiv({ cls: "vh-image-suggestion-text" });
    text.createDiv({ cls: "vh-image-suggestion-name", text: match.item.basename });
    text.createDiv({ cls: "vh-image-suggestion-path", text: match.item.path });
  }
  onChooseItem(item) {
    this.onPick(item);
  }
};
var VaultHomeSettingTab = class extends import_obsidian.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.previewImg = null;
    this.previewTitle = null;
    this.previewSub = null;
    this.wallpaperHintEl = null;
    this.icon = "house";
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("vh-settings");
    this.buildHero(containerEl);
    this.buildIdentitySection(containerEl);
    this.buildBackgroundSection(containerEl);
    this.buildBehaviorSection(containerEl);
    this.buildFooter(containerEl);
    this.refreshPreview();
  }
  buildHero(containerEl) {
    const hero = containerEl.createDiv({ cls: "vh-settings-hero" });
    hero.createDiv({ cls: "vh-settings-hero-glow", attr: { "aria-hidden": "true" } });
    const top = hero.createDiv({ cls: "vh-settings-hero-top" });
    const avatar = top.createDiv({ cls: "vh-settings-avatar" });
    this.previewImg = avatar.createEl("img", {
      attr: { alt: "当前库图预览", draggable: "false" }
    });
    const copy = top.createDiv({ cls: "vh-settings-preview-copy" });
    copy.createDiv({ cls: "vh-settings-kicker", text: "曜石主页  /  YAOSHI HOMEPAGE" });
    this.previewTitle = copy.createDiv({ cls: "vh-settings-preview-title" });
    this.previewSub = copy.createDiv({ cls: "vh-settings-preview-sub" });
    copy.createEl("p", {
      cls: "vh-settings-lede",
      text: "只留三件事：库图、库名、查询栏。把背景交给时间。"
    });
    const actions = hero.createDiv({ cls: "vh-settings-hero-actions" });
    const preview = actions.createEl("button", {
      cls: "vh-settings-action is-primary",
      text: "预览主页",
      attr: { type: "button" }
    });
    preview.addEventListener("click", () => {
      void this.plugin.openHome();
    });
    const cycle = actions.createEl("button", {
      cls: "vh-settings-action",
      text: "切换下一张背景",
      attr: { type: "button" }
    });
    cycle.addEventListener("click", () => {
      void this.plugin.cycleHomeBackground();
    });
  }
  refreshPreview() {
    if (!this.previewImg || !this.previewTitle || !this.previewSub) return;
    const resolved = this.plugin.resolveVaultImageUrl();
    this.previewImg.src = resolved.url;
    this.previewTitle.setText(this.plugin.getHomeTitle());
    this.previewSub.setText(resolved.isFallback ? "内置徽标" : resolved.label);
    this.previewSub.setAttribute("title", resolved.isFallback ? "内置徽标" : resolved.label);
  }
  createSection(containerEl, index, title, intro) {
    const section = containerEl.createDiv({ cls: "vh-settings-section" });
    const heading = section.createDiv({ cls: "vh-settings-section-heading" });
    heading.createSpan({ cls: "vh-settings-index", text: index });
    heading.createSpan({ cls: "vh-settings-section-name", text: title });
    section.createDiv({ cls: "vh-settings-section-intro", text: intro });
    return section;
  }
  buildIdentitySection(containerEl) {
    const section = this.createSection(
      containerEl,
      "01",
      "首页名片",
      "像图片里一样，顶部是一枚只属于这个库的圆形徽记，下方是库的名称。"
    );
    const settings = this.plugin.settings;
    const storedInPlugin = this.plugin.isPluginStoredImage(settings.vaultImage);
    new import_obsidian.Setting(section).setName("库图路径或图片地址").setDesc(
      storedInPlugin ? "当前库图保存在插件文件夹的 assets 中，不会出现在笔记文件列表里。也可以填写库内相对路径或 https 图片地址来覆盖它。" : "可填写库内相对路径或 https 图片地址；留空使用插件内置徽标。用下方按钮选图时，会保存到插件文件夹的 assets 中，而不是笔记目录。"
    ).setClass("vh-setting-stack").addText((text) => {
      text.setPlaceholder(storedInPlugin ? "已保存在插件文件夹（无需填写）" : "库内路径 或 https://…").setValue(storedInPlugin ? "" : settings.vaultImage).onChange(async (value) => {
        await this.plugin.updateSettings({ vaultImage: value });
        this.refreshPreview();
      });
      text.inputEl.addClass("vh-settings-path-input");
    });
    new import_obsidian.Setting(section).setName("更换库图").setDesc("图片会保存到插件文件夹的 assets 中，不占用笔记目录。“库内图片”也只会复制一份到插件文件夹，原图保留。").setClass("vh-setting-actions").addButton((button) => {
      button.setButtonText("本机图片…").setTooltip("从电脑选择一张图片，保存到插件文件夹作为库图").setCta().onClick(() => {
        void this.changeFromDevice();
      });
    }).addButton((button) => {
      button.setButtonText("库内图片…").setTooltip("从当前库选一张图片，复制到插件文件夹作为库图").onClick(() => this.chooseFromVault());
    }).addButton((button) => {
      button.setButtonText("恢复默认").setTooltip("移除自定义库图，改用插件内置徽标").onClick(() => {
        void this.restoreDefaultImage();
      });
    });
    new import_obsidian.Setting(section).setName("库名称").setDesc(`显示在库图下方。留空时自动跟随当前库名「${this.app.vault.getName()}」。`).addText((text) => {
      text.setPlaceholder(this.app.vault.getName()).setValue(settings.titleOverride).onChange(async (value) => {
        await this.plugin.updateSettings({ titleOverride: value });
        this.refreshPreview();
      });
      text.inputEl.addClass("vh-settings-name-input");
    });
  }
  buildBackgroundSection(containerEl) {
    const section = this.createSection(
      containerEl,
      "02",
      "会呼吸的背景",
      "背景会自己变换：默认的“流光”完全离线，配色跟着时辰走，并且每隔一段时间自动过渡到下一套颜色。右上角的图片图标可以随时关闭或开启背景。"
    );
    const settings = this.plugin.settings;
    new import_obsidian.Setting(section).setName("启用背景").setDesc("关闭后主页只显示当前主题的纯色背景，并暂停自动切换；随时可以点击主页右上角的图片图标恢复。").addToggle((toggle) => {
      toggle.setValue(settings.backgroundEnabled).onChange(async (value) => {
        await this.plugin.updateSettings({ backgroundEnabled: value });
        this.updateWallpaperHint();
      });
    });
    new import_obsidian.Setting(section).setName("背景来源").setDesc("流光：内置动态渐变，无网络请求。图集：自动轮播你放在指定文件夹里的图片。每日一景：联网读取必应最近 8 天的壁纸并自动轮播。").addDropdown((dropdown) => {
      dropdown.addOptions({
        flow: "流光 · 内置渐变，离线可用",
        local: "图集 · 轮播库内图片",
        bing: "每日一景 · 必应壁纸（联网）"
      }).setValue(settings.backgroundMode).onChange(async (value) => {
        await this.plugin.updateSettings({ backgroundMode: value });
        this.display();
      });
    });
    let intervalSetting;
    intervalSetting = new import_obsidian.Setting(section).setName(`自动切换间隔 · ${settings.backgroundInterval} 秒`).setDesc("每隔这么久，背景会淡入下一套配色或下一张壁纸。").addSlider((slider) => {
      slider.setLimits(5, 600, 1).setValue(settings.backgroundInterval).setDynamicTooltip().onChange(async (value) => {
        intervalSetting.setName(`自动切换间隔 · ${value} 秒`);
        await this.plugin.updateSettings({ backgroundInterval: value });
      });
    });
    new import_obsidian.Setting(section).setName("壁纸文件夹").setDesc("仅“图集”模式使用。填入库内文件夹，例如 主页素材/背景；也可以直接填一张图片的路径。留空表示整个库。").addText((text) => {
      text.setPlaceholder("留空 = 整个库").setValue(settings.wallpaperFolder).onChange(async (value) => {
        await this.plugin.updateSettings({ wallpaperFolder: value });
        this.updateWallpaperHint();
      });
      text.inputEl.addClass("vh-settings-folder-input");
    });
    this.wallpaperHintEl = section.createDiv({ cls: "vh-settings-note", attr: { "aria-live": "polite" } });
    this.updateWallpaperHint();
    new import_obsidian.Setting(section).setName("随机轮播").setDesc("打乱图集的顺序；“每日一景”开启后也会在最近几天的壁纸中随机漫步。").addToggle((toggle) => {
      toggle.setValue(settings.wallpaperShuffle).onChange(async (value) => {
        await this.plugin.updateSettings({ wallpaperShuffle: value });
      });
    });
    new import_obsidian.Setting(section).setName("减少动效").setDesc("停用背景色团的漂浮和较长的过渡，只保留按间隔自动切换，适合容易分心或晕动敏感的屏幕。").addToggle((toggle) => {
      toggle.setValue(settings.reduceMotion).onChange(async (value) => {
        await this.plugin.updateSettings({ reduceMotion: value });
      });
    });
  }
  updateWallpaperHint() {
    if (!this.wallpaperHintEl) return;
    const hint = this.wallpaperHintEl;
    hint.removeClass("is-warning");
    const settings = this.plugin.settings;
    if (!settings.backgroundEnabled) {
      hint.setText("背景当前已关闭：主页显示纯色背景，自动切换已暂停。右上角图片图标或上方开关可重新开启。");
      return;
    }
    if (settings.backgroundMode === "flow") {
      hint.setText("当前使用流光背景，不需要图片文件。切到“图集”后，这里会显示找到的图片数量。");
      return;
    }
    if (settings.backgroundMode === "bing") {
      hint.setText("每日一景会联网向 bing.com 获取壁纸列表；图片由必应提供，不占用你的库空间。");
      return;
    }
    const excluded = settings.vaultImage && !/^https?:\/\//i.test(settings.vaultImage) && !this.plugin.isPluginStoredImage(settings.vaultImage) ? [settings.vaultImage.replace(/\\/g, "/").replace(/^\/+/, "")] : [];
    const found = pickWallpaperPaths(this.app.vault.getFiles(), settings.wallpaperFolder, excluded);
    if (found.length === 0) {
      hint.addClass("is-warning");
      hint.setText(
        settings.wallpaperFolder ? `在「${settings.wallpaperFolder}」里没有找到可轮播的图片。支持 PNG、JPG、WebP、GIF、SVG、AVIF、BMP。` : "库里还没有可轮播的图片。支持 PNG、JPG、WebP、GIF、SVG、AVIF、BMP；当前库图会被自动排除。"
      );
      return;
    }
    hint.setText(
      `已找到 ${found.length} 张可轮播的图片 · ${settings.wallpaperFolder || "整个库"}（当前库图已排除）`
    );
  }
  buildBehaviorSection(containerEl) {
    const section = this.createSection(
      containerEl,
      "03",
      "首页行为",
      "这些选项只影响主页本身，不会改动你的笔记或 Obsidian 其他设置。"
    );
    const settings = this.plugin.settings;
    new import_obsidian.Setting(section).setName("启动时打开主页").setDesc("每次打开 Obsidian 时自动进入主页。空白标签会被直接复用，不会打断或替换你正在看的笔记。").addToggle((toggle) => {
      toggle.setValue(settings.openOnStartup).onChange(async (value) => {
        await this.plugin.updateSettings({ openOnStartup: value });
      });
    });
    new import_obsidian.Setting(section).setName("打开主页时固定在第几幕").setDesc(
      "新打开的主页直接从所选幕开始，不需要滚轮即可看到完整内容。之后仍可自由上下滚动切换；中途切到别的笔记再回来，会保持你当时离开的那一幕。修改这里时，已打开的主页也会立刻跳到所选幕。"
    ).addDropdown((dropdown) => {
      dropdown.addOptions({
        "0": "第 1 幕 · 静封面（只有库图和库名）",
        "1": "第 2 幕 · 经典主页（完整居中排版）",
        "2": "第 3 幕 · 分栏视图（左右分栏与日历）"
      }).setValue(String(settings.openingStage)).onChange(async (value) => {
        await this.plugin.updateSettings({ openingStage: Number(value) });
      });
    });
    new import_obsidian.Setting(section).setName("进入主页时聚焦查询栏").setDesc("打开主页后光标直接落进查询栏，开始输入即可搜索。任何时候也可以按 Ctrl / ⌘ + K 回来。").addToggle((toggle) => {
      toggle.setValue(settings.focusSearchOnOpen).onChange(async (value) => {
        await this.plugin.updateSettings({ focusSearchOnOpen: value });
      });
    });
    new import_obsidian.Setting(section).setName("显示时间徽章").setDesc("在库图右下角保留图片里的那枚小时钟，实时显示当前时间。").addToggle((toggle) => {
      toggle.setValue(settings.showClock).onChange(async (value) => {
        await this.plugin.updateSettings({ showClock: value });
      });
    });
  }
  buildFooter(containerEl) {
    const footer = containerEl.createDiv({ cls: "vh-settings-footer" });
    const ideas = footer.createDiv({ cls: "vh-settings-ideas" });
    ideas.createSpan({ cls: "vh-settings-ideas-label", text: "下一步可以嵌入" });
    for (const idea of ["最近笔记", "今日待办", "日历", "天气", "随机漫游", "阅读进度"]) {
      ideas.createSpan({ cls: "vh-settings-idea", text: idea });
    }
    footer.createDiv({
      cls: "vh-settings-footer-note",
      text: `曜石主页 ${this.plugin.manifest.version} · 设置只保存在当前库的插件目录中；只有手动切到“每日一景”时才会联网访问 bing.com。`
    });
  }
  async changeFromDevice() {
    try {
      const path = await this.plugin.pickAndImportVaultImage();
      if (!path) return;
      await this.plugin.updateSettings({ vaultImage: path });
      new import_obsidian.Notice("库图已保存到插件文件夹。");
      this.display();
    } catch (error) {
      this.plugin.reportError("更换库图失败", error);
    }
  }
  chooseFromVault() {
    const files = this.app.vault.getFiles().filter((file) => isImagePath(file.path));
    if (files.length === 0) {
      new import_obsidian.Notice("库里还没有图片。可以先用“本机图片…”添加一张。");
      return;
    }
    new VaultImagePickerModal(this.app, files, (file) => {
      void (async () => {
        try {
          const path = await this.plugin.importVaultImageFile(file);
          await this.plugin.updateSettings({ vaultImage: path });
          new import_obsidian.Notice("已复制到插件文件夹并设为库图；原图保留。");
          this.display();
        } catch (error) {
          this.plugin.reportError("更换库图失败", error);
        }
      })();
    }).open();
  }
  async restoreDefaultImage() {
    await this.plugin.updateSettings({ vaultImage: "" });
    new import_obsidian.Notice("已恢复内置徽标。");
    this.display();
  }
};

// src/view.ts
var import_obsidian2 = require("obsidian");

// src/notes.ts
function textList(value) {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) {
    return value.flatMap((item) => typeof item === "string" || typeof item === "number" ? [String(item)] : []);
  }
  return [];
}
function uniqueNonEmpty(values) {
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}
function searchNoteFromFile(file, cache) {
  const frontmatter = cache?.frontmatter ?? {};
  const aliases = uniqueNonEmpty([
    ...textList(frontmatter.aliases ?? frontmatter.alias)
  ]);
  const headings = uniqueNonEmpty((cache?.headings ?? []).map((heading) => heading.heading));
  const tags = uniqueNonEmpty(
    [
      ...(cache?.tags ?? []).map((tag) => tag.tag.startsWith("#") ? tag.tag : `#${tag.tag}`),
      ...textList(frontmatter.tags ?? frontmatter.tag).map((tag) => {
        const clean = tag.trim().replace(/^#+/, "");
        return `#${clean}`;
      })
    ]
  );
  return {
    path: file.path,
    title: file.basename,
    aliases,
    headings,
    tags
  };
}

// src/palettes.ts
var LIGHT_PALETTES = Object.freeze([
  {
    id: "dawn-mist",
    name: "晨雾",
    tone: "light",
    base: "#f8f4ed",
    base2: "#eaf3f6",
    accent: "#c97752",
    c1: "#f4c5a9",
    c2: "#b6ddd5",
    c3: "#c3cdf0"
  },
  {
    id: "celadon-breeze",
    name: "青岚",
    tone: "light",
    base: "#f1f7ef",
    base2: "#e6f2f3",
    accent: "#3c8a7c",
    c1: "#a7dec9",
    c2: "#acd4ec",
    c3: "#e8e2a8"
  },
  {
    id: "dusk-clouds",
    name: "暮云",
    tone: "light",
    base: "#f9f0ea",
    base2: "#f1eaf7",
    accent: "#b76c7c",
    c1: "#f3b8a3",
    c2: "#d7bce8",
    c3: "#f4dcae"
  },
  {
    id: "moon-white",
    name: "月白",
    tone: "light",
    base: "#f0f3f8",
    base2: "#eceef5",
    accent: "#6179a8",
    c1: "#bfd1eb",
    c2: "#d8dff4",
    c3: "#f3e3cf"
  }
]);
var DARK_PALETTES = Object.freeze([
  {
    id: "night-voyage",
    name: "夜航",
    tone: "dark",
    base: "#0f1728",
    base2: "#18223a",
    accent: "#efb38d",
    c1: "#35578c",
    c2: "#584b8e",
    c3: "#225b71"
  },
  {
    id: "pine-ink",
    name: "松墨",
    tone: "dark",
    base: "#0f1917",
    base2: "#172923",
    accent: "#a6d6bd",
    c1: "#2f6154",
    c2: "#2d5970",
    c3: "#476f5f"
  },
  {
    id: "plum-dusk",
    name: "暮紫",
    tone: "dark",
    base: "#181423",
    base2: "#241b30",
    accent: "#e4b0c9",
    c1: "#5c3f7b",
    c2: "#774c6d",
    c3: "#3d5084"
  },
  {
    id: "deep-sea",
    name: "深海",
    tone: "dark",
    base: "#0c1a21",
    base2: "#122a32",
    accent: "#8bd1d0",
    c1: "#1f5e70",
    c2: "#2b5d7c",
    c3: "#315b7c"
  }
]);
function palettesFor(tone) {
  return tone === "dark" ? DARK_PALETTES : LIGHT_PALETTES;
}
function pickStartingPaletteIndex(hour, length = 4) {
  const safeLength = Math.max(1, Math.floor(length));
  let slot;
  if (hour >= 5 && hour < 11) slot = 0;
  else if (hour >= 11 && hour < 16) slot = 1;
  else if (hour >= 16 && hour < 20) slot = 2;
  else slot = 3;
  return Math.min(slot, safeLength - 1);
}

// src/search.ts
var WEIGHTS = {
  title: 120,
  alias: 66,
  heading: 48,
  path: 36,
  tag: 30
};
var TERM_PATTERN = /(?:([a-zA-Z]+):)?"([^"]+)"|(\S+)/g;
var BOUNDARY_PATTERN = /[\s\-_/·.,，。:：]/;
function stripHash(tag) {
  return tag.replace(/^#+/, "");
}
function parentFolder(path) {
  const parts = path.replace(/\\/g, "/").split("/");
  parts.pop();
  return parts.join("/");
}
function parseQuery(query) {
  const terms = [];
  TERM_PATTERN.lastIndex = 0;
  let match;
  while ((match = TERM_PATTERN.exec(query)) !== null) {
    const explicitPrefix = match[1]?.toLocaleLowerCase();
    const raw = (match[2] ?? match[3] ?? "").trim();
    if (!raw) continue;
    let kind = "any";
    let value = raw;
    if (explicitPrefix) {
      if (explicitPrefix === "tag") kind = "tag";
      else if (explicitPrefix === "path") kind = "path";
      else if (explicitPrefix === "title" || explicitPrefix === "file") kind = "title";
    } else {
      const colon = raw.indexOf(":");
      if (colon > 0) {
        const prefix = raw.slice(0, colon).toLocaleLowerCase();
        if (prefix === "tag") {
          kind = "tag";
          value = raw.slice(colon + 1);
        } else if (prefix === "path") {
          kind = "path";
          value = raw.slice(colon + 1);
        } else if (prefix === "title" || prefix === "file") {
          kind = "title";
          value = raw.slice(colon + 1);
        }
      }
      if (kind === "any" && value.startsWith("#") && value.length > 1) {
        kind = "tag";
      }
    }
    const normalizedValue = (kind === "tag" ? stripHash(value) : value).trim().toLocaleLowerCase();
    if (normalizedValue) terms.push({ kind, value: normalizedValue });
  }
  return terms;
}
function matchInText(text, query, weight) {
  const haystack = text.toLocaleLowerCase();
  if (!haystack || !query) return null;
  const direct = haystack.indexOf(query);
  if (direct !== -1) {
    const coverage = query.length / Math.max(1, haystack.length);
    const startsAtBoundary = direct === 0 || BOUNDARY_PATTERN.test(haystack[direct - 1] ?? "");
    const exactBonus = haystack === query ? 28 : 0;
    return {
      score: weight * (1 + coverage * 0.42) + (startsAtBoundary ? 20 : 0) + exactBonus,
      ranges: [[direct, direct + query.length]]
    };
  }
  if (query.length < 2) return null;
  let cursor = 0;
  let previous = -2;
  let first = -1;
  let streak = 0;
  let bestStreak = 0;
  const ranges = [];
  for (const character of query) {
    const position = haystack.indexOf(character, cursor);
    if (position === -1) return null;
    if (first === -1) first = position;
    streak = position === previous + 1 ? streak + 1 : 1;
    bestStreak = Math.max(bestStreak, streak);
    ranges.push([position, position + 1]);
    previous = position;
    cursor = position + 1;
  }
  const span = previous - first + 1;
  const density = query.length / Math.max(1, span);
  const leadingPenalty = Math.min(first, 12) * 0.3;
  return {
    score: weight * (0.34 + density * 0.3) + bestStreak * 1.5 - leadingPenalty,
    ranges
  };
}
function mergeRanges(ranges) {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const range of sorted) {
    const previous = merged[merged.length - 1];
    if (previous && range[0] <= previous[1]) {
      previous[1] = Math.max(previous[1], range[1]);
    } else {
      merged.push([range[0], range[1]]);
    }
  }
  return merged;
}
function fieldOptions(note, term) {
  const title = {
    field: "title",
    text: note.title,
    weight: WEIGHTS.title,
    context: parentFolder(note.path) || "库根目录"
  };
  const aliases = note.aliases.map((text) => ({
    field: "alias",
    text,
    weight: WEIGHTS.alias,
    context: text
  }));
  const headings = note.headings.map((text) => ({
    field: "heading",
    text,
    weight: WEIGHTS.heading,
    context: text
  }));
  const path = {
    field: "path",
    text: note.path,
    weight: WEIGHTS.path,
    context: parentFolder(note.path) || note.path
  };
  const tags = note.tags.map((text) => ({
    field: "tag",
    text: stripHash(text),
    weight: WEIGHTS.tag,
    context: text.startsWith("#") ? text : `#${text}`
  }));
  switch (term.kind) {
    case "title":
      return [title];
    case "path":
      return [path];
    case "tag":
      return tags;
    default:
      return [title, ...aliases, ...headings, path, ...tags];
  }
}
function searchNotes(query, notes, limit = 8) {
  const terms = parseQuery(query);
  if (terms.length === 0 || limit <= 0) return [];
  const hits = [];
  for (const note of notes) {
    let total = 0;
    let contextField = null;
    let context = "";
    let contextScore = -Infinity;
    let fullyMatched = true;
    for (const term of terms) {
      let best = null;
      let bestMatch = null;
      for (const option of fieldOptions(note, term)) {
        const match = matchInText(option.text, term.value, option.weight);
        if (match && (!bestMatch || match.score > bestMatch.score)) {
          best = option;
          bestMatch = match;
        }
      }
      if (!best || !bestMatch) {
        fullyMatched = false;
        break;
      }
      total += bestMatch.score;
      if (best.field !== "title" && bestMatch.score > contextScore) {
        contextField = best.field;
        context = best.context;
        contextScore = bestMatch.score;
      }
    }
    if (!fullyMatched) continue;
    const titleRanges = [];
    for (const term of terms) {
      if (term.kind === "any" || term.kind === "title") {
        const inTitle = matchInText(note.title, term.value, 1);
        if (inTitle) titleRanges.push(...inTitle.ranges);
      }
    }
    const field = contextField ?? "title";
    hits.push({
      ...note,
      score: total,
      field,
      context: contextField === null ? parentFolder(note.path) || "库根目录" : context,
      titleRanges: mergeRanges(titleRanges)
    });
  }
  hits.sort(
    (a, b) => b.score - a.score || a.title.length - b.title.length || a.path.localeCompare(b.path)
  );
  return hits.slice(0, limit);
}

// src/view.ts
var FIELD_LABEL = {
  title: "位置",
  alias: "别名",
  heading: "小标题",
  path: "路径",
  tag: "标签"
};
var FIELD_ICON = {
  title: "file-text",
  alias: "bookmark",
  heading: "heading",
  path: "folder",
  tag: "hash"
};
var VaultHomeView = class _VaultHomeView extends import_obsidian2.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.ready = false;
    this.trayOpen = true;
    this.modLabel = "Ctrl";
    this.activityTabEls = {};
    this.selectedDayKey = "";
    this.calendarMonth = /* @__PURE__ */ new Date();
    this.activityTodayKey = "";
    /** 0: only cover+name centred; 1: current centred layout; 2: split layout. */
    this.stageIndex = 0;
    this.stageTransitioning = false;
    this.wheelLocked = false;
    this.wheelIdleTimer = null;
    this.stageAnimations = [];
    this.clockTimer = null;
    this.searchTimer = null;
    this.bgTimer = null;
    this.themeObserver = null;
    this.logoUsingFallback = false;
    this.bgGeneration = 0;
    this.bgSignature = "";
    this.activeLayerIndex = -1;
    this.bgKind = null;
    this.flowPalettes = [];
    this.paletteCursor = 0;
    this.imageUrls = [];
    this.imageCursor = -1;
    this.notesCache = null;
    this.hits = [];
    this.resultEls = [];
    this.activeIndex = 0;
    this.resultsDismissed = false;
    this.composing = false;
    this.plugin = plugin;
    this.navigation = false;
  }
  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return "主页";
  }
  getIcon() {
    return "house";
  }
  async onOpen() {
    await super.onOpen();
    this.contentEl.empty();
    this.contentEl.addClass("vh-root");
    this.modLabel = /Mac|iPhone|iPad/i.test(navigator.platform) ? "⌘" : "Ctrl";
    this.buildUi();
    this.ready = true;
    this.applyStage(this.plugin.settings.openingStage);
    this.updateClock();
    this.applySettings();
    this.clockTimer = window.setInterval(() => this.updateClock(), 1e3);
    this.registerDomEvent(document, "pointerdown", (evt) => this.onDocumentPointerDown(evt));
    this.registerDomEvent(document, "keydown", (evt) => this.onGlobalKeyDown(evt), {
      capture: true
    });
    this.scope = new import_obsidian2.Scope(this.app.scope);
    this.scope.register(["Mod"], "K", (evt) => {
      evt.preventDefault();
      this.focusSearch();
      return false;
    });
    this.scope.register(["Mod"], "Enter", (evt) => {
      if (!this.inputEl.value.trim()) return true;
      evt.preventDefault();
      void this.openFullTextSearch();
      return false;
    });
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf !== this.leaf || !this.ready || !this.plugin.settings.focusSearchOnOpen) return;
        window.setTimeout(() => {
          if (this.ready && this.app.workspace.activeLeaf === this.leaf) this.focusSearch();
        }, 60);
      })
    );
    const invalidateNotes = () => {
      this.notesCache = null;
    };
    this.registerEvent(this.app.metadataCache.on("changed", invalidateNotes));
    this.registerEvent(this.app.metadataCache.on("resolved", invalidateNotes));
    this.registerEvent(this.app.vault.on("create", invalidateNotes));
    this.registerEvent(this.app.vault.on("delete", invalidateNotes));
    this.registerEvent(this.app.vault.on("rename", invalidateNotes));
    const onWallpaperLibraryChanged = () => {
      if (this.ready && this.plugin.settings.backgroundEnabled && this.plugin.settings.backgroundMode === "local") {
        this.startBackground(true);
      }
    };
    this.registerEvent(this.app.vault.on("create", onWallpaperLibraryChanged));
    this.registerEvent(this.app.vault.on("delete", onWallpaperLibraryChanged));
    this.registerEvent(this.app.vault.on("rename", onWallpaperLibraryChanged));
    this.themeObserver = new MutationObserver(() => {
      if (!this.ready) return;
      const nextTone = this.currentTone();
      if (this.sceneEl.getAttribute("data-vh-tone") !== nextTone) this.startBackground(false);
    });
    this.themeObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  }
  async onClose() {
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
  buildUi() {
    const scene = this.contentEl.createDiv({ cls: "vh-scene" });
    this.sceneEl = scene;
    scene.setAttribute("data-vh-tone", "light");
    scene.setAttribute("data-vh-bg", "flow");
    scene.setAttribute("data-vh-reduce-motion", "false");
    scene.setAttribute("data-vh-act", "0");
    const layerA = scene.createDiv({ cls: "vh-bg-layer", attr: { "aria-hidden": "true" } });
    const layerB = scene.createDiv({ cls: "vh-bg-layer", attr: { "aria-hidden": "true" } });
    this.layers = [layerA, layerB];
    scene.createDiv({ cls: "vh-grain", attr: { "aria-hidden": "true" } });
    scene.createDiv({ cls: "vh-scrim", attr: { "aria-hidden": "true" } });
    const bgToggle = scene.createEl("button", {
      cls: "vh-bg-toggle",
      attr: {
        type: "button",
        "aria-pressed": "true",
        "aria-label": "关闭背景",
        title: "关闭背景（变为纯色页面）"
      }
    });
    this.bgToggleBtn = bgToggle;
    this.bgToggleIconEl = bgToggle.createSpan({
      cls: "vh-bg-toggle-icon",
      attr: { "aria-hidden": "true" }
    });
    this.registerDomEvent(bgToggle, "click", (evt) => {
      evt.stopPropagation();
      this.toggleBackground();
    });
    const stage = scene.createDiv({ cls: "vh-stage" });
    this.stageEl = stage;
    const hero = stage.createDiv({ cls: "vh-hero" });
    this.heroEl = hero;
    const identity = hero.createDiv({ cls: "vh-identity" });
    this.identityEl = identity;
    const logoBtn = identity.createEl("button", {
      cls: "vh-logo-btn",
      attr: {
        type: "button",
        title: "点击更换库图 · 也可以把图片拖到这里",
        "aria-label": "更换库图"
      }
    });
    this.logoBtn = logoBtn;
    const logoImg = logoBtn.createEl("img", {
      cls: "vh-logo-img",
      attr: { alt: "库图", draggable: "false" }
    });
    this.logoImg = logoImg;
    logoImg.draggable = false;
    logoImg.addEventListener("error", () => {
      if (this.logoUsingFallback) return;
      this.logoUsingFallback = true;
      logoImg.src = this.plugin.getFallbackLogoUrl();
    });
    const overlay = logoBtn.createSpan({ cls: "vh-logo-overlay", attr: { "aria-hidden": "true" } });
    (0, import_obsidian2.setIcon)(overlay, "image-plus");
    const clock = logoBtn.createSpan({ cls: "vh-clock", attr: { title: "当前时间" } });
    this.clockEl = clock;
    this.clockTextEl = clock.createSpan({ cls: "vh-clock-text" });
    this.registerDomEvent(logoBtn, "click", () => {
      void this.pickLogoFromDevice();
    });
    this.registerDomEvent(logoBtn, "dragover", (evt) => {
      if (!evt.dataTransfer) return;
      evt.preventDefault();
      evt.dataTransfer.dropEffect = "copy";
      logoBtn.addClass("is-dragging");
    });
    this.registerDomEvent(logoBtn, "dragleave", () => logoBtn.removeClass("is-dragging"));
    this.registerDomEvent(logoBtn, "drop", (evt) => {
      evt.preventDefault();
      logoBtn.removeClass("is-dragging");
      const file = evt.dataTransfer?.files?.[0];
      if (file) void this.importDroppedLogo(file);
    });
    const title = identity.createEl("h1", { cls: "vh-title", attr: { "aria-live": "polite" } });
    this.titleEl = title;
    const right = hero.createDiv({ cls: "vh-right" });
    this.rightEl = right;
    this.nowEl = right.createDiv({
      cls: "vh-now",
      attr: { "aria-label": "当前日期和时间" }
    });
    this.nowDateEl = this.nowEl.createDiv({ cls: "vh-now-date" });
    this.nowTimeEl = this.nowEl.createDiv({ cls: "vh-now-time" });
    const area = right.createDiv({ cls: "vh-search-area is-tray-open" });
    this.searchArea = area;
    this.trayOpen = true;
    const uid = Math.random().toString(36).slice(2, 9);
    const trayId = `vh-tray-${uid}`;
    const form = area.createEl("form", {
      cls: "vh-search-shell",
      attr: { role: "search", autocomplete: "off" }
    });
    this.formEl = form;
    const searchMain = form.createDiv({ cls: "vh-search-main" });
    const input = searchMain.createEl("input", {
      cls: "vh-search-input",
      attr: {
        type: "search",
        placeholder: "搜索笔记…",
        "aria-label": "搜索库中的笔记",
        autocomplete: "off",
        autocapitalize: "off",
        spellcheck: "false",
        enterkeyhint: "search",
        role: "combobox",
        "aria-autocomplete": "list",
        "aria-expanded": "false",
        "aria-keyshortcuts": "Control+K Meta+K"
      }
    });
    this.inputEl = input;
    const clearBtn = searchMain.createEl("button", {
      cls: "vh-clear-btn",
      attr: { type: "button", "aria-label": "清空查询", title: "清空查询 (Esc)" }
    });
    this.clearBtn = clearBtn;
    (0, import_obsidian2.setIcon)(clearBtn, "x");
    const toolbar = form.createDiv({ cls: "vh-search-toolbar" });
    const lead = toolbar.createDiv({ cls: "vh-search-lead" });
    const trayToggle = lead.createEl("button", {
      cls: "vh-tray-toggle",
      attr: {
        type: "button",
        "aria-label": "显示或隐藏搜索筛选",
        "aria-expanded": "true",
        "aria-controls": trayId,
        title: "显示或隐藏搜索筛选"
      }
    });
    this.trayToggleBtn = trayToggle;
    (0, import_obsidian2.setIcon)(trayToggle, "plus");
    lead.createSpan({ cls: "vh-search-mode", text: "即时搜索" });
    const actions = toolbar.createDiv({ cls: "vh-search-actions" });
    actions.createSpan({ cls: "vh-search-sort", text: "最相关" });
    const submitBtn = actions.createEl("button", {
      cls: "vh-submit-btn",
      attr: { type: "button", "aria-label": "打开第一条结果", title: "打开第一条结果 (Enter)" }
    });
    this.submitBtn = submitBtn;
    submitBtn.disabled = true;
    (0, import_obsidian2.setIcon)(submitBtn, "arrow-up");
    const tray = area.createDiv({
      cls: "vh-search-tray",
      attr: { id: trayId, "aria-label": "搜索筛选" }
    });
    tray.createSpan({ cls: "vh-tray-label", text: "用字段缩小范围" });
    const trayChips = tray.createDiv({ cls: "vh-tray-chips" });
    const chipDefinitions = [
      { prefix: "tag:", label: "标签", color: "tag", icon: "hash" },
      { prefix: "path:", label: "路径", color: "path", icon: "folder" },
      { prefix: "title:", label: "标题", color: "title", icon: "heading" },
      { prefix: "file:", label: "文件名", color: "file", icon: "file-text" }
    ];
    for (const chipDefinition of chipDefinitions) {
      const chip = trayChips.createEl("button", {
        cls: "vh-tray-chip",
        attr: {
          type: "button",
          title: `添加 ${chipDefinition.prefix} 按${chipDefinition.label}搜索`
        }
      });
      const chipIcon = chip.createSpan({
        cls: `vh-tray-icon is-${chipDefinition.color}`,
        attr: { "aria-hidden": "true" }
      });
      (0, import_obsidian2.setIcon)(chipIcon, chipDefinition.icon);
      chip.createSpan({ cls: "vh-tray-chip-label", text: chipDefinition.label });
      chip.addEventListener("click", () => this.applySearchPrefix(chipDefinition.prefix));
    }
    const trayClose = tray.createEl("button", {
      cls: "vh-tray-close",
      attr: { type: "button", "aria-label": "收起搜索筛选", title: "收起搜索筛选" }
    });
    (0, import_obsidian2.setIcon)(trayClose, "x");
    trayClose.addEventListener("click", () => {
      this.setTrayOpen(false);
      this.inputEl.focus({ preventScroll: true });
    });
    const results = area.createDiv({ cls: "vh-results", attr: { "aria-label": "搜索结果" } });
    this.resultsEl = results;
    const resultsList = results.createDiv({
      cls: "vh-results-list",
      attr: { role: "listbox", "aria-label": "笔记结果" }
    });
    this.resultsListEl = resultsList;
    resultsList.id = `vh-results-${Math.random().toString(36).slice(2, 9)}`;
    input.setAttribute("aria-controls", resultsList.id);
    const fulltextBtn = results.createEl("button", {
      cls: "vh-fulltext-btn",
      attr: {
        type: "button",
        title: "用 Obsidian 核心搜索查找笔记全文 (Ctrl / ⌘ + Enter)"
      }
    });
    this.fulltextBtn = fulltextBtn;
    const ftIcon = fulltextBtn.createSpan({ cls: "vh-fulltext-icon", attr: { "aria-hidden": "true" } });
    (0, import_obsidian2.setIcon)(ftIcon, "text-search");
    this.fulltextLabelEl = fulltextBtn.createSpan({ cls: "vh-fulltext-label" });
    fulltextBtn.createEl("kbd", {
      cls: "vh-fulltext-kbd",
      text: `${this.modLabel} ↵`,
      attr: { "aria-hidden": "true" }
    });
    this.registerDomEvent(input, "compositionstart", () => {
      this.composing = true;
    });
    this.registerDomEvent(input, "compositionend", () => {
      this.composing = false;
      this.onSearchInput();
    });
    this.registerDomEvent(input, "input", () => this.onSearchInput());
    this.registerDomEvent(input, "keydown", (evt) => this.onInputKeyDown(evt));
    this.registerDomEvent(input, "focus", () => {
      area.addClass("is-focused");
      if (this.inputEl.value.trim() && this.resultsDismissed) {
        this.resultsDismissed = false;
        this.runSearch();
      }
    });
    this.registerDomEvent(input, "blur", () => area.removeClass("is-focused"));
    this.registerDomEvent(form, "submit", (evt) => {
      evt.preventDefault();
      this.submitQuery();
    });
    this.registerDomEvent(trayToggle, "click", () => {
      this.setTrayOpen(!this.trayOpen);
      this.inputEl.focus({ preventScroll: true });
    });
    this.registerDomEvent(clearBtn, "click", () => this.clearQuery(true));
    this.registerDomEvent(submitBtn, "click", () => this.submitQuery());
    this.registerDomEvent(fulltextBtn, "click", () => {
      void this.openFullTextSearch();
    });
    this.buildActivityUi(hero);
    this.buildScrollHint(scene);
    this.registerDomEvent(scene, "wheel", (evt) => this.onStageWheel(evt), {
      passive: false
    });
  }
  // -------------------------------------------------------------------------
  // Three-stage cover: centred cover -> current layout -> split layout
  // -------------------------------------------------------------------------
  buildScrollHint(scene) {
    const hint = scene.createEl("button", {
      cls: "vh-scroll-hint",
      attr: { type: "button", "aria-label": "向下滚动查看搜索栏" }
    });
    this.scrollHintEl = hint;
    this.scrollHintLabelEl = hint.createSpan({ cls: "vh-scroll-hint-label", text: "向下滚动" });
    const icon = hint.createSpan({ cls: "vh-scroll-hint-icon", attr: { "aria-hidden": "true" } });
    (0, import_obsidian2.setIcon)(icon, "chevron-down");
    this.registerDomEvent(hint, "click", () => {
      if (this.stageTransitioning) return;
      void this.setStage(Math.min(2, this.stageIndex + 1), true);
    });
  }
  updateScrollHint() {
    if (!this.scrollHintEl) return;
    const first = this.stageIndex === 0;
    this.scrollHintLabelEl.setText(first ? "向下滚动" : "继续向下滚动");
    this.scrollHintEl.setAttribute(
      "aria-label",
      first ? "向下滚动查看搜索栏" : "继续向下滚动查看分栏布局"
    );
  }
  applyStage(next) {
    this.stageIndex = next;
    this.sceneEl.setAttribute("data-vh-act", String(next));
    this.updateScrollHint();
  }
  /** Apply a changed opening-stage setting to an already mounted homepage. */
  jumpToOpeningStage() {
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
  wheelOverNestedScroll(target, deltaY) {
    let element = target instanceof Element ? target : null;
    while (element && element !== this.stageEl) {
      if (element instanceof HTMLElement && element.scrollHeight > element.clientHeight + 1) {
        const maxScroll = element.scrollHeight - element.clientHeight;
        if (deltaY < 0 && element.scrollTop > 0 || deltaY > 0 && element.scrollTop < maxScroll - 1) {
          return true;
        }
      }
      element = element.parentElement;
    }
    return false;
  }
  onStageWheel(evt) {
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
  armWheelAfterQuiet() {
    if (this.wheelIdleTimer !== null) window.clearTimeout(this.wheelIdleTimer);
    this.wheelIdleTimer = window.setTimeout(() => {
      this.wheelIdleTimer = null;
      if (!this.stageTransitioning) this.wheelLocked = false;
    }, 180);
  }
  prefersReducedStageMotion() {
    return this.plugin.settings.reduceMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  trackStageAnimation(animation) {
    if (animation) this.stageAnimations.push(animation);
    return animation;
  }
  flipStageElement(element, before, duration, delay = 0) {
    const after = element.getBoundingClientRect();
    if (after.width <= 0 || after.height <= 0) return null;
    const computed = getComputedStyle(this.heroEl);
    const zoom = Number.parseFloat(computed.zoom ?? "1") || 1;
    const dx = (before.left - after.left) / zoom;
    const dy = (before.top - after.top) / zoom;
    const scaleX = before.width / after.width;
    const scaleY = before.height / after.height;
    const moved = Math.abs(dx) >= 0.25 || Math.abs(dy) >= 0.25;
    const resized = Math.abs(scaleX - 1) >= 5e-3 || Math.abs(scaleY - 1) >= 5e-3;
    if (!moved && !resized) return null;
    const from = `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`;
    return this.trackStageAnimation(
      element.animate(
        [
          { transform: from, transformOrigin: "top left" },
          { transform: "translate(0px, 0px) scale(1, 1)", transformOrigin: "top left" }
        ],
        {
          duration,
          delay,
          easing: "cubic-bezier(0.65, 0, 0.35, 1)",
          fill: "both"
        }
      )
    );
  }
  fadeStageElementIn(element, offsetY, duration, delay = 0) {
    const targetOpacity = getComputedStyle(element).opacity;
    return this.trackStageAnimation(
      element.animate(
        [
          { opacity: "0", transform: `translateY(${offsetY}px)` },
          { opacity: targetOpacity, transform: "translateY(0px)" }
        ],
        {
          duration,
          delay,
          easing: "cubic-bezier(0.65, 0, 0.35, 1)",
          fill: "both"
        }
      )
    );
  }
  fadeStageElementOut(element, offsetY, duration) {
    const fromOpacity = getComputedStyle(element).opacity;
    return this.trackStageAnimation(
      element.animate(
        [
          { opacity: fromOpacity, transform: "translateY(0px)" },
          { opacity: "0", transform: `translateY(${offsetY}px)` }
        ],
        { duration, easing: "ease-in", fill: "both" }
      )
    );
  }
  async waitForStageAnimations(animations) {
    await Promise.all(
      animations.filter((animation) => animation !== null).map((animation) => animation.finished.catch(() => void 0))
    );
  }
  async setStage(next, animate) {
    next = Math.max(0, Math.min(2, Math.round(next)));
    if (next === this.stageIndex || this.stageTransitioning) return;
    const previous = this.stageIndex;
    this.stageTransitioning = true;
    const local = [];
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
          this.fadeStageElementOut(this.activityEl, 16, 180)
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
  buildActivityUi(hero) {
    const now = /* @__PURE__ */ new Date();
    this.activityTodayKey = dayKey(now);
    this.selectedDayKey = this.activityTodayKey;
    this.calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1, 12);
    const section = hero.createEl("section", {
      cls: "vh-activity",
      attr: { "aria-label": "笔记活跃度" }
    });
    this.activityEl = section;
    const head = section.createDiv({ cls: "vh-activity-head" });
    const mark = head.createSpan({ cls: "vh-activity-mark", attr: { "aria-hidden": "true" } });
    (0, import_obsidian2.setIcon)(mark, "flame");
    const heading = head.createDiv({ cls: "vh-activity-heading" });
    heading.createSpan({ cls: "vh-activity-title", text: "笔记活跃度" });
    this.activitySummaryEl = heading.createSpan({ cls: "vh-activity-summary" });
    const switcher = head.createDiv({
      cls: "vh-activity-switch",
      attr: { role: "tablist", "aria-label": "笔记活跃度视图" }
    });
    const uid = Math.random().toString(36).slice(2, 9);
    const panels = {};
    const definitions = [
      { view: "heatmap", label: "热力图", icon: "flame" },
      { view: "calendar", label: "日历", icon: "calendar-days" }
    ];
    for (const definition of definitions) {
      const tab = switcher.createEl("button", {
        cls: "vh-activity-tab",
        attr: {
          type: "button",
          role: "tab",
          id: `vh-activity-tab-${definition.view}-${uid}`,
          "aria-selected": "false",
          "aria-controls": `vh-activity-panel-${definition.view}-${uid}`
        }
      });
      const icon = tab.createSpan({ cls: "vh-activity-tab-icon", attr: { "aria-hidden": "true" } });
      (0, import_obsidian2.setIcon)(icon, definition.icon);
      tab.createSpan({ cls: "vh-activity-tab-label", text: definition.label });
      tab.tabIndex = -1;
      tab.addEventListener("click", () => {
        void this.setActivityView(definition.view);
      });
      this.activityTabEls[definition.view] = tab;
      const panel = section.createDiv({
        cls: "vh-activity-panel",
        attr: {
          id: `vh-activity-panel-${definition.view}-${uid}`,
          role: "tabpanel",
          "aria-labelledby": `vh-activity-tab-${definition.view}-${uid}`
        }
      });
      panels[definition.view] = panel;
    }
    this.activityPanelEls = panels;
    this.refreshActivity();
  }
  async setActivityView(view) {
    if (this.plugin.settings.activityView === view) {
      this.refreshActivity();
      return;
    }
    try {
      await this.plugin.updateSettings({ activityView: view });
    } catch (error) {
      this.plugin.reportError("切换活跃度视图失败", error);
    }
  }
  /** Called by the plugin when activity changes or settings are applied. */
  refreshActivity() {
    if (!this.ready || !this.activityEl) return;
    const now = /* @__PURE__ */ new Date();
    const nextToday = dayKey(now);
    if (this.activityTodayKey && nextToday !== this.activityTodayKey && this.selectedDayKey === this.activityTodayKey) {
      this.selectedDayKey = nextToday;
      this.calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1, 12);
    }
    this.activityTodayKey = nextToday;
    const view = this.plugin.settings.activityView;
    this.activityEl.setAttribute("data-view", view);
    for (const candidate of ["heatmap", "calendar"]) {
      const tab = this.activityTabEls[candidate];
      if (!tab) continue;
      const active = candidate === view;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      this.activityPanelEls[candidate].hidden = !active;
    }
    if (view === "heatmap") this.renderHeatmap();
    else this.renderCalendar();
  }
  activityDays() {
    return this.plugin.getActivityDays();
  }
  dayLabel(date) {
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }
  notePreview(notes) {
    const names = notes.map((note) => note.basename);
    if (names.length > 5) return `${names.slice(0, 5).join("、")} 等 ${names.length} 篇`;
    return names.join("、");
  }
  activityLegend(parent, showGoal) {
    const footer = parent.createDiv({ cls: "vh-heatmap-footer" });
    const legend = footer.createDiv({ cls: "vh-activity-legend", attr: { "aria-hidden": "true" } });
    legend.createSpan({ cls: "vh-activity-legend-word", text: "少" });
    for (let level = 0; level <= ACTIVITY_GOAL; level += 1) {
      legend.createSpan({ cls: `vh-heat-swatch is-level-${level}` });
    }
    legend.createSpan({ cls: "vh-activity-legend-word", text: "多" });
    if (showGoal) footer.createSpan({ cls: "vh-activity-goal", text: "每天 4 篇为满格" });
  }
  renderHeatmap() {
    const now = /* @__PURE__ */ new Date();
    const weeks = buildHeatmap(now, this.activityDays());
    const flat = weeks.flat();
    const total = flat.reduce((sum, cell) => sum + cell.count, 0);
    this.activitySummaryEl.setText(String(now.getFullYear()));
    const panel = this.activityPanelEls.heatmap;
    panel.empty();
    const wrap = panel.createDiv({ cls: "vh-heatmap-wrap" });
    const weekdays = wrap.createDiv({ cls: "vh-heatmap-weekdays", attr: { "aria-hidden": "true" } });
    for (const label of ["日", "一", "二", "三", "四", "五", "六"]) {
      weekdays.createSpan({ text: label });
    }
    const column = wrap.createDiv({ cls: "vh-heatmap-column" });
    const months = column.createDiv({ cls: "vh-heatmap-months", attr: { "aria-hidden": "true" } });
    const labels = /* @__PURE__ */ new Map();
    let previousMonth = "";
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
      months.createSpan({ text: labels.get(index) ?? "" });
    }
    const gridLabelId = `vh-heatmap-label-${Math.random().toString(36).slice(2, 9)}`;
    column.createSpan({
      cls: "vh-visually-hidden",
      text: `最近半年每日笔记活跃度，共活跃 ${total} 次`,
      attr: { id: gridLabelId }
    });
    const grid = column.createDiv({
      cls: "vh-heatmap",
      attr: { role: "grid", "aria-labelledby": gridLabelId }
    });
    for (const week of weeks) {
      for (const cell of week) grid.appendChild(this.createHeatmapCell(cell));
    }
    const footer = panel.createDiv({ cls: "vh-heatmap-footer is-heatmap-only" });
    footer.createSpan({
      cls: "vh-heat-help",
      text: "?",
      attr: {
        role: "note",
        tabindex: "0",
        "aria-label": `活跃度图例：0 篇为空格，1、2、3 篇逐级加深，4 篇及以上为满格主题色。近半年共活跃 ${total} 次。`
      }
    });
  }
  createHeatmapCell(cell) {
    if (cell.isFuture) {
      const placeholder = document.createElement("span");
      placeholder.className = "vh-heat-cell is-future";
      placeholder.setAttribute("aria-hidden", "true");
      return placeholder;
    }
    const label = this.dayLabel(cell.date);
    const countText = cell.count > 0 ? `活跃 ${cell.count} 篇笔记` : "没有活跃笔记";
    const button = document.createElement("button");
    button.type = "button";
    const selected = cell.key === this.selectedDayKey;
    button.className = `vh-heat-cell is-level-${cell.level}${selected ? " is-selected" : ""}${cell.key === this.activityTodayKey ? " is-today" : ""}`;
    button.setAttribute("aria-pressed", String(selected));
    const accessibleName = document.createElement("span");
    accessibleName.className = "vh-visually-hidden";
    accessibleName.textContent = `${label}，${countText}${selected ? "，已选中" : ""}${cell.key === this.activityTodayKey ? "，今天" : ""}`;
    button.appendChild(accessibleName);
    button.addEventListener("click", () => {
      void this.openDayInCalendar(cell.key);
    });
    return button;
  }
  async openDayInCalendar(key) {
    const date = parseDayKey(key);
    if (!date) return;
    this.selectedDayKey = key;
    this.calendarMonth = new Date(date.getFullYear(), date.getMonth(), 1, 12);
    await this.setActivityView("calendar");
  }
  calendarButton(parent, icon, label) {
    const button = parent.createEl("button", {
      cls: "vh-calendar-nav-btn",
      attr: { type: "button", "aria-label": label, title: label }
    });
    (0, import_obsidian2.setIcon)(button, icon);
    return button;
  }
  renderCalendar() {
    const now = /* @__PURE__ */ new Date();
    const year = this.calendarMonth.getFullYear();
    const month = this.calendarMonth.getMonth();
    const weeks = buildMonthCalendar(year, month, now, this.activityDays());
    const cells = weeks.flat();
    const monthTotal = cells.filter((cell) => cell.inMonth).reduce((sum, cell) => sum + cell.count, 0);
    this.activitySummaryEl.setText(`${year}年${month + 1}月 · 活跃 ${monthTotal} 次`);
    const panel = this.activityPanelEls.calendar;
    panel.empty();
    const toolbar = panel.createDiv({ cls: "vh-calendar-toolbar" });
    const nav = toolbar.createDiv({ cls: "vh-calendar-nav" });
    const previous = this.calendarButton(nav, "chevron-left", "上个月");
    previous.addEventListener("click", () => {
      this.calendarMonth = new Date(year, month - 1, 1, 12);
      this.selectedDayKey = dayKey(this.calendarMonth);
      this.refreshActivity();
    });
    nav.createDiv({
      cls: "vh-calendar-month-title",
      text: `${year}年${month + 1}月`,
      attr: { "aria-live": "polite" }
    });
    const next = this.calendarButton(nav, "chevron-right", "下个月");
    const canGoNext = year < now.getFullYear() || year === now.getFullYear() && month < now.getMonth();
    next.disabled = !canGoNext;
    next.addEventListener("click", () => {
      if (!canGoNext) return;
      this.calendarMonth = new Date(year, month + 1, 1, 12);
      this.selectedDayKey = dayKey(this.calendarMonth);
      this.refreshActivity();
    });
    const todayButton = toolbar.createEl("button", {
      cls: "vh-calendar-today-btn",
      text: "今天",
      attr: { type: "button", title: "回到今天", "aria-label": "回到今天" }
    });
    todayButton.addEventListener("click", () => {
      this.calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1, 12);
      this.selectedDayKey = this.activityTodayKey;
      this.refreshActivity();
    });
    const weekdays = panel.createDiv({ cls: "vh-calendar-weekdays", attr: { "aria-hidden": "true" } });
    for (const label of ["一", "二", "三", "四", "五", "六", "日"]) {
      weekdays.createSpan({ text: label });
    }
    const grid = panel.createDiv({
      cls: "vh-calendar-grid",
      attr: { role: "grid", "aria-label": `${year}年${month + 1}月每日笔记活跃度` }
    });
    for (const cell of cells) grid.appendChild(this.createCalendarCell(cell));
    this.renderActivityDetails(panel);
    this.activityLegend(panel, false);
  }
  createCalendarCell(cell) {
    const notes = cell.count > 0 ? this.plugin.getActiveNotesForDay(cell.key) : [];
    const label = `${cell.date.getFullYear()}年${cell.date.getMonth() + 1}月${cell.day}日`;
    const countText = cell.count > 0 ? `活跃 ${cell.count} 篇笔记` : "没有活跃笔记";
    const button = document.createElement("button");
    button.type = "button";
    const classes = ["vh-calendar-day", `is-level-${cell.level}`];
    if (!cell.inMonth) classes.push("is-outside");
    if (cell.isToday) classes.push("is-today");
    if (cell.isFuture) classes.push("is-future");
    if (cell.key === this.selectedDayKey) classes.push("is-selected");
    button.className = classes.join(" ");
    button.setAttribute("aria-label", `${label}，${countText}`);
    button.setAttribute("aria-pressed", String(cell.key === this.selectedDayKey));
    let title = `${cell.date.getMonth() + 1}月${cell.day}日 · ${countText}`;
    if (cell.isToday) title += " · 今天";
    if (notes.length > 0) title += `
${this.notePreview(notes)}`;
    button.title = title;
    button.createSpan({ cls: "vh-calendar-day-number", text: String(cell.day) });
    if (cell.count > 0) {
      button.createSpan({ cls: "vh-calendar-day-count", text: `${cell.count} 篇` });
    }
    button.addEventListener("click", () => {
      const date = parseDayKey(cell.key);
      if (!date) return;
      this.selectedDayKey = cell.key;
      if (!cell.inMonth) this.calendarMonth = new Date(date.getFullYear(), date.getMonth(), 1, 12);
      this.refreshActivity();
    });
    return button;
  }
  renderActivityDetails(parent) {
    const date = parseDayKey(this.selectedDayKey) ?? /* @__PURE__ */ new Date();
    const notes = this.plugin.getActiveNotesForDay(this.selectedDayKey);
    const details = parent.createDiv({ cls: "vh-activity-details", attr: { "aria-live": "polite" } });
    const head = details.createDiv({ cls: "vh-activity-detail-head" });
    const weekday = ["日", "一", "二", "三", "四", "五", "六"][date.getDay()];
    head.createSpan({
      cls: "vh-activity-detail-date",
      text: `${date.getMonth() + 1}月${date.getDate()}日 · 周${weekday}${this.selectedDayKey === this.activityTodayKey ? " · 今天" : ""}`
    });
    head.createSpan({
      cls: `vh-activity-detail-count${notes.length === 0 ? " is-empty" : ""}`,
      text: notes.length > 0 ? `活跃 ${notes.length} 篇` : "没有活跃笔记"
    });
    if (notes.length === 0) {
      details.createDiv({ cls: "vh-activity-empty", text: "这一天没有新建或修改过的 Markdown 笔记。" });
      return;
    }
    const list = details.createEl("ul", { cls: "vh-activity-note-list" });
    for (const note of notes) {
      const item = list.createEl("li", { cls: "vh-activity-note" });
      const icon = item.createSpan({ cls: "vh-activity-note-icon", attr: { "aria-hidden": "true" } });
      (0, import_obsidian2.setIcon)(icon, "file-text");
      const copy = item.createDiv({ cls: "vh-activity-note-copy" });
      copy.createSpan({ cls: "vh-activity-note-title", text: note.basename });
      copy.createSpan({ cls: "vh-activity-note-path", text: note.path });
    }
  }
  applySettings() {
    if (!this.ready) return;
    this.refreshIdentity();
    this.sceneEl.setAttribute("data-vh-reduce-motion", String(this.plugin.settings.reduceMotion));
    this.clockEl.hidden = !this.plugin.settings.showClock;
    this.refreshBackgroundToggle();
    this.updateClock();
    this.refreshActivity();
    this.startBackground(false);
  }
  refreshBackgroundToggle() {
    const enabled = this.plugin.settings.backgroundEnabled;
    this.bgToggleBtn.setAttribute("aria-pressed", String(enabled));
    this.bgToggleBtn.setAttribute("aria-label", enabled ? "关闭背景" : "开启背景");
    this.bgToggleBtn.setAttribute(
      "title",
      enabled ? "关闭背景（变为纯色页面）" : "开启背景"
    );
    (0, import_obsidian2.setIcon)(this.bgToggleIconEl, enabled ? "image" : "image-off");
  }
  toggleBackground() {
    const next = !this.plugin.settings.backgroundEnabled;
    void this.plugin.updateSettings({ backgroundEnabled: next }).catch((error) => this.plugin.reportError("切换背景失败", error));
  }
  refreshIdentity() {
    if (!this.ready) return;
    const title = this.plugin.getHomeTitle();
    this.titleEl.setText(title);
    this.titleEl.setAttribute("title", title);
    const resolved = this.plugin.resolveVaultImageUrl();
    this.logoUsingFallback = resolved.isFallback;
    this.logoImg.src = resolved.url;
    this.logoImg.alt = `${title} 的库图`;
    this.logoBtn.setAttribute("aria-label", `更换库图 · 当前：${resolved.label}`);
    this.logoBtn.setAttribute("title", `当前库图：${resolved.label}
点击更换，或把图片拖到这里`);
  }
  updateClock() {
    const now = /* @__PURE__ */ new Date();
    const text = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    this.clockTextEl.setText(text);
    this.clockEl.setAttribute("aria-label", `当前时间 ${text}`);
    const dateText = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 · 星期${["日", "一", "二", "三", "四", "五", "六"][now.getDay()]}`;
    this.nowDateEl.setText(dateText);
    this.nowTimeEl.setText(text);
    this.nowEl.setAttribute("aria-label", `当前日期和时间：${dateText} ${text}`);
    if (this.ready && dayKey(now) !== this.activityTodayKey) this.refreshActivity();
  }
  async pickLogoFromDevice() {
    try {
      const path = await this.plugin.pickAndImportVaultImage();
      if (!path) return;
      await this.plugin.updateSettings({ vaultImage: path });
      new import_obsidian2.Notice("库图已保存到插件文件夹。");
    } catch (error) {
      this.plugin.reportError("更换库图失败", error);
    }
  }
  async importDroppedLogo(file) {
    try {
      const path = await this.plugin.importImageFile(file);
      await this.plugin.updateSettings({ vaultImage: path });
      new import_obsidian2.Notice("库图已保存到插件文件夹。");
    } catch (error) {
      this.plugin.reportError("更换库图失败", error);
    }
  }
  // ---------------------------------------------------------------------------
  // Living background
  // ---------------------------------------------------------------------------
  currentTone() {
    return document.body.classList.contains("theme-dark") ? "dark" : "light";
  }
  stopBgTimer() {
    if (this.bgTimer !== null) {
      window.clearInterval(this.bgTimer);
      this.bgTimer = null;
    }
  }
  clearActiveLayers() {
    for (const layer of this.layers) {
      layer.classList.remove("is-active", "is-image");
      layer.removeAttribute("style");
      layer.removeAttribute("data-vh-kind");
      layer.removeAttribute("data-vh-palette");
    }
    this.activeLayerIndex = -1;
    this.sceneEl.removeAttribute("data-vh-palette");
    this.sceneEl.style.removeProperty("--vh-accent");
  }
  startBackground(force) {
    if (!this.ready) return;
    const settings = this.plugin.settings;
    const tone = this.currentTone();
    this.sceneEl.setAttribute("data-vh-tone", tone);
    const signature = [
      tone,
      settings.backgroundEnabled ? "background-on" : "background-off",
      settings.backgroundMode,
      clampInterval(settings.backgroundInterval),
      settings.backgroundMode === "local" ? settings.wallpaperFolder : "",
      settings.backgroundMode !== "flow" && settings.wallpaperShuffle ? "1" : "0"
    ].join("|");
    if (!force && signature === this.bgSignature) return;
    this.bgSignature = signature;
    const generation = this.bgGeneration += 1;
    this.stopBgTimer();
    this.clearActiveLayers();
    if (!settings.backgroundEnabled) {
      this.bgKind = null;
      this.sceneEl.setAttribute("data-vh-bg", "off");
      this.sceneEl.removeAttribute("data-vh-palette");
      this.sceneEl.removeAttribute("data-vh-image");
      return;
    }
    if (settings.backgroundMode === "local") {
      const excluded = settings.vaultImage && !/^https?:\/\//i.test(settings.vaultImage) && !this.plugin.isPluginStoredImage(settings.vaultImage) ? [settings.vaultImage.replace(/\\/g, "/").replace(/^\/+/, "")] : [];
      const files = pickWallpaperPaths(this.app.vault.getFiles(), settings.wallpaperFolder, excluded);
      const urls = files.map((file) => this.app.vault.getResourcePath(file));
      if (urls.length > 0) {
        this.startImageCycle(urls, settings.wallpaperShuffle);
      } else {
        this.startFlowCycle(tone);
        new import_obsidian2.Notice("没有找到可轮播的图片，已暂用内置流光背景。");
      }
      return;
    }
    if (settings.backgroundMode === "bing") {
      const cached = this.plugin.getCachedBingWallpapers();
      if (cached.length > 0) {
        this.startImageCycle(cached, settings.wallpaperShuffle);
        return;
      }
      this.startFlowCycle(tone);
      void this.plugin.getBingWallpapers().then((urls) => {
        if (generation !== this.bgGeneration || !this.ready) return;
        if (this.plugin.settings.backgroundMode !== "bing") return;
        this.startImageCycle(urls, this.plugin.settings.wallpaperShuffle);
      }).catch((error) => {
        if (generation !== this.bgGeneration || !this.ready) return;
        console.warn("[曜石主页] Bing wallpaper fetch failed", error);
        new import_obsidian2.Notice("未能获取每日壁纸，已使用内置流光背景。");
      });
      return;
    }
    this.startFlowCycle(tone);
  }
  startFlowCycle(tone) {
    this.stopBgTimer();
    this.bgKind = "flow";
    this.sceneEl.setAttribute("data-vh-bg", "flow");
    this.sceneEl.removeAttribute("data-vh-image");
    this.flowPalettes = palettesFor(tone);
    this.paletteCursor = pickStartingPaletteIndex((/* @__PURE__ */ new Date()).getHours(), this.flowPalettes.length);
    const first = this.flowPalettes[this.paletteCursor];
    if (!first) return;
    this.showFlowPalette(first);
    const intervalMs = clampInterval(this.plugin.settings.backgroundInterval) * 1e3;
    this.bgTimer = window.setInterval(() => {
      if (this.bgKind !== "flow" || document.hidden || this.flowPalettes.length < 2) return;
      this.paletteCursor = (this.paletteCursor + 1) % this.flowPalettes.length;
      const next = this.flowPalettes[this.paletteCursor];
      if (next) this.showFlowPalette(next);
    }, intervalMs);
  }
  showFlowPalette(palette) {
    const nextIndex = this.activeLayerIndex === -1 ? 0 : (this.activeLayerIndex + 1) % 2;
    const target = this.layers[nextIndex];
    const previous = this.layers[this.activeLayerIndex];
    if (!target) return;
    target.classList.remove("is-image");
    target.style.backgroundImage = "";
    target.style.setProperty("--vh-base", palette.base);
    target.style.setProperty("--vh-base2", palette.base2);
    target.style.setProperty("--vh-c1", palette.c1);
    target.style.setProperty("--vh-c2", palette.c2);
    target.style.setProperty("--vh-c3", palette.c3);
    target.setAttribute("data-vh-kind", "flow");
    target.setAttribute("data-vh-palette", palette.id);
    this.sceneEl.style.setProperty("--vh-accent", palette.accent);
    this.sceneEl.setAttribute("data-vh-palette", palette.id);
    this.sceneEl.setAttribute("data-vh-bg", "flow");
    void target.offsetWidth;
    target.classList.add("is-active");
    previous?.classList.remove("is-active");
    this.activeLayerIndex = nextIndex;
  }
  startImageCycle(urls, shuffle) {
    if (urls.length === 0) return;
    this.stopBgTimer();
    this.bgKind = "image";
    this.imageUrls = shuffle ? shuffleCopy(urls) : [...urls];
    this.imageCursor = -1;
    this.sceneEl.setAttribute("data-vh-bg", "image");
    this.sceneEl.removeAttribute("data-vh-palette");
    this.sceneEl.style.removeProperty("--vh-accent");
    this.showNextImage();
    if (this.imageUrls.length > 1) {
      const intervalMs = clampInterval(this.plugin.settings.backgroundInterval) * 1e3;
      this.bgTimer = window.setInterval(() => {
        if (this.bgKind !== "image" || document.hidden) return;
        this.showNextImage();
      }, intervalMs);
    }
  }
  showNextImage() {
    if (this.imageUrls.length === 0) return;
    this.imageCursor = (this.imageCursor + 1) % this.imageUrls.length;
    const url = this.imageUrls[this.imageCursor];
    if (!url) return;
    this.showImageLayer(url);
    this.sceneEl.setAttribute("data-vh-image", String(this.imageCursor + 1));
  }
  showImageLayer(url) {
    const nextIndex = this.activeLayerIndex === -1 ? 0 : (this.activeLayerIndex + 1) % 2;
    const target = this.layers[nextIndex];
    const previous = this.layers[this.activeLayerIndex];
    if (!target) return;
    const escaped = url.replace(/["\\\n\r]/g, (character) => `\\${character}`);
    target.style.backgroundImage = `url("${escaped}")`;
    target.classList.add("is-image");
    target.setAttribute("data-vh-kind", "image");
    target.removeAttribute("data-vh-palette");
    this.sceneEl.setAttribute("data-vh-bg", "image");
    void target.offsetWidth;
    target.classList.add("is-active");
    previous?.classList.remove("is-active");
    this.activeLayerIndex = nextIndex;
  }
  cycleBackgroundNow() {
    if (!this.ready) return;
    if (this.bgKind === "flow" && this.flowPalettes.length > 1) {
      this.paletteCursor = (this.paletteCursor + 1) % this.flowPalettes.length;
      const next = this.flowPalettes[this.paletteCursor];
      if (next) this.showFlowPalette(next);
      return;
    }
    if (this.bgKind === "image" && this.imageUrls.length > 1) this.showNextImage();
  }
  // ---------------------------------------------------------------------------
  // Query bar
  // ---------------------------------------------------------------------------
  focusSearch() {
    if (!this.ready) return;
    this.resultsDismissed = false;
    this.inputEl.focus({ preventScroll: true });
    this.inputEl.select();
    if (this.inputEl.value.trim()) this.runSearch();
  }
  setTrayOpen(open) {
    this.trayOpen = open;
    this.searchArea.classList.toggle("is-tray-open", open);
    this.trayToggleBtn.setAttribute("aria-expanded", String(open));
    this.trayToggleBtn.setAttribute("aria-label", open ? "收起搜索筛选" : "显示搜索筛选");
    this.trayToggleBtn.setAttribute("title", open ? "收起搜索筛选" : "显示搜索筛选");
  }
  applySearchPrefix(prefix) {
    const current = this.inputEl.value.trimStart();
    const alreadyPrefixed = current.toLocaleLowerCase().startsWith(prefix);
    if (!alreadyPrefixed) this.inputEl.value = `${prefix}${current}`;
    const caret = Math.min(prefix.length, this.inputEl.value.length);
    this.inputEl.focus({ preventScroll: true });
    this.inputEl.setSelectionRange(caret, this.inputEl.value.length);
    this.onSearchInput();
  }
  getSearchNotes() {
    if (!this.notesCache) {
      this.notesCache = this.app.vault.getMarkdownFiles().map((file) => searchNoteFromFile(file, this.app.metadataCache.getFileCache(file)));
    }
    return this.notesCache;
  }
  updateQueryState() {
    const raw = this.inputEl.value;
    const hasText = raw.length > 0;
    const hasQuery = parseQuery(raw).length > 0;
    this.searchArea.classList.toggle("has-query", hasText);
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
  onSearchInput() {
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
  runSearch() {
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
  openResults() {
    this.searchArea.classList.add("is-results-open");
    this.inputEl.setAttribute("aria-expanded", "true");
    this.updateActiveResult(false);
  }
  closeResults() {
    this.searchArea.classList.remove("is-results-open");
    this.inputEl.setAttribute("aria-expanded", "false");
    this.inputEl.removeAttribute("aria-activedescendant");
  }
  renderResults(query) {
    this.resultsListEl.empty();
    this.resultEls = [];
    if (this.hits.length === 0) {
      const empty = this.resultsListEl.createDiv({ cls: "vh-results-empty" });
      empty.createDiv({ cls: "vh-results-empty-title", text: "没有找到匹配的笔记" });
      empty.createDiv({
        cls: "vh-results-empty-hint",
        text: "换个关键词试试；也可以在全文里继续查找。"
      });
    } else {
      for (const [index, hit] of this.hits.entries()) {
        this.resultEls.push(this.createResultElement(hit, index));
      }
    }
    const short = query.length > 22 ? `${query.slice(0, 22)}…` : query;
    this.fulltextLabelEl.setText(`在全文搜索中查找 “${short}”`);
    this.fulltextBtn.setAttribute(
      "title",
      `用 Obsidian 核心搜索查找「${query}」的全文（${this.modLabel} + Enter）`
    );
  }
  createResultElement(hit, index) {
    const item = this.resultsListEl.createEl("button", {
      cls: "vh-result",
      attr: {
        type: "button",
        role: "option",
        "aria-selected": index === this.activeIndex ? "true" : "false",
        id: `${this.resultsListEl.id}-option-${index}`
      }
    });
    item.tabIndex = -1;
    const iconEl = item.createSpan({ cls: "vh-result-icon", attr: { "aria-hidden": "true" } });
    (0, import_obsidian2.setIcon)(iconEl, FIELD_ICON[hit.field]);
    const main = item.createDiv({ cls: "vh-result-main" });
    const titleEl = main.createDiv({ cls: "vh-result-title" });
    this.appendHighlighted(titleEl, hit.title, hit.titleRanges);
    const metaEl = main.createDiv({ cls: "vh-result-meta" });
    metaEl.createSpan({ cls: "vh-result-kind", text: FIELD_LABEL[hit.field] });
    metaEl.createSpan({ cls: "vh-result-dot", text: "·" });
    metaEl.createSpan({ cls: "vh-result-context", text: hit.context });
    const hint = item.createSpan({ cls: "vh-result-open", attr: { "aria-hidden": "true" } });
    (0, import_obsidian2.setIcon)(hint, "corner-down-left");
    item.addEventListener("pointerdown", (evt) => evt.preventDefault());
    item.addEventListener("pointerenter", () => this.setActive(index, false));
    item.addEventListener("click", (evt) => {
      void this.openHit(index, evt);
    });
    return item;
  }
  appendHighlighted(container, text, ranges) {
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
      if (end > start) container.createEl("mark", { text: text.slice(start, end) });
      cursor = Math.max(cursor, end);
    }
    if (cursor < text.length) container.appendText(text.slice(cursor));
  }
  setActive(index, scroll) {
    if (this.hits.length === 0) return;
    this.activeIndex = (index % this.hits.length + this.hits.length) % this.hits.length;
    this.updateActiveResult(scroll);
  }
  updateActiveResult(scroll) {
    for (const [index, element] of this.resultEls.entries()) {
      const selected = index === this.activeIndex;
      element.classList.toggle("is-active", selected);
      element.setAttribute("aria-selected", selected ? "true" : "false");
    }
    const active = this.resultEls[this.activeIndex];
    if (active) {
      this.inputEl.setAttribute("aria-activedescendant", active.id);
      if (scroll) active.scrollIntoView({ block: "nearest" });
    } else {
      this.inputEl.removeAttribute("aria-activedescendant");
    }
  }
  moveActive(delta) {
    if (!this.searchArea.classList.contains("is-results-open") || this.hits.length === 0) {
      this.runSearch();
      return;
    }
    this.setActive(this.activeIndex + delta, true);
  }
  onInputKeyDown(evt) {
    if (evt.isComposing || this.composing || evt.keyCode === 229) return;
    switch (evt.key) {
      case "ArrowDown":
        evt.preventDefault();
        this.moveActive(1);
        break;
      case "ArrowUp":
        evt.preventDefault();
        this.moveActive(-1);
        break;
      case "Enter": {
        evt.preventDefault();
        const query = this.inputEl.value.trim();
        if (!query || parseQuery(query).length === 0) return;
        if (evt.ctrlKey || evt.metaKey) {
          void this.openFullTextSearch();
          return;
        }
        if (!this.searchArea.classList.contains("is-results-open")) this.runSearch();
        if (this.hits.length > 0) {
          void this.openHit(this.activeIndex, evt);
        } else {
          void this.openFullTextSearch();
        }
        break;
      }
      case "Escape": {
        evt.preventDefault();
        if (this.searchArea.classList.contains("is-results-open")) {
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
  submitQuery() {
    const query = this.inputEl.value.trim();
    if (!query || parseQuery(query).length === 0) {
      this.inputEl.focus({ preventScroll: true });
      return;
    }
    if (!this.searchArea.classList.contains("is-results-open")) this.runSearch();
    if (this.hits.length > 0) {
      void this.openHit(this.activeIndex);
    } else {
      void this.openFullTextSearch();
    }
  }
  clearQuery(refocus) {
    this.inputEl.value = "";
    this.updateQueryState();
    if (refocus) this.inputEl.focus({ preventScroll: true });
  }
  onDocumentPointerDown(evt) {
    if (!this.ready) return;
    const target = evt.target;
    if (target instanceof Node && this.searchArea.contains(target)) return;
    if (this.searchArea.classList.contains("is-results-open")) {
      this.resultsDismissed = true;
      this.closeResults();
    }
  }
  onGlobalKeyDown(evt) {
    if (!this.ready) return;
    if (this.app.workspace.getActiveViewOfType(_VaultHomeView) !== this) return;
    const mod = evt.ctrlKey || evt.metaKey;
    if (mod && !evt.altKey && !evt.shiftKey && evt.key.toLowerCase() === "k") {
      evt.preventDefault();
      evt.stopPropagation();
      this.focusSearch();
    }
  }
  async openHit(index, evt) {
    const hit = this.hits[index];
    if (!hit) return;
    const file = this.app.vault.getAbstractFileByPath(hit.path);
    if (!(file instanceof import_obsidian2.TFile)) {
      new import_obsidian2.Notice("找不到这篇笔记，它可能已经被移动或删除。");
      this.notesCache = null;
      this.runSearch();
      return;
    }
    const mouse = evt instanceof MouseEvent ? evt : null;
    const inNewTab = Boolean(
      evt && (evt.ctrlKey || evt.metaKey || evt.altKey || mouse?.button === 1)
    );
    this.closeResults();
    if (inNewTab) {
      const target = this.app.workspace.getLeaf("tab");
      await target.openFile(file, { active: true });
      await this.app.workspace.revealLeaf(target);
    } else {
      await this.leaf.openFile(file, { active: true });
    }
  }
  async openFullTextSearch() {
    const query = this.inputEl.value.trim();
    if (!query) {
      this.focusSearch();
      return;
    }
    const internal = this.app.internalPlugins;
    const core = internal?.getEnabledPluginById?.("global-search");
    if (core && typeof core.openGlobalSearch === "function") {
      this.resultsDismissed = true;
      this.closeResults();
      core.openGlobalSearch(query);
      return;
    }
    const commandApi = this.app.commands;
    if (commandApi?.commands?.["global-search:open"] && commandApi.executeCommandById) {
      await commandApi.executeCommandById("global-search:open");
      const leaf = this.app.workspace.getLeavesOfType("search")[0];
      if (leaf) {
        await this.app.workspace.revealLeaf(leaf);
        await leaf.loadIfDeferred();
        const view = leaf.view;
        if (typeof view.setQuery === "function") {
          view.setQuery(query);
          this.resultsDismissed = true;
          this.closeResults();
          return;
        }
        const state = leaf.getViewState();
        await leaf.setViewState({
          ...state,
          state: { ...state.state ?? {}, query }
        });
        this.resultsDismissed = true;
        this.closeResults();
        return;
      }
    }
    new import_obsidian2.Notice("没有找到可用的全文搜索，请在“核心插件”中启用“搜索”。");
  }
};

// src/main.ts
var VaultHomePlugin = class extends import_obsidian3.Plugin {
  constructor() {
    super(...arguments);
    this.bingCache = null;
    this.imageRevision = 0;
    this.sidebarHomeButton = null;
    this.sidebarHomeObserver = null;
    this.activityDays = {};
    this.activityReady = false;
    this.activityDirty = false;
    this.activitySaveTimer = null;
  }
  async onload() {
    this.settings = sanitizeSettings(await this.loadData());
    await this.loadActivityLog();
    this.registerView(VIEW_TYPE, (leaf) => new VaultHomeView(leaf, this));
    this.settingTab = new VaultHomeSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
    this.addRibbonIcon("house", "打开曜石主页", () => {
      void this.openHome();
    });
    this.mountSidebarHomeButton();
    this.registerEvent(this.app.workspace.on("layout-change", () => this.mountSidebarHomeButton()));
    this.addCommand({
      id: "open-home",
      name: "打开主页",
      icon: "house",
      callback: () => {
        void this.openHome();
      }
    });
    this.addCommand({
      id: "cycle-background",
      name: "切换主页背景",
      icon: "refresh-cw",
      callback: () => {
        void this.cycleHomeBackground();
      }
    });
    this.addCommand({
      id: "toggle-background",
      name: "开启或关闭主页背景",
      icon: "image",
      callback: () => {
        void this.toggleHomeBackground();
      }
    });
    this.addCommand({
      id: "open-settings",
      name: "打开主页设置",
      icon: "settings",
      callback: () => {
        this.openPluginSettings();
      }
    });
    const refreshLogo = (file) => {
      if (this.isCurrentLogoFile(file.path)) this.bumpImageRevision();
    };
    this.registerEvent(this.app.vault.on("modify", refreshLogo));
    this.registerEvent(this.app.vault.on("create", refreshLogo));
    this.registerEvent(
      this.app.vault.on("create", (file) => this.recordActiveFile(file))
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => this.recordActiveFile(file))
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (!(file instanceof import_obsidian3.TFile) || file.extension.toLowerCase() !== "md") return;
        if (renameActiveNote(this.activityDays, oldPath, file.path)) {
          this.scheduleActivitySave();
          this.notifyActivityChanged();
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (!(file instanceof import_obsidian3.TFile) || file.extension.toLowerCase() !== "md") return;
        if (removeActiveNote(this.activityDays, file.path)) {
          this.scheduleActivitySave();
          this.notifyActivityChanged();
        }
      })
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
  onunload() {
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
  mountSidebarHomeButton() {
    if (this.sidebarHomeButton?.isConnected) return;
    const container = document.querySelector(
      ".workspace-split.mod-left-split .workspace-tab-header-container"
    );
    if (!container) return;
    const existing = container.querySelector(":scope > .yaoshi-home-tab");
    if (existing) {
      this.sidebarHomeButton = existing;
      this.observeSidebarHeader();
      return;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "yaoshi-home-tab";
    button.setAttribute("aria-label", "打开曜石主页");
    button.setAttribute("title", "打开曜石主页");
    button.setAttribute("data-tooltip-position", "bottom");
    (0, import_obsidian3.setIcon)(button, "house");
    this.registerDomEvent(button, "click", (evt) => {
      evt.preventDefault();
      void this.openHome();
    });
    const spacer = container.querySelector(":scope > .workspace-tab-header-spacer");
    container.insertBefore(button, spacer);
    this.sidebarHomeButton = button;
    this.observeSidebarHeader();
  }
  observeSidebarHeader() {
    if (this.sidebarHomeObserver) return;
    this.sidebarHomeObserver = new MutationObserver(() => {
      if (this.sidebarHomeButton?.isConnected) return;
      this.sidebarHomeButton = null;
      window.setTimeout(() => this.mountSidebarHomeButton(), 0);
    });
    this.sidebarHomeObserver.observe(document.body, { childList: true, subtree: true });
  }
  getHomeTitle() {
    return this.settings.titleOverride.trim() || this.app.vault.getName();
  }
  // -------------------------------------------------------------------------
  // Note activity (heatmap + calendar share this local, offline history)
  // -------------------------------------------------------------------------
  get activityFilePath() {
    return (0, import_obsidian3.normalizePath)(`${this.getPluginDir()}/activity.json`);
  }
  async loadActivityLog() {
    const adapter = this.app.vault.adapter;
    const path = this.activityFilePath;
    try {
      if (!await adapter.exists(path)) return;
      const raw = JSON.parse(await adapter.read(path));
      const days = raw && typeof raw === "object" && "days" in raw ? raw.days : raw;
      this.activityDays = sanitizeActivityDays(days);
    } catch (error) {
      console.warn("[曜石主页] Could not read activity.json; starting an empty log", error);
    }
  }
  async initializeActivity() {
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
  recordActiveFile(file) {
    if (!this.activityReady || !(file instanceof import_obsidian3.TFile) || file.extension.toLowerCase() !== "md") {
      return;
    }
    if (addActiveNote(this.activityDays, dayKey(/* @__PURE__ */ new Date()), file.path)) {
      this.scheduleActivitySave();
      this.notifyActivityChanged();
    }
  }
  scheduleActivitySave(delay = 180) {
    this.activityDirty = true;
    if (this.activitySaveTimer !== null) return;
    this.activitySaveTimer = window.setTimeout(() => {
      this.activitySaveTimer = null;
      void this.flushActivity();
    }, delay);
  }
  async flushActivity() {
    if (this.activitySaveTimer !== null) {
      window.clearTimeout(this.activitySaveTimer);
      this.activitySaveTimer = null;
    }
    if (!this.activityDirty) return;
    this.activityDirty = false;
    try {
      const payload = `${JSON.stringify({ version: 1, days: this.activityDays }, null, 2)}
`;
      await this.app.vault.adapter.write(this.activityFilePath, payload);
    } catch (error) {
      this.activityDirty = true;
      console.warn("[曜石主页] Could not save activity.json", error);
    }
  }
  notifyActivityChanged() {
    this.forEachHomeView((view) => view.refreshActivity());
  }
  getActivityDays() {
    return this.activityDays;
  }
  getActiveNotesForDay(key) {
    const paths = this.activityDays[key] ?? [];
    const notes = [];
    for (const path of paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof import_obsidian3.TFile && file.extension.toLowerCase() === "md") notes.push(file);
    }
    return notes.sort((a, b) => a.basename.localeCompare(b.basename, "zh-Hans-CN"));
  }
  appendRevision(url) {
    return `${url}${url.includes("?") ? "&" : "?"}vh=${this.imageRevision}`;
  }
  getFallbackLogoUrl() {
    const assetPath = (0, import_obsidian3.normalizePath)(`${this.getPluginDir()}/${FALLBACK_IMAGE_REL}`);
    return this.appendRevision(this.app.vault.adapter.getResourcePath(assetPath));
  }
  getPluginDir() {
    return (0, import_obsidian3.normalizePath)(
      this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${PLUGIN_ID}`
    );
  }
  isPluginStoredImage(value = this.settings.vaultImage) {
    return parsePluginAssetReference(value) !== null;
  }
  resolveVaultImageUrl() {
    const raw = this.settings.vaultImage.trim();
    const pluginRelative = parsePluginAssetReference(raw);
    if (pluginRelative) {
      const assetPath = (0, import_obsidian3.normalizePath)(`${this.getPluginDir()}/${pluginRelative}`);
      return {
        url: this.appendRevision(this.app.vault.adapter.getResourcePath(assetPath)),
        label: `插件文件夹 / ${pluginRelative}`,
        isFallback: false
      };
    }
    if (/^https?:\/\//i.test(raw)) {
      return { url: raw, label: raw, isFallback: false };
    }
    if (raw) {
      const path = (0, import_obsidian3.normalizePath)(raw.replace(/\\/g, "/"));
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof import_obsidian3.TFile && isImagePath(file.path)) {
        return {
          url: this.appendRevision(this.app.vault.getResourcePath(file)),
          label: file.path,
          isFallback: false
        };
      }
    }
    return { url: this.getFallbackLogoUrl(), label: "内置徽标", isFallback: true };
  }
  isCurrentLogoFile(path) {
    const raw = this.settings.vaultImage.trim();
    if (!raw || /^https?:\/\//i.test(raw)) return false;
    return (0, import_obsidian3.normalizePath)(raw.replace(/\\/g, "/")) === (0, import_obsidian3.normalizePath)(path);
  }
  bumpImageRevision() {
    this.imageRevision += 1;
    this.forEachHomeView((view) => view.refreshIdentity());
  }
  forEachHomeView(callback) {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof VaultHomeView) callback(leaf.view);
    }
  }
  async updateSettings(patch) {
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
  async openHome(options = {}) {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      const active = this.app.workspace.activeLeaf;
      if (active && active.view.getViewType() === "empty") {
        leaf = active;
      } else {
        leaf = this.app.workspace.getLeaf("tab");
      }
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await this.app.workspace.revealLeaf(leaf);
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
    const shouldFocus = options.focusSearch ?? this.settings.focusSearchOnOpen;
    if (shouldFocus) {
      window.setTimeout(() => {
        if (leaf?.view instanceof VaultHomeView) leaf.view.focusSearch();
      }, 180);
    }
  }
  async cycleHomeBackground() {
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
  async toggleHomeBackground() {
    await this.updateSettings({ backgroundEnabled: !this.settings.backgroundEnabled });
  }
  openPluginSettings() {
    const holder = this.app;
    holder.setting?.open?.();
    holder.setting?.openTabById?.(this.manifest.id);
  }
  async getBingWallpapers(force = false) {
    const oneHour = 60 * 60 * 1e3;
    if (!force && this.bingCache && Date.now() - this.bingCache.fetchedAt < oneHour) {
      return this.bingCache.urls;
    }
    const response = await (0, import_obsidian3.requestUrl)({
      url: BING_ARCHIVE_URL,
      method: "GET",
      headers: { Accept: "application/json" },
      throw: false
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Bing returned HTTP ${response.status}`);
    }
    let payload = null;
    try {
      payload = response.json;
    } catch {
      payload = JSON.parse(response.text);
    }
    const urls = parseBingWallpapers(payload).map((item) => item.url);
    if (urls.length === 0) throw new Error("Bing returned an empty wallpaper list");
    this.bingCache = { fetchedAt: Date.now(), urls };
    return urls;
  }
  getCachedBingWallpapers() {
    if (!this.bingCache) return [];
    if (Date.now() - this.bingCache.fetchedAt >= 60 * 60 * 1e3) return [];
    return this.bingCache.urls;
  }
  /**
   * Open the operating-system picker and save the chosen image inside this
   * plugin's assets folder. Returns a plugin: reference, or null when cancelled.
   */
  async pickAndImportVaultImage() {
    const chosen = await new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif,image/bmp";
      input.style.position = "fixed";
      input.style.left = "-9999px";
      input.style.opacity = "0";
      let finished = false;
      const finish = (file) => {
        if (finished) return;
        finished = true;
        input.remove();
        resolve(file);
      };
      input.addEventListener("change", () => finish(input.files?.[0] ?? null));
      input.addEventListener("cancel", () => finish(null));
      document.body.appendChild(input);
      input.click();
    });
    if (!chosen) return null;
    return this.importImageFile(chosen);
  }
  validateCoverImage(name, size) {
    if (size === 0) throw new Error("图片是空文件。");
    if (size > MAX_IMAGE_BYTES) throw new Error("图片不能超过 20 MB。");
    const dot = name.lastIndexOf(".");
    const extension = dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
    if (!extension || !IMAGE_EXTENSIONS.includes(extension) || !isImagePath(`x.${extension}`)) {
      throw new Error("请选择 PNG、JPG、WebP、GIF、SVG、AVIF 或 BMP 图片。");
    }
    return extension;
  }
  async pluginAssetDirectory() {
    const adapter = this.app.vault.adapter;
    const directory = (0, import_obsidian3.normalizePath)(`${this.getPluginDir()}/${PLUGIN_ASSET_FOLDER}`);
    if (!await adapter.exists(directory)) {
      try {
        await adapter.mkdir(directory);
      } catch (error) {
        if (!await adapter.exists(directory)) throw error;
      }
    }
    return directory;
  }
  async storePluginCover(data, extension) {
    const directory = await this.pluginAssetDirectory();
    const adapter = this.app.vault.adapter;
    const stamp = Date.now();
    let filename = `vault-cover-${stamp}.${extension}`;
    let destination = (0, import_obsidian3.normalizePath)(`${directory}/${filename}`);
    let suffix = 1;
    while (await adapter.exists(destination)) {
      suffix += 1;
      filename = `vault-cover-${stamp}-${suffix}.${extension}`;
      destination = (0, import_obsidian3.normalizePath)(`${directory}/${filename}`);
    }
    await adapter.writeBinary(destination, data);
    this.imageRevision += 1;
    return makePluginAssetReference(`${PLUGIN_ASSET_FOLDER}/${filename}`);
  }
  /** Copy a chosen local file into the plugin folder. The original file is untouched. */
  async importImageFile(file) {
    const extension = this.validateCoverImage(file.name, file.size);
    return this.storePluginCover(await file.arrayBuffer(), extension);
  }
  /** Copy an image already in the vault into the plugin folder without moving the original. */
  async importVaultImageFile(file) {
    const extension = this.validateCoverImage(file.name, file.stat.size);
    return this.storePluginCover(await this.app.vault.readBinary(file), extension);
  }
  async removeStoredPluginCover(reference) {
    const relative = parsePluginAssetReference(reference);
    if (!relative || relative === FALLBACK_IMAGE_REL) return;
    const adapter = this.app.vault.adapter;
    const target = (0, import_obsidian3.normalizePath)(`${this.getPluginDir()}/${relative}`);
    try {
      if (await adapter.exists(target)) await adapter.remove(target);
    } catch (error) {
      console.warn("[曜石主页] Could not remove superseded plugin cover", error);
    }
  }
  /**
   * One-time, lossless migration for vaults configured by older versions:
   * copy the configured vault image into the plugin assets and update the
   * setting. The original vault file is deliberately left where it was.
   */
  async migrateVaultCoverToPlugin() {
    const raw = this.settings.vaultImage.trim();
    if (!raw || /^https?:\/\//i.test(raw) || parsePluginAssetReference(raw)) return;
    const file = this.app.vault.getAbstractFileByPath((0, import_obsidian3.normalizePath)(raw.replace(/\\/g, "/")));
    if (!(file instanceof import_obsidian3.TFile) || !isImagePath(file.path)) return;
    try {
      const reference = await this.importVaultImageFile(file);
      await this.updateSettings({ vaultImage: reference });
    } catch (error) {
      console.warn("[曜石主页] 旧库图迁移到插件文件夹失败，将保持原路径", error);
    }
  }
  reportError(prefix, error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[曜石主页] ${prefix}`, error);
    new import_obsidian3.Notice(`${prefix}：${message}`);
  }
};
