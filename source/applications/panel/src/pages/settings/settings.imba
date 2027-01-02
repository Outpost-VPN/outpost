import {currentTimezone, dateFormat, trafficPeriods} from '../../context.imba'
import './network-settings.imba'
import {language as currentLanguage, languages, setLanguage, t} from '../../locales/i18n.imba'

const clock = {
	offset: do(name)
		try
			const part = new Intl.DateTimeFormat('en-US', {timeZone: name, timeZoneName: 'longOffset'}).formatToParts(new Date).find do(item) item.type == 'timeZoneName'
			const value = part..value or 'GMT'
			return 'UTC' if value == 'GMT'
			const match = value.match(/^GMT([+-])(\d{2}):(\d{2})$/)
			return value.replace('GMT', 'UTC') unless match
			const hours = Number(match[2])
			match[3] == '00' ? "UTC{match[1]}{hours}" : "UTC{match[1]}{hours}:{match[3]}"
		catch
			'UTC'
	label: do(name)
		"{clock.offset(name)} · {name.replace(/_/g, ' ')}"
}

const channels = [
	{id: 'stable', label: 'settings.update.channel.stable'}
	{id: 'candidate', label: 'settings.update.channel.candidate'}
]

const preview = new URLSearchParams(window.location.search).get('preview')

tag outpost-settings
	store = null
	busy = null
	dirty = false
	active = false
	error = null
	zones = []
	draft = {period: '30d', language: 'en', timezone: 'UTC', channel: 'stable'}

	def sourceDraft
		{
			period: store.trafficPeriod
			language: owner.language or 'en'
			timezone: owner.timezone or 'UTC'
			channel: settings.system.updateChannel or 'stable'
		}

	def ensureZone zone
		return unless zone and !zones.some(do(item) item.id == zone)
		zones = [{id: zone, label: clock.label(zone), ltr: true}].concat(zones)

	def syncDraft force = false
		return if !force and (busy or dirty)
		const next = sourceDraft!
		if draft.period != next.period or draft.language != next.language or draft.timezone != next.timezone or draft.channel != next.channel
			draft = next
			ensureZone(draft.timezone)
			imba.commit! unless force

	def mount
		active = true
		draft = sourceDraft!
		const supported = Intl['supportedValuesOf'] ? Intl['supportedValuesOf']('timeZone') : ['UTC']
		const values = [draft.timezone]
		for value in supported when value != draft.timezone
			values.push(value)
		zones = values.map do(value) {id: value, label: clock.label(value), ltr: true}
		imba.commit!

	def unmount
		active = false

	def rendered
		syncDraft!

	get owner do store.data.auth.owner
	get settings do store.data.settings or {interface: {}, system: {}}
	get update
		const value = store.data.system.updates or {status: 'idle', available: false, current: store.data.system.version}
		return {...value, status: 'current', available: false, ready: false, latest: value.current} if preview == 'current'
		value
	get tls do store.data.system.tls
	get operation do (store.data.operations or []).find do(item) item.kind == 'update.apply'
	get applying? do operation and ['queued', 'running'].includes(operation.status)
	get outcome? do operation and ['completed', 'failed'].includes(operation.status) and (!update.checkedAt or operation.updated_at >= update.checkedAt)
	get failed? do outcome? and operation.status == 'failed'
	get completed? do outcome? and operation.status == 'completed'
	get preparing? do busy == 'update' or update.status == 'preparing'
	get working? do preparing? or applying?

	get summary
		return t(operation.message) if applying? and operation.message
		return t('settings.update.installing', {version: update.latest}) if applying?
		return t('settings.update.preparing') if preparing?
		return update.error if update.status == 'failed' and update.error
		return t(operation.error or 'settings.update.failed') if failed?
		return t('settings.update.failed') if update.status == 'failed'
		return t('settings.update.completed') if completed?
		return t('settings.update.available', {version: update.latest}) if update.available
		return t('settings.update.current') if update.status == 'current'
		t('settings.update.unchecked')
	get install do "{t('settings.update.install')} {update.latest}"

	def expiry
		return tls.error or t('Не удалось проверить сертификат') unless tls.expiresAt
		t('settings.certificate.until', {date: dateFormat({day: 'numeric', month: 'long', year: 'numeric'}, currentTimezone!).format(new Date(tls.expiresAt))})

	def upgrade
		return if busy or !update.available
		busy = 'update'
		const runEpoch = store.epoch
		store.error = null
		store.data.system.updates = {...update, status: 'preparing', ready: false, error: null}
		try
			const prepared = await store.api('POST', '/api/v1/updates/prepare')
			return unless active and store.epoch == runEpoch and store.data
			store.data.system.updates = prepared
			const confirmation = await store.api('POST', '/api/v1/operations/preview', {action: 'update.apply', payload: prepared.payload})
			return unless active and store.epoch == runEpoch and store.data
			store.selected = {payload: prepared.payload, notes: prepared.notes or []}
			store.confirmation = confirmation
			store.open('confirm')
		catch issue
			if active and store.epoch == runEpoch and store.data
				store.data.system.updates = {...update, status: 'failed', ready: false, error: issue.message}
		finally
			busy = null
			imba.commit! if active

	def check
		return if busy
		busy = 'check'
		const runEpoch = store.epoch
		error = null
		try
			const result = await store.api('POST', '/api/v1/updates/check')
			if active and store.epoch == runEpoch and store.data
				store.data.system.updates = result
		catch issue
			error = issue.message if active and store.epoch == runEpoch
		finally
			busy = null
			imba.commit! if active

	def backup
		store.open('backup')

	def period value
		return if busy
		const previous = draft.period
		draft.period = value
		dirty = true
		busy = 'period'
		error = null
		try
			await store.period(value)
		catch issue
			draft.period = previous
			error = issue.message
		finally
			dirty = false
			busy = null
			imba.commit! if active

	def language value
		return if busy
		const previous = currentLanguage!
		const runEpoch = store.epoch
		draft.language = value
		dirty = true
		busy = 'language'
		error = null
		try
			await setLanguage(value)
			return unless active and store.epoch == runEpoch and currentLanguage! == value
			store.title!
			await store.mutate('PATCH', '/api/v1/me', {language: value})
		catch issue
			await setLanguage(previous)
			store.title!
			draft.language = previous
			error = issue.message if active and store.epoch == runEpoch
		finally
			dirty = false
			busy = null
			imba.commit! if active

	def timezone value
		return if busy
		const previous = draft.timezone
		draft.timezone = value
		dirty = true
		busy = 'timezone'
		error = null
		try
			await store.mutate('PATCH', '/api/v1/me', {timezone: value})
		catch issue
			draft.timezone = previous
			error = issue.message
		finally
			dirty = false
			busy = null
			imba.commit! if active

	def channel value
		return if busy
		const previous = draft.channel
		draft.channel = value
		dirty = true
		busy = 'channel'
		error = null
		try
			await store.mutate('PATCH', '/api/v1/settings', {system: {updateChannel: value}})
		catch issue
			draft.channel = previous
			error = issue.message
		finally
			dirty = false
			busy = null
			imba.commit! if active

	<self>
		<header.settings-header>
			<small> t('Параметры')
			<h1> t('Настройки панели')
			<p> t('Подключение, интерфейс и обслуживание')
		if error
			<div.outpost-error role="alert" [mt:16px]> error
		<div.settings-layout>
			<section.outpost-card.system-strip>
				<div.system-item.certificate .warning=(tls.status != 'valid')>
					<span.system-mark><outpost-icon name=(tls.status == 'valid' ? 'shield-check' : 'shield-warning')>
					<div.system-copy>
						<small> t('TLS-сертификат')
						<strong> tls.status == 'valid' ? t('Действителен') : t('Требуется внимание')
						<span> expiry!
				<div.system-item.address>
					<span.system-mark><outpost-icon name="globe-simple">
					<div.system-copy>
						<small> t('Адрес панели')
						<div.system-value>
							<strong.technical title=store.data.system.domain> store.data.system.domain
						<span> "IPv4 {store.data.system.address or '—'} · HTTPS · TCP 443"
				<div.system-item.version>
					<span.system-mark>
						<outpost-icon name="squares-four">
						if update.available
							<span.notice aria-hidden="true">
					<div.system-copy>
						<small> t('Версия панели')
						<div.system-value>
							<strong.technical> store.data.system.version
							unless update.available or working?
								<button.system-action type="button" disabled=busy @click=check>
									<outpost-icon name="arrows-clockwise" .checking=(busy == 'check')>
									<span> t('settings.update.check')
						if update.available and !working?
							<button.system-action.install type="button" disabled=busy @click=upgrade aria-label=install title=install>
								<span> install
							if update.status == 'failed' or failed?
								<span.update-error role="alert" title=summary> summary
						else
							<span> summary
			<outpost-network-settings.outpost-card store=store>
			<div.content-grid>
				<section.outpost-card.settings-card>
					<h2> t('Параметры интерфейса')
					<div.setting-row>
						<span.setting-mark><outpost-icon name="chart-line-up">
						<div.setting-copy>
							<strong> t('Период по умолчанию')
							<small> t('Используется при открытии данных о трафике')
						<outpost-settings-select value=draft.period items=trafficPeriods disabled=busy change=(do(value) period(value))>
					<div.setting-row>
						<span.setting-mark><outpost-icon name="translate">
						<div.setting-copy>
							<strong> t('Язык интерфейса')
							<small> t('Язык панели управления')
						<outpost-settings-select value=draft.language items=languages disabled=busy change=(do(value) language(value))>
					<div.setting-row>
						<span.setting-mark><outpost-icon name="clock">
						<div.setting-copy>
							<strong> t('Часовой пояс')
							<small> t('Время в журнале и календарных периодах')
						<outpost-settings-select value=draft.timezone items=zones searchable=true disabled=busy placeholder=t('Найти город или UTC') change=(do(value) timezone(value))>
					<div.setting-row>
						<span.setting-mark><outpost-icon name="arrows-clockwise">
						<div.setting-copy>
							<strong> t('settings.update.channel')
							<small> t('settings.update.channel_hint')
						<outpost-settings-select value=draft.channel items=channels disabled=busy change=(do(value) channel(value))>
					<p.autosave>
						<outpost-icon name="check-circle">
						<span> t('Изменения сохраняются автоматически')
				<section.outpost-card.transfer-card>
					<header>
						<span.transfer-mark><outpost-icon name="cloud-arrow-up">
						<div.transfer-copy>
							<h2> t('Перенос данных')
							<small> t('backup.card.subtitle')
					<button.outpost-button.small type="button" @click=backup>
						<outpost-icon name="download-simple">
						<span> t('backup.action')
					<section.transfer-guide>
						<h3> t('transfer.title')
						<ol.transfer-steps>
							<li>
								<span> '1'
								<div.step-copy>
									<strong> t('transfer.step.install')
									<small> t('transfer.step.install_hint')
							<li>
								<span> '2'
								<div.step-copy>
									<strong> t('transfer.step.domain')
									<small.domain-hint>
										<span> t('transfer.step.domain_hint_before')
										<button.dns-record type="button" aria-label=t('transfer.address_value', {domain: store.data.system.domain})>
											<span> t('transfer.address')
											<span.address-tooltip.technical role="tooltip"> store.data.system.domain
										<span> t('transfer.step.domain_hint_after')
							<li>
								<span> '3'
								<div.step-copy>
									<strong> t('transfer.step.restore')
									<small> t('transfer.step.restore_hint')
						<div.transfer-result>
							<outpost-icon name="check-circle">
							<span> t('transfer.links')

	css self
		maw:1100px mx:auto c:var(--outpost-text)
		.settings-header small d:block mb:14px c:var(--outpost-brand) fs:12px fw:750 ls:.1em tt:uppercase
		.settings-header h1 c:var(--outpost-navy) fs:36px lh:1.2 ls:-.02em
		.settings-header p mt:12px c:var(--outpost-muted) fs:18px
		.settings-layout d:grid g:18px mt:24px
		.system-strip d:grid gtc:minmax(0,.75fr) minmax(0,1.4fr) minmax(260px,.85fr) px:18px
		.system-item mih:112px d:grid gtc:42px minmax(0,1fr) ai:center g:13px px:18px
		.system-item + .system-item border-inline-start:1px solid var(--outpost-line)
		.system-item.address px:26px
		.system-mark s:42px d:grid ja:center rd:10px bgc:var(--outpost-success-soft) c:var(--outpost-success) fs:20px
		.system-item.warning .system-mark bgc:color-mix(in srgb, var(--outpost-warning) 10%, var(--outpost-white)) c:var(--outpost-warning)
		.system-item.address .system-mark, .system-item.version .system-mark bgc:var(--outpost-auth-start) c:var(--outpost-brand)
		.version .system-mark pos:relative
		.version .system-mark .notice pos:absolute t:-3px inset-inline-end:-3px s:10px rd:full bd:2px solid var(--outpost-white) bgc:var(--outpost-danger)
		.system-copy miw:0
		.system-copy > small, .system-copy > strong, .system-copy > span d:block
		.system-copy > small c:var(--outpost-muted) fs:10px
		.system-copy > strong mt:3px c:var(--outpost-navy) fs:14px fw:700
		.system-copy > span mt:3px c:var(--outpost-muted) fs:11px lh:1.35 of:hidden text-overflow:ellipsis white-space:nowrap
		.certificate .system-copy > strong c:var(--outpost-success)
		.warning .system-copy > strong c:var(--outpost-warning)
		.system-value miw:0 d:flex ai:center g:7px mt:3px
		.system-value strong miw:0 of:hidden text-overflow:ellipsis white-space:nowrap c:var(--outpost-navy) fs:15px fw:700
		.address .system-value strong c:var(--outpost-brand)
		.system-action fl:0 0 auto d:inline-flex ai:center g:5px p:1px 0 bd:0 bgc:transparent c:var(--outpost-brand) fs:11px fw:650 lh:1.2 white-space:nowrap
		.system-action c@hover:var(--outpost-brand-dark)
		.system-action@hover span td:underline
		.system-action outpost-icon s:12px d:inline-grid ja:center fs:12px
		.system-action outpost-icon.checking animation:spin 1s linear infinite
		.system-copy > .install mt:3px
		.system-copy > .update-error c:var(--outpost-danger) white-space:normal overflow-wrap:anywhere
		.content-grid d:grid gtc:minmax(0,2.15fr) minmax(260px,.85fr) ai:stretch g:18px
		.settings-card px:24px
		.settings-card > h2 pt:22px pb:14px c:var(--outpost-navy) fs:17px fw:750
		.setting-row mih:88px d:grid gtc:44px minmax(0,1fr) minmax(230px,300px) ai:center g:16px border-top:1px solid var(--outpost-line)
		.setting-mark s:42px d:grid ja:center rd:11px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:20px
		.setting-copy strong, .setting-copy small d:block
		.setting-copy strong fs:14px fw:700
		.setting-copy small mt:4px c:var(--outpost-muted) fs:11px lh:1.4
		.autosave d:flex ai:center g:7px mih:46px border-top:1px solid var(--outpost-line) c:var(--outpost-muted) fs:11px
		.autosave outpost-icon c:var(--outpost-success) fs:15px
		.transfer-card d:flex fld:column p:24px bgc:color-mix(in srgb, var(--outpost-success) 3%, var(--outpost-white))
		.transfer-card header d:grid gtc:42px minmax(0,1fr) ai:start g:13px
		.transfer-card h2 c:var(--outpost-navy) fs:17px fw:750
		.transfer-mark s:42px d:grid ja:center rd:10px bgc:var(--outpost-success-soft) c:var(--outpost-success) fs:20px
		.transfer-copy small d:block mt:4px c:var(--outpost-muted) fs:10px lh:1.4
		.transfer-card > .outpost-button w:100% h:40px mt:16px px:12px fs:12px
		.transfer-guide fl:1 d:flex fld:column mt:18px pt:16px border-top:1px solid var(--outpost-line)
		.transfer-guide h3 c:var(--outpost-navy) fs:13px fw:750 lh:1.4
		.transfer-steps d:grid g:0 mt:7px p:0 list-style:none
		.transfer-steps li d:grid gtc:26px minmax(0,1fr) ai:start g:9px py:8px border-bottom:1px solid var(--outpost-line)
		.transfer-steps li@last-child border-bottom:0
		.transfer-steps li > span s:26px d:grid ja:center rd:full bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:10px fw:750
		.step-copy miw:0 pt:1px
		.step-copy > strong, .step-copy > small d:block
		.step-copy > strong c:var(--outpost-text) fs:11px fw:700 lh:1.35
		.step-copy > small mt:3px c:var(--outpost-muted) fs:9px fw:500 lh:1.4
		.step-copy > small.domain-hint d:block
		.dns-record pos:relative d:inline-flex mx:3px p:0 bd:0 border-bottom:1px dotted var(--outpost-brand) bgc:transparent c:var(--outpost-brand) ff:inherit fs:inherit fw:inherit lh:inherit cursor:pointer
		.dns-record@hover c:var(--outpost-brand-dark)
		.dns-record@focus-visible ol:2px solid var(--outpost-brand-soft) olo:2px rd:3px
		.address-tooltip pos:absolute b:calc(100% + 7px) inset-inline-start:0 zi:10 w:max-content maw:220px p:6px 8px rd:6px bgc:var(--outpost-navy) c:white fs:9px fw:600 lh:1.3 white-space:normal overflow-wrap:anywhere o:0 pe:none transform:translateY(3px) tween:opacity 140ms ease, transform 140ms ease
		.dns-record@hover .address-tooltip, .dns-record@focus-visible .address-tooltip o:1 transform:translateY(0)
		.transfer-result d:grid gtc:24px minmax(0,1fr) ai:center g:8px mt:auto p:10px rd:9px bgc:var(--outpost-success-soft) c:var(--outpost-text) fs:10px fw:650 lh:1.4
		.transfer-result outpost-icon s:24px d:grid ja:center rd:full bgc:white c:var(--outpost-success) fs:15px
		@media(max-width: 1280px)
			.system-strip gtc:1fr px:18px
			.system-item px:0
			.system-item + .system-item border-inline-start:0 border-top:1px solid var(--outpost-line)
			.content-grid gtc:1fr
		@media(max-width: 680px)
			.settings-header h1 fs:31px
			.settings-header p fs:16px
			.settings-card px:18px
			.setting-row gtc:42px minmax(0,1fr); py:16px
			.setting-row outpost-settings-select grid-column:2
			.transfer-card p:20px 18px
