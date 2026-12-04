import type { Locale } from './i18n';

interface DocEntry {
  title: string;
  summary: string;
  items: string[];
  snippet: string;
}

interface StudioCopy {
  heading: string;
  subheading: string;
  modeCode: string;
  modeDocs: string;
  examplesLabel: string;
  importFile: string;
  resetExample: string;
  copyCode: string;
  copied: string;
  copySnippet: string;
  codeLabel: string;
  sandboxOk: (nodes: number) => string;
  errorAt: (line?: number, col?: number) => string;
  previewLabel: string;
  widthLabel: string;
  themeSync: string;
  themeLight: string;
  themeDark: string;
  standbyOn: string;
  standbyOff: string;
  pausedPreviewText: string;
  resetState: string;
  invalidTitle: string;
  addToLauncher: string;
  addedToLauncher: string;
  addFailed: string;
  limitReached: string;
  fileTooLarge: string;
  readFailed: string;
  close: string;
  docs: DocEntry[];
}

const CONTROL_SYNTAX = '<Switch bind />, <Input bind placeholder maxLength />, <Slider bind min max step unit />';

export const STUDIO_I18N: Record<Locale, StudioCopy> = {
  en: {
    heading: 'Widget Testing Studio',
    subheading: 'Declarative .sxml widgets inside the launcher Material 3 sandbox.',
    modeCode: 'Code',
    modeDocs: 'Docs',
    examplesLabel: 'Templates',
    importFile: 'Import .sxml',
    resetExample: 'Reset',
    copyCode: 'Copy XAML',
    copied: 'Copied',
    copySnippet: 'Copy snippet',
    codeLabel: 'Schema XAML source',
    sandboxOk: (n) => `Sandbox OK · ${n} nodes`,
    errorAt: (l, c) => (l ? `Line ${l}:${c ?? 1}` : 'Syntax error'),
    previewLabel: 'Preview',
    widthLabel: 'Width',
    themeSync: 'Launcher',
    themeLight: 'Light',
    themeDark: 'Dark',
    standbyOn: 'Paused',
    standbyOff: 'Live',
    pausedPreviewText: 'Standby preview active',
    resetState: 'Reset state',
    invalidTitle: 'Fix XAML to preview',
    addToLauncher: 'Add to Launcher',
    addedToLauncher: 'Added',
    addFailed: 'Could not add widget to launcher',
    limitReached: 'Widget limit reached. Remove a custom widget to add another.',
    fileTooLarge: 'File exceeds 256 KB limit',
    readFailed: 'Failed to read file',
    close: 'Close studio',
    docs: [
      {
        title: '1. Root & State',
        summary: 'Declare variables in <Widget.State> and bind with {var} or bind="var".',
        items: [
          '<Widget title="..." subtitle="..." padding="12">',
          '<Var name="x" type="number|string|boolean" value="..." />',
        ],
        snippet: `<Widget title="My Widget">\n  <Widget.State>\n    <Var name="count" type="number" value="0" />\n  </Widget.State>\n  <Text text="Clicks: {count}" />\n</Widget>`,
      },
      {
        title: '2. Layout & Display',
        summary: 'M3 containers and read-only blocks inherit launcher surface and accent colors.',
        items: [
          'Layout: <Stack spacing>, <Row justify align wrap>, <Grid columns>, <Card variant="soft|surface|accent">, <Divider />',
          'Output: <Text variant="title|subtitle|body|muted|mono|stat" tone="..." text="..." />, <Badge tone="..." />, <KeyValue label value />, <Progress value max showValue="true" />',
        ],
        snippet: `<Card variant="soft" padding="12">\n  <Row justify="between" align="center">\n    <Text variant="title" text="Status" />\n    <Badge tone="success" text="READY" />\n  </Row>\n</Card>`,
      },
      {
        title: '3. Controls & Conditions',
        summary: 'Interactive inputs mutate state safely with zero JavaScript.',
        items: [
          '<Button label="+1" variant="primary|secondary|ghost|danger" action="set|toggle|increment|decrement|reset" target="count" expr="count + 1" />',
          `${CONTROL_SYNTAX}, <Select bind options="k:Label,..." />`,
          '<If condition="{flag}">...</If>, <Tabs bind="tab"><Tab id label>...</Tab></Tabs>',
        ],
        snippet: `<Row spacing="8">\n  <Button variant="primary" label="+1" action="increment" target="count" step="1" />\n  <Button variant="ghost" label="Reset" action="reset" />\n</Row>`,
      },
      {
        title: '4. Expressions & Limits',
        summary: 'Safe expression evaluator and hard bounds protect FPS and memory.',
        items: [
          'Operators: + - * / % == != < <= > >= && || ! ? :',
          'Helpers: min(), max(), clamp(v, lo, hi), round(), floor(), ceil(), len(s)',
          'Limits: 256 KB source, 250 nodes, depth 16, 32 vars, 256 ops. No <script>, <iframe>, or on* handlers.',
        ],
        snippet: `<Progress label="Load" value="{clamp(players, 0, maxPlayers)}" max="{maxPlayers}" showValue="true" />`,
      },
    ],
  },
  uk: {
    heading: 'Вікно тестування віджетів',
    subheading: 'Декларативні .sxml віджети у чистій пісочниці Material 3 без скриптів.',
    modeCode: 'Код',
    modeDocs: 'Довідка',
    examplesLabel: 'Шаблони',
    importFile: 'Імпорт .sxml',
    resetExample: 'Скинути',
    copyCode: 'Копіювати XAML',
    copied: 'Скопійовано',
    copySnippet: 'Скопіювати фрагмент',
    codeLabel: 'Код Schema XAML',
    sandboxOk: (n) => `Пісочниця OK · ${n} вузлів`,
    errorAt: (l, c) => (l ? `Рядок ${l}:${c ?? 1}` : 'Помилка розмітки'),
    previewLabel: 'Передперегляд',
    widthLabel: 'Ширина',
    themeSync: 'Лаунчер',
    themeLight: 'Світла',
    themeDark: 'Темна',
    standbyOn: 'Пауза',
    standbyOff: 'Наживо',
    pausedPreviewText: 'Режим фонової паузи',
    resetState: 'Скинути стан',
    invalidTitle: 'Виправте XAML для перегляду',
    addToLauncher: 'Додати до лаунчера',
    addedToLauncher: 'Додано',
    addFailed: 'Не вдалося додати віджет',
    limitReached: 'Досягнуто ліміту віджетів. Видали один власний віджет, щоб додати інший.',
    fileTooLarge: 'Файл перевищує ліміт 256 КБ',
    readFailed: 'Не вдалося прочитати файл',
    close: 'Закрити студію',
    docs: [
      {
        title: '1. Корінь і стан',
        summary: 'Оголошуйте змінні у <Widget.State> і підставляйте через {var} або bind="var".',
        items: [
          '<Widget title="..." subtitle="..." padding="12">',
          '<Var name="x" type="number|string|boolean" value="..." />',
        ],
        snippet: `<Widget title="Мій віджет">\n  <Widget.State>\n    <Var name="count" type="number" value="0" />\n  </Widget.State>\n  <Text text="Кліки: {count}" />\n</Widget>`,
      },
      {
        title: '2. Розмітка та відображення',
        summary: 'Контейнери та картки автоматично беруть кольори й поверхні лаунчера.',
        items: [
          'Сітка: <Stack spacing>, <Row justify align wrap>, <Grid columns>, <Card variant="soft|surface|accent">, <Divider />',
          'Вивід: <Text variant="title|subtitle|body|muted|mono|stat" tone="..." text="..." />, <Badge tone="..." />, <KeyValue label value />, <Progress value max showValue="true" />',
        ],
        snippet: `<Card variant="soft" padding="12">\n  <Row justify="between" align="center">\n    <Text variant="title" text="Статус" />\n    <Badge tone="success" text="ГОТОВО" />\n  </Row>\n</Card>`,
      },
      {
        title: '3. Контроли та умови',
        summary: 'Інтерактивні дії змінюють стан без JavaScript.',
        items: [
          '<Button label="+1" variant="primary|secondary|ghost|danger" action="set|toggle|increment|decrement|reset" target="count" expr="count + 1" />',
          `${CONTROL_SYNTAX}, <Select bind options="k:Назва,..." />`,
          '<If condition="{flag}">...</If>, <Tabs bind="tab"><Tab id label>...</Tab></Tabs>',
        ],
        snippet: `<Row spacing="8">\n  <Button variant="primary" label="+1" action="increment" target="count" step="1" />\n  <Button variant="ghost" label="Скинути" action="reset" />\n</Row>`,
      },
      {
        title: '4. Вирази й обмеження',
        summary: 'Жорсткі ліміти захищають продуктивність лаунчера.',
        items: [
          'Оператори: + - * / % == != < <= > >= && || ! ? :',
          'Функції: min(), max(), clamp(v, lo, hi), round(), floor(), ceil(), len(s)',
          'Ліміти: 256 КБ коду, 250 вузлів, глибина 16, 32 змінні, 256 операцій. Без <script>, <iframe>, on*.',
        ],
        snippet: `<Progress label="Навантаження" value="{clamp(players, 0, maxPlayers)}" max="{maxPlayers}" showValue="true" />`,
      },
    ],
  },
  ru: {
    heading: 'Окно тестирования виджетов',
    subheading: 'Лёгкие декларативные .sxml виджеты в Material 3 песочнице без скриптов.',
    modeCode: 'Код',
    modeDocs: 'Справка',
    examplesLabel: 'Шаблоны',
    importFile: 'Импорт .sxml',
    resetExample: 'Сбросить',
    copyCode: 'Копировать XAML',
    copied: 'Скопировано',
    copySnippet: 'Скопировать пример',
    codeLabel: 'Код Schema XAML',
    sandboxOk: (n) => `Песочница OK · ${n} узлов`,
    errorAt: (l, c) => (l ? `Строка ${l}:${c ?? 1}` : 'Ошибка разметки'),
    previewLabel: 'Предпросмотр',
    widthLabel: 'Ширина',
    themeSync: 'Лаунчер',
    themeLight: 'Светлая',
    themeDark: 'Тёмная',
    standbyOn: 'Пауза',
    standbyOff: 'Живой',
    pausedPreviewText: 'Режим фоновой паузы',
    resetState: 'Сбросить состояние',
    invalidTitle: 'Исправьте XAML для просмотра',
    addToLauncher: 'Добавить в лаунчер',
    addedToLauncher: 'Добавлено',
    addFailed: 'Не удалось добавить виджет',
    limitReached: 'Достигнут лимит виджетов. Удали один пользовательский виджет, чтобы добавить другой.',
    fileTooLarge: 'Файл превышает лимит 256 КБ',
    readFailed: 'Не удалось прочитать файл',
    close: 'Закрыть студию',
    docs: [
      {
        title: '1. Корень и состояние',
        summary: 'Объявляйте переменные в <Widget.State> и подставляйте через {var} или bind="var".',
        items: [
          '<Widget title="..." subtitle="..." padding="12">',
          '<Var name="x" type="number|string|boolean" value="..." />',
        ],
        snippet: `<Widget title="Мой виджет">\n  <Widget.State>\n    <Var name="count" type="number" value="0" />\n  </Widget.State>\n  <Text text="Клики: {count}" />\n</Widget>`,
      },
      {
        title: '2. Макет и вывод данных',
        summary: 'Контейнеры и карточки автоматически используют поверхности и акцент лаунчера.',
        items: [
          'Сетка: <Stack spacing>, <Row justify align wrap>, <Grid columns>, <Card variant="soft|surface|accent">, <Divider />',
          'Вывод: <Text variant="title|subtitle|body|muted|mono|stat" tone="..." text="..." />, <Badge tone="..." />, <KeyValue label value />, <Progress value max showValue="true" />',
        ],
        snippet: `<Card variant="soft" padding="12">\n  <Row justify="between" align="center">\n    <Text variant="title" text="Статус" />\n    <Badge tone="success" text="ГОТОВО" />\n  </Row>\n</Card>`,
      },
      {
        title: '3. Контролы и условия',
        summary: 'Интерактив меняет состояние без JavaScript.',
        items: [
          '<Button label="+1" variant="primary|secondary|ghost|danger" action="set|toggle|increment|decrement|reset" target="count" expr="count + 1" />',
          `${CONTROL_SYNTAX}, <Select bind options="k:Текст,..." />`,
          '<If condition="{flag}">...</If>, <Tabs bind="tab"><Tab id label>...</Tab></Tabs>',
        ],
        snippet: `<Row spacing="8">\n  <Button variant="primary" label="+1" action="increment" target="count" step="1" />\n  <Button variant="ghost" label="Сброс" action="reset" />\n</Row>`,
      },
      {
        title: '4. Выражения и лимиты',
        summary: 'Безопасный вычислитель и жёсткие лимиты защищают ПК от нагрузки.',
        items: [
          'Операторы: + - * / % == != < <= > >= && || ! ? :',
          'Функции: min(), max(), clamp(v, lo, hi), round(), floor(), ceil(), len(s)',
          'Лимиты: 256 КБ кода, 250 узлов, глубина 16, 32 переменные, 256 операций. Без <script>, <iframe> и on*.',
        ],
        snippet: `<Progress label="Нагрузка" value="{clamp(players, 0, maxPlayers)}" max="{maxPlayers}" showValue="true" />`,
      },
    ],
  },
  pl: {
    heading: 'Okno testowe widżetów',
    subheading: 'Deklaratywne widżety .sxml w piaskownicy Material 3 bez skryptów.',
    modeCode: 'Kod',
    modeDocs: 'Dokumentacja',
    examplesLabel: 'Szablony',
    importFile: 'Importuj .sxml',
    resetExample: 'Resetuj',
    copyCode: 'Kopiuj XAML',
    copied: 'Skopiowano',
    copySnippet: 'Kopiuj fragment',
    codeLabel: 'Kod Schema XAML',
    sandboxOk: (n) => `Piaskownica OK · ${n} węzłów`,
    errorAt: (l, c) => (l ? `Linia ${l}:${c ?? 1}` : 'Błąd składni'),
    previewLabel: 'Podgląd',
    widthLabel: 'Szerokość',
    themeSync: 'Launcher',
    themeLight: 'Jasny',
    themeDark: 'Ciemny',
    standbyOn: 'Wstrzymany',
    standbyOff: 'Aktywny',
    pausedPreviewText: 'Wstrzymanie w tle aktywne',
    resetState: 'Resetuj stan',
    invalidTitle: 'Popraw XAML, aby zobaczyć podgląd',
    addToLauncher: 'Dodaj do launchera',
    addedToLauncher: 'Dodano',
    addFailed: 'Nie udało się dodać widżetu',
    limitReached: 'Osiągnięto limit widżetów. Usuń własny widżet, aby dodać kolejny.',
    fileTooLarge: 'Plik przekracza limit 256 KB',
    readFailed: 'Nie udało się odczytać pliku',
    close: 'Zamknij studio',
    docs: [
      {
        title: '1. Rdzeń i stan',
        summary: 'Deklaruj zmienne w <Widget.State> i wiąż przez {var} lub bind="var".',
        items: [
          '<Widget title="..." subtitle="..." padding="12">',
          '<Var name="x" type="number|string|boolean" value="..." />',
        ],
        snippet: `<Widget title="Mój widżet">\n  <Widget.State>\n    <Var name="count" type="number" value="0" />\n  </Widget.State>\n  <Text text="Kliknięcia: {count}" />\n</Widget>`,
      },
      {
        title: '2. Układ i wyświetlanie',
        summary: 'Kontenery przejmują powierzchnie i akcent Material 3 launchera.',
        items: [
          'Układ: <Stack spacing>, <Row justify align wrap>, <Grid columns>, <Card variant="soft|surface|accent">, <Divider />',
          'Dane: <Text variant="title|subtitle|body|muted|mono|stat" tone="..." text="..." />, <Badge tone="..." />, <KeyValue label value />, <Progress value max showValue="true" />',
        ],
        snippet: `<Card variant="soft" padding="12">\n  <Row justify="between" align="center">\n    <Text variant="title" text="Status" />\n    <Badge tone="success" text="OK" />\n  </Row>\n</Card>`,
      },
      {
        title: '3. Kontrolki i warunki',
        summary: 'Akcje modyfikują stan bezpiecznie bez JavaScriptu.',
        items: [
          '<Button label="+1" variant="primary|secondary|ghost|danger" action="set|toggle|increment|decrement|reset" target="count" expr="count + 1" />',
          `${CONTROL_SYNTAX}, <Select bind options="k:Etykieta,..." />`,
          '<If condition="{flag}">...</If>, <Tabs bind="tab"><Tab id label>...</Tab></Tabs>',
        ],
        snippet: `<Row spacing="8">\n  <Button variant="primary" label="+1" action="increment" target="count" step="1" />\n  <Button variant="ghost" label="Reset" action="reset" />\n</Row>`,
      },
      {
        title: '4. Wyrażenia i limity',
        summary: 'Ograniczenia chronią wydajność i bezpieczeństwo.',
        items: [
          'Operatory: + - * / % == != < <= > >= && || ! ? :',
          'Funkcje: min(), max(), clamp(v, lo, hi), round(), floor(), ceil(), len(s)',
          'Limity: 256 KB, 250 węzłów, głębokość 16, 32 zmienne, 256 operacji. Bez <script>, <iframe>, on*.',
        ],
        snippet: `<Progress label="Obciążenie" value="{clamp(players, 0, maxPlayers)}" max="{maxPlayers}" showValue="true" />`,
      },
    ],
  },
  de: {
    heading: 'Widget-Testfenster',
    subheading: 'Deklarative .sxml-Widgets in der Material-3-Sandbox ohne Skripte.',
    modeCode: 'Code',
    modeDocs: 'Doku',
    examplesLabel: 'Vorlagen',
    importFile: '.sxml importieren',
    resetExample: 'Zurücksetzen',
    copyCode: 'XAML kopieren',
    copied: 'Kopiert',
    copySnippet: 'Snippet kopieren',
    codeLabel: 'Schema-XAML-Quelltext',
    sandboxOk: (n) => `Sandbox OK · ${n} Elemente`,
    errorAt: (l, c) => (l ? `Zeile ${l}:${c ?? 1}` : 'Syntaxfehler'),
    previewLabel: 'Vorschau',
    widthLabel: 'Breite',
    themeSync: 'Launcher',
    themeLight: 'Hell',
    themeDark: 'Dunkel',
    standbyOn: 'Pausiert',
    standbyOff: 'Live',
    pausedPreviewText: 'Standby-Vorschau aktiv',
    resetState: 'Status zurücksetzen',
    invalidTitle: 'XAML für Vorschau korrigieren',
    addToLauncher: 'Zum Launcher hinzufügen',
    addedToLauncher: 'Hinzugefügt',
    addFailed: 'Widget konnte nicht hinzugefügt werden',
    limitReached: 'Widget-Limit erreicht. Entferne ein eigenes Widget, um ein weiteres hinzuzufügen.',
    fileTooLarge: 'Datei überschreitet 256-KB-Limit',
    readFailed: 'Datei konnte nicht gelesen werden',
    close: 'Studio schließen',
    docs: [
      {
        title: '1. Basis & Status',
        summary: 'Variablen in <Widget.State> definieren und via {var} oder bind="var" verknüpfen.',
        items: [
          '<Widget title="..." subtitle="..." padding="12">',
          '<Var name="x" type="number|string|boolean" value="..." />',
        ],
        snippet: `<Widget title="Mein Widget">\n  <Widget.State>\n    <Var name="count" type="number" value="0" />\n  </Widget.State>\n  <Text text="Klicks: {count}" />\n</Widget>`,
      },
      {
        title: '2. Layout & Anzeige',
        summary: 'Container übernehmen direkt Material-3-Flächen und Akzentfarben.',
        items: [
          'Layout: <Stack spacing>, <Row justify align wrap>, <Grid columns>, <Card variant="soft|surface|accent">, <Divider />',
          'Anzeige: <Text variant="title|subtitle|body|muted|mono|stat" tone="..." text="..." />, <Badge tone="..." />, <KeyValue label value />, <Progress value max showValue="true" />',
        ],
        snippet: `<Card variant="soft" padding="12">\n  <Row justify="between" align="center">\n    <Text variant="title" text="Status" />\n    <Badge tone="success" text="BEREIT" />\n  </Row>\n</Card>`,
      },
      {
        title: '3. Steuerelemente & Logik',
        summary: 'Interaktionen ändern Statuswerte sicher ohne JavaScript.',
        items: [
          '<Button label="+1" variant="primary|secondary|ghost|danger" action="set|toggle|increment|decrement|reset" target="count" expr="count + 1" />',
          `${CONTROL_SYNTAX}, <Select bind options="k:Label,..." />`,
          '<If condition="{flag}">...</If>, <Tabs bind="tab"><Tab id label>...</Tab></Tabs>',
        ],
        snippet: `<Row spacing="8">\n  <Button variant="primary" label="+1" action="increment" target="count" step="1" />\n  <Button variant="ghost" label="Reset" action="reset" />\n</Row>`,
      },
      {
        title: '4. Ausdrücke & Limits',
        summary: 'Feste Grenzen schützen Speicher und Bildrate.',
        items: [
          'Operatoren: + - * / % == != < <= > >= && || ! ? :',
          'Funktionen: min(), max(), clamp(v, lo, hi), round(), floor(), ceil(), len(s)',
          'Limits: 256 KB, 250 Elemente, Tiefe 16, 32 Variablen, 256 Ops. Kein <script>, <iframe>, on*.',
        ],
        snippet: `<Progress label="Auslastung" value="{clamp(players, 0, maxPlayers)}" max="{maxPlayers}" showValue="true" />`,
      },
    ],
  },
  es: {
    heading: 'Estudio de pruebas de widgets',
    subheading: 'Widgets declarativos .sxml dentro de la sandbox Material 3 sin scripts.',
    modeCode: 'Código',
    modeDocs: 'Guía',
    examplesLabel: 'Plantillas',
    importFile: 'Importar .sxml',
    resetExample: 'Restablecer',
    copyCode: 'Copiar XAML',
    copied: 'Copiado',
    copySnippet: 'Copiar fragmento',
    codeLabel: 'Código Schema XAML',
    sandboxOk: (n) => `Sandbox OK · ${n} nodos`,
    errorAt: (l, c) => (l ? `Línea ${l}:${c ?? 1}` : 'Error de sintaxis'),
    previewLabel: 'Vista previa',
    widthLabel: 'Ancho',
    themeSync: 'Launcher',
    themeLight: 'Claro',
    themeDark: 'Oscuro',
    standbyOn: 'Pausado',
    standbyOff: 'En vivo',
    pausedPreviewText: 'Modo reposo activo',
    resetState: 'Restablecer estado',
    invalidTitle: 'Corrige el XAML para ver la vista previa',
    addToLauncher: 'Añadir al launcher',
    addedToLauncher: 'Añadido',
    addFailed: 'No se pudo añadir el widget',
    limitReached: 'Se alcanzó el límite de widgets. Elimina un widget personalizado para añadir otro.',
    fileTooLarge: 'El archivo supera el límite de 256 KB',
    readFailed: 'No se pudo leer el archivo',
    close: 'Cerrar estudio',
    docs: [
      {
        title: '1. Raíz y estado',
        summary: 'Declara variables en <Widget.State> y enlaza con {var} o bind="var".',
        items: [
          '<Widget title="..." subtitle="..." padding="12">',
          '<Var name="x" type="number|string|boolean" value="..." />',
        ],
        snippet: `<Widget title="Mi widget">\n  <Widget.State>\n    <Var name="count" type="number" value="0" />\n  </Widget.State>\n  <Text text="Clics: {count}" />\n</Widget>`,
      },
      {
        title: '2. Diseño y visualización',
        summary: 'Los contenedores heredan superficies y color de acento Material 3.',
        items: [
          'Diseño: <Stack spacing>, <Row justify align wrap>, <Grid columns>, <Card variant="soft|surface|accent">, <Divider />',
          'Datos: <Text variant="title|subtitle|body|muted|mono|stat" tone="..." text="..." />, <Badge tone="..." />, <KeyValue label value />, <Progress value max showValue="true" />',
        ],
        snippet: `<Card variant="soft" padding="12">\n  <Row justify="between" align="center">\n    <Text variant="title" text="Estado" />\n    <Badge tone="success" text="LISTO" />\n  </Row>\n</Card>`,
      },
      {
        title: '3. Controles y condiciones',
        summary: 'Las interacciones actualizan el estado de forma segura sin JS.',
        items: [
          '<Button label="+1" variant="primary|secondary|ghost|danger" action="set|toggle|increment|decrement|reset" target="count" expr="count + 1" />',
          `${CONTROL_SYNTAX}, <Select bind options="k:Texto,..." />`,
          '<If condition="{flag}">...</If>, <Tabs bind="tab"><Tab id label>...</Tab></Tabs>',
        ],
        snippet: `<Row spacing="8">\n  <Button variant="primary" label="+1" action="increment" target="count" step="1" />\n  <Button variant="ghost" label="Reset" action="reset" />\n</Row>`,
      },
      {
        title: '4. Expresiones y límites',
        summary: 'Reglas estrictas protegen el rendimiento y la seguridad.',
        items: [
          'Operadores: + - * / % == != < <= > >= && || ! ? :',
          'Funciones: min(), max(), clamp(v, lo, hi), round(), floor(), ceil(), len(s)',
          'Límites: 256 KB, 250 nodos, profundidad 16, 32 variables, 256 ops. Sin <script>, <iframe>, on*.',
        ],
        snippet: `<Progress label="Carga" value="{clamp(players, 0, maxPlayers)}" max="{maxPlayers}" showValue="true" />`,
      },
    ],
  },
};

