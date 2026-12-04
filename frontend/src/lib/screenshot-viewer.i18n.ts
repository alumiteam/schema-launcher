export const screenshotViewerTranslations = {
  screenshotViewerPrevious: [
    'Previous screenshot',
    'Предыдущий скриншот',
    'Попередній скриншот',
    'Captura anterior',
  ],
  screenshotViewerNext: [
    'Next screenshot',
    'Следующий скриншот',
    'Наступний скриншот',
    'Siguiente captura',
  ],
  screenshotViewerClose: [
    'Close viewer',
    'Закрыть просмотр',
    'Закрити перегляд',
    'Cerrar visor',
  ],
  screenshotViewerLoading: [
    'Loading screenshot…',
    'Загрузка скриншота…',
    'Завантаження скриншота…',
    'Cargando captura…',
  ],
  screenshotViewerError: [
    'Could not load this screenshot.',
    'Не удалось загрузить скриншот.',
    'Не вдалося завантажити скриншот.',
    'No se pudo cargar esta captura.',
  ],
  screenshotViewerRetry: [
    'Try again',
    'Повторить',
    'Спробувати ще раз',
    'Volver a intentar',
  ],
  screenshotViewerImage: [
    'Screenshot {index} of {count}',
    'Скриншот {index} из {count}',
    'Скриншот {index} із {count}',
    'Captura {index} de {count}',
  ],
  screenshotViewerHint: [
    '← → Navigate · Esc Close',
    '← → Листать · Esc Закрыть',
    '← → Гортати · Esc Закрити',
    '← → Navegar · Esc Cerrar',
  ],
  screenshotViewerEmpty: [
    'No screenshots available',
    'Скриншотов пока нет',
    'Скриншотів поки немає',
    'No hay capturas disponibles',
  ],
  screenshotViewerOpen: [
    'View screenshot {index}',
    'Открыть скриншот {index}',
    'Відкрити скриншот {index}',
    'Ver captura {index}',
  ],
} as const satisfies Record<string, readonly [string, string, string, string]>;
