/** Locale namespace owned by the compaction progress browser plugin. */
export const NS = 'compaction-progress'

/** English compaction progress strings. */
export const en = {
  'progress.loading': 'the model server is loading the model',
  'progress.waiting': 'waiting for the model server',
  'progress.waitingQueued': 'waiting for the model server, {count} queued',
  'progress.readingStart': 'reading the conversation',
  'progress.reading': 'reading {done} / {total} tokens',
  'progress.readingLeft': 'reading {done} / {total} tokens, ~{left} left',
  'progress.writing': 'writing {tokens} tokens',
  'progress.unavailable.http': 'progress unavailable: HTTP {status}',
  'progress.unavailable.timeout': 'progress unavailable: no answer in time',
  'progress.unavailable.network': 'progress unavailable: server unreachable',
  'progress.unavailable.invalid': 'progress unavailable: unexpected answer',
  'progress.unavailable.credential': 'progress unavailable: API key not set',
  'duration.seconds': '{seconds}s',
  'duration.minutes': '{minutes}m',
  'duration.hours': '{hours}h {minutes}m',
} as const

/** Keys of the compaction progress dictionary. */
export type CompactionProgressKey = keyof typeof en

type Dictionary = Readonly<Record<CompactionProgressKey, string>>

/** Simplified Chinese compaction progress strings. */
export const zh: Dictionary = {
  'progress.loading': '模型服务器正在加载模型',
  'progress.waiting': '正在等待模型服务器',
  'progress.waitingQueued': '正在等待模型服务器，队列中有 {count} 个请求',
  'progress.readingStart': '正在读取对话',
  'progress.reading': '已读取 {done} / {total} 个 token',
  'progress.readingLeft': '已读取 {done} / {total} 个 token，约剩 {left}',
  'progress.writing': '已写入 {tokens} 个 token',
  'progress.unavailable.http': '无法获取进度：HTTP {status}',
  'progress.unavailable.timeout': '无法获取进度：服务器未及时应答',
  'progress.unavailable.network': '无法获取进度：无法连接服务器',
  'progress.unavailable.invalid': '无法获取进度：应答格式不符',
  'progress.unavailable.credential': '无法获取进度：未设置 API 密钥',
  'duration.seconds': '{seconds} 秒',
  'duration.minutes': '{minutes} 分钟',
  'duration.hours': '{hours} 小时 {minutes} 分钟',
}

/** Japanese compaction progress strings. */
export const ja: Dictionary = {
  'progress.loading': 'モデルサーバーがモデルを読み込み中',
  'progress.waiting': 'モデルサーバーを待機中',
  'progress.waitingQueued': 'モデルサーバーを待機中（キュー {count} 件）',
  'progress.readingStart': '会話を読み込み中',
  'progress.reading': '{done} / {total} トークンを読み込み済み',
  'progress.readingLeft': '{done} / {total} トークンを読み込み済み、残り約 {left}',
  'progress.writing': '{tokens} トークンを書き込み済み',
  'progress.unavailable.http': '進捗を取得できません：HTTP {status}',
  'progress.unavailable.timeout': '進捗を取得できません：応答がありません',
  'progress.unavailable.network': '進捗を取得できません：サーバーに接続できません',
  'progress.unavailable.invalid': '進捗を取得できません：想定外の応答です',
  'progress.unavailable.credential': '進捗を取得できません：API キーが未設定です',
  'duration.seconds': '{seconds} 秒',
  'duration.minutes': '{minutes} 分',
  'duration.hours': '{hours} 時間 {minutes} 分',
}

/** Spanish compaction progress strings. */
export const es: Dictionary = {
  'progress.loading': 'el servidor del modelo está cargando el modelo',
  'progress.waiting': 'esperando al servidor del modelo',
  'progress.waitingQueued': 'esperando al servidor del modelo, {count} en cola',
  'progress.readingStart': 'leyendo la conversación',
  'progress.reading': 'leídos {done} / {total} tokens',
  'progress.readingLeft': 'leídos {done} / {total} tokens, quedan ~{left}',
  'progress.writing': 'escritos {tokens} tokens',
  'progress.unavailable.http': 'progreso no disponible: HTTP {status}',
  'progress.unavailable.timeout': 'progreso no disponible: sin respuesta a tiempo',
  'progress.unavailable.network': 'progreso no disponible: servidor inaccesible',
  'progress.unavailable.invalid': 'progreso no disponible: respuesta inesperada',
  'progress.unavailable.credential': 'progreso no disponible: clave de API no configurada',
  'duration.seconds': '{seconds} s',
  'duration.minutes': '{minutes} min',
  'duration.hours': '{hours} h {minutes} min',
}

/** French compaction progress strings. */
export const fr: Dictionary = {
  'progress.loading': 'le serveur du modèle charge le modèle',
  'progress.waiting': 'en attente du serveur du modèle',
  'progress.waitingQueued': 'en attente du serveur du modèle, {count} en file',
  'progress.readingStart': 'lecture de la conversation',
  'progress.reading': 'lecture : {done} / {total} jetons',
  'progress.readingLeft': 'lecture : {done} / {total} jetons, encore ~{left}',
  'progress.writing': 'écriture : {tokens} jetons',
  'progress.unavailable.http': 'progression indisponible : HTTP {status}',
  'progress.unavailable.timeout': 'progression indisponible : pas de réponse à temps',
  'progress.unavailable.network': 'progression indisponible : serveur injoignable',
  'progress.unavailable.invalid': 'progression indisponible : réponse inattendue',
  'progress.unavailable.credential': 'progression indisponible : clé d’API non définie',
  'duration.seconds': '{seconds} s',
  'duration.minutes': '{minutes} min',
  'duration.hours': '{hours} h {minutes} min',
}

/** German compaction progress strings. */
export const de: Dictionary = {
  'progress.loading': 'der Modellserver lädt das Modell',
  'progress.waiting': 'wartet auf den Modellserver',
  'progress.waitingQueued': 'wartet auf den Modellserver, {count} in der Warteschlange',
  'progress.readingStart': 'liest die Unterhaltung',
  'progress.reading': '{done} / {total} Tokens gelesen',
  'progress.readingLeft': '{done} / {total} Tokens gelesen, noch ~{left}',
  'progress.writing': '{tokens} Tokens geschrieben',
  'progress.unavailable.http': 'Fortschritt nicht verfügbar: HTTP {status}',
  'progress.unavailable.timeout': 'Fortschritt nicht verfügbar: keine Antwort rechtzeitig',
  'progress.unavailable.network': 'Fortschritt nicht verfügbar: Server nicht erreichbar',
  'progress.unavailable.invalid': 'Fortschritt nicht verfügbar: unerwartete Antwort',
  'progress.unavailable.credential': 'Fortschritt nicht verfügbar: API-Schlüssel nicht gesetzt',
  'duration.seconds': '{seconds} s',
  'duration.minutes': '{minutes} min',
  'duration.hours': '{hours} h {minutes} min',
}

/** Russian compaction progress strings. */
export const ru: Dictionary = {
  'progress.loading': 'сервер модели загружает модель',
  'progress.waiting': 'ожидание сервера модели',
  'progress.waitingQueued': 'ожидание сервера модели, в очереди: {count}',
  'progress.readingStart': 'чтение беседы',
  'progress.reading': 'прочитано {done} / {total} токенов',
  'progress.readingLeft': 'прочитано {done} / {total} токенов, осталось ~{left}',
  'progress.writing': 'записано токенов: {tokens}',
  'progress.unavailable.http': 'прогресс недоступен: HTTP {status}',
  'progress.unavailable.timeout': 'прогресс недоступен: нет ответа вовремя',
  'progress.unavailable.network': 'прогресс недоступен: сервер недоступен',
  'progress.unavailable.invalid': 'прогресс недоступен: неожиданный ответ',
  'progress.unavailable.credential': 'прогресс недоступен: ключ API не задан',
  'duration.seconds': '{seconds} с',
  'duration.minutes': '{minutes} мин',
  'duration.hours': '{hours} ч {minutes} мин',
}

/** Portuguese compaction progress strings. */
export const pt: Dictionary = {
  'progress.loading': 'o servidor do modelo está carregando o modelo',
  'progress.waiting': 'aguardando o servidor do modelo',
  'progress.waitingQueued': 'aguardando o servidor do modelo, {count} na fila',
  'progress.readingStart': 'lendo a conversa',
  'progress.reading': 'lidos {done} / {total} tokens',
  'progress.readingLeft': 'lidos {done} / {total} tokens, faltam ~{left}',
  'progress.writing': 'escritos {tokens} tokens',
  'progress.unavailable.http': 'progresso indisponível: HTTP {status}',
  'progress.unavailable.timeout': 'progresso indisponível: sem resposta a tempo',
  'progress.unavailable.network': 'progresso indisponível: servidor inacessível',
  'progress.unavailable.invalid': 'progresso indisponível: resposta inesperada',
  'progress.unavailable.credential': 'progresso indisponível: chave de API não definida',
  'duration.seconds': '{seconds} s',
  'duration.minutes': '{minutes} min',
  'duration.hours': '{hours} h {minutes} min',
}
