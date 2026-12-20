// Fixtures are local to the browser. No account or room identifiers are needed.
export type Sample = {
  key: string
  name: string
  icon?: string
  kind?: 'saved' | 'feed'
  conversation: string[]
}
export const samples: Sample[] = [
  {
    key: 'editor',
    name: 'Редактор',
    icon: 'edit',
    conversation: [
      'Сегодня запускаем аудиогид «Город на слух». Напиши короткий анонс.',
      '**Город на слух**\n\nОт вокзала до реки за 40 минут. Берите наушники и слушайте город даже без интернета.',
      'Пока убери обещание про офлайн. Разработчик нашёл ошибку со звуком.',
      '**Город на слух**\n\nУслышите, как стук колёс у вокзала сменяется джазом у реки. Маршрут займёт 40 минут. Возьмите наушники.',
    ],
  },
  {
    key: 'developer',
    name: 'Разработчик',
    icon: 'code',
    conversation: [
      'Проверь аудиогид в авиарежиме перед запуском.',
      '**Нашёл ошибку.** Карта открывается, но у реки пропадает звук. Вторая запись не попала в загрузку.',
      'Исправь и проверь ещё раз на чистом устройстве.',
      'Добавил вторую запись.\n\n~~~js\nconst offline = [\n  "/map.json",\n  "/audio/station.mp3",\n  "/audio/river.mp3"\n]\n~~~\nПроверил в авиарежиме. Обе записи играют.',
    ],
  },
  {
    key: 'art',
    name: 'Иллюстратор',
    icon: 'art',
    conversation: [
      'Что с обложкой?',
      'Нарисовал набережную с жёлтым трамваем.',
    ],
  },
  {
    key: 'budget',
    name: 'Бухгалтер',
    icon: 'finance',
    conversation: ['Сколько стоит печать?', 'На 100 карт хватит 2 500 ₽.'],
  },
  {
    key: 'research',
    name: 'Исследователь',
    icon: 'idea',
    conversation: ['Что ещё по пути?', 'Нашёл два тихих двора у вокзала.'],
  },
  {
    key: 'audio',
    name: 'Звукорежиссёр',
    icon: 'wave',
    conversation: ['Проверь запись', 'Убрал шум ветра в конце трека.'],
  },
  {
    key: 'saved',
    name: 'Избранное',
    icon: 'bookmark',
    kind: 'saved',
    conversation: [],
  },
  {
    key: 'alerting',
    name: 'Мониторинг',
    icon: 'bell',
    kind: 'feed',
    conversation: ['Все сервисы доступны.'],
  },
  {
    key: 'news',
    name: 'Новости',
    icon: 'paper',
    kind: 'feed',
    conversation: ['В субботу на набережной пройдёт джазовый фестиваль.'],
  },
]
