/**
 * The sign-in page, rendered by the Host in the browser's language. The page carries no script; its CSP admits only
 * its own nonce-bearing style and posts the form to this server.
 */

import { randomBytes } from 'node:crypto'

/** Every string the sign-in page shows. */
export interface LoginText {
  /** BCP 47 tag written to the page's `lang` attribute. */
  readonly lang: string
  readonly title: string
  readonly username: string
  readonly password: string
  readonly submit: string
  readonly rejected: string
  readonly unavailable: string
  readonly incomplete: string
  readonly signedOut: string
}

const en: LoginText = {
  lang: 'en',
  title: 'Sign in to DeepSeek Harness',
  username: 'Username',
  password: 'Password',
  submit: 'Sign in',
  rejected: 'The username or password is incorrect, or this account may not use this server.',
  unavailable: 'Sign-in is unavailable because the directory could not be checked. Try again later.',
  incomplete: 'Enter a username and a password.',
  signedOut: 'You are signed out.',
}

const TEXT: ReadonlyMap<string, LoginText> = new Map(Object.entries({
  en,
  zh: {
    lang: 'zh',
    title: '登录 DeepSeek Harness',
    username: '用户名',
    password: '密码',
    submit: '登录',
    rejected: '用户名或密码不正确，或者此账号无权使用此服务器。',
    unavailable: '无法检查目录，暂时不能登录。请稍后重试。',
    incomplete: '请输入用户名和密码。',
    signedOut: '你已退出登录。',
  },
  ja: {
    lang: 'ja',
    title: 'DeepSeek Harness にサインイン',
    username: 'ユーザー名',
    password: 'パスワード',
    submit: 'サインイン',
    rejected: 'ユーザー名またはパスワードが正しくないか、このアカウントはこのサーバーを使用できません。',
    unavailable: 'ディレクトリを確認できないため、サインインできません。しばらくしてから再試行してください。',
    incomplete: 'ユーザー名とパスワードを入力してください。',
    signedOut: 'サインアウトしました。',
  },
  es: {
    lang: 'es',
    title: 'Iniciar sesión en DeepSeek Harness',
    username: 'Nombre de usuario',
    password: 'Contraseña',
    submit: 'Iniciar sesión',
    rejected: 'El nombre de usuario o la contraseña no son correctos, o esta cuenta no puede usar este servidor.',
    unavailable: 'No se puede iniciar sesión porque no se pudo consultar el directorio. Inténtalo más tarde.',
    incomplete: 'Introduce un nombre de usuario y una contraseña.',
    signedOut: 'Has cerrado sesión.',
  },
  fr: {
    lang: 'fr',
    title: 'Se connecter à DeepSeek Harness',
    username: 'Nom d’utilisateur',
    password: 'Mot de passe',
    submit: 'Se connecter',
    rejected: 'Le nom d’utilisateur ou le mot de passe est incorrect, ou ce compte ne peut pas utiliser ce serveur.',
    unavailable: 'La connexion est impossible, car l’annuaire n’a pas pu être consulté. Réessayez plus tard.',
    incomplete: 'Saisissez un nom d’utilisateur et un mot de passe.',
    signedOut: 'Vous êtes déconnecté.',
  },
  de: {
    lang: 'de',
    title: 'Bei DeepSeek Harness anmelden',
    username: 'Benutzername',
    password: 'Passwort',
    submit: 'Anmelden',
    rejected: 'Benutzername oder Passwort ist falsch, oder dieses Konto darf diesen Server nicht verwenden.',
    unavailable: 'Die Anmeldung ist nicht möglich, weil das Verzeichnis nicht geprüft werden konnte. Versuchen Sie es später erneut.',
    incomplete: 'Geben Sie einen Benutzernamen und ein Passwort ein.',
    signedOut: 'Sie sind abgemeldet.',
  },
  ru: {
    lang: 'ru',
    title: 'Вход в DeepSeek Harness',
    username: 'Имя пользователя',
    password: 'Пароль',
    submit: 'Войти',
    rejected: 'Неверное имя пользователя или пароль, либо этой учётной записи не разрешено использовать этот сервер.',
    unavailable: 'Вход невозможен: не удалось проверить каталог. Повторите попытку позже.',
    incomplete: 'Введите имя пользователя и пароль.',
    signedOut: 'Вы вышли из системы.',
  },
  pt: {
    lang: 'pt',
    title: 'Entrar no DeepSeek Harness',
    username: 'Nome de usuário',
    password: 'Senha',
    submit: 'Entrar',
    rejected: 'O nome de usuário ou a senha estão incorretos, ou esta conta não pode usar este servidor.',
    unavailable: 'Não é possível entrar porque o diretório não pôde ser consultado. Tente novamente mais tarde.',
    incomplete: 'Digite um nome de usuário e uma senha.',
    signedOut: 'Você saiu.',
  },
}))

/**
 * Choose page text from an `Accept-Language` header: the first listed language with a dictionary, by its primary
 * subtag and in the header's order, else English.
 * @param header - the request's `Accept-Language` value, if any.
 * @returns the dictionary for the chosen language.
 */
export function loginTextFor(header: string | undefined): LoginText {
  const primaryTags = header?.match(/(?<=^|,)\s*[A-Za-z]+/gu) ?? []
  return primaryTags.map(tag => TEXT.get(tag.trim().toLowerCase())).find(text => text !== undefined) ?? en
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/gu, character => `&#${String(character.charCodeAt(0))};`)
}

const STYLE = `
:root { color-scheme: light dark; --fg: #1f2328; --muted: #59636e; --bg: #f6f8fa; --card: #ffffff; --line: #d1d9e0; --accent: #1f2328; --accent-fg: #ffffff; --error: #cf222e; }
@media (prefers-color-scheme: dark) { :root { --fg: #e6edf3; --muted: #9198a1; --bg: #0d1117; --card: #151b23; --line: #3d444d; --accent: #e6edf3; --accent-fg: #0d1117; --error: #f85149; } }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; background: var(--bg); color: var(--fg); font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { width: min(360px, 100%); background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 24px; }
h1 { margin: 0 0 16px; font-size: 18px; font-weight: 600; }
label { display: block; margin: 12px 0 4px; color: var(--muted); font-size: 13px; }
input { width: 100%; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: inherit; font: inherit; }
button { width: 100%; margin-top: 20px; padding: 9px; border: 0; border-radius: 8px; background: var(--accent); color: var(--accent-fg); font: inherit; font-weight: 600; cursor: pointer; }
p { margin: 0 0 8px; }
.error { color: var(--error); }
.notice { color: var(--muted); }
`

/** What one rendering of the page shows. */
export interface LoginPageState {
  readonly text: LoginText
  /** The username to prefill after a failed attempt. */
  readonly username?: string
  /** A message above the form. */
  readonly message?: { readonly kind: 'error' | 'notice'; readonly text: string }
}

/** The message paragraph above the form: an error is an alert, a notice a status. */
function messageHtml(message: NonNullable<LoginPageState['message']>): string {
  const role = message.kind === 'error' ? 'alert' : 'status'
  return `<p class="${message.kind}" role="${role}">${escapeHtml(message.text)}</p>`
}

/**
 * Render the sign-in page and its response headers.
 * @param state - language, prefilled username, and message.
 * @param status - HTTP status.
 * @returns the HTML response parts.
 */
export function loginPage(state: LoginPageState, status: number): { status: number; headers: Record<string, string>; body: string } {
  const nonce = randomBytes(16).toString('base64')
  const { text } = state
  const message = state.message === undefined ? '' : messageHtml(state.message)
  const body = `<!doctype html>
<html lang="${escapeHtml(text.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(text.title)}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<main>
<h1>${escapeHtml(text.title)}</h1>
${message}
<form method="post" action="login">
<label for="username">${escapeHtml(text.username)}</label>
<input id="username" name="username" autocomplete="username" required autofocus value="${escapeHtml(state.username ?? '')}">
<label for="password">${escapeHtml(text.password)}</label>
<input id="password" name="password" type="password" autocomplete="current-password" required>
<button type="submit">${escapeHtml(text.submit)}</button>
</form>
</main>
</body>
</html>
`
  return {
    status,
    body,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      // `no-referrer` would make browsers send `Origin: null` with the form, which the request-source policy refuses.
      'referrer-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
    },
  }
}
