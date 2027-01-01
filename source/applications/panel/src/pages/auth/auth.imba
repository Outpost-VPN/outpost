import {language, languages, setLanguage, t} from '../../locales/i18n.imba'
import {webauthn} from '../../context.imba'
import {adminBase} from '../../store.imba'
import './setup-wizard.imba'
import './onboarding.imba'

tag outpost-language-switcher
	store = null
	mode = null

	def choose value
		await setLanguage(value)
		const url = new URL(window.location.href)
		url.searchParams.set('lang', value)
		window.history.replaceState({}, '', url)
		if mode == 'preflight'
			window.document.title = "Outpost · {t('title.setup')}"
		elif store
			store.title!

	<self aria-label="Language">
		for item in languages
			<button type="button" lang=item.id .active=(language! == item.id) aria-pressed=(language! == item.id) @click=(do choose(item.id))> item.label

	css self
		pos:fixed t:18px inset-inline-end:22px zi:100 d:flex g:4px p:4px rd:10px bgc:white/88 bdf:blur(8px) bxs:0 8px 24px black/8 direction:ltr
		button p:7px 9px bd:0 rd:7px bgc:transparent c:var(--outpost-muted) fs:11px fw:650 white-space:nowrap
		button@hover bgc:var(--outpost-soft) c:var(--outpost-brand)
		button.active bgc:var(--outpost-auth-start) c:var(--outpost-brand)
		@media(max-width: 560px)
			t:12px inset-inline:12px jc:center
			button p:6px 7px fs:10px

tag outpost-auth-shell
	mode = 'setup'
	store = null
	copied = false

	get story
		if mode == 'preflight'
			return {
				badge: t('setup.story.badge')
				title: t('setup.story.title')
				subtitle: t('setup.story.subtitle')
				points: [
					{icon: 'activity', text: t('setup.story.running')}
					{icon: 'shield-check', text: t('setup.story.secure')}
					{icon: 'browser', text: t('setup.story.browser')}
				]
			}
		const prefix = mode == 'setup' ? 'onboarding' : 'auth'
		const points = [
			{icon: 'browser', text: t('auth.story.web')}
			{icon: 'plugs-connected', text: t('auth.story.protocols')}
			{icon: 'device-mobile', text: t('auth.story.clients')}
			{icon: 'arrows-clockwise', text: t('onboarding.story.updates')}
			{icon: 'lightning', text: t('auth.story.speed')}
			{icon: 'arrows-left-right', text: t('auth.story.transfer')}
			{icon: 'fingerprint-simple', text: t('onboarding.story.device')}
		]
		{
			badge: t("{prefix}.story.badge")
			title: t("{prefix}.story.title")
			subtitle: t("{prefix}.story.subtitle")
			points: points
		}

	def copy
		try
			const root = window.location.pathname.split('/').filter(Boolean)[0] or 'admin'
			await window.navigator.clipboard.writeText("{window.location.origin}/{root}/")
			copied = true
		catch
			copied = false
		imba.commit!

	<self .preflight=(mode == 'preflight')>
		<outpost-language-switcher store=store mode=mode>
		<aside>
			<outpost-logo>
			<div.story>
				<span.eyebrow> story.badge
				<h2> story.title
				<p> story.subtitle
				<ul>
					for point in story.points
						<li>
							<outpost-icon name=point.icon>
							<span> point.text
			<div.host>
				<outpost-icon name="globe-hemisphere-west">
				<div>
					<small> copied ? t('auth.host.copied') : (mode == 'preflight' ? t('setup.host') : t('auth.host'))
					<span.technical> window.location.host
				<button.copy type="button" @click=copy aria-label=(copied ? t('auth.host.copied') : t('auth.host.copy')) title=(copied ? t('auth.host.copied') : t('auth.host.copy'))>
					<outpost-icon name=(copied ? 'check' : 'copy')>
		<main>
			<slot>

	css self
		mih:100vh d:grid gtc:minmax(340px, .86fr) minmax(0, 1.34fr) bgc:white
		aside
			d:flex fld:column p:clamp(36px, 5vw, 72px) bg:linear-gradient(145deg, var(--outpost-auth-start), var(--outpost-auth-end))
			outpost-logo margin-bottom:clamp(72px, 13vh, 140px)
			.story maw:480px
			.eyebrow d:block mb:20px c:var(--outpost-brand) fs:12px fw:750 ls:.09em tt:uppercase
			h2 c:var(--outpost-navy) fs:clamp(32px, 3.4vw, 50px) lh:1.08 ls:-.035em
			p mt:24px c:var(--outpost-muted) fs:17px lh:1.65
			ul d:grid g:16px mt:36px p:0 list-style:none
			li d:flex ai:center g:12px c:var(--outpost-text) fs:15px fw:650
			li outpost-icon s:34px d:grid ja:center rd:10px bgc:white c:var(--outpost-brand) fs:18px bxs:0 8px 24px black/6
			.host d:flex ai:center g:11px mt:auto pt:48px c:var(--outpost-muted)
			.host outpost-icon c:var(--outpost-success) fs:19px
			.host > div fl:1 min-width:0
			.host small, .host span d:block
			.host small mb:3px fs:10px fw:750 ls:.06em tt:uppercase
			.host span fs:13px
			.host .copy s:36px d:grid ja:center margin-inline-start:auto bd:1px solid var(--outpost-line) rd:10px bgc:white c:var(--outpost-brand)
			.host .copy outpost-icon c:inherit fs:17px
			.host .copy@hover bgc:var(--outpost-auth-start)
		main d:grid place-items:center p:clamp(28px, 6vw, 84px)
		&.preflight main p:32px clamp(28px, 6vw, 84px)
		@media(max-width: 820px)
			gtc:1fr gtr:auto 1fr
			aside p:24px 22px
			aside outpost-logo m:0
			aside .story, aside .host d:none
			main p:44px 20px 56px place-items:center

tag outpost-login
	store = null
	busy = false
	message = null

	def mount
		return if new URLSearchParams(window.location.search).has('lang')
		try
			const state = await store.api('GET', '/api/v1/auth/state', undefined, {redirectOn401: false})
			await setLanguage(state.owner.language) if state.owner and state.owner.language
			store.title!
		catch
			null

	def login
		busy = true
		message = null
		try
			const start = await store.api('POST', '/api/v1/auth/login/options', {}, {redirectOn401: false})
			const credential = await window.navigator.credentials.get({publicKey: webauthn.decode(start.options)})
			throw new Error(t('Вход отменён')) unless credential
			const remote = credential.authenticatorAttachment == 'cross-platform'
			await store.api('POST', '/api/v1/auth/login/verify', {challengeId: start.challengeId, response: webauthn.json(credential)}, {redirectOn401: false})
			await store.enterDashboard!
			if remote and store.data
				store.selected = {mode: 'device'}
				store.open('passkey')
		catch issue
			message = issue.message
		finally
			busy = false
			imba.commit!

	<self>
		<outpost-auth-shell mode="login" store=store>
			<section.auth-panel.login-panel>
				<span.panel-badge> t('auth.badge')
				<h1> t('auth.title')
				<p> t('auth.subtitle')
				if message
					<div.outpost-error> message
				<button.outpost-button disabled=busy @click=login>
					<outpost-icon name=(busy ? 'spinner-gap' : 'fingerprint')>
					<span> busy ? t('auth.wait') : t('auth.button')
				<div.remote>
					<outpost-icon name="devices">
					<span> t('auth.remote_hint')
				<div.trust>
					<outpost-icon name="shield-check">
					<span> t('auth.secure')
				<details.recovery>
					<summary> t('auth.recovery.title')
					<p> t('auth.recovery.subtitle')
					<code> 'sudo outpostctl bootstrap-reset'

	css self
		.auth-panel maw:480px
		.panel-badge d:block mb:26px c:var(--outpost-brand) fs:12px fw:750 ls:.08em tt:uppercase
		h1 c:var(--outpost-navy) fs:38px lh:1.14 ls:-.025em
		.auth-panel > p mt:14px c:var(--outpost-muted) fs:17px lh:1.6
		.auth-panel > .outpost-error mt:22px
		.auth-panel > .outpost-button w:100% mt:30px
		.auth-panel > .outpost-button outpost-icon.ph-spinner-gap animation:spin 1s linear infinite
		.remote d:flex ai:flex-start g:10px mt:16px p:12px 14px rd:10px bgc:var(--outpost-soft) c:var(--outpost-text) fs:12px lh:1.5
		.remote outpost-icon mt:1px fl:0 0 auto c:var(--outpost-brand) fs:18px
		.trust d:flex ai:flex-start g:9px mt:18px c:var(--outpost-muted) fs:13px lh:1.45
		.trust outpost-icon mt:2px c:var(--outpost-success) fs:17px
		.recovery mt:32px pt:24px border-top:1px solid var(--outpost-line) c:var(--outpost-muted) fs:13px
		.recovery summary cursor:pointer c:var(--outpost-text) fw:650
		.recovery p mt:12px lh:1.55
		.recovery code d:block mt:12px p:11px 13px rd:9px bgc:var(--outpost-soft) c:var(--outpost-text) fs:12px
		@media(max-width: 560px)
			h1 fs:32px

tag outpost-invite
	store = null
	busy = false
	message = null
	token = ''

	def setup
		const params = new URLSearchParams(window.location.search)
		token = params.get('token') or ''
		if params.has('token')
			params.delete('token')
			const query = params.toString!
			const next = "{window.location.pathname}{query ? "?{query}" : ''}{window.location.hash}"
			window.history.replaceState(window.history.state, '', next)

	def join
		return if busy
		busy = true
		message = null
		try
			throw new Error(t('invite.invalid')) unless token
			const start = await store.api('POST', '/api/v1/auth/register/options', {inviteToken: token}, {redirectOn401: false})
			const credential = await window.navigator.credentials.create({publicKey: webauthn.decode(start.options)})
			throw new Error(t('invite.cancelled')) unless credential
			await store.api('POST', '/api/v1/auth/register/verify', {challengeId: start.challengeId, response: webauthn.json(credential)}, {redirectOn401: false})
			await store.enterDashboard!
		catch issue
			message = issue.message
		finally
			busy = false
			imba.commit!

	<self>
		<outpost-auth-shell mode="login" store=store>
			<section.invite-panel>
				<span.badge> t('invite.badge')
				<h1> t('invite.title')
				<p> t('invite.description')
				if message
					<div.outpost-error role="alert"> message
				<button.outpost-button type="button" disabled=busy @click=join>
					<outpost-icon name=(busy ? 'spinner-gap' : 'fingerprint')>
					<span> busy ? t('invite.working') : t('invite.accept')
				<a href="{adminBase!}/login"> t('invite.login')

	css self
		.invite-panel maw:480px
		.badge d:block mb:26px c:var(--outpost-brand) fs:12px fw:750 ls:.08em tt:uppercase
		h1 c:var(--outpost-navy) fs:38px lh:1.14 ls:-.025em
		p mt:14px c:var(--outpost-muted) fs:17px lh:1.6
		.outpost-error mt:22px
		.outpost-button w:100% mt:30px
		.outpost-button outpost-icon.ph-spinner-gap animation:spin 1s linear infinite
		a d:block mt:18px ta:center c:var(--outpost-brand) fs:13px
		@media(max-width: 560px)
			h1 fs:32px
