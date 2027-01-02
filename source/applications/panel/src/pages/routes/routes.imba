import {Reorder} from '../../reorder.imba'
import {reorder} from '@outpost/shared/reorder'
import {t} from '../../locales/i18n.imba'
import {currentTimezone, dateFormat, fmt, localNetworkValues} from '../../context.imba'
import './route-rows.imba'

tag outpost-route-modes
	basics = false
	clients = false

	def toggle section
		if section == 'basics'
			basics = !basics
		else
			clients = !clients

	<self>
		<section.guide .expanded=basics>
			<button.guide-head type="button" @click=toggle('basics') aria-expanded=basics>
				<span.guide-icon><outpost-icon name="info">
				<span.guide-label>
					<strong> t('Как работают правила')
					<small> t('Что выбирает правило, почему важен порядок и откуда берутся GeoSite и GeoIP')
				<outpost-icon.chevron name="caret-down">
			<div.guide-body .open=basics>
				<div.guide-content>
					<div.guide-inner>
						<div.basics>
							<section.concept>
								<span.step> '1'
								<div>
									<h3> t('Условие и действие')
									<p> t('Правило находит трафик по домену, IP-адресу, сети или геонабору. Затем оно выбирает действие: отправить соединение напрямую, через прокси или полностью заблокировать.')
									<small> t('Пример: example.com → Прокси')
							<section.concept>
								<span.step> '2'
								<div>
									<h3> t('Проверка сверху вниз')
									<p> t('Применяется первое подходящее правило. Поэтому точное исключение ставят выше широкого: например, apple.com — напрямую, а всё остальное отправляют через прокси.')
									<small> t('Приоритет правил: сверху вниз')
							<section.concept>
								<span.step> '3'
								<div>
									<h3> t('GeoSite и GeoIP')
									<p> t('GeoSite — готовый набор доменов сервиса или категории, GeoIP — набор диапазонов IP страны. Указывайте только код набора, без префиксов domain: или geosite:.')
									<small> t('Пример: GeoSite google · GeoIP ru · весь .ru: суффикс ru')
						<p.delivery> t('routes.rulesets.delivery')
		<section.guide .expanded=clients>
			<button.guide-head type="button" @click=toggle('clients') aria-expanded=clients>
				<span.guide-icon><outpost-icon name="devices">
				<span.guide-label>
					<strong> t('Правила в клиентских приложениях')
					<small> t('Почему один опубликованный список может выглядеть по-разному')
				<outpost-icon.chevron name="caret-down">
			<div.guide-body .open=clients>
				<div.guide-content>
					<div.guide-inner>
						<div.modes>
							<section.mode.exact>
								<div.mode-head>
									<strong> t('Последовательные правила')
									<span> t('Основной формат')
								<p.clients> t('Один список · условие и действие')
								<p.summary> t('Приложение читает один общий список сверху вниз. Каждое правило сразу содержит действие, поэтому порядок, приоритет и точные исключения сохраняются полностью.')
								<small.example> t('Например: Mihomo в Everywhere')
							<section.mode.grouped>
								<div.mode-head>
									<strong> t('Правила по группам')
									<span> t('Адаптация')
								<p.clients> t('Три группы · по типу действия')
								<p.summary> t('Приложение ожидает не общий список, а три отдельные группы: «Напрямую», «Прокси» и «Блокировать». Outpost раскладывает каждое правило в группу его действия.')
								<small.example> t('Например: INCY')
						<p.delivery> t('После публикации Outpost выбирает подходящий формат при выдаче подписки. Настраивать отдельные наборы правил для разных приложений не нужно.')

	css self
		d:grid g:12px
		.guide d:block bd:1px solid var(--outpost-line) rd:13px bgc:white of:hidden
		.guide-head w:100% d:grid gtc:42px 1fr 18px ai:center g:12px p:14px 18px bd:0 bgc:var(--outpost-soft) c:var(--outpost-text) ta:start cur:pointer
		.guide-icon s:42px d:grid ja:center rd:11px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:20px
		.guide-label strong, .guide-label small d:block
		.guide-label strong c:var(--outpost-navy) fs:15px fw:750
		.guide-label small mt:4px c:var(--outpost-muted) fs:12px
		.chevron c:var(--outpost-muted) fs:15px tween:transform 160ms ease
		.guide.expanded .chevron transform:rotate(180deg)
		.guide-body d:grid gtr:0fr o:0 tween:grid-template-rows 260ms cubic-bezier(.22,1,.36,1), opacity 180ms ease
		.guide-body.open gtr:1fr o:1
		.guide-content mih:0 of:hidden
		.guide-inner p:0 18px 18px
		.basics d:grid gtc:repeat(3, minmax(0, 1fr)) g:12px
		.concept d:grid gtc:28px minmax(0, 1fr) ai:start g:11px p:16px bd:1px solid var(--outpost-line) rd:10px bgc:var(--outpost-soft)
		.step s:28px d:grid ja:center rd:8px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:11px fw:800
		.concept h3 c:var(--outpost-text) fs:14px fw:750 lh:1.4
		.concept p mt:8px c:var(--outpost-muted) fs:12px lh:1.55
		.concept small d:block mt:12px c:var(--outpost-brand) fs:11px fw:650 lh:1.45
		.modes d:grid gtc:repeat(2, 1fr) gar:1fr ai:stretch g:12px
		.mode
			h:100% mih:172px d:flex fld:column p:18px bd:1px solid var(--outpost-line) rd:10px bgc:var(--outpost-soft) c:var(--outpost-muted)
			.mode-head
				d:flex ai:flex-start jc:space-between g:12px
				strong c:var(--outpost-text) fs:14px fw:750 lh:1.4
				span fl:0 0 auto p:5px 8px rd:7px bgc:white c:var(--outpost-muted) fs:10px fw:750
			.clients mt:20px c:var(--outpost-muted) fs:12px fw:650 lh:1.45
			.summary mt:12px c:var(--outpost-text) fs:13px lh:1.6
			.example d:block mt:auto pt:14px c:var(--outpost-brand) fs:11px fw:650
			&.exact
				.mode-head span bgc:var(--outpost-success-soft) c:var(--outpost-success)
			&.grouped
				.mode-head span bgc:var(--outpost-auth-start) c:var(--outpost-brand)
		.delivery mt:16px pt:14px border-top:1px solid var(--outpost-line) c:var(--outpost-muted) fs:12px lh:1.55
		@media(max-width: 1080px)
			.basics gtc:1fr
			.modes gtc:1fr
		@media(max-width: 520px)
			.guide-head gtc:36px 1fr 16px p:12px
			.guide-icon s:36px fs:18px
			.guide-inner p:0 12px 12px
			.concept padding:14px
			.mode h:auto mih:0 p:16px
			.mode-head fld:column g:10px

tag outpost-ruleset-banner
	store = null
	busy = false
	error = null

	get rulesets do store.data.system.rulesets or {status: 'idle', activeVersion: null, checkedAt: null, lastError: null}
	get failed? do !!error or !!rulesets.lastError
	get catalog
		return t('routes.rulesets.version', {version: rulesets.activeVersion}) if rulesets.activeVersion
		t('routes.rulesets.missing')
	get detail
		return error or rulesets.lastError if failed?
		return t('routes.rulesets.never') unless rulesets.checkedAt
		t('routes.rulesets.checked', {date: dateFormat({dateStyle: 'medium', timeStyle: 'short'}, currentTimezone!).format(new Date(rulesets.checkedAt))})

	def sync
		return if busy
		busy = true
		error = null
		const runEpoch = store.epoch
		try
			const updated = await store.api('POST', '/api/v1/rulesets/refresh')
			if store.data and store.epoch == runEpoch
				store.data.system.rulesets = updated
		catch issue
			error = issue.message
		finally
			busy = false
			imba.commit!

	<self .failed=failed?>
		<span.geo-mark><outpost-icon name="database">
		<div.geo-copy>
			<strong> t('routes.rulesets.title')
			<p> t('routes.rulesets.hint')
		<div.geo-control>
			<div.geo-status>
				<strong> catalog
				<small .error=failed?> detail
			<button.outpost-button.secondary.small type="button" disabled=busy @click=sync aria-label=t('routes.rulesets.refresh')>
				<outpost-icon name="arrows-clockwise" .checking=busy>
				<span> busy ? t('routes.rulesets.updating') : t('routes.rulesets.refresh')

	css self
		mt:24px d:grid gtc:46px minmax(0,1fr) minmax(310px,auto) ai:center g:16px p:18px bd:1px solid var(--outpost-auth-start) rd:13px bgc:var(--outpost-brand-soft)
		.geo-mark s:46px d:grid ja:center rd:12px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:22px
		.geo-copy miw:0
		.geo-copy strong d:block c:var(--outpost-navy) fs:16px fw:750
		.geo-copy p mt:6px c:var(--outpost-muted) fs:12px lh:1.55
		.geo-control miw:310px d:grid gtc:minmax(130px,1fr) auto ai:center g:14px
		.geo-status miw:0
		.geo-status strong, .geo-status small d:block
		.geo-status strong c:var(--outpost-navy) fs:12px fw:750 of:hidden text-overflow:ellipsis white-space:nowrap
		.geo-status small mt:4px c:var(--outpost-muted) fs:10px lh:1.35 of:hidden text-overflow:ellipsis white-space:nowrap
		.geo-status small.error c:var(--outpost-danger)
		.outpost-button h:38px px:13px white-space:nowrap
		.outpost-button outpost-icon.checking animation:spin 1s linear infinite
		&.failed border-color:red2 bgc:red1
		&.failed .geo-mark bgc:red1 c:var(--outpost-danger)
		@media(max-width: 980px)
			gtc:46px minmax(0,1fr)
			.geo-control grid-column:2 miw:0
		@media(max-width: 600px)
			gtc:40px minmax(0,1fr) p:15px g:12px
			.geo-mark s:40px fs:19px align-self:start
			.geo-control gc:2 gtc:1fr justify-items:start ta:start g:10px
			.geo-status ta:start
			.outpost-button w:auto justify-self:start

tag outpost-route-subscription
	store = null
	state = null
	loading = false
	editing = false
	expanded = false
	saving = false
	refreshing = false
	error = null
	enabled = false
	url = ''
	token = ''
	interval = 30
	seen = ''

	get signature
		return '' unless store and store.data and store.data.routes
		JSON.stringify([store.data.routes.activeVersion or 0, store.data.routes.subscription or null])

	def mount
		seen = signature
		await fetch!

	def rendered
		const next = signature
		if next and next != seen and !loading and !editing and !saving
			seen = next
			fetch!

	def fetch
		return if loading or editing or saving
		loading = true
		try
			const data = await store.api('GET', '/api/v1/routes/subscription')
			apply(data) unless editing or saving
		catch issue
			error = issue.message unless editing or saving
		finally
			loading = false
			imba.commit!

	def apply data
		state = data
		enabled = Boolean(data.enabled)
		url = data.url or ''
		interval = data.intervalMinutes or 30
		token = ''

	def toggle
		editing = !editing
		error = null
		apply(state) if editing and state
		imba.commit!

	def save
		return if saving
		error = null
		const raw = interval == null ? '' : String(interval).trim!
		const minutes = raw.length ? Number(raw) : NaN
		if !Number.isInteger(minutes) or minutes < 5 or minutes > 1440
			error = t('routes.subscription.interval_invalid')
			imba.commit!
			return
		saving = true
		try
			const payload = {enabled: enabled, url: url.trim!, intervalMinutes: minutes}
			payload.token = token.trim! if token.trim!.length > 0
			const data = await store.api('PUT', '/api/v1/routes/subscription', payload)
			apply(data)
			editing = false
			await store.load!
		catch issue
			error = issue.message
		finally
			saving = false
			imba.commit!

	def sync
		return if refreshing
		refreshing = true
		error = null
		try
			const data = await store.api('POST', '/api/v1/routes/subscription/refresh')
			state = data
			apply(data) unless editing or saving
			await store.load!
		catch issue
			error = issue.message
		finally
			refreshing = false
			imba.commit!

	get failed? do !!error or Boolean(state and state.enabled and state.lastError)
	get ready? do state and state.enabled and state.remoteVersion
	get summary
		return t('routes.subscription.disabled') unless state and state.enabled
		return t('routes.subscription.version_overridden', {version: state.remoteVersion, applied: state.appliedCount, overridden: state.overriddenCount}) if ready? and state.overriddenCount > 0
		return t('routes.subscription.version', {version: state.remoteVersion, applied: state.appliedCount}) if ready?
		t('routes.rulesets.never')
	get detail
		return error or state..lastError if failed?
		return '' unless state and state.checkedAt
		t('routes.rulesets.checked', {date: dateFormat({dateStyle: 'medium', timeStyle: 'short'}, currentTimezone!).format(new Date(state.checkedAt))})

	get remoteRules
		state..rules or []

	<self .failed=failed?>
		<div.sub-top>
			<span.sub-mark><outpost-icon name="cloud-arrow-down">
			<div.sub-copy>
				<strong> t('routes.subscription.title')
				<p> t('routes.subscription.hint')
			<div.sub-control>
				<div.sub-status>
					<strong> summary
					if detail
						<small .error=failed?> detail
				<div.sub-actions>
					if state and state.enabled and state.url
						<button.outpost-button.secondary.small type="button" disabled=refreshing @click=sync>
							<outpost-icon name="arrows-clockwise" .checking=refreshing>
							<span> refreshing ? t('routes.subscription.updating') : t('routes.subscription.refresh')
					<button.outpost-button.quiet.small type="button" @click=toggle>
						<span> editing ? t('routes.subscription.close') : t('routes.subscription.configure')
		if editing
			<form.sub-form @submit.prevent=save>
				<label.sub-check>
					<input type="checkbox" bind=enabled>
					<span> t('routes.subscription.enable')
				<div.sub-grid>
					<label>
						<span> t('routes.subscription.url')
						<input type="url" dir="ltr" bind=url placeholder="https://rules.example.com/feed/v1/routes">
					<label>
						<span> t('routes.subscription.token')
						<input type="password" dir="ltr" bind=token placeholder=(state..hasToken ? t('routes.subscription.token_keep') : '')>
					<label>
						<span> t('routes.subscription.interval')
						<input type="number" min="5" max="1440" bind=interval>
				<div.sub-form-actions>
					<button.outpost-button.small type="submit" disabled=saving>
						<span> saving ? t('routes.subscription.saving') : t('routes.subscription.save')
		if state and state.enabled and remoteRules.length
			<div.sub-list-wrap>
				<button.sub-toggle type="button" @click=(do expanded = !expanded)>
					<outpost-icon name=(expanded ? 'caret-up' : 'caret-down')>
					<span> expanded ? t('routes.subscription.hide_rules', {count: remoteRules.length}) : t('routes.subscription.show_rules', {count: remoteRules.length})
				if expanded
					<div.sub-list>
						for rule in remoteRules
							<div.sub-row .over=rule.overridden>
								<span.sub-action data-action=rule.action> fmt.action(rule.action)
								<span.sub-matcher> fmt.matcher(rule.matcher)
								<span.sub-value.technical> rule.value
								if rule.overridden
									<span.sub-badge> t('routes.subscription.overridden')

	css self
		mt:14px d:block bd:1px solid var(--outpost-line) rd:13px bgc:white of:hidden
		.sub-top d:grid gtc:46px minmax(0,1fr) auto ai:center g:16px p:18px
		.sub-mark s:46px d:grid ja:center rd:12px bgc:var(--outpost-soft) c:var(--outpost-brand) fs:22px
		.sub-copy miw:0
		.sub-copy strong d:block c:var(--outpost-navy) fs:16px fw:750
		.sub-copy p mt:6px c:var(--outpost-muted) fs:12px lh:1.55
		.sub-control d:flex ai:center g:14px
		.sub-status miw:0 ta:end
		.sub-status strong, .sub-status small d:block
		.sub-status strong c:var(--outpost-navy) fs:12px fw:750
		.sub-status small mt:4px c:var(--outpost-muted) fs:10px
		.sub-status small.error c:var(--outpost-danger)
		.sub-actions d:flex g:8px
		.outpost-button h:38px px:13px white-space:nowrap
		.outpost-button outpost-icon.checking animation:spin 1s linear infinite
		.sub-form p:16px 18px border-top:1px solid var(--outpost-line) bgc:var(--outpost-soft) d:grid g:12px
		.sub-check d:flex ai:center g:8px fs:13px fw:600 c:var(--outpost-text)
		.sub-grid d:grid gtc:minmax(0,2fr) minmax(0,1.5fr) 120px g:10px
		.sub-grid label d:grid g:5px fs:12px c:var(--outpost-muted) fw:600
		.sub-grid input h:38px px:11px bd:1px solid var(--outpost-line) rd:9px bgc:white c:var(--outpost-text) fs:13px w:100%
		.sub-grid input@focus outline:2px solid var(--outpost-auth-start) border-color:var(--outpost-brand)
		.sub-form-actions d:flex jc:flex-end
		.sub-list-wrap border-top:1px solid var(--outpost-line)
		.sub-toggle w:100% d:flex ai:center g:8px p:12px 18px bd:0 bgc:transparent c:var(--outpost-brand) fs:12px fw:700 cursor:pointer ta:start
		.sub-list max-height:360px of:auto border-top:1px solid var(--outpost-line)
		.sub-row d:grid gtc:minmax(78px, max-content) minmax(96px, max-content) minmax(0,1fr) auto ai:center g:10px p:9px 18px border-bottom:1px solid var(--outpost-line) fs:12px
		.sub-row.over o:0.55
		.sub-action fs:10px fw:800 c:var(--outpost-brand)
		.sub-action[data-action="BLOCK"] c:var(--outpost-danger)
		.sub-action[data-action="DIRECT"] c:var(--outpost-success)
		.sub-matcher fs:10px c:var(--outpost-muted) fw:700
		.sub-value fs:12px c:var(--outpost-text) of:hidden text-overflow:ellipsis white-space:nowrap
		.sub-badge fs:10px fw:700 c:var(--outpost-muted) bgc:var(--outpost-soft) p:3px 7px rd:6px
		&.failed border-color:red2
		&.failed .sub-mark bgc:red1 c:var(--outpost-danger)
		@media(max-width: 980px)
			.sub-top gtc:46px minmax(0,1fr)
			.sub-control gc:2 jc:space-between
			.sub-status ta:start
			.sub-grid gtc:1fr
		@media(max-width: 600px)
			.sub-top gtc:40px minmax(0,1fr) p:15px g:12px
			.sub-control fld:column ai:flex-start

tag outpost-routes
	store = null
	ordering = new Reorder(self)
	creating = false
	saving = false
	publishing = false
	discarding = false
	updating = 0
	error = null
	removing = new Set

	get baseline
		store.data.routes.published and store.data.routes.published.rules or []

	def local rule
		rule.source == 'system' and rule.matcher == 'IP_CIDR' and localNetworkValues.includes(rule.value)

	get locals
		store.data.routes.draft.filter do(rule) local(rule)

	get shown
		store.data.routes.draft.filter do(rule) !local(rule)

	get grouped?
		locals.some do(rule) changed(rule)

	get dirty?
		store.data.routes.dirty

	get busy?
		saving or publishing or discarding or updating > 0 or removing.size > 0

	get publishable?
		dirty? and !busy?

	get undoable?
		store.data.routes.published and publishable?

	get changes
		let total = 0
		let group = false
		for rule in store.data.routes.draft
			if local(rule)
				group = true if changed(rule)
			else
				total++ if changed(rule)
		total++ if group
		for rule in baseline
			total++ if !local(rule) and !store.data.routes.draft.some(do(item) item.id == rule.id)
		total

	def publish
		return unless publishable?
		publishing = true
		error = null
		try
			await store.mutate('POST', '/api/v1/routes/publish', {note: ''})
		catch issue
			error = issue.message
		finally
			publishing = false
			imba.commit!

	def discard
		return unless undoable?
		discarding = true
		error = null
		try
			await store.mutate('POST', '/api/v1/routes/discard')
		catch issue
			error = issue.message
		finally
			discarding = false
			imba.commit!

	def drop id
		return if removing.has(id)
		removing.add(id)
		error = null
		imba.commit!
		try
			await store.mutate('DELETE', "/api/v1/routes/{id}")
		catch issue
			error = issue.message
		finally
			removing.delete(id)
			imba.commit!

	def update id, patch
		updating++
		error = null
		try
			await store.mutate('PATCH', "/api/v1/routes/{id}", patch)
		catch issue
			error = issue.message
		finally
			updating--
			imba.commit!

	def add
		creating = true
		error = null
		store.error = null
		imba.commit!

	def cancel
		creating = false
		store.error = null
		imba.commit!

	def created
		creating = false
		error = null
		imba.commit!

	def fixed rule
		rule.matcher == 'SUFFIX' and rule.value == '*'

	def slot rule
		shown.findIndex(do(item) item.id == rule.id) + (locals.length ? 1 : 0) + (creating ? 1 : 0)

	def position rule
		store.data.routes.draft.findIndex do(item) item.id == rule.id

	def changed rule
		return true unless store.data.routes.published
		const before = baseline.find do(item) item.id == rule.id
		return true unless before
		return true if before.action != rule.action or before.matcher != rule.matcher or before.value != rule.value or Boolean(before.enabled) != Boolean(rule.enabled)
		const current = store.data.routes.draft.filter do(item) baseline.some(do(entry) entry.id == item.id)
		const previous = baseline.filter do(item) store.data.routes.draft.some(do(entry) entry.id == item.id)
		current.findIndex(do(item) item.id == rule.id) != previous.findIndex(do(item) item.id == rule.id)

	def covers rule, parent
		return true if parent.matcher == 'SUFFIX' and parent.value == '*'
		return false if parent.matcher != 'SUFFIX'
		return false unless rule.matcher == 'DOMAIN' or rule.matcher == 'SUFFIX'
		const child = rule.value.replace(/^\./, '').toLowerCase!
		const value = parent.value.replace(/^\./, '').toLowerCase!
		child == value or child.endsWith(".{value}")

	def exception rule, index
		return null if rule.locked
		const rules = store.data.routes.draft
		for parent in rules.slice(index + 1)
			return {rule: parent, index: slot(parent)} if !fixed(parent) and parent.action != rule.action and covers(rule, parent)
		null

	get ordered do store.data.routes.draft

	def movable id
		const rule = ordered.find do(item) item.id == id
		rule and !rule.locked and !fixed(rule) and !busy?

	def move source, target, after = false
		return unless movable(source)
		const rule = ordered.find do(item) item.id == target
		return unless rule
		store.data.routes.draft = reorder(ordered, source, target, after and !fixed(rule))

	def restore ids
		const rules = new Map(ordered.map(do(rule) [rule.id, rule]))
		const restored = ids.map(do(id) rules.get(id)).filter(Boolean)
		store.data.routes.draft = restored if restored.length == ordered.length

	def unmount do ordering.end!

	def persist
		return if saving
		saving = true
		error = null
		try
			const ids = store.data.routes.draft.map do(rule) rule.id
			await store.mutate('POST', '/api/v1/routes/reorder', {ids: ids})
		catch issue
			error = issue.message
			await store.load!
		finally
			saving = false
			imba.commit!

	<self>
		<global @keydown.esc=ordering.cancel @blur=ordering.cancel>
		<div.route-top>
			<span.eyebrow> t('УПРАВЛЕНИЕ ТРАФИКОМ')
			<outpost-header title=t('routes.title') subtitle=t('Один порядок правил — сервер подберёт формат при запросе подписки')>
		<outpost-ruleset-banner store=store>
		<outpost-route-subscription store=store>
		<section.rule-card.outpost-card>
			<header.card-head>
				<div>
					<h2> t('Порядок правил')
					<p> t('Правила применяются сверху вниз. Перетаскивайте их, чтобы изменить приоритет.')
				<button.outpost-button.secondary.small type="button" disabled=creating @click=add>
					<outpost-icon name="plus">
					<span> t('routes.add')
			if locals.length
				<outpost-route-system routes=self rules=locals changed=grouped?>
			if creating
				<outpost-route-create key="new-route" store=store routes=self index=(locals.length ? 2 : 1)>
			for rule in shown
				<outpost-route-row key=rule.id routes=self rule=rule index=slot(rule) changed=changed(rule) exception=exception(rule,position(rule)) drag=ordering.drag over=ordering.over busy=removing.has(rule.id)>
			if error
				<div.route-error role="alert">
					<outpost-icon name="warning-circle">
					<div>
						<strong> t('Проверьте правила')
						<span> error
					<button type="button" @click=(do error = null) aria-label=t('Закрыть сообщение')><outpost-icon name="x">
			<div.rule-footer .dirty=dirty?>
				<div.change-state>
					<span.state-icon><outpost-icon name=(dirty? ? 'pencil-simple' : 'check-circle')>
					<div>
						<strong> dirty? ? t('Изменено правил: {count}', {count: changes}) : t('Изменений нет')
						<small> dirty? ? t('Синие точки показывают, что изменится после публикации.') : t('Все текущие правила уже опубликованы.')
				<div.footer-actions>
					<button.outpost-button.quiet type="button" disabled=!undoable? @click=discard>
						<outpost-icon name=(discarding ? 'spinner-gap' : 'arrow-counter-clockwise')>
						<span> discarding ? t('Отменяем…') : t('Отменить изменения')
					<button.outpost-button type="button" disabled=!publishable? @click=publish>
						<outpost-icon name=(publishing ? 'spinner-gap' : 'upload-simple')>
						<span> publishing ? t('Публикуем…') : t('action.publish')
		<outpost-route-modes>

	css self
		display: block
		.route-top d:block
		.eyebrow display: block; margin-bottom: 14px; color: #0B56D9; font-size: 12px; font-weight: 750; letter-spacing: .1em
		outpost-route-modes margin-top: 18px
		.rule-card
			margin-top: 18px
			overflow: visible
			.card-head display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 20px 18px
			h2 color: #17213D; font-size: 18px
			.card-head p margin-top: 10px; color: #71809D; font-size: 13px
		.rule-footer d:flex ai:center jc:space-between g:18px p:16px 18px border-top:1px solid var(--outpost-line)
		.route-error d:grid gtc:20px minmax(0, 1fr) 30px ai:center g:10px p:12px 18px border-top:1px solid red2 bgc:red1 c:red7 fs:12px
		.route-error > outpost-icon fs:18px
		.route-error strong, .route-error span d:block
		.route-error strong fw:750
		.route-error span mt:3px lh:1.4
		.route-error button s:30px d:grid ja:center p:0 bd:0 rd:8px bgc:transparent c:red7 cur:pointer
		.route-error button bgc@hover:red2
		.change-state d:grid gtc:38px minmax(0, 1fr) ai:center g:11px
		.state-icon s:38px d:grid ja:center rd:10px bgc:var(--outpost-success-soft) c:var(--outpost-success) fs:19px
		.rule-footer.dirty .state-icon bgc:var(--outpost-auth-start) c:var(--outpost-brand)
		.change-state strong, .change-state small d:block
		.change-state strong c:var(--outpost-text) fs:13px fw:750
		.change-state small mt:4px c:var(--outpost-muted) fs:11px lh:1.35
		.footer-actions d:flex fl:0 0 auto g:9px
		.footer-actions .outpost-button outpost-icon.ph-spinner-gap animation:spin 1s linear infinite
		@media(min-width: 1361px)
			width: calc(100% + 48px)
			margin-inline-start: -24px
		@media(max-width: 760px)
			outpost-route-modes margin-top: 18px
			.rule-card margin-top:24px
			.rule-card .card-head align-items: stretch; flex-direction: column
			.rule-card .card-head .outpost-button width: 100%
			.rule-footer ai:stretch fld:column
			.footer-actions d:grid gtc:1fr 1fr
			.footer-actions .outpost-button p:0 10px
		@media(max-width: 520px)
			.footer-actions g:6px gtc:minmax(0,1.35fr) minmax(0,.9fr)
			.footer-actions .outpost-button h:40px miw:0 g:5px p:0 7px fs:11px white-space:nowrap
			.footer-actions .outpost-button .ph fs:14px
