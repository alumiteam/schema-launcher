import { type Locale, type TranslationParams } from './i18n';

const en = {
  all: 'All instances',
  uncategorized: 'Uncategorized',
  categories: 'Categories',
  manage: 'Organize library',
  category: 'Category',
  iconSize: 'Icon size',
  close: 'Close',
  categoryName: 'Category name',
  create: 'Create category',
  rename: 'Rename',
  save: 'Save',
  cancel: 'Cancel',
  remove: 'Remove category',
  removePrompt: 'Remove “{name}”?',
  removeHint: 'Your instances will stay in the library without a category.',
  noCategories: 'No categories yet',
  categoryHint:
    'Create categories, then assign instances using the panel on the right.',
  duplicate: 'A category with this name already exists.',
  limit: 'You can create up to {count} categories.',
  emptyCategory: 'No instances in this category yet',
  emptyCategoryHint:
    'Add an instance, or choose one from the library and assign it to this category.',
  showAll: 'Show all instances',
  hiddenSelection: 'Selected instance is outside this filter',
} as const;

export type LibraryTranslationKey = keyof typeof en;
export const libraryDictionaries: Record<
  Locale,
  Record<LibraryTranslationKey, string>
> = {
  en,
  ru: {
    all: 'Все сборки',
    uncategorized: 'Без категории',
    categories: 'Категории',
    manage: 'Управление библиотекой',
    category: 'Категория',
    iconSize: 'Размер иконок',
    close: 'Закрыть',
    categoryName: 'Название категории',
    create: 'Создать категорию',
    rename: 'Переименовать',
    save: 'Сохранить',
    cancel: 'Отмена',
    remove: 'Удалить категорию',
    removePrompt: 'Удалить «{name}»?',
    removeHint: 'Сборки останутся в библиотеке без категории.',
    noCategories: 'Категорий пока нет',
    categoryHint: 'Создай категории и назначай их сборкам в панели справа.',
    duplicate: 'Категория с таким названием уже существует.',
    limit: 'Можно создать до {count} категорий.',
    emptyCategory: 'В этой категории пока нет сборок',
    emptyCategoryHint:
      'Добавь сборку или выбери её в библиотеке и назначь эту категорию.',
    showAll: 'Показать все сборки',
    hiddenSelection: 'Выбранная сборка за пределами фильтра',
  },
  uk: {
    all: 'Усі збірки',
    uncategorized: 'Без категорії',
    categories: 'Категорії',
    manage: 'Керування бібліотекою',
    category: 'Категорія',
    iconSize: 'Розмір іконок',
    close: 'Закрити',
    categoryName: 'Назва категорії',
    create: 'Створити категорію',
    rename: 'Перейменувати',
    save: 'Зберегти',
    cancel: 'Скасувати',
    remove: 'Видалити категорію',
    removePrompt: 'Видалити «{name}»?',
    removeHint: 'Збірки залишаться в бібліотеці без категорії.',
    noCategories: 'Категорій поки немає',
    categoryHint:
      'Створи категорії та призначай їх збіркам на панелі праворуч.',
    duplicate: 'Категорія з такою назвою вже існує.',
    limit: 'Можна створити до {count} категорій.',
    emptyCategory: 'У цій категорії поки немає збірок',
    emptyCategoryHint:
      'Додай збірку або вибери її в бібліотеці та признач цю категорію.',
    showAll: 'Показати всі збірки',
    hiddenSelection: 'Вибрана збірка за межами фільтра',
  },
  es: {
    all: 'Todas las instancias',
    uncategorized: 'Sin categoría',
    categories: 'Categorías',
    manage: 'Organizar biblioteca',
    category: 'Categoría',
    iconSize: 'Tamaño de iconos',
    close: 'Cerrar',
    categoryName: 'Nombre de categoría',
    create: 'Crear categoría',
    rename: 'Renombrar',
    save: 'Guardar',
    cancel: 'Cancelar',
    remove: 'Eliminar categoría',
    removePrompt: '¿Eliminar «{name}»?',
    removeHint: 'Las instancias seguirán en la biblioteca sin categoría.',
    noCategories: 'Todavía no hay categorías',
    categoryHint:
      'Crea categorías y asígnalas a las instancias en el panel derecho.',
    duplicate: 'Ya existe una categoría con ese nombre.',
    limit: 'Puedes crear hasta {count} categorías.',
    emptyCategory: 'Todavía no hay instancias en esta categoría',
    emptyCategoryHint:
      'Añade una instancia o elige una de la biblioteca y asígnala a esta categoría.',
    showAll: 'Mostrar todas las instancias',
    hiddenSelection: 'La instancia seleccionada está fuera del filtro',
  },
  pl: {
    all: 'Wszystkie instancje',
    uncategorized: 'Bez kategorii',
    categories: 'Kategorie',
    manage: 'Organizuj bibliotekę',
    category: 'Kategoria',
    iconSize: 'Rozmiar ikon',
    close: 'Zamknij',
    categoryName: 'Nazwa kategorii',
    create: 'Utwórz kategorię',
    rename: 'Zmień nazwę',
    save: 'Zapisz',
    cancel: 'Anuluj',
    remove: 'Usuń kategorię',
    removePrompt: 'Usunąć „{name}”?',
    removeHint: 'Instancje pozostaną w bibliotece bez kategorii.',
    noCategories: 'Nie ma jeszcze kategorii',
    categoryHint:
      'Utwórz kategorie i przypisuj je do instancji w panelu po prawej.',
    duplicate: 'Kategoria o tej nazwie już istnieje.',
    limit: 'Możesz utworzyć do {count} kategorii.',
    emptyCategory: 'W tej kategorii nie ma jeszcze instancji',
    emptyCategoryHint:
      'Dodaj instancję lub wybierz ją z biblioteki i przypisz do tej kategorii.',
    showAll: 'Pokaż wszystkie instancje',
    hiddenSelection: 'Wybrana instancja znajduje się poza filtrem',
  },
  de: {
    all: 'Alle Instanzen',
    uncategorized: 'Ohne Kategorie',
    categories: 'Kategorien',
    manage: 'Bibliothek organisieren',
    category: 'Kategorie',
    iconSize: 'Symbolgröße',
    close: 'Schließen',
    categoryName: 'Kategoriename',
    create: 'Kategorie erstellen',
    rename: 'Umbenennen',
    save: 'Speichern',
    cancel: 'Abbrechen',
    remove: 'Kategorie entfernen',
    removePrompt: '„{name}“ entfernen?',
    removeHint: 'Die Instanzen bleiben ohne Kategorie in der Bibliothek.',
    noCategories: 'Noch keine Kategorien',
    categoryHint:
      'Erstelle Kategorien und weise sie den Instanzen im rechten Bereich zu.',
    duplicate: 'Eine Kategorie mit diesem Namen ist bereits vorhanden.',
    limit: 'Du kannst bis zu {count} Kategorien erstellen.',
    emptyCategory: 'Noch keine Instanzen in dieser Kategorie',
    emptyCategoryHint:
      'Füge eine Instanz hinzu oder wähle eine aus der Bibliothek und weise sie dieser Kategorie zu.',
    showAll: 'Alle Instanzen anzeigen',
    hiddenSelection: 'Die ausgewählte Instanz liegt außerhalb des Filters',
  },
};

export function createLibraryTranslator(locale: Locale) {
  const dictionary = libraryDictionaries[locale] ?? libraryDictionaries.en;
  return (key: LibraryTranslationKey, params: TranslationParams = {}) =>
    dictionary[key].replace(/\{(\w+)\}/g, (match, name: string) =>
      Object.prototype.hasOwnProperty.call(params, name)
        ? String(params[name])
        : match
    );
}
