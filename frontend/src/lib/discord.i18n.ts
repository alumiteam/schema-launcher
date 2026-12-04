import { locales, type Locale } from './i18n';

const messages = {
  launcher: [
    'In the launcher',
    'В лаунчере',
    'У лаунчері',
    'En el lanzador',
    'W launcherze',
    'Im Launcher',
  ],
  launching: [
    'Starting Minecraft',
    'Запускает Minecraft',
    'Запускає Minecraft',
    'Iniciando Minecraft',
    'Uruchamia Minecraft',
    'Startet Minecraft',
  ],
  playing: [
    'Playing Minecraft',
    'Играет в Minecraft',
    'Грає в Minecraft',
    'Jugando Minecraft',
    'Gra w Minecraft',
    'Spielt Minecraft',
  ],
  library: [
    'Choosing an instance',
    'Выбирает сборку',
    'Вибирає збірку',
    'Eligiendo instancia',
    'Wybiera instancję',
    'Wählt eine Instanz',
  ],
  horizonMode: [
    'In Horizon Mode',
    'В режиме Horizon',
    'У режимі Horizon',
    'En modo Horizon',
    'W trybie Horizon',
    'Im Horizon-Modus',
  ],
  horizonPlaying: [
    'Playing Horizon',
    'Играет в Horizon',
    'Грає в Horizon',
    'Jugando Horizon',
    'Gra w Horizon',
    'Spielt Horizon',
  ],
  horizonPreparing: [
    'Preparing Horizon',
    'Готовит ресурсы Horizon',
    'Готує ресурси Horizon',
    'Preparando Horizon',
    'Przygotowuje Horizon',
    'Bereitet Horizon vor',
  ],
  horizonDownloading: [
    'Downloading Horizon',
    'Скачивает Horizon',
    'Завантажує Horizon',
    'Descargando Horizon',
    'Pobiera Horizon',
    'Lädt Horizon herunter',
  ],
  horizonVersions: [
    'Choosing a Horizon build',
    'Выбирает сборку Horizon',
    'Вибирає збірку Horizon',
    'Eligiendo versión de Horizon',
    'Wybiera wersję Horizon',
    'Wählt einen Horizon-Build',
  ],
  horizonSettings: [
    'Configuring Horizon',
    'Настраивает Horizon',
    'Налаштовує Horizon',
    'Configurando Horizon',
    'Konfiguruje Horizon',
    'Konfiguriert Horizon',
  ],
} as const;

export function createDiscordTranslator(locale: Locale) {
  return (key: keyof typeof messages): string =>
    messages[key][locales.indexOf(locale)] ?? messages[key][0];
}
