export const assistantStages = {
  study: "Изучаю материалы",
  draft_bank: "Составляю задания по источникам",
  check_bank: "Перепроверяю формулировку и ответ",
  plan: "Разбираю поручение…",
  read: "Распознаю страницы скана…",
  generate: "Создаю результат…",
  image: "Генерирую изображение…",
  image_search: "Ищу изображения в интернете…",
  validate: "Проверяю результат…",
  save: "Сохраняю результат…",
};

const failures = {
  photo_limit: "С одного IP доступно 5 изображений за последние 7 дней. Уменьшите число вариантов или дождитесь обновления лимита в меню «+».",
  photo_access: "OpenAI не разрешил создание изображения. Владельцу нужно проверить права проекта и ключа.",
  photo_busy: "OpenAI временно ограничил генерацию. Проверьте лимиты проекта или повторите позже.",
  photo_unavailable: "Генерация через OpenAI сейчас недоступна. Попробуйте позже.",
  photo_explicit: "Для OpenAI отправьте отдельное описание без файлов и личных данных. Начните со слов «Сгенерируй фото».",
  image_prompt: "Не удалось разобрать описание кадра. Напишите, что изобразить и на каком фоне.",
  image_restricted: "Для учебного кабинета выберите безопасный сюжет без откровенных сцен.",
  image_paused: "Генерация иллюстраций временно отключена.",
  offline:
    "Генератор изображений на компьютере колледжа недоступен. Повторите запрос после подключения.",
  timeout: "Генерация превысила время ожидания. Запрос можно повторить.",
  invalid_image: "Генератор вернул повреждённый файл. Запрос можно повторить.",
  image_storage_full:
    "Хранилище иллюстраций заполнено. Чтобы сохранить новую, освободите место в истории.",
  description:
    "Опишите, что изобразить, в пределах 2000 символов. Например, «Сгенерируй фото свежей выпечки на деревянном столе».",
  source_image:
    "Предыдущая иллюстрация недоступна. Выберите её в этом чате или опишите новую.",
  dimensions: "Попробуйте квадратный, альбомный или портретный формат.",
  image_count: "За один запрос можно создать до трёх вариантов.",
  image_size:
    "Файл получился слишком большим. Повторите запрос с меньшим размером кадра.",
  image_connection: "Связь с генератором прервалась. Запрос можно повторить.",
  gpu: "Генератору не хватило видеопамяти. Повторите запрос с одним вариантом.",
  delivery: "Не удалось сохранить результат. Запрос можно повторить.",
  diagram:
    "Не удалось построить схему. Укажите подписи и связи или приложите таблицу с данными.",
  generation_failed: "Не удалось завершить генерацию. Запрос можно повторить.",
};

export function assistantFailure(reason) {
  return Object.hasOwn(failures, reason)
    ? failures[reason]
    : failures.generation_failed;
}

export function assistantReason(error) {
  const code = error?.historyCode || error?.code || "";
  if (Object.hasOwn(failures, code)) return code;
  if (error?.name === "TimeoutError" || /timeout$/u.test(code))
    return "timeout";
  if (/unavailable|offline/u.test(code)) return "offline";
  if (/_transport$/u.test(code)) return "image_connection";
  if (/_count$/u.test(code)) return "image_count";
  if (/_size$/u.test(code)) return "image_size";
  if (/size|dimension/u.test(code)) return "dimensions";
  if (/gpu|oom|memory|_resource/u.test(code)) return "gpu";
  if (/result|invalid_image/u.test(code)) return "invalid_image";
  if (/description/u.test(code)) return "description";
  if (/^assistant_diagram_/u.test(code)) return "diagram";
  return "generation_failed";
}
