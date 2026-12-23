import {
  FuzzySuggestModal,
  Notice,
  PluginSettingTab,
  Setting,
  TFile,
  type App,
  type FuzzyMatch,
} from 'obsidian';
import type VaultHomePlugin from './main';
import {
  isImagePath,
  pickWallpaperPaths,
  type BackgroundMode,
  type OpeningStage,
} from './settings-model';

class VaultImagePickerModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly files: TFile[],
    private readonly onPick: (file: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder('搜索库内图片…');
  }

  override getItems(): TFile[] {
    return this.files;
  }

  override getItemText(item: TFile): string {
    return item.path;
  }

  override renderSuggestion(match: FuzzyMatch<TFile>, el: HTMLElement): void {
    el.addClass('vh-image-suggestion');
    const thumb = el.createEl('img', {
      cls: 'vh-image-suggestion-thumb',
      attr: { src: this.app.vault.getResourcePath(match.item), alt: '' },
    });
    thumb.setAttribute('aria-hidden', 'true');
    const text = el.createDiv({ cls: 'vh-image-suggestion-text' });
    text.createDiv({ cls: 'vh-image-suggestion-name', text: match.item.basename });
    text.createDiv({ cls: 'vh-image-suggestion-path', text: match.item.path });
  }

  override onChooseItem(item: TFile): void {
    this.onPick(item);
  }
}

export class VaultHomeSettingTab extends PluginSettingTab {
  private previewImg: HTMLImageElement | null = null;
  private previewTitle: HTMLElement | null = null;
  private previewSub: HTMLElement | null = null;
  private wallpaperHintEl: HTMLElement | null = null;

  constructor(app: App, private readonly plugin: VaultHomePlugin) {
    super(app, plugin);
    this.icon = 'house';
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass('vh-settings');

    this.buildHero(containerEl);
    this.buildIdentitySection(containerEl);
    this.buildBackgroundSection(containerEl);
    this.buildBehaviorSection(containerEl);
    this.buildFooter(containerEl);
    this.refreshPreview();
  }

  private buildHero(containerEl: HTMLElement): void {
    const hero = containerEl.createDiv({ cls: 'vh-settings-hero' });
    hero.createDiv({ cls: 'vh-settings-hero-glow', attr: { 'aria-hidden': 'true' } });

    const top = hero.createDiv({ cls: 'vh-settings-hero-top' });
    const avatar = top.createDiv({ cls: 'vh-settings-avatar' });
    this.previewImg = avatar.createEl('img', {
      attr: { alt: '当前库图预览', draggable: 'false' },
    });
    const copy = top.createDiv({ cls: 'vh-settings-preview-copy' });
    copy.createDiv({ cls: 'vh-settings-kicker', text: '曜石主页  /  YAOSHI HOMEPAGE' });
    this.previewTitle = copy.createDiv({ cls: 'vh-settings-preview-title' });
    this.previewSub = copy.createDiv({ cls: 'vh-settings-preview-sub' });
    copy.createEl('p', {
      cls: 'vh-settings-lede',
      text: '只留三件事：库图、库名、查询栏。把背景交给时间。',
    });

    const actions = hero.createDiv({ cls: 'vh-settings-hero-actions' });
    const preview = actions.createEl('button', {
      cls: 'vh-settings-action is-primary',
      text: '预览主页',
      attr: { type: 'button' },
    });
    preview.addEventListener('click', () => {
      void this.plugin.openHome();
    });
    const cycle = actions.createEl('button', {
      cls: 'vh-settings-action',
      text: '切换下一张背景',
      attr: { type: 'button' },
    });
    cycle.addEventListener('click', () => {
      void this.plugin.cycleHomeBackground();
    });
  }

  private refreshPreview(): void {
    if (!this.previewImg || !this.previewTitle || !this.previewSub) return;
    const resolved = this.plugin.resolveVaultImageUrl();
    this.previewImg.src = resolved.url;
    this.previewTitle.setText(this.plugin.getHomeTitle());
    this.previewSub.setText(resolved.isFallback ? '内置徽标' : resolved.label);
    this.previewSub.setAttribute('title', resolved.isFallback ? '内置徽标' : resolved.label);
  }

  private createSection(
    containerEl: HTMLElement,
    index: string,
    title: string,
    intro: string,
  ): HTMLElement {
    const section = containerEl.createDiv({ cls: 'vh-settings-section' });
    const heading = section.createDiv({ cls: 'vh-settings-section-heading' });
    heading.createSpan({ cls: 'vh-settings-index', text: index });
    heading.createSpan({ cls: 'vh-settings-section-name', text: title });
    section.createDiv({ cls: 'vh-settings-section-intro', text: intro });
    return section;
  }

  private buildIdentitySection(containerEl: HTMLElement): void {
    const section = this.createSection(
      containerEl,
      '01',
      '首页名片',
      '像图片里一样，顶部是一枚只属于这个库的圆形徽记，下方是库的名称。',
    );
    const settings = this.plugin.settings;
    const storedInPlugin = this.plugin.isPluginStoredImage(settings.vaultImage);

    new Setting(section)
      .setName('库图路径或图片地址')
      .setDesc(
        storedInPlugin
          ? '当前库图保存在插件文件夹的 assets 中，不会出现在笔记文件列表里。也可以填写库内相对路径或 https 图片地址来覆盖它。'
          : '可填写库内相对路径或 https 图片地址；留空使用插件内置徽标。用下方按钮选图时，会保存到插件文件夹的 assets 中，而不是笔记目录。',
      )
      .setClass('vh-setting-stack')
      .addText((text) => {
        text
          .setPlaceholder(storedInPlugin ? '已保存在插件文件夹（无需填写）' : '库内路径 或 https://…')
          .setValue(storedInPlugin ? '' : settings.vaultImage)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ vaultImage: value });
            this.refreshPreview();
          });
        text.inputEl.addClass('vh-settings-path-input');
      });

    new Setting(section)
      .setName('更换库图')
      .setDesc('图片会保存到插件文件夹的 assets 中，不占用笔记目录。“库内图片”也只会复制一份到插件文件夹，原图保留。')
      .setClass('vh-setting-actions')
      .addButton((button) => {
        button
          .setButtonText('本机图片…')
          .setTooltip('从电脑选择一张图片，保存到插件文件夹作为库图')
          .setCta()
          .onClick(() => {
            void this.changeFromDevice();
          });
      })
      .addButton((button) => {
        button
          .setButtonText('库内图片…')
          .setTooltip('从当前库选一张图片，复制到插件文件夹作为库图')
          .onClick(() => this.chooseFromVault());
      })
      .addButton((button) => {
        button
          .setButtonText('恢复默认')
          .setTooltip('移除自定义库图，改用插件内置徽标')
          .onClick(() => {
            void this.restoreDefaultImage();
          });
      });

    new Setting(section)
      .setName('库名称')
      .setDesc(`显示在库图下方。留空时自动跟随当前库名「${this.app.vault.getName()}」。`)
      .addText((text) => {
        text
          .setPlaceholder(this.app.vault.getName())
          .setValue(settings.titleOverride)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ titleOverride: value });
            this.refreshPreview();
          });
        text.inputEl.addClass('vh-settings-name-input');
      });
  }

  private buildBackgroundSection(containerEl: HTMLElement): void {
    const section = this.createSection(
      containerEl,
      '02',
      '会呼吸的背景',
      '背景会自己变换：默认的“流光”完全离线，配色跟着时辰走，并且每隔一段时间自动过渡到下一套颜色。右上角的图片图标可以随时关闭或开启背景。',
    );
    const settings = this.plugin.settings;

    new Setting(section)
      .setName('启用背景')
      .setDesc('关闭后主页只显示当前主题的纯色背景，并暂停自动切换；随时可以点击主页右上角的图片图标恢复。')
      .addToggle((toggle) => {
        toggle.setValue(settings.backgroundEnabled).onChange(async (value) => {
          await this.plugin.updateSettings({ backgroundEnabled: value });
          this.updateWallpaperHint();
        });
      });

    new Setting(section)
      .setName('背景来源')
      .setDesc('流光：内置动态渐变，无网络请求。图集：自动轮播你放在指定文件夹里的图片。每日一景：联网读取必应最近 8 天的壁纸并自动轮播。')
      .addDropdown((dropdown) => {
        dropdown
          .addOptions({
            flow: '流光 · 内置渐变，离线可用',
            local: '图集 · 轮播库内图片',
            bing: '每日一景 · 必应壁纸（联网）',
          })
          .setValue(settings.backgroundMode)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ backgroundMode: value as BackgroundMode });
            this.display();
          });
      });

    let intervalSetting: Setting;
    intervalSetting = new Setting(section)
      .setName(`自动切换间隔 · ${settings.backgroundInterval} 秒`)
      .setDesc('每隔这么久，背景会淡入下一套配色或下一张壁纸。')
      .addSlider((slider) => {
        slider
          .setLimits(5, 600, 1)
          .setValue(settings.backgroundInterval)
          .setDynamicTooltip()
          .onChange(async (value) => {
            intervalSetting.setName(`自动切换间隔 · ${value} 秒`);
            await this.plugin.updateSettings({ backgroundInterval: value });
          });
      });

    new Setting(section)
      .setName('壁纸文件夹')
      .setDesc('仅“图集”模式使用。填入库内文件夹，例如 主页素材/背景；也可以直接填一张图片的路径。留空表示整个库。')
      .addText((text) => {
        text
          .setPlaceholder('留空 = 整个库')
          .setValue(settings.wallpaperFolder)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ wallpaperFolder: value });
            this.updateWallpaperHint();
          });
        text.inputEl.addClass('vh-settings-folder-input');
      });

    this.wallpaperHintEl = section.createDiv({ cls: 'vh-settings-note', attr: { 'aria-live': 'polite' } });
    this.updateWallpaperHint();

    new Setting(section)
      .setName('随机轮播')
      .setDesc('打乱图集的顺序；“每日一景”开启后也会在最近几天的壁纸中随机漫步。')
      .addToggle((toggle) => {
        toggle.setValue(settings.wallpaperShuffle).onChange(async (value) => {
          await this.plugin.updateSettings({ wallpaperShuffle: value });
        });
      });

    new Setting(section)
      .setName('减少动效')
      .setDesc('停用背景色团的漂浮和较长的过渡，只保留按间隔自动切换，适合容易分心或晕动敏感的屏幕。')
      .addToggle((toggle) => {
        toggle.setValue(settings.reduceMotion).onChange(async (value) => {
          await this.plugin.updateSettings({ reduceMotion: value });
        });
      });
  }

  private updateWallpaperHint(): void {
    if (!this.wallpaperHintEl) return;
    const hint = this.wallpaperHintEl;
    hint.removeClass('is-warning');
    const settings = this.plugin.settings;
    if (!settings.backgroundEnabled) {
      hint.setText('背景当前已关闭：主页显示纯色背景，自动切换已暂停。右上角图片图标或上方开关可重新开启。');
      return;
    }
    if (settings.backgroundMode === 'flow') {
      hint.setText('当前使用流光背景，不需要图片文件。切到“图集”后，这里会显示找到的图片数量。');
      return;
    }
    if (settings.backgroundMode === 'bing') {
      hint.setText('每日一景会联网向 bing.com 获取壁纸列表；图片由必应提供，不占用你的库空间。');
      return;
    }
    const excluded =
      settings.vaultImage &&
      !/^https?:\/\//i.test(settings.vaultImage) &&
      !this.plugin.isPluginStoredImage(settings.vaultImage)
        ? [settings.vaultImage.replace(/\\/g, '/').replace(/^\/+/, '')]
        : [];
    const found = pickWallpaperPaths(this.app.vault.getFiles(), settings.wallpaperFolder, excluded);
    if (found.length === 0) {
      hint.addClass('is-warning');
      hint.setText(
        settings.wallpaperFolder
          ? `在「${settings.wallpaperFolder}」里没有找到可轮播的图片。支持 PNG、JPG、WebP、GIF、SVG、AVIF、BMP。`
          : '库里还没有可轮播的图片。支持 PNG、JPG、WebP、GIF、SVG、AVIF、BMP；当前库图会被自动排除。',
      );
      return;
    }
    hint.setText(
      `已找到 ${found.length} 张可轮播的图片 · ${settings.wallpaperFolder || '整个库'}（当前库图已排除）`,
    );
  }

  private buildBehaviorSection(containerEl: HTMLElement): void {
    const section = this.createSection(
      containerEl,
      '03',
      '首页行为',
      '这些选项只影响主页本身，不会改动你的笔记或 Obsidian 其他设置。',
    );
    const settings = this.plugin.settings;

    new Setting(section)
      .setName('启动时打开主页')
      .setDesc('每次打开 Obsidian 时自动进入主页。空白标签会被直接复用，不会打断或替换你正在看的笔记。')
      .addToggle((toggle) => {
        toggle.setValue(settings.openOnStartup).onChange(async (value) => {
          await this.plugin.updateSettings({ openOnStartup: value });
        });
      });

    new Setting(section)
      .setName('打开主页时固定在第几幕')
      .setDesc(
        '新打开的主页直接从所选幕开始，不需要滚轮即可看到完整内容。之后仍可自由上下滚动切换；中途切到别的笔记再回来，会保持你当时离开的那一幕。修改这里时，已打开的主页也会立刻跳到所选幕。',
      )
      .addDropdown((dropdown) => {
        dropdown
          .addOptions({
            '0': '第 1 幕 · 静封面（只有库图和库名）',
            '1': '第 2 幕 · 经典主页（完整居中排版）',
            '2': '第 3 幕 · 分栏视图（左右分栏与日历）',
          })
          .setValue(String(settings.openingStage))
          .onChange(async (value) => {
            await this.plugin.updateSettings({ openingStage: Number(value) as OpeningStage });
          });
      });

    new Setting(section)
      .setName('进入主页时聚焦查询栏')
      .setDesc('打开主页后光标直接落进查询栏，开始输入即可搜索。任何时候也可以按 Ctrl / ⌘ + K 回来。')
      .addToggle((toggle) => {
        toggle.setValue(settings.focusSearchOnOpen).onChange(async (value) => {
          await this.plugin.updateSettings({ focusSearchOnOpen: value });
        });
      });

    new Setting(section)
      .setName('显示时间徽章')
      .setDesc('在库图右下角保留图片里的那枚小时钟，实时显示当前时间。')
      .addToggle((toggle) => {
        toggle.setValue(settings.showClock).onChange(async (value) => {
          await this.plugin.updateSettings({ showClock: value });
        });
      });
  }

  private buildFooter(containerEl: HTMLElement): void {
    const footer = containerEl.createDiv({ cls: 'vh-settings-footer' });
    const ideas = footer.createDiv({ cls: 'vh-settings-ideas' });
    ideas.createSpan({ cls: 'vh-settings-ideas-label', text: '下一步可以嵌入' });
    for (const idea of ['最近笔记', '今日待办', '日历', '天气', '随机漫游', '阅读进度']) {
      ideas.createSpan({ cls: 'vh-settings-idea', text: idea });
    }
    footer.createDiv({
      cls: 'vh-settings-footer-note',
      text: `曜石主页 ${this.plugin.manifest.version} · 设置只保存在当前库的插件目录中；只有手动切到“每日一景”时才会联网访问 bing.com。`,
    });
  }

  private async changeFromDevice(): Promise<void> {
    try {
      const path = await this.plugin.pickAndImportVaultImage();
      if (!path) return;
      await this.plugin.updateSettings({ vaultImage: path });
      new Notice('库图已保存到插件文件夹。');
      this.display();
    } catch (error) {
      this.plugin.reportError('更换库图失败', error);
    }
  }

  private chooseFromVault(): void {
    const files = this.app.vault.getFiles().filter((file) => isImagePath(file.path));
    if (files.length === 0) {
      new Notice('库里还没有图片。可以先用“本机图片…”添加一张。');
      return;
    }
    new VaultImagePickerModal(this.app, files, (file) => {
      void (async () => {
        try {
          const path = await this.plugin.importVaultImageFile(file);
          await this.plugin.updateSettings({ vaultImage: path });
          new Notice('已复制到插件文件夹并设为库图；原图保留。');
          this.display();
        } catch (error) {
          this.plugin.reportError('更换库图失败', error);
        }
      })();
    }).open();
  }

  private async restoreDefaultImage(): Promise<void> {
    await this.plugin.updateSettings({ vaultImage: '' });
    new Notice('已恢复内置徽标。');
    this.display();
  }
}
