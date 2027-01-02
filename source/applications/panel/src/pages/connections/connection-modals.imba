import {t, language} from '../../locales/i18n.imba'
import {fmt} from '../../context.imba'
import {renderCompatibility} from '@outpost/shared/client-compatibility'

const connectionPlatforms = [
	{id: 'ios', name: 'iOS', icon: 'apple-logo'}
	{id: 'macos', name: 'macOS', icon: 'apple-logo'}
	{id: 'android', name: 'Android', icon: 'android-logo'}
	{id: 'windows', name: 'Windows', icon: 'windows-logo'}
	{id: 'linux', name: 'Linux', icon: 'linux-logo'}
]

const advancedIcons = {
	'vless-links': 'link-simple'
	'mihomo-yaml': 'file-code'
	'sing-box-json': 'brackets-curly'
	'xray-json': 'brackets-curly'
}

tag outpost-connection-modal
	store = null
	name = ''
	avatar = 'avatar-person'
	expanded = false
	saving = false
	closing = false
	visible = false
	active = false
	frame1 = null
	frame2 = null

	get editing? do !!store.selected

	def setup
		if editing?
			name = store.selected.name
			avatar = store.selected.avatar or 'avatar-person'

	get valid?
		!!name.trim!

	get hint
		t('Название и аватар помогут узнать подключение в списке.')

	def toggle
		expanded = !expanded

	def mount
		window.requestAnimationFrame do
			visible = true
			imba.commit!

	def close
		return if closing or saving
		closing = true
		visible = false
		imba.commit!
		const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 220
		await new Promise do(resolve)
			window.setTimeout(resolve, delay)
		if store.dialog == 'connection'
			store.close!
			imba.commit!

	def archive
		return if closing or saving
		closing = true
		visible = false
		imba.commit!
		const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 220
		await new Promise do(resolve)
			window.setTimeout(resolve, delay)
		if store.dialog == 'connection'
			store.dialogKey++
			store.dialog = 'archive'
			store.error = null
			imba.commit!

	def save
		return unless valid?
		saving = true
		store.hold = true
		try
			const method = editing? ? 'PATCH' : 'POST'
			const url = editing? ? "/api/v1/connections/{store.selected.id}" : '/api/v1/connections'
			const payload = {avatar: avatar, color: editing? ? store.selected.color : 'blue'}
			payload.name = name.trim!
			const result = await store.api(method, url, payload)
			await store.load!
			store.hold = false
			if editing?
				saving = false
				await close!
			else
				closing = true
				visible = false
				imba.commit!
				const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 220
				await new Promise do(resolve) window.setTimeout(resolve, delay)
				return unless store.dialog == 'connection'
				store.selected = result.connection
				store.dialogKey++
				store.dialog = 'connect'
				store.error = null
				imba.commit!
		catch issue
			store.error = issue.message
		finally
			store.hold = false
			saving = false
			imba.commit!

	<self>
		<global @keydown.esc=close>
			<div.outpost-modal-backdrop.animated .visible=visible @click.self=close>
				<div.outpost-modal.connection-modal role="dialog" aria-modal="true" aria-label=(editing? ? t('Редактирование подключения') : t('Новое подключение')) @click.stop>
					<header.outpost-modal-header>
						<span.outpost-modal-mark><outpost-icon name=(editing? ? 'pencil-simple' : 'link-simple')>
						<div>
							<h2> editing? ? t('Редактировать подключение') : t('action.addConnection')
							<p> hint
						<button.outpost-modal-close type="button" disabled=saving @click=close aria-label=t('action.close')><outpost-icon name="x">
					<div.outpost-modal-body>
						<div.connection-form>
							<div.connection-summary>
								<div.connection-avatar>
									<outpost-avatar value=avatar size="104">
									<button.connection-avatar-toggle type="button" @click=toggle aria-expanded=expanded aria-controls="connection-avatar-options">
										<span> expanded ? t('Свернуть') : t('Изменить аватар')
										<outpost-icon name=(expanded ? 'caret-up' : 'caret-down')>
								<label.outpost-field.connection-name>
									<span> t('connections.name')
									<input bind=name placeholder=t('Например, Мама, Семья или Гости') autofocus required>
							if expanded
								<section.avatar-choice id="connection-avatar-options">
									<span> t('Выберите аватар')
									<outpost-avatar-picker compact=true value=avatar change=(do(value) avatar = value)>
						if store.error
							<div.outpost-error> store.error
					<footer.outpost-modal-footer>
						<div.modal-actions>
							if editing?
								<button.outpost-button.quiet.archive-action type="button" disabled=saving @click=archive>
									<outpost-icon name="trash">
									<span> t('connection.delete')
							<button.outpost-button.quiet type="button" disabled=saving @click=close> t('action.cancel')
							<button.outpost-button type="button" disabled=(saving or !valid?) @click=save>
								<outpost-icon name=(saving ? 'spinner-gap' : 'check')>
								<span> saving ? t('Сохраняем…') : (editing? ? t('Сохранить') : t('Создать подключение'))

	css self
		display: contents
		.connection-modal w:min(720px,100%)
		.connection-form d:grid g:20px
		.connection-summary d:grid gtc:144px minmax(0,1fr) ai:center g:28px
		.connection-avatar d:grid jc:center justify-items:center g:9px
		.connection-avatar-toggle d:inline-flex ai:center g:6px p:3px 5px bd:0 bgc:transparent c:var(--outpost-brand) fs:13px fw:650 cursor:pointer
		.connection-avatar-toggle@hover c:var(--outpost-navy)
		.connection-avatar-toggle@focus-visible outline:2px solid var(--outpost-brand); outline-offset:3px; border-radius:6px
		.connection-avatar-toggle outpost-icon fs:13px
		.connection-name min-width:0
		.avatar-choice pt:18px bdt:1px solid var(--outpost-line)
		.avatar-choice > span d:block mb:11px c:#69748D fs:13px fw:650
		.avatar-choice outpost-avatar-picker display:block
		.outpost-error margin-top: 18px
		.archive-action margin-inline-end: auto; color: #C1453C
		.outpost-modal-footer outpost-icon.ph-spinner-gap animation: spin 1s linear infinite
		@media(max-width: 560px)
			.connection-summary gtc:1fr g:18px
			.connection-avatar justify-self:center
			.archive-action span display: none

tag outpost-connect-modal
	store = null
	connection = null
	mode = 'universal'
	platform = 'macos'
	platformOpen = false
	moreOpen = false
	chosen = null
	message = null
	polling = false
	copied = null
	saving = false
	closing = false
	visible = false
	active = false
	frame1 = null
	frame2 = null

	get target
		store.selected

	get choices
		return [] unless connection
		const items = connection.applications.filter do(item) item.platforms.includes(platform)
		items.sort do(left,right) left.orderFor[platform] - right.orderFor[platform]

	get primary
		choices.filter do(item) item.primaryFor.includes(platform)

	get secondary
		choices.filter do(item) !item.primaryFor.includes(platform)

	get current
		choices.find(do(item) item.id == chosen) or primary[0] or choices[0]

	get install
		current and current.installUrls[platform]

	get currentPlatform
		connectionPlatforms.find do(item) item.id == platform

	def cost item
		return '' unless item
		return t('connect.free') if item.pricing.model == 'free'
		return t('connect.freemium') if item.pricing.model == 'freemium'
		item.pricing.billing == 'subscription' ? t('connect.paid_subscription') : t('connect.paid_once')

	get price
		return '' unless current
		return t('connect.free') if current.pricing.model == 'free'
		return t('connect.freemium') if current.pricing.model == 'freemium'
		current.pricing.billing == 'subscription' ? t('connect.paid_subscription') : t('connect.paid_once')

	def mount
		active = true
		const agent = window.navigator.userAgent.toLowerCase!
		const ipad = window.navigator.platform == 'MacIntel' and window.navigator.maxTouchPoints > 1
		platform = 'ios' if ipad or /iphone|ipad|ipod/.test(agent)
		platform = 'android' if /android/.test(agent)
		platform = 'windows' if /windows/.test(agent)
		platform = 'linux' if /linux|x11/.test(agent) and platform == 'macos'
		frame1 = window.requestAnimationFrame do
			return unless active
			frame2 = window.requestAnimationFrame do
				return unless active
				visible = true
				imba.commit!
				connect!

	def unmount
		active = false
		polling = false
		window.cancelAnimationFrame(frame1) if frame1
		window.cancelAnimationFrame(frame2) if frame2
		frame1 = null
		frame2 = null

	def close
		return if closing
		active = false
		polling = false
		closing = true
		visible = false
		imba.commit!
		const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 220
		await new Promise do(resolve)
			window.setTimeout(resolve, delay)
		if store.dialog == 'connect'
			store.close!
			imba.commit!

	def connect
		return if !active or connection or saving or !target
		saving = true
		message = null
		try
			const current = target
			const result = current.status == 'provisioning' ? await store.api('POST', "/api/v1/connections/{current.id}/retry", {}) : await store.api('GET', "/api/v1/connections/{current.id}/subscription")
			return unless active
			connection = result
			await store.load! if connection.state == 'ready'
			return unless active
			imba.commit!
			watch! if ['provisioning','rotating','archiving'].includes(connection.state)
		catch issue
			message = issue.message if active
		finally
			saving = false
			imba.commit! if active

	def watch
		return if !active or polling or !connection
		polling = true
		while active and polling and connection and ['provisioning','rotating','archiving'].includes(connection.state)
			await new Promise do(resolve) window.setTimeout(resolve, 2000)
			break unless active and polling
			try
				const updated = await store.api('GET', "/api/v1/connections/{connection.connection.id}/subscription")
				break unless active and polling
				connection = updated
				message = null
			catch issue
				message = issue.message if active
			imba.commit! if active
		polling = false
		await store.load! if active and connection and connection.state == 'ready'

	def retry
		return unless connection
		message = null
		saving = true
		try
			connection = await store.api('POST', "/api/v1/connections/{connection.connection.id}/retry", {})
			watch! if ['provisioning','rotating','archiving'].includes(connection.state)
		catch issue
			message = issue.message
		finally
			saving = false
			imba.commit!

	def rotate
		return unless connection and connection.state == 'ready'
		return unless window.confirm(t('connect.reset_confirm'))
		saving = true
		message = null
		try
			connection = await store.api('POST', "/api/v1/connections/{connection.connection.id}/rotate", {})
			await store.load!
			watch! if ['provisioning','rotating'].includes(connection.state)
		catch issue
			message = issue.message
		finally
			saving = false
			imba.commit!

	def select item
		mode = 'app'
		chosen = item.id
		moreOpen = false
		copied = null

	def os value
		platform = value
		platformOpen = false
		moreOpen = false
		chosen = null
		mode = 'app'
		copied = null

	def systems
		platformOpen = !platformOpen
		moreOpen = false

	def more
		moreOpen = !moreOpen
		platformOpen = false

	def reveal
		mode = 'universal'
		platformOpen = false
		moreOpen = false
		copied = null

	def apps
		mode = 'app'
		platformOpen = false
		moreOpen = false
		copied = null

	def expert
		mode = 'advanced'
		platformOpen = false
		moreOpen = false
		copied = null

	def advanced item
		await copy(item.profileUrl, "advanced-{item.id}")

	def escape
		if platformOpen or moreOpen
			platformOpen = false
			moreOpen = false
			imba.commit!
			return
		close!

	get inactive?
		!!(connection and ['suspended', 'archived'].includes(connection.state))

	get subtitle
		return t('connect.inactive_hint') if inactive?
		return t('Outpost выпускает credentials подключения.') unless connection and connection.state == 'ready'
		t('connect.method')

	def copy value, key
		return unless value
		try
			await window.navigator.clipboard.writeText(value)
			copied = key
		catch
			message = t('Не удалось скопировать ссылку')
		imba.commit!

	<self>
		<global @keydown.esc=escape>
			<div.outpost-modal-backdrop.animated .visible=visible @click.self=close>
				<div.outpost-modal.connect-modal role="dialog" aria-modal="true" aria-label=t('Подключение') @click.stop>
					<header.outpost-modal-header>
						<span.outpost-modal-mark .success=(connection and connection.state == 'ready') .danger=((!connection and !!message) or inactive?)><outpost-icon name=(connection and connection.state == 'ready' ? 'check' : (inactive? ? 'pause-circle' : (!connection and message ? 'warning-circle' : 'spinner-gap')))>
						<div>
							<h2> connection and connection.state == 'ready' ? t('Подключение готово') : (inactive? ? t('connect.inactive_title') : (!connection and message ? t('Не удалось завершить операцию') : t('Готовим подключение')))
							<p> subtitle
						<button.outpost-modal-close type="button" @click=close aria-label=t('action.close')><outpost-icon name="x">
					<div.outpost-modal-body>
						if connection and connection.state == 'ready'
							<nav.connect-tabs aria-label=t('Способ подключения')>
								<button.connect-tab type="button" .active=(mode == 'universal') aria-current=(mode == 'universal' ? 'page' : null) @click=reveal>
									<outpost-icon name="link-simple">
									<span> t('connect.universal')
								<button.connect-tab type="button" .active=(mode == 'app') aria-current=(mode == 'app' ? 'page' : null) @click=apps>
									<outpost-icon name="squares-four">
									<span> t('connect.for_app')
								if connection.advanced and connection.advanced.length
									<button.connect-tab.expert type="button" .active=(mode == 'advanced') aria-current=(mode == 'advanced' ? 'page' : null) @click=expert>
										<outpost-icon name="code">
										<span> t('connect.advanced')
							<div.connect-stage>
								if message
									<div.outpost-error.connect-error role="alert"> message
								if mode == 'universal'
									<div.universal-screen>
										<div.universal-qr>
											<strong> t('connect.universal')
											<div.qr-frame><img src=connection.subscription.qrUrl alt=t('Универсальный QR-код подключения')>
											<button.profile-copy-link type="button" @click=(do copy(connection.subscription.url, 'universal'))>
												<outpost-icon name=(copied == 'universal' ? 'check' : 'copy')>
												<span> copied == 'universal' ? t('Скопировано') : t('action.copy')
										<div.universal-copy>
											<h3> t('connect.one_link')
											<div.link-options>
												<div.link-option>
													<span.link-option-icon><outpost-icon name="globe-hemisphere-west">
													<div>
														<strong> t('connect.open_browser_title')
														<p> t('connect.open_browser_hint')
														<a.browser-preview href=connection.subscription.url target="_blank" rel="noreferrer">
															<span> t('connect.preview_short')
															<outpost-icon name="arrow-square-out">
												<div.link-option>
													<span.link-option-icon><outpost-icon name="plus-square">
													<div>
														<strong> t('connect.add_subscription_title')
														<p> t('connect.add_subscription_hint')
											<div.detection-note>
												<outpost-icon name="info">
												<p> t('connect.unknown_client')
								elif mode == 'app'
									<div.app-screen>
										<div.app-toolbar>
											<div.platform-select>
												<button.platform-trigger type="button" aria-label=t('connect.platform') title=currentPlatform.name aria-expanded=platformOpen @click=systems>
													<outpost-icon.platform-icon name=currentPlatform.icon>
													<span.technical> currentPlatform.name
													<outpost-icon.toolbar-caret name="caret-down">
												if platformOpen
													<global @click.capture.outside=(platformOpen = false)>
													<div.picker-popover>
														for item in connectionPlatforms
															<button.platform-option type="button" .active=(platform == item.id) @click=(do os(item.id))>
																<outpost-icon.platform-icon name=item.icon>
																<span.technical> item.name
																if platform == item.id
																	<outpost-icon.check name="check">
											<div.app-strip role="tablist" aria-label=t('connect.apps')>
												for item in primary
													<button.app-choice type="button" role="tab" aria-label=item.name title=item.name aria-selected=(current and current.id == item.id) .active=(current and current.id == item.id) @click=(do select(item))>
														<img src=item.icon alt="">
														<span>
															<strong.technical> item.name
															<small> cost(item)
											if secondary.length
												<div.more-picker>
													<button.more-trigger type="button" aria-label=t('connect.more_count', {count: secondary.length}) title=t('connect.more_count', {count: secondary.length}) aria-expanded=moreOpen @click=more>
														<span.more-label> t('connect.more_count', {count: secondary.length})
														<span.mobile-count aria-hidden="true"> "+{secondary.length}"
														<outpost-icon.toolbar-caret name="caret-down">
													if moreOpen
														<global @click.capture.outside=(moreOpen = false)>
														<div.picker-popover>
															for item in secondary
																<button type="button" .active=(current and current.id == item.id) @click=(do select(item))>
																	<img src=item.icon alt="">
																	<span>
																		<strong.technical> item.name
																		<small> cost(item)
										if current
											<div.app-profile>
												<div.app-visual>
													<div.qr-frame.app-qr-frame><img.profile-qr src=current.qrUrl alt="QR · {current.name}">
													<button.profile-copy-link type="button" @click=(do copy(current.profileUrl, current.id))>
														<outpost-icon name=(copied == current.id ? 'check' : 'copy')>
														<span> copied == current.id ? t('Скопировано') : t('action.copy')
												<div.profile-copy>
													<div.profile-heading>
														<img.app-icon src=current.icon alt="">
														<h3.technical> current.name
														<span.price .paid=(current.pricing.model == 'paid')> price
														if install
															<a.app-source-link href=install target="_blank" rel="noreferrer">
																<span> t('connect.install')
																<outpost-icon name="arrow-square-out">
													<p> current.description
													<div.profile-facts innerHTML=renderCompatibility(current, language())>
													<details.device-actions>
														<summary>
															<span> t('connect.this_device')
															<outpost-icon name="caret-down">
														<div.device-content>
															if current.openUrl
																<a.device-link href=current.openUrl>
																	<outpost-icon name="arrow-square-out">
																	<span>
																		<strong> t('connect.open_connect')
																		<small> t('connect.open_hint')
															else
																<div.device-unavailable>
																	<outpost-icon name="info">
																	<span>
																		<strong> t('connect.open_unavailable')
																		<small> t('connect.open_unavailable_hint')
										else
											<div.app-empty>
												<outpost-icon name="squares-four">
												<p> t('Ничего не найдено')
								elif mode == 'advanced'
									<div.expert-screen>
										<div.expert-list>
											for item in connection.advanced
												<article.expert-choice>
													<span.expert-icon><outpost-icon name=(advancedIcons[item.id] or 'file-code')>
													<div.expert-format>
														<strong.technical> item.name
														<small> item.description
														<div.expert-facts innerHTML=renderCompatibility(item, language())>
													<button.expert-copy type="button" @click=(do advanced(item))>
														<outpost-icon name=(copied == "advanced-{item.id}" ? 'check' : 'copy')>
														<em> copied == "advanced-{item.id}" ? t('Скопировано') : t('connect.copy')
						elif inactive?
							<div.activation-state>
								<outpost-icon name="pause-circle">
								<strong> t('connect.inactive_title')
								<p> t('connect.inactive_hint')
						else
							<div.activation-state .failed=(!connection and !!message)>
								<outpost-icon name=((!connection and message) ? 'warning-circle' : 'spinner-gap')>
								<strong> ((!connection and message) or (connection and ['retrying','rotation_retry','archive_retry'].includes(connection.state))) ? t('Не удалось завершить операцию') : connection and connection.state == 'rotating' ? t('connect.resetting') : t('connect.configuring')
								<p> (connection and connection.error) or message or t('Обычно это занимает несколько секунд. Можно закрыть окно — сервер продолжит работу.')
								<p.retry-time> t('Следующая автоматическая попытка: {time}', {time: fmt.stamp(connection.nextAttemptAt)}) if connection and connection.nextAttemptAt
								if !connection and message
									<button.outpost-button.small type="button" disabled=saving @click=connect>
										<outpost-icon name=(saving ? 'spinner-gap' : 'arrow-clockwise')>
										<span> saving ? t('Повторяем…') : t('Повторить сейчас')
								elif connection and ['retrying','rotation_retry','archive_retry'].includes(connection.state)
									<button.outpost-button.small type="button" disabled=saving @click=retry>
										<outpost-icon name=(saving ? 'spinner-gap' : 'arrow-clockwise')>
										<span> saving ? t('Повторяем…') : t('Повторить сейчас')
					<footer.outpost-modal-footer>
						<div.modal-actions>
							if connection and connection.state == 'ready'
								<button.outpost-button.quiet.rotate-action type="button" disabled=saving @click=rotate>
									<outpost-icon name="arrows-clockwise">
									<span> t('connect.reset')
							<button.outpost-button.quiet type="button" @click=close> t('action.close')

	css self
		display: contents
		.connect-modal w:min(760px,100%)
		.connect-modal .outpost-modal-header bgc:var(--outpost-white)
		.connect-modal .outpost-modal-body d:flex fld:column p:0 of:visible
		.rotate-action margin-inline-end:auto c:var(--outpost-warning)
		.outpost-modal-footer outpost-icon.ph-spinner-gap animation: spin 1s linear infinite
		.connect-tabs pos:relative fl:0 0 auto d:flex ai:stretch px:22px bdt:1px solid var(--outpost-line) bdb:1px solid var(--outpost-line) bgc:var(--outpost-white) zi:7
		.connect-tabs button ff:inherit
		.connect-tab pos:relative mih:58px d:flex ai:center g:9px px:16px bd:0 ol:none bgc:transparent c:var(--outpost-muted) fs:12px fw:750 cursor:pointer
		.connect-tab outpost-icon fs:18px
		.connect-tab@hover c:var(--outpost-brand)
		.connect-tab@focus-visible bgc:var(--outpost-brand-soft) c:var(--outpost-brand)
		.connect-tab.active c:var(--outpost-brand)
		.connect-tab.active:after pos:absolute content:'' h:3px l:0 r:0 b:-1px rd:3px 3px 0 0 bgc:var(--outpost-brand)
		.connect-tab.expert margin-inline-start:auto
		.connect-stage fl:1 1 auto miw:0 mih:0 ofy:auto bgc:var(--outpost-white)
		.connect-error m:16px 22px 0
		.app-empty d:grid justify-items:center g:10px p:36px 24px ta:center c:var(--outpost-muted) fs:13px
		.app-empty outpost-icon fs:28px o:.7
		.universal-screen d:grid gtc:190px minmax(0,1fr) ai:center g:30px p:32px
		.universal-qr w:190px d:grid justify-items:center g:9px
		.universal-qr > strong justify-self:center c:var(--outpost-muted) fs:10px fw:650
		.universal-qr .profile-copy-link justify-self:center
		.qr-frame s:190px d:grid jai:center p:9px bd:1px solid var(--outpost-line) rd:12px bgc:var(--outpost-white)
		.qr-frame img s:100% d:block
		.universal-copy miw:0
		.universal-copy h3 m:0 c:var(--outpost-text) fs:21px lh:1.25
		.link-options d:grid gtc:repeat(2,minmax(0,1fr)) g:10px mt:20px
		.link-option d:grid gtc:40px minmax(0,1fr) ai:start g:10px p:13px bd:1px solid var(--outpost-line) rd:10px bgc:color-mix(in srgb,var(--outpost-soft) 72%,var(--outpost-white))
		.link-option-icon s:38px d:grid jai:center bd:1px solid color-mix(in srgb,var(--outpost-brand) 24%,var(--outpost-line)) rd:9px bgc:var(--outpost-white) c:var(--outpost-brand) fs:19px
		.link-option strong d:block c:var(--outpost-text) fs:12px fw:800 lh:1.35
		.link-option p mt:4px c:var(--outpost-muted) fs:10px lh:1.45
		.browser-preview d:inline-flex ai:center g:5px mt:9px c:var(--outpost-brand) fs:9px fw:750 td:none
		.browser-preview@hover span td:underline
		.browser-preview@focus-visible ol:2px solid var(--outpost-brand-soft) olo:3px rd:4px
		.browser-preview outpost-icon fs:11px
		.detection-note d:grid gtc:18px minmax(0,1fr) ai:start g:9px mt:20px c:var(--outpost-muted)
		.detection-note outpost-icon mt:1px fs:17px
		.detection-note p fs:10px lh:1.45
		.app-screen miw:0
		.app-toolbar pos:relative d:flex ai:center g:12px p:14px 22px bdb:1px solid var(--outpost-line) zi:5
		.platform-select, .more-picker pos:relative fl:0 0 auto
		.platform-trigger, .more-trigger mih:42px d:flex ai:center g:8px px:12px bd:1px solid var(--outpost-line) rd:9px ol:none bgc:var(--outpost-white) c:var(--outpost-muted) ff:inherit fs:11px fw:750 cursor:pointer
		.platform-trigger@focus-visible, .more-trigger@focus-visible bxs:0 0 0 2px var(--outpost-brand-soft)
		.platform-trigger@hover, .platform-trigger[aria-expanded='true'], .more-trigger@hover, .more-trigger[aria-expanded='true'] border-color:var(--outpost-brand) c:var(--outpost-brand)
		.platform-trigger > outpost-icon@last-child, .more-trigger outpost-icon fs:12px
		.platform-trigger[aria-expanded='true'] > outpost-icon@last-child, .more-trigger[aria-expanded='true'] outpost-icon rotate:180deg
		.platform-select .platform-icon fs:17px c:var(--outpost-brand)
		.picker-popover pos:absolute t:calc(100% + 7px) miw:170px p:6px inset-inline-start:0 bd:1px solid var(--outpost-line) rd:11px bgc:var(--outpost-white) bxs:0 16px 42px black/15 zi:25
		.more-picker .picker-popover w:245px mah:min(235px,calc(92vh - 280px)) ofy:auto inset-inline-start:auto inset-inline-end:0
		.more-trigger .mobile-count d:none
		.picker-popover button w:100% d:flex ai:center g:9px mih:36px p:6px 8px bd:0 rd:7px bgc:transparent c:var(--outpost-muted) ff:inherit fs:11px ta:start cursor:pointer
		.picker-popover button@hover, .picker-popover button.active bgc:var(--outpost-soft) c:var(--outpost-brand)
		.picker-popover button > outpost-icon.check margin-inline-start:auto c:var(--outpost-brand)
		.picker-popover button img s:30px rd:8px object-fit:cover
		.picker-popover button span miw:0
		.picker-popover button strong, .picker-popover button small d:block of:hidden tof:ellipsis ws:nowrap
		.picker-popover button strong fs:11px
		.picker-popover button small mt:2px c:var(--outpost-muted) fs:9px
		.app-strip fl:1 1 auto miw:0 d:grid gtc:repeat(3,minmax(0,1fr)) g:6px
		.app-choice miw:0 mih:48px d:grid gtc:36px minmax(0,1fr) ai:center g:8px p:6px 8px bd:1px solid transparent rd:9px bgc:transparent c:var(--outpost-muted) ff:inherit ta:start cursor:pointer
		.app-choice@hover bgc:var(--outpost-soft) c:var(--outpost-text)
		.app-choice.active border-color:color-mix(in srgb,var(--outpost-brand) 20%,transparent) bgc:var(--outpost-brand-soft) c:var(--outpost-brand)
		.app-choice img s:36px rd:10px object-fit:cover bgc:var(--outpost-white)
		.app-choice span miw:0
		.app-choice strong, .app-choice small d:block of:hidden tof:ellipsis ws:nowrap
		.app-choice strong fs:11px fw:800
		.app-choice small mt:2px c:var(--outpost-muted) fs:9px fw:650
		.app-profile d:grid gtc:190px minmax(0,1fr) ai:center g:34px p:30px 46px 34px
		.app-visual w:182px d:grid g:10px
		.app-qr-frame s:182px p:7px
		.profile-qr s:100% d:block
		.profile-copy-link justify-self:center d:inline-flex ai:center g:6px p:0 bd:0 ol:none bgc:transparent c:var(--outpost-brand) ff:inherit fs:11px fw:750 cursor:pointer
		.profile-copy-link@hover span td:underline
		.profile-copy-link@focus-visible ol:2px solid var(--outpost-brand-soft)
		.profile-copy-link outpost-icon fs:15px
		.profile-copy miw:0
		.profile-heading d:flex flw:wrap ai:center g:8px
		.profile-heading .app-icon s:38px fl:0 0 38px rd:10px object-fit:cover bgc:var(--outpost-white) bxs:0 3px 10px black/10
		.profile-heading h3 m:0 c:var(--outpost-text) fs:20px
		.app-source-link d:inline-flex ai:center g:4px c:var(--outpost-muted) fs:9px fw:650 td:none
		.app-source-link@hover c:var(--outpost-brand)
		.app-source-link@hover span td:underline
		.app-source-link@focus-visible ol:2px solid var(--outpost-brand-soft) olo:3px rd:4px
		.app-source-link outpost-icon fs:12px
		.profile-copy > p mt:7px maw:500px c:var(--outpost-muted) fs:12px lh:1.5
		.price d:inline-flex px:7px py:4px rd:6px bgc:var(--outpost-success-soft) c:var(--outpost-success) fs:10px fw:750
		.price.paid bgc:var(--outpost-warning-soft) c:var(--outpost-warning)
		.profile-facts mt:15px
		.device-actions miw:0 mt:18px bd:1px solid color-mix(in srgb,var(--outpost-brand) 16%,var(--outpost-line)) rd:9px bgc:color-mix(in srgb,var(--outpost-brand-soft) 52%,var(--outpost-white))
		.device-actions summary d:flex ai:center g:8px p:9px 11px c:var(--outpost-muted) fs:9px fw:750 cursor:pointer list-style:none
		.device-actions summary::-webkit-details-marker d:none
		.device-actions summary > outpost-icon margin-inline-start:auto fs:12px tween:transform .16s ease
		.device-actions[open] summary > outpost-icon rotate:180deg
		.device-content p:9px 11px 11px border-top:1px solid color-mix(in srgb,var(--outpost-brand) 12%,var(--outpost-line))
		.device-link, .device-unavailable d:flex ai:center g:8px c:var(--outpost-muted) td:none
		.device-link@hover c:var(--outpost-brand)
		.device-link@focus-visible ol:2px solid var(--outpost-brand-soft) olo:3px rd:4px
		.device-link outpost-icon, .device-unavailable outpost-icon fl:0 0 auto fs:15px
		.device-link span, .device-link strong, .device-link small, .device-unavailable span, .device-unavailable strong, .device-unavailable small d:block
		.device-link strong c:var(--outpost-brand) fs:10px fw:750
		.device-unavailable strong c:var(--outpost-text) fs:10px fw:700
		.device-link small, .device-unavailable small mt:2px c:var(--outpost-muted) fs:8px fw:550
		.technical
			direction: ltr
			unicode-bidi: isolate
		.expert-screen p:36px 46px 42px
		.expert-list d:grid g:9px
		.expert-choice w:100% d:grid gtc:38px minmax(0,1fr) auto ai:center g:13px p:12px 14px bd:1px solid var(--outpost-line) rd:10px bgc:color-mix(in srgb,var(--outpost-soft) 72%,var(--outpost-white)) c:var(--outpost-text) ff:inherit ta:start tween:border-color .16s ease, background .16s ease, color .16s ease
		.expert-choice@hover border-color:var(--outpost-brand) bgc:var(--outpost-brand-soft)
		.expert-icon s:38px d:grid jai:center bd:1px solid color-mix(in srgb,var(--outpost-brand) 18%,var(--outpost-line)) rd:9px bgc:var(--outpost-white) c:var(--outpost-brand) fs:18px
		.expert-format miw:0
		.expert-format > strong, .expert-format > small d:block
		.expert-format > strong fs:12px fw:800
		.expert-format > small mt:4px c:var(--outpost-muted) fs:10px lh:1.4
		.expert-facts mt:10px
		.expert-copy d:flex ai:center g:7px p:0 bd:0 bgc:transparent ff:inherit cursor:pointer c:var(--outpost-brand) fs:11px fw:750 ws:nowrap
		.expert-copy outpost-icon fs:16px
		.expert-copy em font-style:normal
		.expert-copy@focus-visible ol:2px solid var(--outpost-brand) olo:4px rd:4px
		.activation-state d:grid justify-items:center p:28px 12px ta:center
		.activation-state > outpost-icon c:var(--outpost-brand) fs:44px
		.activation-state > outpost-icon.ph-spinner-gap animation:spin 1s linear infinite
		.activation-state.failed > outpost-icon c:var(--outpost-danger)
		.activation-state strong mt:18px c:var(--outpost-text) fs:18px
		.activation-state p maw:440px mt:10px c:var(--outpost-muted) fs:14px lh:1.55
		.activation-state .retry-time c:var(--outpost-muted) fs:12px
		.activation-state .outpost-button mt:18px
		.connect-tab@!760 mih:54px px:11px fs:11px
		.universal-screen@!760 gtc:1fr g:25px p:28px 22px justify-items:center
		.universal-qr@!760 w:178px
		.qr-frame@!760 s:178px
		.universal-copy@!760 w:100% maw:520px
		.app-toolbar@!760 flw:wrap p:12px 16px
		.app-strip@!760 order:3 flex-basis:100%; grid-auto-flow:column; grid-template-columns:none; grid-auto-columns:minmax(150px,1fr); overflow-x:auto
		.more-picker@!760 pos:static
		.more-picker .picker-popover@!760 w:auto inset-inline-start:16px inset-inline-end:16px t:calc(100% + 7px)
		.app-profile@!760 gtc:1fr justify-items:center g:22px p:26px 22px ta:center
		.profile-copy@!760 w:100%
		.profile-heading@!760 jc:center
		.device-actions@!760 maw:390px mx:auto ta:start
		.expert-screen@!760 p:28px 22px 32px
		.connect-error@!760 m:14px 16px 0
		.connect-modal .outpost-modal-body@!760 p:0
		.connect-tabs@!500 px:8px
		.connect-tab@!500 g:6px px:8px fs:10px
		.connect-tab outpost-icon@!500 fs:16px
		.connect-modal .outpost-modal-footer@!500 px:14px
		.connect-modal .modal-actions@!500 flw:nowrap g:6px
		.connect-modal .modal-actions .outpost-button@!500 h:42px miw:0 g:6px px:10px fs:13px white-space:nowrap
		.universal-screen@!500 p:22px 16px
		.universal-copy h3@!500 fs:19px
		.link-options@!500 gtc:1fr
		.app-toolbar@!500 flw:nowrap ai:center g:6px p:10px 12px
		.platform-select@!500 fl:0 0 46px
		.more-picker@!500 fl:0 0 46px
		.platform-trigger@!500 s:46px mih:46px d:grid jai:center g:0 p:0
		.more-trigger@!500 s:46px mih:46px d:grid jai:center g:0 p:0
		.platform-trigger .technical d@!500:none
		.more-trigger .more-label d@!500:none
		.toolbar-caret d@!500:none
		.platform-trigger .platform-icon d@!500:block fs@!500:22px
		.more-trigger .mobile-count d@!500:block fs@!500:12px fw@!500:800
		.app-strip@!500 order:0 flex-basis:auto fl:1 1 auto d:flex g:6px ofx:auto
		.app-choice@!500 s:46px mih:46px fl:0 0 46px d:grid gtc:1fr jai:center p:5px
		.app-choice img@!500 s:34px
		.app-choice span d@!500:none

tag outpost-archive-modal
	store = null
	saving = false

	def archive
		return if saving or !store.selected
		saving = true
		store.hold = true
		try
			await store.mutate('DELETE', "/api/v1/connections/{store.selected.id}")
			store.hold = false
			store.close!
		catch issue
			store.error = issue.message
		finally
			store.hold = false
			saving = false
			imba.commit!

	<self.outpost-modal-backdrop role="dialog" aria-modal="true" aria-label=t('connection.delete_title') tabindex="-1" @click.self=store.close>
		<div.outpost-modal>
			<header.outpost-modal-header>
				<span.outpost-modal-mark.danger><outpost-icon name="trash">
				<div>
					<h2> t('connection.delete_title')
					<p> t('connection.delete_hint')
				<button.outpost-modal-close type="button" disabled=saving @click=store.close aria-label=t('action.close')><outpost-icon name="x">
			<div.outpost-modal-body>
				<p> t('connection.delete_description', {name: store.selected and store.selected.name})
				if store.error
					<div.outpost-error> store.error
			<footer.outpost-modal-footer>
				<div.modal-actions>
					<button.outpost-button.quiet type="button" disabled=saving @click=store.close> t('action.cancel')
					<button.outpost-button.danger type="button" disabled=saving @click=archive> saving ? t('connection.deleting') : t('connection.delete')

	css
		.outpost-error margin-top: 14px
