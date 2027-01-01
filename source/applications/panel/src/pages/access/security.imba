import {intl, t} from '../../locales/i18n.imba'
import {currentTimezone, dateFormat, dayKey, previousDayKey, webauthn} from '../../context.imba'
import './mcp.imba'

const calendar = do(value, zone = currentTimezone!)
	dateFormat({day: 'numeric', month: 'long', year: 'numeric'}, zone).format(value)

tag outpost-access
	store = null
	busy = null
	error = null
	dismissed = []
	inviteName = ''
	inviteUrl = null
	inviteMessage = null

	get raw do store.security or {passkeys: [], sessions: [], tokens: []}

	get passkeys
		const items = if raw.passkeys.length or !store.data.auth.demo then raw.passkeys else [
			{id: 'demo-touch', label: 'MacBook Pro', browser: 'Safari', backedUp: true, createdAt: new Date(Date.now! - 5 * 86400000).toISOString!, lastUsedAt: new Date(Date.now! - 38 * 60000).toISOString!, demo: true}
			{id: 'demo-phone', label: 'iPhone', browser: 'iOS', backedUp: true, createdAt: new Date(Date.now! - 14 * 86400000).toISOString!, lastUsedAt: new Date(Date.now! - 12 * 3600000).toISOString!, demo: true}
		]
		items.filter do(item) !dismissed.includes(item.id)

	get sessions
		const items = if raw.sessions.length or !store.data.auth.demo then raw.sessions else [
			{id: 'demo-current', current: true, userAgent: 'Safari Mac', createdAt: new Date(Date.now! - 12 * 86400000).toISOString!, lastSeenAt: new Date!.toISOString!, demo: true}
			{id: 'demo-phone-session', current: false, userAgent: 'Safari iPhone', createdAt: new Date(Date.now! - 9 * 86400000).toISOString!, lastSeenAt: new Date(Date.now! - 12 * 3600000).toISOString!, demo: true}
			{id: 'demo-tablet-session', current: false, userAgent: 'Safari iPad', createdAt: new Date(Date.now! - 7 * 86400000).toISOString!, lastSeenAt: new Date(Date.now! - 31 * 3600000).toISOString!, demo: true}
		]
		items.filter do(item) !dismissed.includes(item.id)

	get tokens
		const items = if raw.tokens.length or !store.data.auth.demo then raw.tokens else [
			{id: 'demo-codex-8K2F', name: 'Codex MCP', scopes: ['status:read', 'connections:read', 'routes:write'], created_at: new Date(Date.now! - 10 * 86400000).toISOString!, last_used_at: new Date(Date.now! - 2 * 3600000).toISOString!, demo: true}
			{id: 'demo-monitor-3M7A', name: t('Мониторинг'), scopes: ['status:read', 'traffic:read'], created_at: new Date(Date.now! - 18 * 86400000).toISOString!, last_used_at: new Date(Date.now! - 26 * 3600000).toISOString!, demo: true}
		]
		items.filter do(item) !dismissed.includes(item.id)

	get invitations do raw.invitations or []

	get ownerTimezone
		(store and store.data and store.data.auth and store.data.auth.owner and store.data.auth.owner.timezone) or currentTimezone!

	def stamp value
		return t('никогда') unless value
		const zone = ownerTimezone
		const date = new Date(value)
		const today = new Date
		const key = dayKey(date, zone)
		const time = dateFormat({hour: '2-digit', minute: '2-digit'}, zone).format(date)
		return t('сегодня, {time}', {time: time}) if key == dayKey(today, zone)
		return t('вчера, {time}', {time: time}) if key == previousDayKey(today, zone)
		dateFormat({day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'}, zone).format(date)

	def credential item
		const name = item.label or (item.backedUp ? t('Связка ключей') : 'Passkey')
		const platform = item.browser or (item.deviceType == 'multiDevice' ? t('Синхронизирован') : t('Это устройство'))
		{name: name, detail: t('{platform} · добавлен {date}', {platform: platform, date: calendar(new Date(item.createdAt), ownerTimezone)})}

	def client item
		const source = item.userAgent or ''
		const name = if source.includes('iPad')
			'iPad'
		elif source.includes('iPhone')
			'iPhone'
		elif source.includes('Android')
			'Android'
		elif source.includes('Windows')
			'Windows'
		elif source.includes('CrOS')
			'ChromeOS'
		elif source.includes('Linux')
			'Linux'
		elif source.includes('Mac')
			item.current ? t('Этот Mac') : 'Mac'
		else
			item.current ? t('Это устройство') : t('Другой')
		const browser = if source.includes('Edg/') or source.includes('Edge')
			'Edge'
		elif source.includes('OPR/') or source.includes('Opera')
			'Opera'
		elif source.includes('Firefox')
			'Firefox'
		elif source.includes('Chrome') or source.includes('CriOS')
			'Chrome'
		elif source.includes('Safari')
			'Safari'
		else
			''
		const detail = browser ? "{browser} · {stamp(item.lastSeenAt)}" : stamp(item.lastSeenAt)
		{name: name, detail: detail}

	def device item
		const source = "{item.label or ''} {item.browser or ''} {item.userAgent or ''}".toLowerCase!
		return 'tablet' if source.includes('ipad') or source.includes('tablet')
		return 'phone' if source.includes('iphone') or source.includes('android') or source.includes('mobile')
		return 'computer' if source.includes('mac') or source.includes('windows') or source.includes('linux') or source.includes('laptop')
		'other'

	def scope item
		item.scopes.some(do(value) !value.endsWith(':read')) ? t('Управление') : t('Только чтение')

	def passkey
		store.selected = {mode: 'choice'}
		store.open('passkey')

	def invite
		return if busy
		busy = 'invitation'
		inviteMessage = null
		try
			if store.data.auth.demo
				inviteMessage = t('invite.demo')
				return
			const issued = await store.api('POST', '/api/v1/invitations', {name: inviteName})
			inviteUrl = issued.url
			inviteName = ''
			await store.secure!
		catch issue
			inviteMessage = issue.message
		finally
			busy = null
			imba.commit!

	def copy
		return unless inviteUrl
		try
			await window.navigator.clipboard.writeText(inviteUrl)
			inviteMessage = t('invite.copied')
		catch issue
			inviteMessage = issue.message
		imba.commit!

	def cancel item
		return if busy
		busy = item.id
		inviteMessage = null
		try
			await store.api('DELETE', "/api/v1/invitations/{item.id}")
			await store.secure!
			inviteUrl = null
		catch issue
			inviteMessage = issue.message
		finally
			busy = null
			imba.commit!

	def finish
		return if busy or sessions.length < 2
		return unless window.confirm(t('security.sessions.end_others_confirm'))
		busy = 'sessions'
		error = null
		try
			if store.data.auth.demo
				for item in sessions when !item.current
					dismissed.push(item.id)
			else
				await store.api('DELETE', '/api/v1/sessions')
				await store.secure!
		catch issue
			error = issue.message
		finally
			busy = null
			imba.commit!

	def revoke kind, item
		return if busy or item.current or (kind == 'passkeys' and passkeys.length < 2)
		const message = if kind == 'passkeys'
			t('security.passkey_revoke_confirm', {name: credential(item).name})
		elif kind == 'sessions'
			t('security.session_revoke_confirm', {name: client(item).name})
		else
			t('security.token_revoke_confirm', {name: item.name})
		return unless window.confirm(message)
		busy = item.id
		error = null
		try
			if store.data.auth.demo or item.demo
				dismissed.push(item.id)
			else
				const url = kind == 'passkeys' ? "/api/v1/passkeys/{item.id}" : kind == 'sessions' ? "/api/v1/sessions/{item.id}" : "/api/v1/tokens/{item.id}"
				await store.api('DELETE', url)
				await store.secure!
		catch issue
			error = issue.message
		finally
			busy = null
			imba.commit!

	def logout
		error = null
		try
			await store.api('POST', '/api/v1/auth/logout', {}, {redirectOn401: false})
		catch
			null
		store.expire!

	<self>
		<header.access-header>
			<div>
				<small> t('Безопасность')
				<h1> t('Доступ')
				<p> t('Вход, активные сеансы и интеграции')
			<button.outpost-button.secondary.small.header-action type="button" @click=logout>
				<outpost-icon name="sign-out">
				<span> t('Выйти')
		if error
			<div.outpost-error role="alert" [mt:16px]> error
		<div.access-layout>
			<section.access-group>
				<div.subhead>
					<div>
						<h3> t('access.methods.title')
						<p> t('access.methods.subtitle')
					<button.outpost-button.secondary.small type="button" disabled=busy @click=passkey>
						<outpost-icon name="plus">
						<span> t('access.methods.add')
				<div.rows>
					for item in passkeys
						<div.access-row key=item.id>
							<outpost-device-glyph kind=device(item)>
							<div>
								<strong> credential(item).name
								<small> credential(item).detail
							<span.used> t('Использован {time}', {time: stamp(item.lastUsedAt)})
							<button.icon-button type="button" disabled=(busy or passkeys.length < 2) @click=(do revoke('passkeys', item)) aria-label=t('Отозвать passkey')><outpost-icon name="trash">
			<section.access-group>
				<div.subhead>
					<div>
						<h3> t('invite.manage')
						<p> t('invite.full_access')
				<form.invite-form @submit.prevent=invite>
					<input type="text" bind=inviteName maxlength="80" required placeholder=t('invite.name') aria-label=t('invite.name')>
					<button.outpost-button.secondary.small type="submit" disabled=busy>
						<outpost-icon name="plus">
						<span> t('invite.create')
				if inviteUrl
					<div.invite-link>
						<input type="text" dir="ltr" value=inviteUrl readonly aria-label=t('invite.link')>
						<button.outpost-button.secondary.small type="button" @click=copy> t('invite.copy')
						<small> t('invite.once')
				if inviteMessage
					<p.invite-message role="status"> inviteMessage
				if invitations.length
					<div.rows>
						for item in invitations
							<div.access-row key=item.id>
								<span.invite-icon><outpost-icon name="envelope-simple">
								<div>
									<strong> item.name
									<small> t('invite.expires', {time: stamp(item.expiresAt)})
								<span.used> t('invite.pending')
								<button.icon-button type="button" disabled=busy @click=(do cancel(item)) aria-label=t('invite.revoke')><outpost-icon name="trash">
			<section.access-group>
				<div.subhead>
					<div>
						<h3> t('Активные сеансы')
						<p> t('Браузеры, в которых выполнен вход')
					if sessions.length > 1
						<button.outpost-button.secondary.small type="button" disabled=busy @click=finish> busy == 'sessions' ? t('Завершаем…') : t('Завершить остальные')
				<div.rows>
					for item in sessions
						<div.access-row.session key=item.id>
							<outpost-device-glyph kind=device(item)>
							<div>
								<strong> client(item).name
								<small> client(item).detail
							if item.current
								<span.current> t('Текущий')
							else
								<span.used> t('Активен {time}', {time: stamp(item.lastSeenAt)})
							<button.icon-button type="button" disabled=(busy or item.current) @click=(do revoke('sessions', item)) aria-label=t('Завершить сеанс')><outpost-icon name="sign-out">
			<section.access-group.tokens>
				<div.subhead>
					<div>
						<h3> 'API / MCP'
						<p> t('Токены для интеграций и автоматизации')
					<button.outpost-button.secondary.small type="button" @click=(do store.open('token'))>
						<outpost-icon name="plus">
						<span> t('Создать токен')
				<outpost-mcp-connection>
				if tokens.length
					<div.token-rows>
						for item in tokens
							<div.token-row key=item.id>
								<span.token-icon><outpost-icon name="brackets-curly">
								<div.token-copy>
									<strong> item.name
									<small> scope(item)
								<span.used> t('Активен {time}', {time: stamp(item.last_used_at or item.lastUsedAt)})
								<button.icon-button type="button" disabled=busy @click=(do revoke('tokens', item)) aria-label=t('Отозвать токен')><outpost-icon name="trash">
						<p.token-note>
							<outpost-icon name="lock-key">
							<span> t('Полное значение токена показывается только один раз')

	css self
		maw:1110px mx:auto c:var(--outpost-text)
		.access-header d:flex ai:start jc:space-between g:24px
		.access-header small d:block mb:14px c:var(--outpost-brand) fs:12px fw:750 ls:.1em tt:uppercase
		.access-header h1 c:var(--outpost-navy) fs:36px lh:1.2 ls:-.02em
		.access-header p mt:12px c:var(--outpost-muted) fs:18px
		.access-layout d:grid g:14px mt:24px
		.access-group p:12px rd:12px bgc:var(--outpost-soft)
		.subhead d:flex ai:center jc:space-between g:18px px:2px
		.subhead h3 fs:15px
		.subhead p mt:4px c:var(--outpost-muted) fs:12px
		.rows d:grid g:6px mt:10px
		.access-row mih:64px d:grid gtc:42px minmax(0, 1fr) 180px 34px ai:center g:12px px:10px rd:9px bgc:var(--outpost-white)
		.access-row > outpost-device-glyph s:38px
		.invite-icon s:38px d:grid ja:center rd:9px bgc:var(--outpost-auth-start) c:var(--outpost-brand)
		.invite-form d:flex g:10px mt:14px
		.invite-form input, .invite-link input fl:1 min-width:0 p:10px 12px bd:1px solid var(--outpost-line) rd:8px bgc:white c:var(--outpost-text) fs:13px
		.invite-form button fl:0 0 auto
		.invite-link d:flex flex-wrap:wrap g:9px mt:12px
		.invite-link small w:100% c:var(--outpost-muted) fs:11px
		.invite-message mt:10px c:var(--outpost-brand) fs:12px
		.access-row strong, .access-row small d:block
		.access-row strong fs:13px
		.access-row small mt:3px c:var(--outpost-muted) fs:11px
		.used c:var(--outpost-muted) fs:11px ta:end
		.current justify-self:end px:8px py:3px rd:999px bgc:var(--outpost-success-soft) c:var(--outpost-success) fs:10px
		.icon-button s:32px bc:transparent rd:8px bgc:transparent
			&:not(:disabled)@hover bgc:var(--outpost-soft) c:var(--outpost-brand)
		.icon-button .ph fs:16px
		.notice mt:12px c:var(--outpost-muted) fs:12px ta:center
		.token-row w:100% d:grid gtc:42px minmax(0, 1fr) 180px 32px ai:center g:12px box-sizing:border-box
		.token-rows d:grid g:6px mt:10px
		.token-row mih:64px px:10px rd:9px bgc:var(--outpost-white) fs:11px
		.token-icon s:38px d:grid ja:center rd:10px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:19px
		.token-copy strong, .token-copy small d:block
		.token-copy strong fs:13px
		.token-copy small mt:3px c:var(--outpost-muted) fs:11px
		.token-row span c:var(--outpost-muted)
		.token-row .token-icon c:var(--outpost-brand)
		.token-copy, .token-row strong of:hidden text-overflow:ellipsis white-space:nowrap
		.token-note d:flex ai:center g:7px mt:8px px:2px c:var(--outpost-muted) fs:11px
		.token-note outpost-icon fs:15px
		@media(max-width: 620px)
			.access-header h1 fs:31px
			.access-header p fs:16px
			.access-layout mt:20px
			.subhead ai:start fld:column
			.access-row gtc:42px minmax(0, 1fr) 32px
			.used d:none
			.current grid-column:2; justify-self:start
			.token-row gtc:42px minmax(0, 1fr) 32px; py:10px

tag outpost-passkey-modal
	store = null
	busy = false
	message = null

	get guided? do store.selected and store.selected.mode == 'device'
	get title do guided? ? t('passkey.device.title') : t('passkey.add.title')
	get hint do guided? ? t('passkey.device.hint') : t('passkey.add.hint')
	get action do guided? ? t('passkey.device.action') : t('passkey.add.action')

	def add
		return if busy
		busy = true
		store.hold = true
		message = null
		try
			const owner = store.data.auth.owner
			const start = await store.api('POST', '/api/v1/auth/register/options', {timezone: owner.timezone})
			const options = webauthn.decode(start.options)
			if guided?
				options.authenticatorSelection = {...(options.authenticatorSelection or {}), authenticatorAttachment: 'platform'}
			const credential = await window.navigator.credentials.create({publicKey: options})
			throw new Error(t('Создание passkey отменено')) unless credential
			await store.api('POST', '/api/v1/auth/register/verify', {challengeId: start.challengeId, response: webauthn.json(credential)})
			await store.secure!
			store.hold = false
			store.close!
		catch issue
			message = issue.message
		finally
			store.hold = false
			busy = false
			imba.commit!

	<self.outpost-modal-backdrop role="dialog" aria-modal="true" aria-label=title tabindex="-1" @click.self=store.close>
		<div.outpost-modal.passkey-modal>
			<header.outpost-modal-header>
				<span.outpost-modal-mark><outpost-icon name=(guided? ? 'device-mobile-camera' : 'key')>
				<div>
					<h2> title
					<p> hint
				<button.outpost-modal-close type="button" disabled=busy @click=store.close aria-label=t('action.close')><outpost-icon name="x">
			<div.outpost-modal-body>
				if guided?
					<div.device-prompt>
						<outpost-icon.passkey-device-icon name="fingerprint">
						<p> t('passkey.device.detail')
				else
					<div.passkey-options>
						<div>
							<outpost-icon.passkey-option-icon name="fingerprint">
							<span>
								<strong> t('passkey.add.current')
								<small> t('passkey.add.current_hint')
						<div>
							<outpost-icon.passkey-option-icon name="devices">
							<span>
								<strong> t('passkey.add.other')
								<small> t('passkey.add.other_hint')
					<div.owner-warning>
						<outpost-icon.passkey-warning-icon name="warning-circle">
						<span> t('passkey.add.warning')
				if message
					<div.outpost-error role="alert"> message
			<footer.outpost-modal-footer>
				<div.modal-actions>
					<button.outpost-button.quiet type="button" disabled=busy @click=store.close> t('action.cancel')
					<button.outpost-button type="button" disabled=busy @click=add>
						<outpost-icon name=(busy ? 'spinner-gap' : 'fingerprint')>
						<span> busy ? t('passkey.add.wait') : action

	css self
		.passkey-modal w:min(620px,100%)
		.device-prompt d:grid gtc:48px minmax(0,1fr) ai:center g:14px p:16px rd:12px bgc:var(--outpost-soft)
		.passkey-device-icon s:48px d:grid ja:center rd:12px bgc:var(--outpost-white) c:var(--outpost-brand) fs:24px lh:1
		.device-prompt p c:var(--outpost-text) fs:13px lh:1.55
		.passkey-options d:grid g:10px
		.passkey-options > div d:grid gtc:48px minmax(0,1fr) ai:center g:14px p:14px bd:1px solid var(--outpost-line) rd:11px
		.passkey-option-icon s:48px d:grid ja:center rd:12px bgc:var(--outpost-soft) c:var(--outpost-brand) fs:24px lh:1
		.passkey-options strong, .passkey-options small d:block
		.passkey-options strong c:var(--outpost-text) fs:13px
		.passkey-options small mt:4px c:var(--outpost-muted) fs:12px lh:1.45
		.owner-warning d:flex ai:center g:10px mt:14px p:11px 13px rd:10px bgc:var(--outpost-warning-soft) c:var(--outpost-text) fs:12px lh:1.45
		.passkey-warning-icon s:18px d:grid ja:center fl:0 0 auto c:var(--outpost-warning) fs:18px lh:1
		.outpost-error mt:14px
		.outpost-modal-footer outpost-icon.ph-spinner-gap animation:spin 1s linear infinite
