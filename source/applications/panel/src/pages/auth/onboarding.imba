import {language, t} from '../../locales/i18n.imba'
import {fmt, webauthn} from '../../context.imba'
import {adminBase} from '../../store.imba'

tag outpost-onboarding
	store = null
	step = 0
	direction = 1
	intent = ''
	archive = null
	password = ''
	timezone = Intl.DateTimeFormat!.resolvedOptions!.timeZone or 'UTC'
	busy = false
	restarting = false
	active = true
	message = null
	preview = false
	claimToken = ''
	recoveryToken = ''

	def mount
		active = true

	def unmount
		active = false

	def setup
		const params = new URLSearchParams(window.location.search)
		const mode = params.get('preview')
		preview = mode == 'setup' or mode == 'restore'
		claimToken = params.get('claim') or ''
		recoveryToken = params.get('recovery') or ''
		if params.has('claim') or params.has('recovery')
			params.delete('claim')
			params.delete('recovery')
			const query = params.toString!
			const next = "{window.location.pathname}{query ? "?{query}" : ''}{window.location.hash}"
			window.history.replaceState(window.history.state, '', next)
		if mode == 'restore'
			intent = 'restore'
			step = 1
		elif recoveryToken
			intent = 'new'
			step = 1

	get encrypted? do archive and archive.name.toLowerCase!.endsWith('.age')
	get oversized? do archive and archive.size > 256 * 1024 * 1024
	get passwordBytes do new window.TextEncoder!.encode(password).length
	get ready? do archive and !oversized? and (!encrypted? or (passwordBytes >= 12 and passwordBytes <= 200))
	get detail do archive ? fmt.bytes(archive.size) : t('restore.file_hint')

	def move next, vector
		return if recoveryToken and next == 0
		direction = vector
		step = next
		message = null

	def advance
		move step + 1, 1

	def select value
		intent = value
		move 1, 1

	def choose e
		archive = e.target.files[0] or null
		password = '' unless encrypted?
		message = null
		message = t('restore.too_large') if oversized?

	def restore
		return unless ready? and !busy
		busy = true
		message = null
		try
			if preview
				await new Promise do(resolve) window.setTimeout(resolve, 700)
				return unless active
				restarting = true
				await new Promise do(resolve) window.setTimeout(resolve, 900)
				return unless active
				move 2, 1
				return
			const claim = claimToken
			const body = new window.FormData
			body.append('archive', archive)
			body.append('claimToken', claim)
			body.append('passphrase', password) if encrypted?
			const headers = claim ? {'X-Outpost-Claim': claim} : {}
			const response = await window.fetch('/api/v1/setup/restore', {method: 'POST', headers: headers, body: body})
			return unless active
			unless response.ok
				let failure = t('restore.failed')
				try
					const payload = await response.json!
					return unless active
					failure = payload.message or failure
				catch
					return unless active
					failure = t('restore.too_large') if response.status == 413
				throw new Error(failure)
			restarting = true
			imba.commit!
			for attempt in [0 .. 89]
				await new Promise do(resolve) window.setTimeout(resolve, 1000)
				return unless active
				try
					const state = await window.fetch('/api/v1/auth/state', {cache: 'no-store'})
					return unless active
					if state.ok and (await state.json!).initialized
						return unless active
						window.location.assign("{adminBase!}/login")
						return
				catch
					return unless active
			throw new Error(t('restore.timeout'))
		catch issue
			if active
				message = issue.message
				restarting = false
		finally
			if active
				busy = false
				imba.commit!

	def back
		return if busy or recoveryToken
		move Math.max(0, step - 1), -1

	def create
		return if busy
		busy = true
		message = null
		try
			if preview
				await new Promise do(resolve) window.setTimeout(resolve, 650)
				return unless active
				move 2, 1
				return
			const body = {timezone: timezone, language: language!}
			body.claimToken = claimToken if claimToken
			body.recoveryToken = recoveryToken if recoveryToken
			const start = await store.api('POST', '/api/v1/auth/register/options', body, {redirectOn401: false})
			return unless active
			const credential = await window.navigator.credentials.create({publicKey: webauthn.decode(start.options)})
			return unless active
			throw new Error(t('Создание passkey отменено')) unless credential
			await store.api('POST', '/api/v1/auth/register/verify', {challengeId: start.challengeId, response: webauthn.json(credential)}, {redirectOn401: false})
			return unless active
			await store.enterDashboard!
		catch issue
			message = issue.message if active
		finally
			if active
				busy = false
				imba.commit!

	<self>
		<outpost-auth-shell mode="setup" store=store>
			<section.auth-panel.setup-panel .backwards=(direction < 0)>
				if step == 0
					<div.step [o@off:0 ease:340ms] ease>
						<span.panel-badge> t('onboarding.badge')
						<h1> t('onboarding.start.title')
						<p> t('onboarding.start.subtitle')
						<div.start-grid>
							<button.start-card type="button" @click=(do select('new'))>
								<span.start-icon><outpost-icon name="sparkle">
								<div.start-copy>
									<strong> t('onboarding.start.new')
									<small> t('onboarding.start.new_hint')
								<outpost-icon.arrow name="arrow-right">
							<button.start-card.restore type="button" @click=(do select('restore'))>
								<span.start-icon><outpost-icon name="cloud-arrow-down">
								<div.start-copy>
									<strong> t('onboarding.start.restore')
									<small> t('onboarding.start.restore_hint')
								<outpost-icon.arrow name="arrow-right">
				elif step == 1 and intent == 'restore'
					<form.step [o@off:0 ease:340ms] ease @submit.prevent=restore>
						<div.progress>
							<span> t('restore.progress')
							<div.dots>
								<i.active>
								<i.active>
						<button.back type="button" disabled=busy @click=(do move(0, -1))>
							<outpost-icon name="arrow-left">
							<span> t('onboarding.back')
						<h1> t('restore.title')
						<p> t('restore.subtitle')
						<div.restore-domain>
							<outpost-icon name="link-simple">
							<div>
								<strong> t('restore.domain')
								<span> t('restore.domain_hint')
						<label.restore-file .selected=!!archive>
							<input type="file" accept=".age,.tar,application/octet-stream,application/x-tar" @change=choose>
							<span.file-icon><outpost-icon name=(archive ? 'file-check' : 'upload-simple')>
							<span.file-copy>
								<strong> archive ? archive.name : t('restore.file')
								<small> detail
							<span.file-action> t('restore.choose')
						if encrypted?
							<label.outpost-field.restore-password>
								<span> t('restore.password')
								<input type="password" bind=password autocomplete="current-password" placeholder=t('restore.password_hint')>
						if message
							<div.outpost-error> message
						if restarting
							<div.restore-status role="status">
								<outpost-icon name="spinner-gap">
								<div>
									<strong> t('restore.working')
									<span> t('restore.restarting')
						<button.outpost-button type="submit" disabled=(busy or !ready?)>
							<outpost-icon name=(busy ? 'spinner-gap' : 'cloud-arrow-down')>
							<span> busy ? t('restore.working') : t('restore.action')
						<small.bootstrap>
							<outpost-icon name="shield-check">
							<span> t('restore.login')
				elif step == 1
					<div.step [o@off:0 ease:340ms] ease>
						<div.progress>
							<span> t('onboarding.progress.passkey')
							<div.dots>
								<i.active>
								<i.active>
						unless recoveryToken
							<button.back type="button" disabled=busy @click=(do move(0, -1))>
								<outpost-icon name="arrow-left">
								<span> t('onboarding.back')
						<h1> t('onboarding.passkey.title')
						<p> t('onboarding.passkey.subtitle')
						<div.passkey-note>
							<outpost-icon name="device-mobile-camera">
							<div>
								<strong> t('onboarding.passkey.system')
								<span> t('onboarding.passkey.system_hint')
						if message
							<div.outpost-error> message
						<button.outpost-button disabled=busy @click=create>
							<outpost-icon name=(busy ? 'spinner-gap' : 'fingerprint')>
							<span> busy ? t('onboarding.passkey.wait') : t('onboarding.button')
						<small.bootstrap>
							<outpost-icon name="shield-check">
							<span> t('onboarding.secure')
				else
					<div.step [o@off:0 ease:340ms] ease>
						<span.panel-badge> t('Предпросмотр')
						<h1> intent == 'restore' ? t('restore.title') : t('Настройка доступа завершена')
						<p> intent == 'restore' ? t('restore.restarting') : t('В preview-режиме passkey не создавался, а данные владельца не записывались.')
						<button.outpost-button @click=(do move(0, -1))>
							<outpost-icon name="arrow-counter-clockwise">
							<span> t('Начать сначала')

	css self
		.auth-panel pos:relative w:min(520px, 100%) mih:560px
		.step w:100% mih:560px d:flex fld:column jc:center tween:opacity 240ms ease-out, transform 340ms cubic-bezier(.22,1,.36,1)
		.step@enter o:0; transform:translateX(calc(36px * var(--inline-dir, 1)))
		.step@leave pos:absolute t:0 inset-inline-start:0 o:0; transform:translateX(calc(-36px * var(--inline-dir, 1)))
		.auth-panel.backwards .step@enter transform:translateX(calc(-36px * var(--inline-dir, 1)))
		.auth-panel.backwards .step@leave transform:translateX(calc(36px * var(--inline-dir, 1)))
		.step > .panel-badge d:block mb:24px c:var(--outpost-brand) fs:12px fw:750 ls:.08em tt:uppercase
		h1 c:var(--outpost-navy) fs:36px lh:1.15 ls:-.025em
		.step > p mt:14px c:var(--outpost-muted) fs:16px lh:1.6
		.start-grid d:grid g:12px mt:28px
		.start-card pos:relative w:100% d:grid gtc:48px minmax(0,1fr) 20px ai:center g:14px p:17px bd:1px solid var(--outpost-line) rd:14px bgc:white ta:start tween:border-color 160ms ease, background-color 160ms ease, transform 160ms ease
		.start-card@hover border-color:#B8D0F9 bgc:var(--outpost-soft); transform:translateY(-1px)
		.start-card .start-icon s:46px d:grid ja:center rd:12px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:22px
		.start-card.restore .start-icon bgc:var(--outpost-success-soft) c:var(--outpost-success)
		.start-copy miw:0
		.start-card strong, .start-card small d:block
		.start-card strong c:var(--outpost-text) fs:15px
		.start-card small mt:5px c:var(--outpost-muted) fs:12px lh:1.4
		.start-card .arrow c:var(--outpost-brand) fs:17px
		.restore-domain d:grid gtc:36px minmax(0,1fr) ai:start g:11px mt:24px p:13px rd:11px bgc:var(--outpost-success-soft)
		.restore-domain > outpost-icon s:36px d:grid ja:center rd:10px bgc:white c:var(--outpost-success) fs:18px
		.restore-domain strong, .restore-domain span d:block
		.restore-domain strong c:var(--outpost-text) fs:13px
		.restore-domain span mt:4px c:var(--outpost-muted) fs:11px lh:1.45
		.restore-file pos:relative d:grid gtc:42px minmax(0,1fr) auto ai:center g:12px mt:17px p:14px bd:1px dashed var(--outpost-line) rd:12px bgc:white cursor:pointer tween:border-color 160ms ease, background-color 160ms ease
		.restore-file@hover, .restore-file.selected border-color:#9DBDF0 bgc:var(--outpost-soft)
		.restore-file input pos:absolute o:0 pe:none
		.file-icon s:42px d:grid ja:center rd:10px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:20px
		.file-copy miw:0
		.file-copy strong, .file-copy small d:block of:hidden text-overflow:ellipsis white-space:nowrap
		.file-copy strong c:var(--outpost-text) fs:13px
		.file-copy small mt:4px c:var(--outpost-muted) fs:11px
		.file-action p:7px 9px rd:8px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:10px fw:700 white-space:nowrap
		.restore-password mt:15px
		.restore-status d:grid gtc:28px minmax(0,1fr) ai:start g:10px mt:16px p:12px rd:10px bgc:var(--outpost-soft)
		.restore-status > outpost-icon mt:2px c:var(--outpost-brand) fs:20px animation:spin 1s linear infinite
		.restore-status strong, .restore-status span d:block
		.restore-status strong fs:12px
		.restore-status span mt:4px c:var(--outpost-muted) fs:11px lh:1.4
		.setup-points d:grid g:17px mt:27px p:0 list-style:none
		.setup-points li d:grid gtc:30px 1fr ai:start g:12px
		.setup-points outpost-icon s:30px d:grid ja:center rd:full bgc:var(--outpost-success-soft) c:var(--outpost-success) fs:16px
		.setup-points strong, .setup-points span d:block
		.setup-points strong c:var(--outpost-text) fs:14px
		.setup-points span mt:4px c:var(--outpost-muted) fs:12px lh:1.45
		.step > .outpost-button w:100% mt:30px
		.bootstrap d:flex ai:center jc:center g:8px mt:17px c:var(--outpost-muted) fs:12px lh:1.45 ta:center
		.bootstrap outpost-icon c:var(--outpost-success) fs:15px
		.progress d:flex ai:center jc:space-between mb:24px c:var(--outpost-brand) fs:12px fw:750
		.dots d:flex g:6px
		.dots i s:7px rd:full bgc:var(--outpost-line)
		.dots i.active w:22px bgc:var(--outpost-brand)
		.back d:flex ai:center g:7px mb:22px p:0 bd:0 bgc:transparent c:var(--outpost-muted) fs:13px
		.back@hover c:var(--outpost-brand)
		.passkey-note d:grid gtc:38px 1fr ai:start g:13px mt:27px p:16px rd:12px bgc:var(--outpost-soft)
		.passkey-note > outpost-icon s:38px d:grid ja:center rd:10px bgc:white c:var(--outpost-brand) fs:20px
		.passkey-note strong, .passkey-note span d:block
		.passkey-note strong c:var(--outpost-text) fs:14px
		.passkey-note span mt:5px c:var(--outpost-muted) fs:12px lh:1.45
		.step > .outpost-error mt:20px
		.step > .outpost-button outpost-icon.ph-spinner-gap animation:spin 1s linear infinite
		@media(max-width: 560px)
			h1 fs:30px
