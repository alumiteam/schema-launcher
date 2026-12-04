import type { Locale } from './i18n';

const en = {
  eyebrow: 'CATALOG CONNECTION',
  offlineTitle: 'Looks like we’re offline',
  offlineBody: 'Check your connection and try again.',
  unavailableTitle: 'Could not reach the catalog',
  unavailableBody: 'The catalog is not responding. There may be a service or connection problem. Try again.',
  retry: 'Try again',
  hint: 'Your installed modpacks are still in your library.',
};

export const catalogConnectionText: Record<Locale, typeof en> = {
  en,
  ru: {
    eyebrow: 'СВЯЗЬ С КАТАЛОГОМ',
    offlineTitle: 'Кажется, мы вне сети',
    offlineBody: 'Проверь подключение и попробуй снова.',
    unavailableTitle: 'Не удалось открыть каталог',
    unavailableBody: 'Каталог не отвечает. Возможно, проблема в сервисе или подключении. Попробуй ещё раз.',
    retry: 'Попробовать снова',
    hint: 'Твои установленные сборки остаются в библиотеке.',
  },
  uk: {
    eyebrow: 'ЗВ’ЯЗОК ІЗ КАТАЛОГОМ',
    offlineTitle: 'Здається, ми поза мережею',
    offlineBody: 'Перевір з’єднання та спробуй знову.',
    unavailableTitle: 'Не вдалося відкрити каталог',
    unavailableBody: 'Каталог не відповідає. Можливо, проблема в сервісі або з’єднанні. Спробуй ще раз.',
    retry: 'Спробувати знову',
    hint: 'Твої встановлені збірки залишаються в бібліотеці.',
  },
  es: {
    eyebrow: 'CONEXIÓN CON EL CATÁLOGO',
    offlineTitle: 'Parece que estamos sin conexión',
    offlineBody: 'Revisa tu conexión e inténtalo de nuevo.',
    unavailableTitle: 'No se pudo abrir el catálogo',
    unavailableBody: 'El catálogo no responde. Puede haber un problema con el servicio o la conexión. Inténtalo de nuevo.',
    retry: 'Intentar de nuevo',
    hint: 'Tus modpacks instalados siguen en la biblioteca.',
  },
  pl: {
    eyebrow: 'POŁĄCZENIE Z KATALOGIEM',
    offlineTitle: 'Chyba jesteśmy offline',
    offlineBody: 'Sprawdź połączenie i spróbuj ponownie.',
    unavailableTitle: 'Nie udało się otworzyć katalogu',
    unavailableBody: 'Katalog nie odpowiada. Być może wystąpił problem z usługą lub połączeniem. Spróbuj ponownie.',
    retry: 'Spróbuj ponownie',
    hint: 'Twoje zainstalowane paczki pozostają w bibliotece.',
  },
  de: {
    eyebrow: 'VERBINDUNG ZUM KATALOG',
    offlineTitle: 'Wir sind wohl offline',
    offlineBody: 'Prüfe deine Verbindung und versuche es erneut.',
    unavailableTitle: 'Katalog nicht erreichbar',
    unavailableBody: 'Der Katalog antwortet nicht. Möglicherweise gibt es ein Problem mit dem Dienst oder der Verbindung. Versuche es erneut.',
    retry: 'Erneut versuchen',
    hint: 'Deine installierten Modpacks bleiben in der Bibliothek.',
  },
};
