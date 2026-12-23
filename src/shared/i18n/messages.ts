import type { Locale } from "../preferences/types";

export type MessageKey =
  | "nav.ask"
  | "nav.memory"
  | "nav.timeline"
  | "nav.tools"
  | "nav.add"
  | "nav.settings"
  | "nav.main"
  | "nav.resize"
  | "title.showPanel"
  | "title.hidePanel"
  | "title.minimize"
  | "title.restore"
  | "title.maximize"
  | "title.close"
  | "settings.title"
  | "settings.close"
  | "settings.appearance"
  | "settings.api"
  | "settings.storage"
  | "settings.language"
  | "settings.languageHint"
  | "settings.theme"
  | "settings.themeHint"
  | "settings.theme.laguna"
  | "settings.theme.lagunaDesc"
  | "settings.theme.mono"
  | "settings.theme.monoDesc"
  | "settings.theme.paper"
  | "settings.theme.paperDesc"
  | "settings.locale.ru"
  | "settings.locale.en"
  | "api.title"
  | "api.providers"
  | "api.active"
  | "api.keySaved"
  | "api.notConfigured"
  | "api.key"
  | "api.keyOptional"
  | "api.keyPlaceholder"
  | "api.keyOptionalPlaceholder"
  | "api.baseUrl"
  | "api.model"
  | "api.save"
  | "api.test"
  | "api.saved"
  | "api.pickProvider"
  | "api.delete"
  | "api.deleted"
  | "ask.search"
  | "ask.chat"
  | "ask.chats"
  | "ask.placeholder"
  | "ask.submit"
  | "ask.model"
  | "ask.mode"
  | "ask.addApi"
  | "ask.thinking"
  | "ask.searching"
  | "ask.openFolder"
  | "ask.deleteChat"
  | "ask.createChatFailed"
  | "ask.newChat"
  | "ask.addChat"
  | "ask.attach"
  | "ask.removeAttach"
  | "ask.dropHint"
  | "ask.attachTooMany"
  | "ask.attachImageTooLarge"
  | "ask.attachFileTooLarge"
  | "ask.graph"
  | "ask.graphOverview"
  | "ask.graphNetwork"
  | "ask.graphTypes"
  | "ask.tagSearch"
  | "ask.tagEmpty"
  | "ask.graphAll"
  | "timeline.title"
  | "timeline.empty"
  | "timeline.subtitle"
  | "timeline.filters"
  | "timeline.all"
  | "timeline.from"
  | "timeline.to"
  | "timeline.rangeEmpty"
  | "timeline.ideas"
  | "timeline.chats"
  | "timeline.docs"
  | "timeline.loading"
  | "memory.title"
  | "memory.empty"
  | "memory.subtitle"
  | "memory.filters"
  | "memory.all"
  | "memory.search"
  | "memory.searchEmpty"
  | "memory.detail"
  | "memory.delete"
  | "memory.deleteFolder"
  | "memory.files"
  | "memory.pick"
  | "memory.noBody"
  | "memory.closePhoto"
  | "memory.prevPhoto"
  | "memory.nextPhoto"
  | "memory.rename"
  | "memory.renameFolder"
  | "memory.save"
  | "memory.addFiles"
  | "memory.titleEmpty"
  | "memory.note"
  | "memory.noteHint"
  | "memory.openFile"
  | "memory.removeFile"
  | "memory.confirmDelete"
  | "memory.confirmDeleteTitle"
  | "memory.confirmRemoveFile"
  | "memory.confirmRemoveFileTitle"
  | "memory.confirmRemoveSelected"
  | "memory.confirmRemoveSelectedTitle"
  | "memory.confirmAction"
  | "memory.cancel"
  | "memory.addText"
  | "memory.attachHere"
  | "memory.select"
  | "memory.deselect"
  | "memory.selectedCount"
  | "memory.clearSelection"
  | "memory.deleteSelected"
  | "memory.forwardFile"
  | "memory.forwardPick"
  | "memory.forwardEmpty"
  | "memory.forwardBack"
  | "memory.tags"
  | "memory.tagsPlaceholder"
  | "memory.dropNeedFolder"
  | "memory.dropHint"
  | "memory.resizePhoto"
  | "kind.idea"
  | "kind.chat"
  | "kind.doc"
  | "kind.link"
  | "kind.note"
  | "kind.voice"
  | "kind.photo"
  | "kind.vault"
  | "day.today"
  | "day.yesterday"
  | "capture.title"
  | "capture.hint"
  | "capture.placeholder"
  | "capture.folderName"
  | "capture.kind"
  | "capture.kindAuto"
  | "capture.tags"
  | "capture.tagsPlaceholder"
  | "capture.save"
  | "capture.saving"
  | "capture.saved"
  | "capture.empty"
  | "storage.hint"
  | "storage.location"
  | "storage.locationDefault"
  | "storage.locationPick"
  | "storage.locationReset"
  | "storage.locationSaved"
  | "storage.locationMissing"
  | "storage.bucketUrl"
  | "storage.bucket"
  | "storage.region"
  | "storage.accessKey"
  | "storage.secretKey"
  | "storage.showKey"
  | "storage.hideKey"
  | "storage.prefix"
  | "storage.enabled"
  | "storage.save"
  | "storage.test"
  | "storage.move"
  | "storage.moveHelp"
  | "storage.clear"
  | "storage.saved"
  | "storage.cleared"
  | "storage.moved"
  | "storage.s3Title"
  | "storage.connected"
  | "storage.disconnected"
  | "storage.inUse"
  | "storage.notInUse"
  | "storage.connect"
  | "storage.disconnect"
  | "storage.configure"
  | "storage.connectNeedsSetup"
  | "storage.menu"
  | "tools.convert"
  | "tools.convertHint"
  | "tools.convertVideo"
  | "tools.convertVideoHint"
  | "tools.convertTo"
  | "tools.drop"
  | "tools.dropVideo"
  | "tools.convertSave"
  | "tools.converting"
  | "tools.saved"
  | "tools.png"
  | "tools.jpg"
  | "tools.webp"
  | "tools.avif"
  | "tools.gif"
  | "tools.svg"
  | "tools.bmp"
  | "tools.tiff"
  | "tools.ico"
  | "tools.mp4"
  | "tools.mov"
  | "tools.webm"
  | "tools.mkv"
  | "tools.avi"
  | "tools.m4v"
  | "tools.wmv"
  | "tools.mpg"
  | "tools.3gp"
  | "tools.convertAudio"
  | "tools.convertAudioHint"
  | "tools.dropAudio"
  | "tools.convertDocs"
  | "tools.convertDocsHint"
  | "tools.dropDocs"
  | "tools.dropPdf"
  | "tools.dropDocx"
  | "tools.docx"
  | "tools.txt"
  | "tools.pdf"
  | "tools.pdfToDocx"
  | "tools.pdfToJpg"
  | "tools.pdfToPng"
  | "tools.pdfToTxt"
  | "tools.docxToPdf"
  | "tools.mp3"
  | "tools.wav"
  | "tools.flac"
  | "tools.aac"
  | "tools.ogg"
  | "tools.m4a"
  | "tools.pngHint"
  | "tools.jpgHint"
  | "tools.webpHint"
  | "tools.avifHint"
  | "tools.gifHint"
  | "tools.svgHint"
  | "tools.bmpHint"
  | "tools.tiffHint"
  | "tools.icoHint"
  | "tools.qr"
  | "tools.qrHint"
  | "tools.qrText"
  | "tools.password"
  | "tools.passwordHint"
  | "tools.uuid"
  | "tools.uuidHint"
  | "tools.generate"
  | "tools.copy"
  | "tools.copied"
  | "tools.download"
  | "tools.needText"
  | "tools.needCharset"
  | "tools.length"
  | "tools.upper"
  | "tools.lower"
  | "tools.digits"
  | "tools.symbols"
  | "tools.count";

const ru: Record<MessageKey, string> = {
  "nav.ask": "Спросить",
  "nav.memory": "Память",
  "nav.timeline": "Timeline",
  "nav.tools": "Инструменты",
  "nav.add": "Сохранить",
  "nav.settings": "Настройки",
  "nav.main": "Основная навигация",
  "nav.resize": "Изменить ширину панели",
  "title.showPanel": "Показать панель",
  "title.hidePanel": "Скрыть панель",
  "title.minimize": "Свернуть",
  "title.restore": "Восстановить",
  "title.maximize": "Развернуть",
  "title.close": "Закрыть",
  "settings.title": "Настройки",
  "settings.close": "Закрыть",
  "settings.appearance": "Внешний вид",
  "settings.api": "API",
  "settings.storage": "Хранилище",
  "settings.language": "Язык",
  "settings.languageHint": "Интерфейс приложения",
  "settings.theme": "Тема",
  "settings.themeHint": "Палитра интерфейса",
  "settings.theme.laguna": "Laguna",
  "settings.theme.lagunaDesc": "Тёплый тёмный фон и лагунный акцент",
  "settings.theme.mono": "Mono",
  "settings.theme.monoDesc": "Чёрно-белая графика без оттенков",
  "settings.theme.paper": "Светлая",
  "settings.theme.paperDesc": "Чёрно-белая, светлый фон",
  "settings.locale.ru": "Русский",
  "settings.locale.en": "English",
  "api.title": "Добавление API нейросетей",
  "api.providers": "Список провайдеров",
  "api.active": "Активен",
  "api.keySaved": "Ключ сохранён",
  "api.notConfigured": "Не настроен",
  "api.key": "API-ключ",
  "api.keyOptional": "API-ключ (необязательно)",
  "api.keyPlaceholder": "Вставь ключ",
  "api.keyOptionalPlaceholder": "Можно оставить пустым",
  "api.baseUrl": "Base URL",
  "api.model": "Модель",
  "api.save": "Сохранить",
  "api.test": "Проверить",
  "api.saved": "Сохранено.",
  "api.pickProvider": "Выбери провайдера слева.",
  "api.delete": "Удалить",
  "api.deleted": "Удалено.",
  "ask.search": "Поиск",
  "ask.chat": "Чат",
  "ask.chats": "Чаты",
  "ask.placeholder": "Напиши что-нибудь…",
  "ask.submit": "Спросить",
  "ask.model": "Нейросеть",
  "ask.mode": "Режим",
  "ask.addApi": "Добавить API",
  "ask.thinking": "Думаю",
  "ask.searching": "Ищу",
  "ask.openFolder": "Перейти",
  "ask.deleteChat": "Удалить",
  "ask.createChatFailed": "Не удалось создать чат.",
  "ask.newChat": "Новый чат",
  "ask.addChat": "Добавить чат",
  "ask.attach": "Прикрепить",
  "ask.removeAttach": "Убрать вложение",
  "ask.dropHint": "Отпусти файлы сюда",
  "ask.attachTooMany": "Слишком много вложений (максимум 40).",
  "ask.attachImageTooLarge": "Изображение слишком большое (максимум 5 МБ).",
  "ask.attachFileTooLarge": "Файл слишком большой (максимум 80 МБ).",
  "ask.graph": "Граф",
  "ask.graphOverview": "Обзор",
  "ask.graphNetwork": "Сеть",
  "ask.graphTypes": "Теги",
  "ask.tagSearch": "Найти тег",
  "ask.tagEmpty": "Ничего не нашлось",
  "ask.graphAll": "Все",
  "timeline.title": "Timeline",
  "timeline.empty": "Пока пусто. Добавь первую запись.",
  "timeline.subtitle": "История сохранения по дням.",
  "timeline.filters": "Теги",
  "timeline.all": "Все",
  "timeline.from": "С",
  "timeline.to": "По",
  "timeline.rangeEmpty": "В этом периоде пусто.",
  "timeline.ideas": "Идеи",
  "timeline.chats": "Переписки",
  "timeline.docs": "Документы",
  "timeline.loading": "Загрузка…",
  "memory.title": "Память",
  "memory.empty": "В памяти пока пусто. Добавь первую запись.",
  "memory.subtitle": "Библиотека записей и файлов.",
  "memory.filters": "Теги",
  "memory.all": "Все",
  "memory.search": "Название или #тег…",
  "memory.searchEmpty": "Ничего не найдено.",
  "memory.detail": "Запись",
  "memory.delete": "Удалить запись",
  "memory.deleteFolder": "Удалить папку",
  "memory.files": "Файлы",
  "memory.pick": "Выбери запись слева.",
  "memory.noBody": "Без текста.",
  "memory.closePhoto": "Закрыть",
  "memory.prevPhoto": "Предыдущее фото",
  "memory.nextPhoto": "Следующее фото",
  "memory.rename": "Название",
  "memory.renameFolder": "Переименовать",
  "memory.save": "Сохранить",
  "memory.addFiles": "Добавить файлы",
  "memory.titleEmpty": "Название не может быть пустым.",
  "memory.note": "Заметка",
  "memory.noteHint": "Текст, ссылки, мысли…",
  "memory.openFile": "Открыть",
  "memory.removeFile": "Удалить",
  "memory.confirmDelete": "Папка и всё содержимое исчезнут без восстановления.",
  "memory.confirmDeleteTitle": "Удалить папку?",
  "memory.confirmRemoveFile": "Файл будет удалён из этой записи.",
  "memory.confirmRemoveFileTitle": "Удалить файл?",
  "memory.confirmRemoveSelected": "Выбранные объекты будут удалены из этой записи.",
  "memory.confirmRemoveSelectedTitle": "Удалить выбранное?",
  "memory.confirmAction": "Удалить",
  "memory.cancel": "Отмена",
  "memory.addText": "Добавить текст",
  "memory.attachHere": "Прикрепить",
  "memory.select": "Выделить",
  "memory.deselect": "Снять выделение",
  "memory.selectedCount": "Выделено объектов: {count}",
  "memory.clearSelection": "Снять выделение",
  "memory.deleteSelected": "Удалить выбранные",
  "memory.forwardFile": "Переслать",
  "memory.forwardPick": "Куда переслать",
  "memory.forwardEmpty": "Нет других папок",
  "memory.forwardBack": "Назад",
  "memory.tags": "Теги",
  "memory.tagsPlaceholder": "#фотки #отдых",
  "memory.dropNeedFolder": "Сначала выбери папку слева.",
  "memory.dropHint": "Отпусти файлы в эту папку",
  "memory.resizePhoto": "Изменить размер",
  "kind.idea": "Идея",
  "kind.chat": "Переписка",
  "kind.doc": "Документ",
  "kind.link": "Ссылка",
  "kind.note": "Заметка",
  "kind.voice": "Голос",
  "kind.photo": "Фото",
  "kind.vault": "Мультипапка",
  "day.today": "Сегодня",
  "day.yesterday": "Вчера",
  "capture.title": "Сохранение",
  "capture.hint": "Сохранится во вкладку Память",
  "capture.placeholder": "Что сохранить…",
  "capture.folderName": "Название папки",
  "capture.kind": "Тип",
  "capture.kindAuto": "Авто",
  "capture.tags": "Теги",
  "capture.tagsPlaceholder": "#фотки #отдых",
  "capture.save": "Сохранить",
  "capture.saving": "Сохраняю…",
  "capture.saved": "Сохранено",
  "capture.empty": "Добавь текст или файл.",
  "storage.hint": "Подключи своё S3. Папки и файлы появятся на любом компьютере с этим бакетом.",
  "storage.location": "Путь хранения файлов",
  "storage.locationDefault": "Стандартная папка приложения",
  "storage.locationPick": "Выбрать папку",
  "storage.locationReset": "Стандартный путь",
  "storage.locationSaved": "Путь сохранения изменён.",
  "storage.locationMissing": "Выбранный диск сейчас недоступен.",
  "storage.bucketUrl": "S3 URL",
  "storage.bucket": "Название бакета",
  "storage.region": "Регион",
  "storage.accessKey": "Ключ доступа",
  "storage.secretKey": "Секретный ключ",
  "storage.showKey": "Показать ключ",
  "storage.hideKey": "Скрыть ключ",
  "storage.prefix": "Папка в бакете",
  "storage.enabled": "Сохранять новые файлы в S3",
  "storage.save": "Сохранить",
  "storage.test": "Проверить",
  "storage.move": "Перенести сохранённые файлы",
  "storage.moveHelp": "Файлы, которые уже лежат на компьютере, загрузятся в S3, а локальные копии удалятся, чтобы освободить место. Кнопка работает, когда включена галочка. Перед переносом настройки сохраняются.",
  "storage.clear": "Удалить подключение",
  "storage.saved": "Хранилище сохранено.",
  "storage.cleared": "Подключение удалено.",
  "storage.moved": "Перенесено файлов: {count}. Не найдено на диске: {missing}.",
  "storage.s3Title": "S3 Tandem",
  "storage.connected": "Подключено",
  "storage.disconnected": "Не подключено",
  "storage.inUse": "Используется",
  "storage.notInUse": "Не используется",
  "storage.connect": "Подключить",
  "storage.disconnect": "Отключить",
  "storage.configure": "Настроить",
  "storage.connectNeedsSetup": "Сначала настрой S3.",
  "storage.menu": "Действия S3",
  "tools.convert": "Конвертация фото",
  "tools.convertHint": "PNG, JPG, WEBP и другие форматы",
  "tools.convertVideo": "Конвертация видео",
  "tools.convertVideoHint": "MP4, MOV, WEBM и другие форматы",
  "tools.convertAudio": "Конвертация аудио",
  "tools.convertAudioHint": "MP3, WAV, FLAC, AAC, OGG, M4A",
  "tools.convertDocs": "Конвертация документов",
  "tools.convertDocsHint": "PDF в DOCX, JPG, PNG, TXT; DOCX в PDF",
  "tools.dropDocs": "Перетащи PDF или DOCX сюда или нажми для выбора документа",
  "tools.dropPdf": "Перетащи PDF сюда или нажми для выбора PDF",
  "tools.dropDocx": "Перетащи DOCX сюда или нажми для выбора DOCX",
  "tools.pdfToDocx": "PDF → DOCX",
  "tools.pdfToJpg": "PDF → JPG",
  "tools.pdfToPng": "PDF → PNG",
  "tools.pdfToTxt": "PDF → TXT",
  "tools.docxToPdf": "DOCX → PDF",
  "tools.convertTo": "Конвертация в {format}",
  "tools.drop": "Перетащи фото сюда или нажми для выбора фото",
  "tools.dropVideo": "Перетащи видео сюда или нажми для выбора видео",
  "tools.dropAudio": "Перетащи аудио сюда или нажми для выбора аудио",
  "tools.convertSave": "Конвертировать и сохранить",
  "tools.converting": "Конвертирую…",
  "tools.saved": "Файл сохранён.",
  "tools.png": "PNG",
  "tools.jpg": "JPG",
  "tools.webp": "WEBP",
  "tools.avif": "AVIF",
  "tools.gif": "GIF",
  "tools.svg": "SVG",
  "tools.bmp": "BMP",
  "tools.tiff": "TIFF",
  "tools.ico": "ICO",
  "tools.mp4": "MP4",
  "tools.mov": "MOV",
  "tools.webm": "WEBM",
  "tools.mkv": "MKV",
  "tools.avi": "AVI",
  "tools.m4v": "M4V",
  "tools.wmv": "WMV",
  "tools.mpg": "MPG",
  "tools.3gp": "3GP",
  "tools.mp3": "MP3",
  "tools.wav": "WAV",
  "tools.flac": "FLAC",
  "tools.aac": "AAC",
  "tools.ogg": "OGG",
  "tools.m4a": "M4A",
  "tools.docx": "DOCX",
  "tools.txt": "TXT",
  "tools.pdf": "PDF",
  "tools.pngHint": "Без потерь, с прозрачностью",
  "tools.jpgHint": "Обычное фото",
  "tools.webpHint": "Меньший размер",
  "tools.avifHint": "Ещё компактнее",
  "tools.gifHint": "Картинка GIF",
  "tools.svgHint": "Фото внутри SVG",
  "tools.bmpHint": "Без сжатия",
  "tools.tiffHint": "Печать и архив",
  "tools.icoHint": "Иконка до 256 px",
  "tools.qr": "Генератор QR-кода",
  "tools.qrHint": "Ссылка или текст в QR",
  "tools.qrText": "Текст или ссылка",
  "tools.password": "Генератор паролей",
  "tools.passwordHint": "Случайный пароль нужной длины",
  "tools.uuid": "Генератор UUID",
  "tools.uuidHint": "Один или несколько UUID",
  "tools.generate": "Сгенерировать",
  "tools.copy": "Копировать",
  "tools.copied": "Скопировано.",
  "tools.download": "Скачать",
  "tools.needText": "Введи текст или ссылку.",
  "tools.needCharset": "Выбери хотя бы один набор символов.",
  "tools.length": "Длина",
  "tools.upper": "Заглавные",
  "tools.lower": "Строчные",
  "tools.digits": "Цифры",
  "tools.symbols": "Символы",
  "tools.count": "Количество",
};

const en: Record<MessageKey, string> = {
  "nav.ask": "Ask",
  "nav.memory": "Memory",
  "nav.timeline": "Timeline",
  "nav.tools": "Tools",
  "nav.add": "Save",
  "nav.settings": "Settings",
  "nav.main": "Main navigation",
  "nav.resize": "Resize side panel",
  "title.showPanel": "Show panel",
  "title.hidePanel": "Hide panel",
  "title.minimize": "Minimize",
  "title.restore": "Restore",
  "title.maximize": "Maximize",
  "title.close": "Close",
  "settings.title": "Settings",
  "settings.close": "Close",
  "settings.appearance": "Appearance",
  "settings.api": "API",
  "settings.storage": "Storage",
  "settings.language": "Language",
  "settings.languageHint": "App interface language",
  "settings.theme": "Theme",
  "settings.themeHint": "Interface palette",
  "settings.theme.laguna": "Laguna",
  "settings.theme.lagunaDesc": "Warm dark base with a lagoon accent",
  "settings.theme.mono": "Mono",
  "settings.theme.monoDesc": "Black and white, no tint",
  "settings.theme.paper": "Light",
  "settings.theme.paperDesc": "Black and white on a light background",
  "settings.locale.ru": "Русский",
  "settings.locale.en": "English",
  "api.title": "Add AI provider APIs",
  "api.providers": "Providers",
  "api.active": "Active",
  "api.keySaved": "Key saved",
  "api.notConfigured": "Not configured",
  "api.key": "API key",
  "api.keyOptional": "API key (optional)",
  "api.keyPlaceholder": "Paste your key",
  "api.keyOptionalPlaceholder": "Can be left empty",
  "api.baseUrl": "Base URL",
  "api.model": "Model",
  "api.save": "Save",
  "api.test": "Test",
  "api.saved": "Saved.",
  "api.pickProvider": "Select a provider on the left.",
  "api.delete": "Delete",
  "api.deleted": "Deleted.",
  "ask.search": "Search",
  "ask.chat": "Chat",
  "ask.chats": "Chats",
  "ask.placeholder": "Write something…",
  "ask.submit": "Ask",
  "ask.model": "Model",
  "ask.mode": "Mode",
  "ask.addApi": "Add API",
  "ask.thinking": "Thinking",
  "ask.searching": "Searching",
  "ask.openFolder": "Open",
  "ask.deleteChat": "Delete",
  "ask.createChatFailed": "Could not create chat.",
  "ask.newChat": "New chat",
  "ask.addChat": "Add chat",
  "ask.attach": "Attach",
  "ask.removeAttach": "Remove attachment",
  "ask.dropHint": "Drop files here",
  "ask.attachTooMany": "Too many attachments (max 40).",
  "ask.attachImageTooLarge": "Image is too large (max 5 MB).",
  "ask.attachFileTooLarge": "File is too large (max 80 MB).",
  "ask.graph": "Graph",
  "ask.graphOverview": "Overview",
  "ask.graphNetwork": "Network",
  "ask.graphTypes": "Tags",
  "ask.tagSearch": "Find a tag",
  "ask.tagEmpty": "Nothing found",
  "ask.graphAll": "All",
  "timeline.title": "Timeline",
  "timeline.empty": "Nothing yet. Add the first entry.",
  "timeline.subtitle": "Save history by day.",
  "timeline.filters": "Tags",
  "timeline.all": "All",
  "timeline.from": "From",
  "timeline.to": "To",
  "timeline.rangeEmpty": "Nothing in this period.",
  "timeline.ideas": "Ideas",
  "timeline.chats": "Chats",
  "timeline.docs": "Documents",
  "timeline.loading": "Loading…",
  "memory.title": "Memory",
  "memory.empty": "Memory is empty. Add the first entry.",
  "memory.subtitle": "Library of entries and files.",
  "memory.filters": "Tags",
  "memory.all": "All",
  "memory.search": "Name or #tag…",
  "memory.searchEmpty": "Nothing found.",
  "memory.detail": "Entry",
  "memory.delete": "Delete entry",
  "memory.deleteFolder": "Delete folder",
  "memory.files": "Files",
  "memory.pick": "Pick an entry on the left.",
  "memory.noBody": "No text.",
  "memory.closePhoto": "Close",
  "memory.prevPhoto": "Previous photo",
  "memory.nextPhoto": "Next photo",
  "memory.rename": "Title",
  "memory.renameFolder": "Rename",
  "memory.save": "Save",
  "memory.addFiles": "Add files",
  "memory.titleEmpty": "Title cannot be empty.",
  "memory.note": "Note",
  "memory.noteHint": "Text, links, thoughts…",
  "memory.openFile": "Open",
  "memory.removeFile": "Delete",
  "memory.confirmDelete": "The folder and all its contents will be removed.",
  "memory.confirmDeleteTitle": "Delete folder?",
  "memory.confirmRemoveFile": "The file will be removed from this entry.",
  "memory.confirmRemoveFileTitle": "Delete file?",
  "memory.confirmRemoveSelected": "Selected items will be removed from this entry.",
  "memory.confirmRemoveSelectedTitle": "Delete selected?",
  "memory.confirmAction": "Delete",
  "memory.cancel": "Cancel",
  "memory.addText": "Add text",
  "memory.attachHere": "Attach",
  "memory.select": "Select",
  "memory.deselect": "Deselect",
  "memory.selectedCount": "Selected: {count}",
  "memory.clearSelection": "Clear selection",
  "memory.deleteSelected": "Delete selected",
  "memory.forwardFile": "Forward",
  "memory.forwardPick": "Forward to",
  "memory.forwardEmpty": "No other folders",
  "memory.forwardBack": "Back",
  "memory.tags": "Tags",
  "memory.tagsPlaceholder": "#photos #vacation",
  "memory.dropNeedFolder": "Pick a folder on the left first.",
  "memory.dropHint": "Drop files into this folder",
  "memory.resizePhoto": "Resize",
  "kind.idea": "Idea",
  "kind.chat": "Chat",
  "kind.doc": "Document",
  "kind.link": "Link",
  "kind.note": "Note",
  "kind.voice": "Voice",
  "kind.photo": "Photo",
  "kind.vault": "Multi folder",
  "day.today": "Today",
  "day.yesterday": "Yesterday",
  "capture.title": "Save",
  "capture.hint": "This will be saved to the Memory tab.",
  "capture.placeholder": "What to save…",
  "capture.folderName": "Folder name",
  "capture.kind": "Type",
  "capture.kindAuto": "Auto",
  "capture.tags": "Tags",
  "capture.tagsPlaceholder": "#photos #vacation",
  "capture.save": "Save",
  "capture.saving": "Saving…",
  "capture.saved": "Saved",
  "capture.empty": "Add text or a file.",
  "storage.hint": "Connect your own S3. Folders and files will appear on every computer that uses this bucket.",
  "storage.location": "File storage path",
  "storage.locationDefault": "Default app folder",
  "storage.locationPick": "Choose folder",
  "storage.locationReset": "Default location",
  "storage.locationSaved": "Save location changed.",
  "storage.locationMissing": "The selected disk is unavailable.",
  "storage.bucketUrl": "S3 URL",
  "storage.bucket": "Bucket name",
  "storage.region": "Region",
  "storage.accessKey": "Access key",
  "storage.secretKey": "Secret key",
  "storage.showKey": "Show key",
  "storage.hideKey": "Hide key",
  "storage.prefix": "Folder in the bucket",
  "storage.enabled": "Save new files to S3",
  "storage.save": "Save",
  "storage.test": "Test",
  "storage.move": "Move saved files",
  "storage.moveHelp": "Files already stored on this computer will be uploaded to S3, and the local copies will be deleted to free space. The button works when the checkbox is on. Settings are saved before the move.",
  "storage.clear": "Remove connection",
  "storage.saved": "Storage saved.",
  "storage.cleared": "Connection removed.",
  "storage.moved": "Moved files: {count}. Missing on disk: {missing}.",
  "storage.s3Title": "S3 Tandem",
  "storage.connected": "Connected",
  "storage.disconnected": "Not connected",
  "storage.inUse": "In use",
  "storage.notInUse": "Not in use",
  "storage.connect": "Connect",
  "storage.disconnect": "Disconnect",
  "storage.configure": "Configure",
  "storage.connectNeedsSetup": "Set up S3 first.",
  "storage.menu": "S3 actions",
  "tools.convert": "Photo conversion",
  "tools.convertHint": "PNG, JPG, WEBP, and other formats",
  "tools.convertVideo": "Video conversion",
  "tools.convertVideoHint": "MP4, MOV, WEBM, and other formats",
  "tools.convertAudio": "Audio conversion",
  "tools.convertAudioHint": "MP3, WAV, FLAC, AAC, OGG, M4A",
  "tools.convertDocs": "Document conversion",
  "tools.convertDocsHint": "PDF to DOCX, JPG, PNG, TXT; DOCX to PDF",
  "tools.dropDocs": "Drop a PDF or DOCX here or click to choose a document",
  "tools.dropPdf": "Drop a PDF here or click to choose a PDF",
  "tools.dropDocx": "Drop a DOCX here or click to choose a DOCX",
  "tools.pdfToDocx": "PDF → DOCX",
  "tools.pdfToJpg": "PDF → JPG",
  "tools.pdfToPng": "PDF → PNG",
  "tools.pdfToTxt": "PDF → TXT",
  "tools.docxToPdf": "DOCX → PDF",
  "tools.convertTo": "Convert to {format}",
  "tools.drop": "Drop a photo here or click to choose a photo",
  "tools.dropVideo": "Drop a video here or click to choose a video",
  "tools.dropAudio": "Drop audio here or click to choose audio",
  "tools.convertSave": "Convert and save",
  "tools.converting": "Converting…",
  "tools.saved": "File saved.",
  "tools.png": "PNG",
  "tools.jpg": "JPG",
  "tools.webp": "WEBP",
  "tools.avif": "AVIF",
  "tools.gif": "GIF",
  "tools.svg": "SVG",
  "tools.bmp": "BMP",
  "tools.tiff": "TIFF",
  "tools.ico": "ICO",
  "tools.mp4": "MP4",
  "tools.mov": "MOV",
  "tools.webm": "WEBM",
  "tools.mkv": "MKV",
  "tools.avi": "AVI",
  "tools.m4v": "M4V",
  "tools.wmv": "WMV",
  "tools.mpg": "MPG",
  "tools.3gp": "3GP",
  "tools.mp3": "MP3",
  "tools.wav": "WAV",
  "tools.flac": "FLAC",
  "tools.aac": "AAC",
  "tools.ogg": "OGG",
  "tools.m4a": "M4A",
  "tools.docx": "DOCX",
  "tools.txt": "TXT",
  "tools.pdf": "PDF",
  "tools.pngHint": "Lossless, keeps transparency",
  "tools.jpgHint": "Regular photo",
  "tools.webpHint": "Smaller size",
  "tools.avifHint": "Even more compact",
  "tools.gifHint": "GIF image",
  "tools.svgHint": "Photo inside SVG",
  "tools.bmpHint": "Uncompressed",
  "tools.tiffHint": "Print and archive",
  "tools.icoHint": "Icon up to 256 px",
  "tools.qr": "QR code generator",
  "tools.qrHint": "Turn a link or text into a QR code",
  "tools.qrText": "Text or link",
  "tools.password": "Password generator",
  "tools.passwordHint": "Random password of the chosen length",
  "tools.uuid": "UUID generator",
  "tools.uuidHint": "One UUID or several",
  "tools.generate": "Generate",
  "tools.copy": "Copy",
  "tools.copied": "Copied.",
  "tools.download": "Download",
  "tools.needText": "Enter text or a link.",
  "tools.needCharset": "Choose at least one character set.",
  "tools.length": "Length",
  "tools.upper": "Uppercase",
  "tools.lower": "Lowercase",
  "tools.digits": "Digits",
  "tools.symbols": "Symbols",
  "tools.count": "Count",
};

const catalogs: Record<Locale, Record<MessageKey, string>> = { ru, en };

export function translate(locale: Locale, key: MessageKey): string {
  return catalogs[locale][key] ?? catalogs.en[key] ?? key;
}
