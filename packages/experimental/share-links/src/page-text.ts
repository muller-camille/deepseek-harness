/** Viewer-facing text of the public share pages, chosen from the viewer's `Accept-Language`. */

/** Every string a public share page shows. */
export interface PageText {
  /** BCP 47 tag written to the page's `lang` attribute. */
  readonly lang: string
  readonly sharedConversation: string
  readonly sharedFolder: string
  readonly sharedFile: string
  readonly liveUpdates: string
  readonly revoked: string
  readonly notShared: string
  readonly unavailable: string
  readonly emptyFolder: string
  /** Contains `{count}`. */
  readonly moreEntries: string
  readonly name: string
  readonly size: string
  readonly parentFolder: string
}

const en: PageText = {
  lang: 'en',
  sharedConversation: 'Shared conversation · read-only',
  sharedFolder: 'Shared folder · read-only',
  sharedFile: 'Shared file · read-only',
  liveUpdates: 'This page updates as the conversation continues.',
  revoked: 'This link is no longer shared.',
  notShared: 'This link is not shared.',
  unavailable: 'This conversation cannot be read right now. Try again later.',
  emptyFolder: 'This folder is empty.',
  moreEntries: '{count} more entries are not shown.',
  name: 'Name',
  size: 'Size',
  parentFolder: 'Parent folder',
}

const TEXT: ReadonlyMap<string, PageText> = new Map(Object.entries({
  en,
  zh: {
    lang: 'zh',
    sharedConversation: '共享的对话 · 只读',
    sharedFolder: '共享的文件夹 · 只读',
    sharedFile: '共享的文件 · 只读',
    liveUpdates: '对话继续时，此页面会自动更新。',
    revoked: '此链接已停止共享。',
    notShared: '此链接未共享。',
    unavailable: '暂时无法读取此对话，请稍后重试。',
    emptyFolder: '此文件夹为空。',
    moreEntries: '还有 {count} 个条目未显示。',
    name: '名称',
    size: '大小',
    parentFolder: '上级文件夹',
  },
  ja: {
    lang: 'ja',
    sharedConversation: '共有された会話 · 読み取り専用',
    sharedFolder: '共有されたフォルダー · 読み取り専用',
    sharedFile: '共有されたファイル · 読み取り専用',
    liveUpdates: '会話が続くと、このページは自動的に更新されます。',
    revoked: 'このリンクの共有は停止されました。',
    notShared: 'このリンクは共有されていません。',
    unavailable: '現在この会話を読み取れません。しばらくしてから再試行してください。',
    emptyFolder: 'このフォルダーは空です。',
    moreEntries: 'ほかに {count} 件の項目は表示されていません。',
    name: '名前',
    size: 'サイズ',
    parentFolder: '親フォルダー',
  },
  es: {
    lang: 'es',
    sharedConversation: 'Conversación compartida · solo lectura',
    sharedFolder: 'Carpeta compartida · solo lectura',
    sharedFile: 'Archivo compartido · solo lectura',
    liveUpdates: 'Esta página se actualiza a medida que continúa la conversación.',
    revoked: 'Este enlace ya no se comparte.',
    notShared: 'Este enlace no se comparte.',
    unavailable: 'No se puede leer esta conversación en este momento. Inténtalo más tarde.',
    emptyFolder: 'Esta carpeta está vacía.',
    moreEntries: 'No se muestran {count} entradas más.',
    name: 'Nombre',
    size: 'Tamaño',
    parentFolder: 'Carpeta superior',
  },
  fr: {
    lang: 'fr',
    sharedConversation: 'Conversation partagée · lecture seule',
    sharedFolder: 'Dossier partagé · lecture seule',
    sharedFile: 'Fichier partagé · lecture seule',
    liveUpdates: 'Cette page se met à jour au fil de la conversation.',
    revoked: 'Ce lien n’est plus partagé.',
    notShared: 'Ce lien n’est pas partagé.',
    unavailable: 'Impossible de lire cette conversation pour le moment. Réessayez plus tard.',
    emptyFolder: 'Ce dossier est vide.',
    moreEntries: '{count} autres entrées ne sont pas affichées.',
    name: 'Nom',
    size: 'Taille',
    parentFolder: 'Dossier parent',
  },
  de: {
    lang: 'de',
    sharedConversation: 'Geteilte Unterhaltung · schreibgeschützt',
    sharedFolder: 'Geteilter Ordner · schreibgeschützt',
    sharedFile: 'Geteilte Datei · schreibgeschützt',
    liveUpdates: 'Diese Seite wird aktualisiert, während die Unterhaltung weitergeht.',
    revoked: 'Dieser Link wird nicht mehr geteilt.',
    notShared: 'Dieser Link wird nicht geteilt.',
    unavailable: 'Diese Unterhaltung kann gerade nicht gelesen werden. Versuchen Sie es später erneut.',
    emptyFolder: 'Dieser Ordner ist leer.',
    moreEntries: '{count} weitere Einträge werden nicht angezeigt.',
    name: 'Name',
    size: 'Größe',
    parentFolder: 'Übergeordneter Ordner',
  },
  ru: {
    lang: 'ru',
    sharedConversation: 'Общий разговор · только чтение',
    sharedFolder: 'Общая папка · только чтение',
    sharedFile: 'Общий файл · только чтение',
    liveUpdates: 'Страница обновляется по мере продолжения разговора.',
    revoked: 'Доступ по этой ссылке закрыт.',
    notShared: 'По этой ссылке ничего не открыто.',
    unavailable: 'Сейчас не удаётся прочитать этот разговор. Повторите попытку позже.',
    emptyFolder: 'Эта папка пуста.',
    moreEntries: 'Ещё {count} элементов не показано.',
    name: 'Имя',
    size: 'Размер',
    parentFolder: 'Родительская папка',
  },
  pt: {
    lang: 'pt',
    sharedConversation: 'Conversa compartilhada · somente leitura',
    sharedFolder: 'Pasta compartilhada · somente leitura',
    sharedFile: 'Arquivo compartilhado · somente leitura',
    liveUpdates: 'Esta página é atualizada conforme a conversa continua.',
    revoked: 'Este link não está mais compartilhado.',
    notShared: 'Este link não está compartilhado.',
    unavailable: 'Não é possível ler esta conversa agora. Tente novamente mais tarde.',
    emptyFolder: 'Esta pasta está vazia.',
    moreEntries: 'Mais {count} entradas não são mostradas.',
    name: 'Nome',
    size: 'Tamanho',
    parentFolder: 'Pasta superior',
  },
}))

/**
 * Choose page text from an `Accept-Language` header: the first listed language with a dictionary, by its primary
 * subtag and in the header's order, else English. Quality weights are not compared.
 * @param header - the request's `Accept-Language` value, if any.
 * @returns the dictionary for the chosen language.
 */
export function pageTextFor(header: string | null): PageText {
  for (const range of header?.split(',') ?? []) {
    const match = /^\s*([A-Za-z]+)/u.exec(range)
    const text = match === null ? undefined : TEXT.get(String(match[1]).toLowerCase())
    if (text !== undefined) return text
  }
  return en
}
