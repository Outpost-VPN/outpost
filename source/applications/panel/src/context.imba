import {protocols} from '@outpost/shared/protocols'
import {engineCapabilities} from '@outpost/shared/connection-methods'
import {engines as definitions, serviceName} from '@outpost/shared/engines'
import {intl, t} from './locales/i18n.imba'

let activeTimezone = null

export def setTimezone value
	activeTimezone = value or null

export def currentTimezone
	if activeTimezone
		try
			new Intl.DateTimeFormat('en-US', {timeZone: activeTimezone})
			return activeTimezone
		catch
			null
	try
		Intl.DateTimeFormat!.resolvedOptions!.timeZone or 'UTC'
	catch
		'UTC'

export def dateFormat options = {}, zone = currentTimezone!
	try
		new Intl.DateTimeFormat(intl!, {...options, timeZone: zone})
	catch
		new Intl.DateTimeFormat(intl!, options)

def canonicalDateFormat options = {}, zone = currentTimezone!
	try
		new Intl.DateTimeFormat('en-CA', {...options, timeZone: zone})
	catch
		new Intl.DateTimeFormat('en-CA', options)

export def dayKey value, zone = currentTimezone!
	const parts = canonicalDateFormat({year: 'numeric', month: '2-digit', day: '2-digit'}, zone).formatToParts(new Date(value))
	const year = parts.find(do(item) item.type == 'year')..value or ''
	const month = parts.find(do(item) item.type == 'month')..value or ''
	const day = parts.find(do(item) item.type == 'day')..value or ''
	"{year}-{month}-{day}"

const defaultAvatarIds = new Set(['avatar-current', 'avatar-person', 'avatar-group'])

export def avatarUrl value
	if typeof value == 'string'
		if defaultAvatarIds.has(value)
			return "/assets/avatars/{value}.avif"
		const match = value.match(/^avatar-([1-9]\d*)$/)
		if match and Number(match[1]) <= 219
			return "/assets/avatars/{value}.avif"
	'/assets/avatars/avatar-current.avif'

export def previousDayKey value, zone = currentTimezone!
	const [year, month, day] = dayKey(value, zone).split('-').map(Number)
	const prev = new Date(Date.UTC(year, month - 1, day - 1))
	"{prev.getUTCFullYear!}-{String(prev.getUTCMonth! + 1).padStart(2, '0')}-{String(prev.getUTCDate!).padStart(2, '0')}"

tag outpost-telemetry-note
	store = null

	<self .visible=store.data.system.telemetryLimited role="note">
		<outpost-icon name="info">
		<span> t('engines.telemetry_limited')

	css self
		d:none ai:flex-start g:9px m:16px 0 p:11px 14px rd:9px bgc:var(--outpost-section) c:var(--outpost-muted) fs:12px lh:1.5
		&.visible d:flex
		outpost-icon fl:0 0 auto mt:2px

export def engineViews store
	const versions = store.data.system.versions
	const order = Object.keys(definitions)
	order.map do(id)
		const definition = definitions[id]
		const version = versions.find do(item) item.engine == id
		const installed = version..installed_version
		const capabilities = engineCapabilities[id].map do(protocol)
			{id: protocol, name: protocols[protocol].name, configured: store.data.methods.items.some(do(method) method.engine == id and method.protocol == protocol)}
		{...definition, id: id, capabilities: capabilities, config: store.data.engineConfigs[id], installed: installed, desired: version..desired_version, checksum: version..checksum, available: version..updateAvailable, release: store.data.system.engineReleases[id]}

export const routeActions = [
	{id: 'DIRECT', label: 'Напрямую'}
	{id: 'PROXY', label: 'Через прокси'}
	{id: 'BLOCK', label: 'Блокировать'}
]
export const routeMatchers = [
	{id: 'DOMAIN', label: 'Точный домен', hint: 'Только один хост', placeholder: 'example.com'}
	{id: 'SUFFIX', label: 'Доменный суффикс', hint: 'Домен, TLD и поддомены', placeholder: 'example.com или ru'}
	{id: 'IP_CIDR', label: 'IP / CIDR', hint: 'Адрес или подсеть', placeholder: '192.0.2.0/24'}
	{id: 'GEOSITE', label: 'Geosite', hint: 'Группа доменов', placeholder: 'google'}
	{id: 'GEOIP', label: 'GeoIP', hint: 'Страна или регион', placeholder: 'cn'}
]
export const routeIcons = {DOMAIN: 'globe-simple', SUFFIX: 'asterisk', IP_CIDR: 'network', GEOSITE: 'stack', GEOIP: 'stack-simple'}
export const localNetworkValues = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16']
export const deviceImages = {
	phone: '/assets/devices/device-phone-v1.png'
	tablet: '/assets/devices/device-tablet-v1.png'
	computer: '/assets/devices/device-computer-v1.png'
	vr: '/assets/devices/device-vr-v1.png'
	television: '/assets/devices/device-television-v1.png'
	other: '/assets/devices/device-other-v1.png'
}
export const trafficPeriods = [
	{id: 'today', label: 'Сегодня', short: 'сегодня'}
	{id: '24h', label: 'Последние 24 часа', short: 'за 24 часа'}
	{id: 'week', label: 'Текущая неделя', short: 'за текущую неделю'}
	{id: '7d', label: 'Последние 7 дней', short: 'за 7 дней'}
	{id: 'month', label: 'Текущий месяц', short: 'за текущий месяц'}
	{id: '30d', label: 'Последние 30 дней', short: 'за 30 дней'}
	{id: 'year', label: 'Текущий год', short: 'за текущий год'}
	{id: '365d', label: 'Последние 365 дней', short: 'за 365 дней'}
]
export const fmt = {
	initials: do(name)
		name.split(/\s+/).map(do(word) word[0]).join('').slice(0, 2).toUpperCase!
	avatar: do(value)
		avatarUrl(value)
	action: do(action)
		return t('routes.direct') if action == 'DIRECT'
		return t('routes.proxy') if action == 'PROXY'
		t('routes.block')
	matcher: do(matcher)
		const labels = {DOMAIN: t('Точный домен'), SUFFIX: t('Доменный суффикс'), IP_CIDR: 'IP / CIDR', GEOSITE: 'Geosite', GEOIP: 'GeoIP'}
		labels[matcher]
	serviceName: do(name) serviceName(name)
	serviceIcon: do(name)
		return 'activity' if name == 'hysteria-server'
		return 'shield-check' if name == 'xray'
		return 'globe' if name == 'nginx'
		'circles-three-plus'
	bytes: do(value)
		return '—' if value == null
		const amount = Number(value or 0)
		return t('0 Б') if !amount
		const units = [t('Б'), t('КБ'), t('МБ'), t('ГБ'), t('ТБ')]
		const index = Math.max(0, Math.min(Math.floor(Math.log(amount) / Math.log(1024)), units.length - 1))
		"{new Intl.NumberFormat(intl!, {maximumFractionDigits: index > 2 ? 1 : 0}).format(amount / Math.pow(1024, index))} {units[index]}"
	rate: do(value)
		return '—' if value == null
		const amount = Number(value or 0) * 8
		return t('0 бит/с') unless amount
		const units = [t('бит/с'), t('Кбит/с'), t('Мбит/с'), t('Гбит/с')]
		const index = Math.max(0, Math.min(Math.floor(Math.log(amount) / Math.log(1000)), units.length - 1))
		const scaled = amount / Math.pow(1000, index)
		const label = new Intl.NumberFormat(intl!, {maximumFractionDigits: scaled < 10 and index ? 1 : 0}).format(scaled)
		"{label} {units[index]}"
	percent: do(value, total)
		return '0%' if !total
		new Intl.NumberFormat(intl!, {style: 'percent', maximumFractionDigits: 0}).format(value / total)
	connectionTrafficRow: do(connection, traffic)
		traffic.connections.find do(item) item.connection_id == connection.id
	connectionTraffic: do(connection, traffic)
		const row = fmt.connectionTrafficRow(connection, traffic)
		row ? row.upload + row.download : 0
	connectionOnline: do(connection)
		!connection.suspended_at and connection.presence == 'online'
	connectionPresence: do(connection)
		return t('connection.suspended') if connection.suspended_at
		return t('Онлайн') if fmt.connectionOnline(connection)
		return t('Готовим') if connection.status == 'provisioning'
		return t('Перевыпускаем') if connection.status == 'rotating'
		return t('Архивируем') if connection.status == 'archiving'
		return t('Статус неизвестен') if connection.presence == 'unknown'
		t('Не в сети')
	activity: do(connection, zone = currentTimezone!)
		return t('connection.suspended') if connection.suspended_at
		return t('Готовим подключение') if connection.status == 'provisioning'
		return t('Перевыпускаем ссылку') if connection.status == 'rotating'
		return t('Архивируем') if connection.status == 'archiving'
		return t('Онлайн') if fmt.connectionOnline(connection)
		return t('Активность неизвестна') if connection.presence == 'unknown' and !connection.last_seen_at
		fmt.seen(connection, zone)
	seen: do(connection, zone = currentTimezone!)
		return t('В сети') if fmt.connectionOnline(connection)
		return t('Не использовалось') unless connection.last_seen_at
		const value = new Date(connection.last_seen_at)
		const today = new Date
		const key = dayKey(value, zone)
		return t('Был сегодня, {time}', {time: fmt.time(value, zone)}) if key == dayKey(today, zone)
		return t('Был вчера, {time}', {time: fmt.time(value, zone)}) if key == previousDayKey(today, zone)
		t('Был {day}, {time}', {day: fmt.day(value, zone), time: fmt.time(value, zone)})
	checked: do(value)
		return t('Проверка ещё не выполнялась') unless value
		const minutes = Math.max(0, Math.floor((Date.now! - new Date(value).getTime!) / 60000))
		return t('Проверено только что') if minutes < 1
		return t('Проверено {minutes} мин назад', {minutes: new Intl.NumberFormat(intl!).format(minutes)}) if minutes < 60
		t('Проверено в {time}', {time: fmt.time(value)})
	spark: do(connection, traffic)
		const row = fmt.connectionTrafficRow(connection, traffic)
		return [] unless row and row.series
		row.series.map do(point) point.upload + point.download
	sample: do(series)
		return [] if !series.length
		const step = Math.max(1, Math.ceil(series.length / 80))
		series.filter(do(item, index) index % step == 0)
	bar: do(point, series)
		const max = Math.max(...series.map(do(item) item.upload + item.download), 1)
		Math.max(2, Math.round((point.upload + point.download) / max * 100))
	date: do(value = new Date)
		new Intl.DateTimeFormat(intl!, {day: 'numeric', month: 'long', year: 'numeric'}).format(value)
	day: do(value, zone = currentTimezone!)
		dateFormat({day: 'numeric', month: 'short'}, zone).format(new Date(value))
	zone: do(zone)
		const parts = new Intl.DateTimeFormat(intl!, {timeZone: zone, timeZoneName: 'longOffset', hour: '2-digit'}).formatToParts(new Date)
		const offset = parts.find(do(part) part.type == 'timeZoneName')..value or 'GMT'
		"{offset.replace('GMT', 'UTC')} — {zone}"
	period: do(value)
		const item = trafficPeriods.find(do(option) option.id == value) or trafficPeriods[5]
		{...item, label: t(item.label), short: t(item.short)}
	time: do(value, zone = currentTimezone!)
		return '' unless value
		dateFormat({hour: '2-digit', minute: '2-digit'}, zone).format(new Date(value))
	stamp: do(value, zone = currentTimezone!)
		return '' unless value
		dateFormat({dateStyle: 'medium', timeStyle: 'short'}, zone).format(new Date(value))
	uptime: do(value)
		const days = Math.floor(Number(value or 0) / 86400)
		return t('Работает меньше дня') unless days
		const rule = new Intl.PluralRules(intl!).select(days)
		const key = "uptime.days.{rule}"
		const formatted = new Intl.NumberFormat(intl!).format(days)
		const label = t(key, {days: formatted})
		label == key ? t('uptime.days.other', {days: formatted}) : label
}

export const webauthn = {
	decode: do(options)
		const copy = {...options}
		copy.challenge = fromBase64url(copy.challenge)
		if copy.user
			copy.user = {...copy.user, id: fromBase64url(copy.user.id)}
		if copy.excludeCredentials
			copy.excludeCredentials = copy.excludeCredentials.map(do(item) {...item, id: fromBase64url(item.id)})
		if copy.allowCredentials
			copy.allowCredentials = copy.allowCredentials.map(do(item) {...item, id: fromBase64url(item.id)})
		copy
	json: do(credential)
		const response = credential.response
		const payload = {
			id: credential.id
			rawId: toBase64url(credential.rawId)
			type: credential.type
			clientExtensionResults: credential.getClientExtensionResults!
			authenticatorAttachment: credential.authenticatorAttachment
			response: {clientDataJSON: toBase64url(response.clientDataJSON)}
		}
		if response.attestationObject
			payload.response.attestationObject = toBase64url(response.attestationObject)
			payload.response.transports = response.getTransports ? response.getTransports! : []
		else
			payload.response.authenticatorData = toBase64url(response.authenticatorData)
			payload.response.signature = toBase64url(response.signature)
			payload.response.userHandle = response.userHandle ? toBase64url(response.userHandle) : undefined
		payload
}

def fromBase64url value
	const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
	const padded = base64 + '='.repeat((4 - base64.length % 4) % 4)
	const bytes = Uint8Array.from(atob(padded), do(char) char.charCodeAt(0))
	bytes.buffer

def toBase64url buffer
	const bytes = new Uint8Array(buffer)
	let binary = ''
	for byte in bytes
		binary += String.fromCharCode(byte)
	btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(new RegExp('=+$'), '')
