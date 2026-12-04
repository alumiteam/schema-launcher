import { createPanelLoader } from './panel-loader';

// Creating these loaders does not import panels. Only opening or expressing
// intent toward a panel starts its chunk request.
export const panelLoaders = {
  widgetPaint: createPanelLoader(() => import('./PaintWidget.svelte')),
  widgetChat: createPanelLoader(() => import('./LocalAiChat.svelte')),
  widgetImage: createPanelLoader(() => import('./ImageWidget.svelte')),
  widgetBrowser: createPanelLoader(() => import('./BrowserWidget.svelte')),
  widgetCustom: createPanelLoader(() => import('./CustomWidget.svelte')),
  widgetTopServers: createPanelLoader(
    () => import('./TopServersWidget.svelte')
  ),
  widgetAudioVisualizer: createPanelLoader(
    () => import('./AudioVisualizer.svelte')
  ),
  widgetCraftingMiniGame: createPanelLoader(
    () => import('./CraftingMiniGame.svelte')
  ),
  widgetWorldSeed: createPanelLoader(() => import('./WorldSeedWidget.svelte')),
  widgetUtility: createPanelLoader(() => import('./UtilityWidget.svelte')),
  widgetPlugin: createPanelLoader(() => import('./PluginWidget.svelte')),
  maintenance: createPanelLoader(() => import('./MaintenancePanel.svelte')),
  minecraftTools: createPanelLoader(() => import('./MinecraftTools.svelte')),
  welcome: createPanelLoader(() => import('./WelcomeWizard.svelte')),
  manager: createPanelLoader(() => import('./InstanceManager.svelte')),
  managerTransfer: createPanelLoader(() => import('./ModpackTransfer.svelte')),
  managerPassport: createPanelLoader(
    () => import('./AdventurePassport.svelte')
  ),
  managerActivity: createPanelLoader(() => import('./PlaytimeStats.svelte')),
  managerContent: createPanelLoader(() => import('./InstanceContent.svelte')),
  managerWorlds: createPanelLoader(() => import('./InstanceWorlds.svelte')),
  news: createPanelLoader(() => import('./NewsPanel.svelte')),
  catalog: createPanelLoader(() => import('./CatalogBrowser.svelte')),
  instance: createPanelLoader(() => import('./InstanceInstaller.svelte')),
  personalization: createPanelLoader(() => import('./ExperienceEditor.svelte')),
  appearance: createPanelLoader(() => import('./AppearanceEditor.svelte')),
  quickActions: createPanelLoader(() => import('./QuickActions.svelte')),
  optimization: createPanelLoader(() => import('./AutoTunePanel.svelte')),
  developer: createPanelLoader(() => import('./DeveloperPanel.svelte')),
  java: createPanelLoader(() => import('./JavaRuntimePanel.svelte')),
  account: createPanelLoader(() => import('./AccountManager.svelte')),
  aiApiConfig: createPanelLoader(() => import('./AiApiConfigForm.svelte')),
  skins: createPanelLoader(() => import('./SkinManager.svelte')),
  widgets: createPanelLoader(() => import('./WidgetCatalog.svelte')),
  about: createPanelLoader(() => import('./AboutPanel.svelte')),
  horizon: createPanelLoader(() => import('./HorizonMode.svelte')),
};
