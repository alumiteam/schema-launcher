import { locales, type Locale } from './i18n';

const messages = {
  minutes: ['Minutes', 'Минуты', 'Хвилини', 'Minutos', 'Minuty', 'Minuten'],
  start: ['Start', 'Старт', 'Старт', 'Iniciar', 'Start', 'Start'],
  pause: ['Pause', 'Пауза', 'Пауза', 'Pausa', 'Pauza', 'Pause'],
  reset: [
    'Reset',
    'Сбросить',
    'Скинути',
    'Reiniciar',
    'Resetuj',
    'Zurücksetzen',
  ],
  done: [
    'Time is up',
    'Время вышло',
    'Час вийшов',
    'Se acabó el tiempo',
    'Czas minął',
    'Die Zeit ist um',
  ],
  timerHint: [
    'Keeps counting while the launcher is in the tray. You can pause and resume.',
    'Отсчёт продолжается, пока лаунчер в трее. Можно поставить на паузу и продолжить.',
    'Відлік триває, поки лаунчер у треї. Можна призупинити та продовжити.',
    'Sigue contando con el lanzador en la bandeja. Puedes pausar y continuar.',
    'Odlicza także w zasobniku. Możesz wstrzymać i wznowić.',
    'Zählt auch im Infobereich weiter. Du kannst pausieren und fortsetzen.',
  ],
  add: ['Add', 'Добавить', 'Додати', 'Añadir', 'Dodaj', 'Hinzufügen'],
  label: [
    'Link name',
    'Название ссылки',
    'Назва посилання',
    'Nombre del enlace',
    'Nazwa linku',
    'Linkname',
  ],
  url: [
    'Website URL',
    'Адрес сайта',
    'Адреса сайту',
    'URL del sitio',
    'Adres strony',
    'Webadresse',
  ],
  linksEmpty: [
    'Keep your server website, wiki or community links here.',
    'Сохрани здесь сайт сервера, вики или ссылки сообщества.',
    'Збережи тут сайт сервера, вікі або посилання спільноти.',
    'Guarda aquí la web de tu servidor, wiki o comunidad.',
    'Zapisz tu stronę serwera, wiki lub społeczności.',
    'Speichere hier Links zu Server, Wiki oder Community.',
  ],
  linksLimit: [
    'Up to 12 links.',
    'До 12 ссылок.',
    'До 12 посилань.',
    'Hasta 12 enlaces.',
    'Do 12 linków.',
    'Bis zu 12 Links.',
  ],
  invalidLink: [
    'Enter a name and an HTTP or HTTPS URL without a username or password.',
    'Введи название и HTTP- или HTTPS-адрес без логина и пароля.',
    'Введи назву та HTTP- або HTTPS-адресу без логіна й пароля.',
    'Introduce un nombre y una URL HTTP o HTTPS sin credenciales.',
    'Podaj nazwę i adres HTTP lub HTTPS bez loginu i hasła.',
    'Gib einen Namen und eine HTTP- oder HTTPS-Adresse ohne Zugangsdaten ein.',
  ],
} as const;

export function createUtilityWidgetTranslator(locale: Locale) {
  return (key: keyof typeof messages): string =>
    messages[key][locales.indexOf(locale)] ?? messages[key][0];
}
