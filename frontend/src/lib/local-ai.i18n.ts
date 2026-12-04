import { locales, type Locale } from './i18n';

const copy = {
  attach: ['Attach image', 'Прикрепить изображение', 'Прикріпити зображення', 'Adjuntar imagen', 'Dodaj obraz', 'Bild anhängen'],
  detach: ['Remove attachment', 'Убрать вложение', 'Прибрати вкладення', 'Quitar imagen', 'Usuń załącznik', 'Anhang entfernen'],
  describe: ['Describe this image', 'Опиши изображение', 'Опиши зображення', 'Describe esta imagen', 'Opisz ten obraz', 'Beschreibe dieses Bild'],
  image: ['Choose a PNG, JPEG or WebP up to 12 MB', 'Выбери PNG, JPEG или WebP до 12 МБ', 'Вибери PNG, JPEG або WebP до 12 МБ', 'Elige PNG, JPEG o WebP de hasta 12 MB', 'Wybierz PNG, JPEG lub WebP do 12 MB', 'PNG, JPEG oder WebP bis 12 MB wählen'],
  models: ['Models', 'Модели', 'Моделі', 'Modelos', 'Modele', 'Modelle'],
  quick: ['Basic', 'Базовая', 'Базова', 'Básico', 'Podstawowy', 'Basis'],
  balanced: ['Balanced', 'Баланс', 'Баланс', 'Equilibrado', 'Zrównoważony', 'Ausgewogen'],
  smart: ['Advanced', 'Расширенная', 'Розширена', 'Avanzado', 'Zaawansowany', 'Erweitert'],
  recommendedForPc: ['Recommended for your PC', 'Рекомендуется для вашего ПК', 'Рекомендовано для вашого ПК', 'Recomendado para tu PC', 'Zalecany dla Twojego PC', 'Für deinen PC empfohlen'],
  ram: ['GB RAM', 'ГБ ОЗУ', 'ГБ ОЗП', 'GB de RAM', 'GB RAM', 'GB RAM'],
  choose: ['Download a model to chat offline.', 'Скачай модель, чтобы общаться офлайн.', 'Завантаж модель, щоб спілкуватися офлайн.', 'Descarga un modelo para chatear sin conexión.', 'Pobierz model, aby rozmawiać offline.', 'Lade ein Modell für den Offline-Chat herunter.'],
  engineSize: ['First download also includes the shared engine', 'При первой загрузке также скачается общий движок', 'Під час першого завантаження також скачається спільний рушій', 'La primera descarga incluye el motor compartido', 'Pierwsze pobranie obejmuje wspólny silnik', 'Der erste Download enthält auch die gemeinsame Engine'],
  download: ['Download', 'Скачать', 'Завантажити', 'Descargar', 'Pobierz', 'Herunterladen'],
  use: ['Use', 'Выбрать', 'Вибрати', 'Usar', 'Użyj', 'Verwenden'],
  active: ['Selected', 'Выбрана', 'Вибрана', 'Seleccionado', 'Wybrany', 'Ausgewählt'],
  installed: ['Downloaded', 'Скачана', 'Завантажена', 'Descargado', 'Pobrany', 'Heruntergeladen'],
  remove: ['Delete model', 'Удалить модель', 'Видалити модель', 'Eliminar modelo', 'Usuń model', 'Modell löschen'],
  cancel: ['Cancel download', 'Отменить загрузку', 'Скасувати завантаження', 'Cancelar descarga', 'Anuluj pobieranie', 'Download abbrechen'],
  stop: ['Stop reply', 'Остановить ответ', 'Зупинити відповідь', 'Detener respuesta', 'Zatrzymaj odpowiedź', 'Antwort stoppen'],
  fresh: ['New chat', 'Новый чат', 'Новий чат', 'Nuevo chat', 'Nowy czat', 'Neuer Chat'],
  question: ['Message', 'Сообщение', 'Повідомлення', 'Mensaje', 'Wiadomość', 'Nachricht'],
  start: ['Ask about a mod, a build or Minecraft', 'Спроси о моде, сборке или Minecraft', 'Запитай про мод, збірку чи Minecraft', 'Pregunta sobre un mod, un modpack o Minecraft', 'Zapytaj o mod, paczkę lub Minecrafta', 'Stell eine Frage zu einem Mod, Modpack oder Minecraft'],
  send: ['Send', 'Отправить', 'Надіслати', 'Enviar', 'Wyślij', 'Senden'],
  waiting: ['Generating on this device…', 'Модель отвечает на этом устройстве…', 'Модель відповідає на цьому пристрої…', 'Generando en este dispositivo…', 'Generowanie na tym urządzeniu…', 'Antwort wird auf diesem Gerät erstellt…'],
  webSearch: ['Web search', 'Веб-поиск', 'Вебпошук', 'Buscar en Internet', 'Szukaj w sieci', 'Websuche'],
  searchHint: ["Looks up official documentation, Minecraft Wiki and project pages for your question","Ищет по вопросу в официальной документации, Minecraft Wiki и на страницах проектов","Шукає за запитанням в офіційній документації, Minecraft Wiki та на сторінках проєктів","Busca en documentación oficial, Minecraft Wiki y páginas de proyectos","Szuka w oficjalnej dokumentacji, Minecraft Wiki i na stronach projektów","Durchsucht offizielle Dokumentation, Minecraft Wiki und Projektseiten"],
  chats: ['Chats', 'Чаты', 'Чати', 'Chats', 'Czaty', 'Chats'],
  noChats: ['No saved chats', 'Нет сохранённых чатов', 'Немає збережених чатів', 'No hay chats guardados', 'Brak zapisanych czatów', 'Keine gespeicherten Chats'],
  saveChats: ['Save chats', 'Сохранять чаты', 'Зберігати чати', 'Guardar chats', 'Zapisuj czaty', 'Chats speichern'],
  notSaved: ['Not saved', 'Не сохраняется', 'Не зберігається', 'Sin guardar', 'Nie zapisuje', 'Nicht gespeichert'],
  deleteChat: ['Delete chat', 'Удалить чат', 'Видалити чат', 'Eliminar chat', 'Usuń czat', 'Chat löschen'],
  clearChats: ['Delete all', 'Удалить все', 'Видалити всі', 'Eliminar todo', 'Usuń wszystkie', 'Alle löschen'],
  searchWaiting: ['Looking up sources and preparing a reply…', 'Ищем источники и готовим ответ…', 'Шукаємо джерела й готуємо відповідь…', 'Buscando fuentes y preparando la respuesta…', 'Szukanie źródeł i przygotowywanie odpowiedzi…', 'Quellen suchen und Antwort vorbereiten…'],
  sources: ['Sources', 'Источники', 'Джерела', 'Fuentes', 'Źródła', 'Quellen'],
  noResults: ['Search found no sources. Answer generated offline.', 'Источники не найдены. Ответ составлен офлайн.', 'Джерел не знайдено. Відповідь створено офлайн.', 'No se encontraron fuentes. Respuesta generada sin conexión.', 'Nie znaleziono źródeł. Odpowiedź wygenerowano offline.', 'Keine Quellen gefunden. Antwort offline erstellt.'],
  searchFailed: ['Web search is unavailable. Answer generated offline.', 'Веб-поиск недоступен. Ответ составлен офлайн.', 'Вебпошук недоступний. Відповідь створено офлайн.', 'La búsqueda web no está disponible. Respuesta generada sin conexión.', 'Wyszukiwanie jest niedostępne. Odpowiedź wygenerowano offline.', 'Websuche nicht verfügbar. Antwort offline erstellt.'],
  you: ['You', 'Ты', 'Ти', 'Tú', 'Ty', 'Du'],
  loading: ['Checking models…', 'Проверяем модели…', 'Перевіряємо моделі…', 'Comprobando modelos…', 'Sprawdzanie modeli…', 'Modelle werden geprüft…'],
  retry: ['Retry', 'Повторить', 'Повторити', 'Reintentar', 'Spróbuj ponownie', 'Erneut versuchen'],
  unavailable: ['Local models require Windows x64.', 'Локальные модели доступны в Windows x64.', 'Локальні моделі доступні у Windows x64.', 'Los modelos locales requieren Windows x64.', 'Modele lokalne wymagają systemu Windows x64.', 'Lokale Modelle benötigen Windows x64.'],
  disk: ['Check free space and access to the launcher folder.', 'Проверь свободное место и доступ к папке лаунчера.', 'Перевір вільне місце й доступ до папки лаунчера.', 'Comprueba el espacio libre y el acceso a la carpeta.', 'Sprawdź miejsce i dostęp do folderu launchera.', 'Prüfe freien Speicher und den Zugriff auf den Launcher-Ordner.'],
  downloadError: ['Download interrupted. Check your connection and try again.', 'Загрузка прервалась. Проверь интернет и попробуй снова.', 'Завантаження перервано. Перевір з’єднання й спробуй ще раз.', 'Descarga interrumpida. Comprueba la conexión y reintenta.', 'Pobieranie przerwane. Sprawdź połączenie i spróbuj ponownie.', 'Download unterbrochen. Prüfe die Verbindung und versuche es erneut.'],
  integrity: ['The downloaded file failed verification. Download it again.', 'Файл не прошёл проверку. Скачай его снова.', 'Файл не пройшов перевірку. Завантаж його ще раз.', 'El archivo no superó la verificación. Descárgalo de nuevo.', 'Plik nie przeszedł weryfikacji. Pobierz go ponownie.', 'Die Datei konnte nicht verifiziert werden. Lade sie erneut herunter.'],
  missing: ['Download the selected model again.', 'Скачай выбранную модель снова.', 'Завантаж вибрану модель знову.', 'Descarga otra vez el modelo elegido.', 'Pobierz wybrany model ponownie.', 'Lade das gewählte Modell erneut herunter.'],
  empty: ['The model returned an empty reply. Try rephrasing.', 'Модель вернула пустой ответ. Попробуй переформулировать.', 'Модель повернула порожню відповідь. Спробуй перефразувати.', 'El modelo devolvió una respuesta vacía. Reformula la pregunta.', 'Model zwrócił pustą odpowiedź. Zmień treść pytania.', 'Das Modell hat leer geantwortet. Formuliere die Frage anders.'],
  length: ['Shorten the message or start a new chat.', 'Сократи сообщение или начни новый чат.', 'Скороти повідомлення або почни новий чат.', 'Acorta el mensaje o abre un chat nuevo.', 'Skróć wiadomość lub rozpocznij nowy czat.', 'Kürze die Nachricht oder beginne einen neuen Chat.'],
  busy: ['Wait for the current operation to finish.', 'Дождись завершения текущей операции.', 'Дочекайся завершення поточної операції.', 'Espera a que termine la operación actual.', 'Poczekaj na zakończenie bieżącej operacji.', 'Warte, bis der aktuelle Vorgang abgeschlossen ist.'],
  engine: ['The local engine could not finish the reply.', 'Локальный движок не смог завершить ответ.', 'Локальний рушій не зміг завершити відповідь.', 'El motor local no pudo terminar la respuesta.', 'Silnik lokalny nie ukończył odpowiedzi.', 'Die lokale Engine konnte die Antwort nicht abschließen.'],
  auth: ['Invalid or missing API key. Check your API settings.', 'Неверный или пустой API-ключ. Проверь настройки API.', 'Невірний або порожній API-ключ. Перевір налаштування API.', 'Clave API inválida o vacía. Comprueba los ajustes de API.', 'Nieprawidłowy lub brakujący klucz API. Sprawdź ustawienia API.', 'Ungültiger oder fehlender API-Schlüssel. Prüfe die API-Einstellungen.'],
  model: ['The API endpoint rejected this model name.', 'API не принял указанное имя модели.', 'API не прийняв вказану назву моделі.', 'El endpoint de la API rechazó este nombre de modelo.', 'Endpoint API odrzucił tę nazwę modelu.', 'Der API-Endpunkt hat diesen Modellnamen abgelehnt.'],
  rateLimit: ['API rate limit or quota reached. Try again later.', 'Превышен лимит запросов или квота API. Попробуй позже.', 'Перевищено ліміт запитів або квоту API. Спробуй пізніше.', 'Se alcanzó el límite o cuota de la API. Inténtalo más tarde.', 'Osiągnięto limit zapytań API. Spróbuj ponownie później.', 'API-Limit oder Kontingent erreicht. Versuch es später erneut.'],
  url: ['API URL must start with https:// (or http://localhost).', 'URL API должен начинаться с https:// (или http://localhost).', 'URL API має починатися з https:// (або http://localhost).', 'La URL de API debe empezar por https:// (o http://localhost).', 'Adres URL API musi zaczynać się od https:// (lub http://localhost).', 'Die API-URL muss mit https:// (oder http://localhost) beginnen.'],
  network: ['Could not reach the API server. Check connection and URL.', 'Не удалось подключиться к API. Проверь интернет и URL.', 'Не вдалося підключитися до API. Перевір інтернет і URL.', 'No se pudo conectar al servidor de API. Revisa conexión y URL.', 'Nie udało się połączyć z serwerem API. Sprawdź sieć i URL.', 'API-Server nicht erreichbar. Prüfe Verbindung und URL.'],
  providerLocal: ['Local', 'Локальная', 'Локальна', 'Local', 'Lokalna', 'Lokal'],
  providerApi: ['API', 'API', 'API', 'API', 'API', 'API'],
  apiTag: ['External API', 'Внешний API', 'Зовнішній API', 'API externa', 'Zewnętrzne API', 'Externe API'],
  waitingApi: ['Waiting for API reply…', 'Ожидание ответа API…', 'Очікування відповіді API…', 'Esperando respuesta de la API…', 'Oczekiwanie na odpowiedź API…', 'Warte auf API-Antwort…'],
};

export function chatText(locale: Locale, key: keyof typeof copy) {
  return copy[key][locales.indexOf(locale)];
}

export function chatError(locale: Locale, error: string) {
  if (error === 'download') return chatText(locale, 'downloadError');
  switch (error) {
    case 'unavailable': case 'disk': case 'integrity': case 'missing':
    case 'image': case 'empty': case 'length': case 'busy':
    case 'auth': case 'model': case 'rateLimit': case 'url': case 'network':
      return chatText(locale, error);
    default:
      return chatText(locale, 'engine');
  }
}
