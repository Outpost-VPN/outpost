import {languages, locale} from '@outpost/shared/i18n'
import {dictionary as ru} from './locale-ru.ts'

export {languages}

const loaders = {
	ru: do ru
	en: do (await import('./locale-en.ts')).dictionary
	'zh-CN': do (await import('./locale-zh.ts')).dictionary
	fa: do (await import('./locale-fa.ts')).dictionary
}

const dictionaries = {
	ru: ru
}

const pending = {}

def cached
	const item = window.document.cookie.split(';').map(do(part) part.trim!).find(do(part) part.startsWith('outpost_language='))
	return null unless item
	try
		window.decodeURIComponent(item.split('=').slice(1).join('='))
	catch
		null

def initial
	const params = new URLSearchParams(window.location.search)
	return locale(params.get('lang')) or 'en' if params.has('lang')
	const saved = locale(cached!)
	return saved if saved
	for item in (window.navigator.languages or [window.navigator.language])
		const found = locale(item)
		return found if found
	'en'

let current = initial!
let switchSeq = 0

def ensureLocale id
	return Promise.resolve(dictionaries[id]) if dictionaries[id]
	return pending[id] if pending[id]
	const loader = loaders[id] or loaders.en
	pending[id] = Promise.resolve!.then(do loader!).then(do(loaded)
		dictionaries[id] = loaded
		delete pending[id]
		loaded
	).catch(do(error)
		delete pending[id]
		throw error
	)

def apply
	const selected = languages.find(do(item) item.id == current) or languages[1]
	window.document.documentElement.lang = selected.id
	window.document.documentElement.dir = selected.direction
	const descriptions = {
		ru: 'Outpost — ваша личная защищённая связь'
		en: 'Outpost — your private, secure connection'
		'zh-CN': 'Outpost — 您的私人安全连接'
		fa: 'Outpost — ارتباط خصوصی و امن شما'
	}
	const description = window.document.querySelector('meta[name="description"]')
	description.setAttribute('content', descriptions[current]) if description

export def initLanguage
	await ensureLocale('en') if current != 'ru' and current != 'en'
	await ensureLocale(current)
	apply!
	current

export def language do current

export def intl
	(languages.find(do(item) item.id == current) or languages[1]).intl

export def setLanguage value, persist = true
	const next = locale(value == null ? null : String(value)) or 'en'
	const seq = ++switchSeq
	if persist
		const secure = window.location.protocol == 'https:' ? '; Secure' : ''
		window.document.cookie = "outpost_language={window.encodeURIComponent(next)}; Path=/; SameSite=Lax; Max-Age=31536000{secure}"
	if dictionaries[next]
		current = next
		apply!
		imba.commit!
		imba.scheduler.tick! unless imba.scheduler.syncing$
		return Promise.resolve(next)
	try
		await ensureLocale('en') if next != 'ru' and next != 'en'
		await ensureLocale(next)
	catch
		return current
	return current if seq != switchSeq
	current = next
	apply!
	imba.commit!
	imba.scheduler.tick! unless imba.scheduler.syncing$
	next

export def t key, params = null
	const active = dictionaries[current] or {}
	const fallbackEn = dictionaries.en or {}
	let message = active[key] or (current != 'ru' ? fallbackEn[key] : null) or ru[key] or key
	if params
		message = message.replace /\{([^}]+)\}/g, do(match, name)
			params[name] == undefined ? match : String(params[name])
	message

apply!
