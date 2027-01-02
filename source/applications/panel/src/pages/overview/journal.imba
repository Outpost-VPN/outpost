import {intl, t} from '../../locales/i18n.imba'
import {currentTimezone, dateFormat, dayKey, fmt, previousDayKey} from '../../context.imba'

const scopes = [
	{id: 'all', label: 'Все события', hint: 'Без фильтра', icon: 'list-bullets'}
	{id: 'important', label: 'Важные', hint: 'Важное и предупреждения', icon: 'star'}
	{id: 'errors', label: 'Ошибки', hint: 'Ошибки и критические', icon: 'x-circle'}
	{id: 'changes', label: 'Изменения', hint: 'Изменения настроек', icon: 'pencil-simple'}
]

const categories = [
	{id: 'all', label: 'Все', icon: 'squares-four', values: []}
	{id: 'connections', label: 'Подключения', icon: 'identification-card', values: ['connections']}
	{id: 'routes', label: 'Маршруты', icon: 'path', values: ['routes']}
	{id: 'engines', label: 'Протоколы', icon: 'share-network', values: ['engines']}
	{id: 'security', label: 'Безопасность', icon: 'shield-check', values: ['security']}
	{id: 'system', label: 'Система', icon: 'gear-six', values: ['system', 'maintenance']}
]

const labels = {
	size: 'Размер'
	encrypted: 'Шифрование'
	version: 'Версия'
	rulesetVersion: 'Версия GeoIP / GeoSite'
	presetVersion: 'Версия пресета'
	generation: 'Поколение'
	retainedVersion: 'Сохранённая версия'
	previousVersion: 'Предыдущая версия'
	fromVersion: 'Исходная версия'
	toVersion: 'Новая версия'
	newVersion: 'Новая версия'
	targetVersion: 'Целевая версия'
	count: 'Количество'
	name: 'Название'
	rules: 'Правила'
	rulesCount: 'Количество правил'
	note: 'Комментарий'
	order: 'Порядок подключения'
	engine: 'Движок'
	service: 'Служба'
	connectionId: 'Подключение'
	connectionName: 'Подключение'
	browser: 'Браузер'
	os: 'Система'
	revoked: 'Завершено сеансов'
	percent: 'Использовано диска'
	days: 'Осталось дней'
	lastSeenAt: 'Последняя активность'
	absentSince: 'Отсутствовало с'
	error: 'Ошибка'
	scopes: 'Права доступа'
}

const journal = {
	icon: do(event)
		const option = categories.find(do(item) item.values.includes(event.category))
		option ? option.icon : 'info'
	category: do(value)
		const option = categories.find(do(item) item.id == value or item.values.includes(value))
		option ? t(option.label) : value
	component: do(value)
		const labels = {xray: 'Xray', hysteria: 'Hysteria 2', mihomo: 'Mihomo', 'sing-box': 'sing-box', amneziawg: 'AmneziaWG', engine: t('Протоколы'), engines: t('Протоколы'), routes: t('Маршруты'), route_subscription: t('routes.subscription.title'), rulesets: 'GeoIP / GeoSite', bootstrap: t('title.setup'), connection: t('Подключения'), connections: t('Подключения'), auth: t('Авторизация'), passkey: t('Ключи доступа'), session: t('Сеансы'), token: t('API-токены'), backup: t('Резервные копии'), service: t('Службы'), nginx: 'Nginx', app: 'Outpost', security: t('Безопасность'), maintenance: t('Обслуживание'), system: t('Система'), monitor: t('Мониторинг')}
		labels[value] or value
	key: do(value, zone = currentTimezone!)
		dayKey(value, zone)
	date: do(value, zone = currentTimezone!)
		const date = new Date(value)
		const today = new Date
		const suffix = dateFormat({day: 'numeric', month: 'long'}, zone).format(date)
		const key = journal.key(date, zone)
		return t('Сегодня, {date}', {date: suffix}) if key == journal.key(today, zone)
		return t('Вчера, {date}', {date: suffix}) if key == previousDayKey(today, zone)
		suffix
	time: do(value, zone = currentTimezone!)
		dateFormat({hour: '2-digit', minute: '2-digit'}, zone).format(new Date(value))
	full: do(value, zone = currentTimezone!)
		dateFormat({dateStyle: 'long', timeStyle: 'medium'}, zone).format(new Date(value))
	json: do(value)
		JSON.stringify(value, null, 2)
	bytes: do(value)
		return t('{size} МБ', {size: new Intl.NumberFormat(intl!, {maximumFractionDigits: 1}).format(value / 1024 / 1024)}) if value >= 1024 * 1024
		t('{size} КБ', {size: new Intl.NumberFormat(intl!).format(Math.max(1, Math.round(value / 1024)))})
	value: do(key, value, zone = currentTimezone!)
		return journal.bytes(value) if key == 'size' and typeof value == 'number'
		return value ? t('Включено') : t('Выключено') if key == 'encrypted' and typeof value == 'boolean'
		return value ? t('Да') : t('Нет') if typeof value == 'boolean'
		return value.map(do(item) journal.component(item)).join(' → ') if key == 'order' and Array.isArray(value)
		return value.join(', ') if Array.isArray(value)
		return fmt.serviceName(value) if key == 'service'
		return journal.component(value) if key == 'engine'
		return "{value}%" if key == 'percent'
		return journal.full(value, zone) if ['lastSeenAt', 'absentSince'].includes(key) and typeof value == 'string'
		String(value)
	facts: do(payload, zone = currentTimezone!)
		const items = []
		for own key, value of payload
			continue if value == null or typeof value == 'object' and !Array.isArray(value)
			items.push({key: key, label: t(labels[key] or key), value: journal.value(key, value, zone), raw: value})
		items
}

tag outpost-journal-scope
	value = 'all'
	change = null
	open = false

	get current
		scopes.find(do(option) option.id == value) or scopes[0]

	def close
		open = false

	def toggle
		open = !open

	def select option
		value = option.id
		close!
		change(option.id) if change

	<self .open=open>
		if open
			<global @click.outside=close @keydown.esc=close>
		<button.trigger type="button" @click.stop=toggle aria-label=t('Тип событий') aria-haspopup="listbox" aria-expanded=open>
			<span.tone .all=(current.id == 'all') .important=(current.id == 'important') .errors=(current.id == 'errors') .changes=(current.id == 'changes')>
				<outpost-icon name=current.icon>
			<span.label> t(current.label)
			<outpost-icon.chevron name="caret-down">
		if open
			<div.options role="listbox" aria-label=t('Тип событий')>
				for option in scopes
					<button type="button" role="option" aria-selected=(value == option.id) .active=(value == option.id) @click.stop=(do select(option))>
						<span.tone .all=(option.id == 'all') .important=(option.id == 'important') .errors=(option.id == 'errors') .changes=(option.id == 'changes')>
							<outpost-icon name=option.icon>
						<span.copy>
							<strong> t(option.label)
							<small> t(option.hint)
						if value == option.id
							<outpost-icon.check name="check">

	css self
		d:block h:54px pos:relative
		.trigger w:100% h:100% d:grid gtc:32px minmax(0,1fr) 18px ai:center g:10px px:13px bd:1px solid var(--outpost-line) rd:10px bgc:var(--outpost-white) c:var(--outpost-text) fs:15px ta:start cursor:pointer tween:border-color .16s ease, box-shadow .16s ease
		.trigger@hover bc:blue3
		&.open .trigger bc:var(--outpost-brand) bxs:0 0 0 3px blue6/8
		.tone s:30px d:grid ja:center rd:8px fs:17px
		.tone.all bgc:blue1 c:var(--outpost-brand)
		.tone.important bgc:red1 c:red6
		.tone.errors bgc:red2 c:red8
		.tone.changes bgc:indigo1 c:indigo6
		.label miw:0 of:hidden tof:ellipsis ws:nowrap fw:600
		.chevron c:var(--outpost-muted) fs:16px tween:transform .16s ease
		&.open .chevron rotate:180deg
		.options pos:absolute zi:30 t:calc(100% + 8px) inset-inline-start:0 w:260px maw:calc(100vw - 32px) d:grid g:3px p:6px bd:1px solid var(--outpost-line) rd:12px bgc:var(--outpost-white) bxs:0 16px 40px black/12 box-sizing:border-box
		.options button w:100% mih:52px d:grid gtc:32px minmax(0,1fr) 18px ai:center g:10px p:5px 8px bd:0 rd:9px bgc:transparent c:var(--outpost-text) ta:start cursor:pointer of:hidden box-sizing:border-box tween:background .14s ease
		.options button bgc@hover:var(--outpost-soft)
		.options button.active bgc:blue1
		.copy miw:0 of:hidden
		.copy strong, .copy small d:block of:hidden tof:ellipsis ws:nowrap
		.copy strong fs:13px fw:680
		.copy small mt:2px c:var(--outpost-muted) fs:10px
		.check c:var(--outpost-brand) fs:16px
		@media(max-width: 720px)
			.options w:100%

tag outpost-journal-row
	event = null
	timezone = null
	open = false

	def toggle
		open = !open

	get zone
		timezone or currentTimezone!

	get changes
		event.details..changes

	get facts
		event.details..data or {}

	get items
		journal.facts(facts, zone)

	get area
		journal.category(event.category)

	get component
		journal.component(event.details..component or event.source)

	get subject
		const label = event.subject..label
		return '' unless label
		label == component ? '' : label

	<self .open=open>
		<button.entry type="button" @click=toggle aria-expanded=(open ? 'true' : 'false')>
			<outpost-icon.caret name=(open ? 'caret-down' : 'caret-right')>
			<time datetime=event.occurred_at> journal.time(event.occurred_at, zone)
			<span.status .success=(['succeeded', 'recovered'].includes(event.outcome)) .warning=(event.severity == 'warning') .error=(['error', 'critical'].includes(event.severity))>
				<outpost-icon name=journal.icon(event)>
			<span.copy>
				<strong> event.title
				<small> event.description or journal.category(event.category)
			<span.source> journal.category(event.category)
		if open
			<div.inspect ease>
				<div.body>
					<div.context>
						<time datetime=event.occurred_at> journal.full(event.occurred_at, zone)
						<i> '·'
						<span.area> area
						if component != area
							<i> '·'
							<span> component
						if subject
							<i> '·'
							<span> t('Объект: {subject}', {subject: subject})
						<i> '·'
						<span> t('Автор: {actor}', {actor: event.actor..label or t('Система')})
					if items.length
						<dl.facts>
							for item in items
								<div>
									<dt> item.label
									<dd .positive=(item.key == 'encrypted' and item.raw)> item.value
					if Object.keys(facts).length or changes
						<details.technical>
							<summary>
								<outpost-icon name="caret-down">
								<span> t('Технические данные')
							<div.payload>
								if Object.keys(facts).length
									<div>
										<strong> t('Данные события')
										<pre> journal.json(facts)
								if changes
									<div>
										<strong> t('До')
										<pre> journal.json(changes.before)
									<div>
										<strong> t('После')
										<pre> journal.json(changes.after)

	css self
		d:block of:hidden bd:1px solid var(--outpost-line) rd:12px bgc:var(--outpost-white) tween:border-color .16s ease, background .16s ease, box-shadow .16s ease
		&:hover bc:blue3
		&.open bc:color-mix(in srgb, var(--outpost-success) 25%, var(--outpost-line)) bgc:color-mix(in srgb, var(--outpost-success-soft) 36%, var(--outpost-white))
		.entry w:100% mih:74px d:grid gtc:34px 62px 34px minmax(0,1fr) 170px ai:center g:18px px:16px bd:0 ol:none bgc:transparent c:var(--outpost-text) ta:start cursor:pointer tween:background .16s ease, box-shadow .16s ease
		.entry bgc@hover:color-mix(in srgb, var(--outpost-auth-start) 46%, var(--outpost-white))
		.entry bxs@focus-visible:inset 0 0 0 2px blue6/22
		&.open .entry bdb:1px solid var(--outpost-line) bgc@hover:transparent
		time c:var(--outpost-muted) fs:16px
		.status s:34px d:grid ja:center rd:full bgc:blue1 c:var(--outpost-brand) fs:21px
		.status.success bgc:var(--outpost-success-soft) c:var(--outpost-success)
		.status.warning bgc:orange1 c:var(--outpost-warning)
		.status.error bgc:red1 c:red6
		.copy miw:0 d:block
		.copy strong, .copy small d:block of:hidden tof:ellipsis ws:nowrap
		.copy strong c:var(--outpost-navy) fs:16px fw:680
		.copy small mt:6px c:var(--outpost-muted) fs:15px
		.source c:var(--outpost-muted) fs:15px
		.caret s:34px d:grid ja:center fl:0 0 34px bd:1px solid var(--outpost-line) rd:8px bgc:var(--outpost-white) c:#66738C fs:16px tween:border-color .16s ease, background .16s ease, color .16s ease
		.entry@hover .caret bc:#B8D0F9 bgc:#F3F7FE c:var(--outpost-brand)
		.inspect d:grid gtc:34px 62px 34px minmax(0,1fr) g:18px px:16px c:var(--outpost-muted) fs:13px lh:1.5 ease:180ms cubic-bezier(.22,1,.36,1) o@off:0 y@off:-4px
		.body gc:4 miw:0 py:15px padding-inline-end:76px
		.context d:flex ai:center flw:wrap g:6px pb:11px border-bottom:1px solid var(--outpost-line) c:var(--outpost-muted) fs:13px
		.context .area c:var(--outpost-text) fw:620
		.context i fs:11px font-style:normal
		.context time fs:13px
		.facts m:0
		.facts > div d:grid gtc:minmax(150px,240px) minmax(0,1fr) g:28px py:9px
		.facts > div border-bottom:1px solid var(--outpost-line)
		.facts dt c:var(--outpost-muted) fs:15px
		.facts dd m:0 c:var(--outpost-navy) fs:15px fw:540
		.facts dd.positive c:var(--outpost-success) fw:650
		.technical mt:8px
		.technical summary w:max-content d:flex ai:center g:9px py:4px list-style:none c:var(--outpost-muted) fs:13px fw:560 cursor:pointer
		.technical summary::-webkit-details-marker d:none
		.technical summary outpost-icon fs:16px tween:transform .16s ease
		.technical[open] summary outpost-icon rotate:180deg
		.payload d:grid g:14px mt:8px
		.payload strong d:block mb:5px c:var(--outpost-text) fs:11px tt:uppercase ls:.05em
		pre m:0 p:12px of:auto bd:1px solid var(--outpost-line) rd:8px bgc:var(--outpost-soft) c:var(--outpost-text) fs:12px lh:1.45 white-space:pre-wrap
		@media(max-width: 820px)
			.entry gtc:34px 52px 32px minmax(0,1fr) g:12px mih:74px px:12px
			.source d:none
			.copy strong fs:14px
			.copy small fs:13px
			.inspect gtc:34px 52px 32px minmax(0,1fr) g:12px px:12px
			.body py:15px padding-inline-end:18px
			.facts > div gtc:minmax(120px,180px) minmax(0,1fr) g:18px
		@media(max-width: 520px)
			.entry gtc:34px 40px 28px minmax(0,1fr) g:9px px:10px
			time fs:13px
			.status s:28px fs:18px
			.inspect d:block px:0
			.body py:14px px:12px
			.context g:6px 10px
			.context time fl:0 0 100%
			.context i d:none
			.facts > div gtc:1fr g:4px py:12px

tag outpost-journal
	store = null
	@observable revision = 0
	scope = 'all'
	category = 'all'
	query = ''
	events = []
	total = 0
	next = null
	busy = false
	message = ''
	stamp = 0
	seen = null
	searchTimer = null

	def setup
		events = store.data.system.events or []
		total = events.length

	def clearSearchTimer
		if searchTimer
			window.clearTimeout(searchTimer)
			searchTimer = null

	def unmount
		clearSearchTimer!

	@autorun def follow
		const current = revision
		return unless self.isConnected
		return if current == seen
		seen = current
		load!

	get ownerTimezone
		(store and store.data and store.data.auth and store.data.auth.owner and store.data.auth.owner.timezone) or currentTimezone!

	get groups
		const items = []
		const zone = ownerTimezone
		for event in events
			const key = journal.key(event.occurred_at, zone)
			let group = items.find(do(item) item.key == key)
			unless group
				group = {key: key, label: journal.date(event.occurred_at, zone), events: []}
				items.push(group)
			group.events.push(event)
		items

	def load reset = true
		const current = ++stamp
		busy = true
		message = ''
		try
			const params = new window.URLSearchParams
			const selected = categories.find(do(option) option.id == category)
			params.set('scope', scope)
			params.set('limit', '7')
			params.set('category', selected.values.join(',')) if selected and selected.values.length
			params.set('q', query.trim!) if query.trim!
			params.set('before', String(next)) if !reset and next
			const payload = await store.api('GET', "/api/v1/system/events?{params.toString!}")
			if current == stamp
				events = reset ? payload.events : events.concat(payload.events)
				total = payload.total
				next = payload.next
		catch issue
			message = issue.message if current == stamp
		finally
			if current == stamp
				busy = false
				imba.commit!

	def choose value
		clearSearchTimer!
		category = value
		load!

	def narrow value
		clearSearchTimer!
		scope = value
		load!

	def search
		clearSearchTimer!
		const run = do
			searchTimer = null
			load!
		searchTimer = window.setTimeout(run, 250)

	def refresh
		clearSearchTimer!
		load!

	def more
		clearSearchTimer!
		load(false)

	<self>
		<header.head>
			<div>
				<small> t('journal.eyebrow')
				<h1> t('journal.title')
				<p> t('journal.subtitle')
			<button.outpost-button.secondary.small.header-action type="button" disabled=busy @click=refresh>
				<outpost-icon name="arrows-clockwise">
				<span> busy ? t('Обновляем') : t('journal.refresh')
		<div.toolbar>
			<div.categories role="tablist" aria-label=t('Категория событий')>
				for option in categories
					<button type="button" role="tab" aria-label=t(option.label) title=t(option.label) aria-selected=(category == option.id) .active=(category == option.id) @click=(do choose(option.id))>
						<outpost-icon name=option.icon>
						<span> t(option.label)
			<div.filters>
				<outpost-journal-scope value=scope change=(do(value) narrow(value))>
				<label.search>
					<outpost-icon.search-icon name="magnifying-glass">
					<input type="search" bind=query @input=search placeholder=t('journal.search') aria-label=t('journal.search')>
		if message
			<div.outpost-error> message
		if groups.length
			for group in groups
				<section.group key=group.key>
					<h2> group.label
					<div.list>
						for event in group.events
							<outpost-journal-row key=event.id event=event timezone=ownerTimezone>
		else
			<div.empty>
				<outpost-icon name="magnifying-glass">
				<strong> busy ? t('Загружаем события') : t('События не найдены')
				<p> t('Измените фильтры или поисковый запрос.') unless busy
		if events.length
			<footer>
				<span> t('Показано {shown} из {total} событий', {shown: new Intl.NumberFormat(intl!).format(events.length), total: new Intl.NumberFormat(intl!).format(total)})
				if next
					<button type="button" disabled=busy @click=more>
						<span> busy ? t('Загружаем') : t('Показать ещё')
						<outpost-icon name="caret-down">

	css self
		d:block maw:1120px mx:auto
		.head d:flex ai:flex-start jc:space-between g:28px
		.head small d:block mb:14px c:var(--outpost-brand) fs:12px fw:750 ls:.1em tt:uppercase
		.head h1 c:var(--outpost-navy) fs:36px lh:1.2 ls:-.02em
		.head p mt:12px c:var(--outpost-muted) fs:18px
		.toolbar d:grid g:16px mt:39px
		.categories h:54px d:flex ai:center p:4px bd:1px solid var(--outpost-line) rd:10px bgc:var(--outpost-white)
		.categories button h:44px fl:1 d:flex ja:center g:8px p:0 12px bd:0 rd:8px bgc:transparent c:var(--outpost-muted) fs:15px white-space:nowrap tween:all .16s ease
		.categories button outpost-icon fl:0 0 auto fs:18px
		.categories button bgc@hover:var(--outpost-soft) c@hover:var(--outpost-brand)
		.categories button.active bgc:blue1 c:var(--outpost-brand) fw:680 bxs:0 4px 14px blue6/8
		.filters d:grid gtc:260px minmax(260px,1fr) g:16px
		.search pos:relative h:54px d:flex ai:center
		.search-icon pos:absolute inset-inline-start:16px c:var(--outpost-muted) fs:20px
		.search input w:100% h:100% padding-inline:46px 16px bd:1px solid var(--outpost-line) rd:10px ol:none bgc:var(--outpost-white) c:var(--outpost-text) fs:15px c@placeholder:gray5
		.search input bc@focus:var(--outpost-brand)
		> .outpost-error mt:16px
		.group mt:40px
		.group + .group mt:20px
		.group h2 c:var(--outpost-navy) fs:18px fw:720
		.list d:grid g:12px mt:11px
		.empty d:grid ja:center g:8px mih:360px mt:28px ta:center c:var(--outpost-muted)
		.empty outpost-icon fs:34px
		.empty strong c:var(--outpost-text) fs:17px
		.empty p fs:14px
		footer mih:64px d:flex ai:center jc:space-between g:20px c:var(--outpost-muted) fs:14px
		footer button h:42px d:inline-flex ai:center g:9px p:0 10px bd:0 bgc:transparent c:var(--outpost-brand) fs:15px fw:600
		footer button outpost-icon fs:18px
		@media(max-width: 1160px)
			.categories button px:10px
			.categories button span d:none
		@media(max-width: 720px)
			.head h1 fs:31px
			.head p fs:16px
			.toolbar mt:24px
			.filters gtc:1fr
			.categories button fs:13px
			.group mt:28px
		@media(max-width: 460px)
			.head g:10px
			.head > div miw:0
			.head .header-action fl:0 0 42px
			footer ai:flex-start fld:column py:14px
