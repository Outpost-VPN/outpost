import {language, t} from '../../locales/i18n.imba'

tag outpost-setup
	store = null
	step = 0
	direction = 1
	source = ''
	free = ''
	own = ''
	domain = ''
	server = ''
	preview = false
	loading = true
	busy = false
	active = true
	copied = false
	help = false
	message = null
	onboarding = null
	status = 'available'

	def setup
		const params = new URLSearchParams(window.location.search)
		const hostname = window.location.hostname
		preview = params.get('preview') == 'setup'
		if preview
			server = params.get('ip') or '203.0.113.42'
		else
			server = params.get('ip') or (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) ? hostname : '203.0.113.42')
		loading = !preview

	def mount
		active = true
		load! unless preview

	def unmount
		active = false

	def load
		loading = true
		message = null
		imba.commit!
		try
			const state = await store.api('GET', '/api/v1/setup')
			return unless active
			status = state.status
			server = state.publicIp if state.publicIp
		catch issue
			message = issue.message if active
		finally
			if active
				loading = false
				imba.commit!

	get providers
		[
			{name: 'DuckDNS', note: t('setup.domain.duckdns'), url: 'https://www.duckdns.org/', featured: true}
			{name: 'FreeMyIP', note: t('setup.domain.freemyip'), url: 'https://freemyip.com/'}
			{name: 'dynv6', note: t('setup.domain.dynv6'), url: 'https://dynv6.com/'}
		]

	get field
		if source == 'free'
			return {label: t('setup.domain.label_free'), placeholder: t('setup.domain.placeholder_free')}
		{label: t('setup.domain.label_own'), placeholder: t('setup.domain.placeholder_own')}

	get entry do source == 'free' ? free : own

	get address
		try
			let value = entry.trim!.toLowerCase!
			return '' unless value
			value = "https://{value}" unless value.includes('://')
			new URL(value).hostname
		catch
			''

	get valid? do address.includes('.') and !address.endsWith('.')
	get blocked? do busy or !valid?
	get record do valid? ? address : field.placeholder

	def move next, vector
		direction = vector
		step = next
		message = null

	def advance
		move 1, 1 if source

	def back
		move Math.max(0, step - 1), -1

	def copy
		try
			await window.navigator.clipboard.writeText(server)
			copied = true
		catch issue
			message = issue.message
		imba.commit!

	def clean
		return unless valid?
		if source == 'free'
			free = address
		else
			own = address

	def toggle
		help = !help

	def verify
		return unless valid? and !busy
		domain = address
		busy = true
		message = null
		try
			if preview
				await new Promise do(resolve) window.setTimeout(resolve, 900)
				return unless active
				move 2, 1
			else
				const result = await store.api('POST', '/api/v1/setup/domain', {domain: domain, language: language!})
				return unless active
				domain = result.domain
				onboarding = result.onboardingUrl
				move 2, 1
		catch issue
			message = issue.message if active
		finally
			if active
				busy = false
				imba.commit!

	def wait_ready
		# Domain finalization restarts the control plane after replying. The IP
		# setup status remains available and reports when the new RP ID is live.
		for attempt in [0 .. 14]
			return false unless active
			try
				const response = await window.fetch('/api/v1/setup', {cache: 'no-store'})
				return false unless active
				if response.ok and (await response.json!).status == 'configured'
					return active
			catch
				return false unless active
			await new Promise do(resolve) window.setTimeout(resolve, attempt < 4 ? 1500 : 4000) if attempt < 14
		false

	def open_owner
		return if busy
		if onboarding
			busy = true
			message = null
			try
				const ready = await wait_ready!
				return unless active
				throw new Error(t('setup.ready.timeout')) unless ready
				window.location.assign(onboarding)
			catch issue
				message = issue.message if active
			finally
				if active
					busy = false
					imba.commit!
			return
		store.goto("/onboarding?preview=setup&lang={window.encodeURIComponent(language!)}")

	<self>
		<outpost-auth-shell mode="preflight" store=store>
			<section.auth-panel.setup-panel .backwards=(direction < 0)>
				if loading
					<div.step.loading-step>
						<outpost-icon name="spinner-gap">
				elif status == 'configured'
					<div.step.configured-step>
						<span.panel-badge> t('setup.configured.badge')
						<div.configured-icon><outpost-icon name="warning-circle">
						<h1> t('setup.configured.title')
						<p> t('setup.configured.done')
						<div.configured-warning>
							<strong> t('setup.configured.warning')
							<span> t('setup.configured.action')
				elif message and step == 0
					<div.step.error-step>
						<div.outpost-error> message
						<button.outpost-button @click=load>
							<outpost-icon name="arrows-clockwise">
							<span> t('Повторить')
				elif step == 0
					<form.step.choice-step [o@off:0 ease:340ms] ease @submit.prevent=advance>
						<span.panel-badge> t('setup.badge')
						<h1> t('setup.domain.title')
						<p> t('setup.domain.subtitle')
						<div.sources>
							<label.source .selected=(source == 'free')>
								<input type="radio" bind=source value="free">
								<outpost-icon name="gift">
								<div>
									<strong> t('setup.domain.free')
									<small> t('setup.domain.free_hint')
									<p> t('setup.domain.free_detail')
								<span.choice-mark><outpost-icon name="check">
							<label.source .selected=(source == 'own')>
								<input type="radio" bind=source value="own">
								<outpost-icon name="globe-hemisphere-west">
								<div>
									<strong> t('setup.domain.own')
									<small> t('setup.domain.own_hint')
									<p> t('setup.domain.own_detail')
								<span.choice-mark><outpost-icon name="check">
						<button.outpost-button type="submit" disabled=!source>
							<span> t('setup.domain.continue')
							<outpost-icon name="arrow-right">
				elif step == 1
					<form.step.configure-step [o@off:0 ease:340ms] ease @submit.prevent=verify>
						<div.progress>
							<span> t('setup.configure.progress')
							<div.dots>
								<i.active>
								<i.active>
								<i>
						<button.back type="button" disabled=busy @click=back>
							<outpost-icon name="arrow-left">
							<span> t('onboarding.back')
						if source == 'free'
							<h1> t('setup.free.title')
							<p> t('setup.free.subtitle')
							<div.free-box>
								<div.guide>
									<strong> t('setup.domain.service')
									<small> t('setup.domain.service_hint')
								<div.catalog>
									for provider in providers
										<a href=provider.url target="_blank" rel="noopener noreferrer">
											<span>
												<strong> provider.name
												<em> t('setup.domain.recommended') if provider.featured
											<small> provider.note
											<outpost-icon name="arrow-square-out">
								<div.server-ip>
									<span> preview ? t('setup.domain.server_preview') : t('setup.domain.server')
									<strong.technical> server
									<button type="button" @click=copy aria-label=(copied ? t('setup.dns.copied') : t('setup.dns.copy'))>
										<outpost-icon name=(copied ? 'check' : 'copy')>
							<label.outpost-field.domain-field>
								<span> field.label
								<input.technical bind=free @blur=clean autofocus autocomplete="url" placeholder=field.placeholder>
						else
							<h1> t('setup.own.title')
							<p> t('setup.own.subtitle')
							<label.outpost-field.domain-field>
								<span> field.label
								<input.technical bind=own @blur=clean autofocus autocomplete="url" placeholder=field.placeholder>
							<div.record-guide>
								<strong> t('setup.own.record')
								<div.dns-card>
									<div.record>
										<small> t('setup.dns.type')
										<strong.technical> 'A'
									<div.record>
										<small> t('setup.dns.name')
										<strong.technical> record
									<div.record>
										<small> t('setup.dns.value')
										<strong.mono> server
										<button.copy-value type="button" @click=copy>
											<outpost-icon name=(copied ? 'check' : 'copy')>
											<span> copied ? t('setup.dns.copied') : t('setup.dns.copy')
								<p.provider> t('setup.own.record_hint')
							<div.netlify .expanded=help>
								<button.netlify-head type="button" @click=toggle aria-expanded=help>
									<outpost-icon name="cloud">
									<span> t('setup.own.netlify')
									<outpost-icon.chevron name="caret-down">
								<div.netlify-body .open=help>
									<div.netlify-content>
										<p> t('setup.own.netlify_hint')
										<a href="https://docs.netlify.com/manage/domains/set-up-netlify-dns/" target="_blank" rel="noopener noreferrer">
											<span> t('setup.own.netlify_link')
											<outpost-icon name="arrow-square-out">
						<div.waiting>
							<outpost-icon name="clock">
							<span> t('setup.dns.waiting')
						if message
							<div.outpost-error> message
						<button.outpost-button type="submit" disabled=blocked?>
							<outpost-icon name=(busy ? 'spinner-gap' : 'arrows-clockwise')>
							<span> busy ? t('setup.dns.checking') : t('setup.dns.check')
						<div.notice>
							<outpost-icon name="info">
							<span> t('setup.domain.note')
				else
					<div.step.complete [o@off:0 ease:340ms] ease>
						<span.panel-badge> t('setup.ready.badge')
						<h1> t('setup.ready.title')
						<p> t('setup.ready.subtitle')
						<div.ready-list>
							<div>
								<outpost-icon name="check-circle">
								<span> t('setup.ready.dns')
							<div>
								<outpost-icon name="check-circle">
								<span> t('setup.ready.tls')
							<div.address>
								<outpost-icon name="lock-key">
								<strong.technical> "https://{domain}"
						if message
							<div.outpost-error role="alert"> message
						<button.outpost-button type="button" disabled=busy @click=open_owner>
							<span> busy ? t('setup.ready.wait') : t('setup.ready.continue')
							<outpost-icon name=(busy ? 'spinner-gap' : 'arrow-right')>
						<small.bootstrap>
							<outpost-icon name="shield-check">
							<span> t('setup.ready.owner')

	css self
		.auth-panel pos:relative w:min(620px, 100%) mih:620px
		.step w:100% mih:620px d:flex fld:column jc:center tween:opacity 240ms ease-out, transform 340ms cubic-bezier(.22,1,.36,1)
		.loading-step ja:center c:var(--outpost-brand) fs:28px
		.loading-step outpost-icon animation:spin 1s linear infinite
		.error-step .outpost-button mt:20px
		.configured-step .configured-icon s:52px d:grid ja:center mb:22px rd:14px bgc:var(--outpost-warning-soft) c:var(--outpost-warning) fs:28px
		.configured-warning d:grid g:8px mt:26px p:17px rd:12px bgc:var(--outpost-warning-soft) c:var(--outpost-text) fs:13px lh:1.55
		.configured-warning span c:var(--outpost-muted)
		.step@enter o:0; transform:translateX(calc(36px * var(--inline-dir, 1)))
		.step@leave pos:absolute t:0 inset-inline-start:0 o:0; transform:translateX(calc(-36px * var(--inline-dir, 1)))
		.auth-panel.backwards .step@enter transform:translateX(calc(-36px * var(--inline-dir, 1)))
		.auth-panel.backwards .step@leave transform:translateX(calc(36px * var(--inline-dir, 1)))
		.panel-badge d:block mb:24px c:var(--outpost-brand) fs:12px fw:750 ls:.08em tt:uppercase
		h1 c:var(--outpost-navy) fs:36px lh:1.15 ls:-.025em
		.step > p mt:14px c:var(--outpost-muted) fs:16px lh:1.6
		.sources d:grid gtc:1fr 1fr g:12px mt:28px
		.source pos:relative d:grid gtc:46px 1fr ai:start g:13px mih:178px padding-block:19px 18px padding-inline:18px 42px bd:1px solid var(--outpost-line) rd:15px bgc:white cursor:pointer tween:border-color 160ms ease, background-color 160ms ease
		.source@hover border-color:#B8D0F9 bgc:var(--outpost-soft)
		.source.selected bd:1px solid var(--outpost-brand) bgc:var(--outpost-auth-start)
		.source input pos:absolute o:0 pe:none
		.source > outpost-icon s:44px d:grid ja:center rd:12px bgc:var(--outpost-soft) c:var(--outpost-brand) fs:22px
		.source.selected > outpost-icon bgc:white
		.source strong, .source small d:block
		.source strong c:var(--outpost-text) fs:15px
		.source small mih:31px mt:5px c:var(--outpost-brand) fs:11px fw:700 lh:1.4
		.source p mih:50px mt:11px c:var(--outpost-muted) fs:11px lh:1.5
		.choice-mark pos:absolute inset-inline-end:14px t:14px s:21px d:grid ja:center rd:full bgc:var(--outpost-brand) c:white fs:12px o:0 transform:scale(.72) tween:opacity 160ms ease, transform 160ms ease
		.source.selected .choice-mark o:1 transform:scale(1)
		.choice-step > .outpost-button mt:25px
		.free-box mt:18px p:15px rd:13px bgc:var(--outpost-soft)
		.guide d:flex ai:baseline jc:space-between g:12px
		.guide strong c:var(--outpost-text) fs:12px
		.guide small c:var(--outpost-muted) fs:10px
		.catalog d:grid gtc:repeat(3, 1fr) g:8px mt:10px
		.catalog a pos:relative d:block padding-block:10px 9px padding-inline:10px 28px bd:1px solid var(--outpost-line) rd:9px bgc:white tween:border-color 160ms ease, transform 160ms ease
		.catalog a@hover border-color:#B8D0F9; transform:translateY(-1px)
		.catalog a > span d:flex ai:center g:5px
		.catalog strong c:var(--outpost-text) fs:11px
		.catalog small d:block mt:4px c:var(--outpost-muted) fs:9px
		.catalog em p:2px 4px rd:full bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:7px fw:800 font-style:normal tt:uppercase
		.catalog outpost-icon pos:absolute inset-inline-end:8px t:11px c:var(--outpost-brand) fs:12px
		.server-ip d:flex ai:center g:9px mt:11px pt:11px border-top:1px solid var(--outpost-line) c:var(--outpost-muted) fs:10px
		.server-ip span fl:1
		.server-ip strong c:var(--outpost-text) fs:12px
		.server-ip button s:28px d:grid ja:center p:0 bd:0 rd:8px bgc:white c:var(--outpost-brand)
		.server-ip button@hover bgc:var(--outpost-auth-start)
		.domain-field mt:18px
		.domain-field input::placeholder c:var(--outpost-muted) o:.55
		.step > .outpost-button w:100% mt:22px
		.notice d:flex ai:center g:9px mt:18px c:var(--outpost-muted) fs:12px lh:1.5
		.notice outpost-icon c:var(--outpost-brand) fs:16px
		.progress d:flex ai:center jc:space-between mb:22px c:var(--outpost-brand) fs:12px fw:750
		.dots d:flex g:6px
		.dots i s:7px rd:full bgc:var(--outpost-line)
		.dots i.active w:20px bgc:var(--outpost-brand)
		.back d:flex ai:center g:7px mb:20px p:0 bd:0 bgc:transparent c:var(--outpost-muted) fs:13px
		.back@hover c:var(--outpost-brand)
		.record-guide mt:20px
		.record-guide > strong d:block mb:10px c:var(--outpost-text) fs:12px
		.dns-card bd:1px solid var(--outpost-line) rd:14px bgc:white of:hidden
		.record pos:relative d:grid gtc:128px 1fr auto ai:center g:14px p:13px 15px border-bottom:1px solid var(--outpost-line)
		.record@last-child border-bottom:0
		.record small c:var(--outpost-muted) fs:10px fw:750 ls:.05em tt:uppercase
		.record strong c:var(--outpost-text) fs:14px
		.record .mono fs:15px
		.copy-value d:flex ai:center g:7px p:8px 10px bd:0 rd:8px bgc:var(--outpost-soft) c:var(--outpost-brand) fs:11px fw:700
		.copy-value@hover bgc:var(--outpost-auth-start)
		.provider mt:12px c:var(--outpost-muted) fs:11px lh:1.5
		.netlify mt:14px bd:1px solid var(--outpost-line) rd:12px bgc:white of:hidden
		.netlify-head w:100% d:grid gtc:28px 1fr 18px ai:center g:9px p:12px 14px bd:0 bgc:white cursor:pointer c:var(--outpost-text) fs:12px fw:650 ta:start
		.netlify-head > outpost-icon@first-child s:28px d:grid ja:center rd:8px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:15px
		.netlify .chevron c:var(--outpost-muted) fs:14px tween:transform 160ms ease
		.netlify.expanded .chevron transform:rotate(180deg)
		.netlify-body d:grid gtr:0fr o:0 tween:grid-template-rows 260ms cubic-bezier(.22,1,.36,1), opacity 180ms ease
		.netlify-body.open gtr:1fr o:1
		.netlify-content min-height:0 of:hidden
		.netlify-content > p p:0 14px c:var(--outpost-muted) fs:11px lh:1.55
		.netlify-content > a d:flex ai:center g:6px w:max-content m:10px 14px 14px c:var(--outpost-brand) fs:11px fw:700
		.waiting d:flex ai:center g:9px mt:17px c:var(--outpost-muted) fs:12px lh:1.45
		.waiting outpost-icon fl:0 0 auto c:var(--outpost-warning) fs:16px
		.step > .outpost-button outpost-icon.ph-spinner-gap animation:spin 1s linear infinite
		.ready-list d:grid g:11px mt:26px p:17px rd:14px bgc:var(--outpost-soft)
		.ready-list > div d:flex ai:center g:10px c:var(--outpost-text) fs:13px
		.ready-list outpost-icon c:var(--outpost-success) fs:18px
		.ready-list .address mt:3px pt:13px border-top:1px solid var(--outpost-line)
		.ready-list .address outpost-icon c:var(--outpost-brand)
		.ready-list strong fs:13px
		.bootstrap d:grid gtc:16px auto ai:center jc:center g:8px mt:17px c:var(--outpost-muted) fs:12px lh:1.45 ta:start
		.bootstrap outpost-icon c:var(--outpost-success) fs:15px
		@media(max-width: 560px)
			.auth-panel, .step mih:560px
			h1 fs:30px
			.sources gtc:1fr
			.source mih:auto
			.source small mih:auto
			.source p mih:auto
			.guide small d:none
			.catalog small d:none
			.copy-value span d:none
			.record gtc:104px 1fr auto
