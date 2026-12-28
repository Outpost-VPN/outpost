import {dictionary as ru} from './locale-ru.ts'

export const languages = [
	{id: 'ru', label: 'Русский', intl: 'ru-RU', direction: 'ltr'}
	{id: 'en', label: 'English', intl: 'en', direction: 'ltr'}
	{id: 'zh-CN', label: '简体中文', intl: 'zh-CN', direction: 'ltr'}
	{id: 'fa', label: 'فارسی', intl: 'fa-IR', direction: 'rtl'}
]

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

def normalize value
	return null unless value
	const text = String(value).trim!.replace(/_/g, '-').toLowerCase!
	return 'ru' if text == 'ru' or text.startsWith('ru-')
	return 'en' if text == 'en' or text.startsWith('en-')
	return 'fa' if text == 'fa' or text.startsWith('fa-')
	return 'zh-CN' if ['zh', 'zh-cn', 'zh-sg', 'zh-hans'].includes(text) or text.startsWith('zh-hans-')
	null

def cached
	const item = window.document.cookie.split(';').map(do(part) part.trim!).find(do(part) part.startsWith('outpost_language='))
	return null unless item
	try
		window.decodeURIComponent(item.split('=').slice(1).join('='))
	catch
		null

def initial
	const params = new URLSearchParams(window.location.search)
	return normalize(params.get('lang')) or 'en' if params.has('lang')
	const saved = normalize(cached!)
	return saved if saved
	for item in (window.navigator.languages or [window.navigator.language])
		const found = normalize(item)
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
	const next = normalize(value) or 'en'
	const seq = ++switchSeq
	if persist
		window.document.cookie = "outpost_language={window.encodeURIComponent(next)}; Path=/; SameSite=Lax; Max-Age=31536000"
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

export def plural key, count, params = {}
	const category = new Intl.PluralRules(intl!).select(Number(count))
	const specific = "{key}.{category}"
	const fallback = "{key}.other"
	const active = dictionaries[current] or {}
	const fallbackEn = dictionaries.en or {}
	const selected = active[specific] or (current != 'ru' ? fallbackEn[specific] : null) or ru[specific] ? specific : fallback
	t(selected, {...params, count: new Intl.NumberFormat(intl!).format(Number(count))})

apply!
