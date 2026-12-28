import {tokenScopes} from '@outpost/shared/api-scopes'
import './mcp.imba'
import {t} from '../../locales/i18n.imba'

tag outpost-confirm-modal
	store = null
	saving = false
	error = null
	stage = null
	progress = 0

	get payload
		return store.selected.payload if store.selected and store.selected.payload
		{service: store.selected.name}

	get updating?
		store.confirmation and store.confirmation.action == 'update.apply'

	get notes
		return store.selected.notes if store.selected and store.selected.notes
		[]

	def confirm
		const updating = updating?
		const action = store.confirmation.action
		const longRunning = updating or action == 'engine.update' or action.startsWith('service.')
		saving = true
		error = null
		if longRunning
			store.hold = true
		if updating
			stage = t('operation.update_verifying')
			progress = 15
		try
			const operation = await store.api('POST', '/api/v1/operations/confirm', {confirmationId: store.confirmation.confirmationId, action: action, payload: payload})
			if updating
				let completed = false
				for attempt in [0 ... 180]
					await new Promise(do(resolve) setTimeout(resolve, 750))
					let failure = null
					try
						const state = await store.api('GET', '/api/v1/operations')
						const current = state.operations.find do(item) item.id == operation.id
						if current
							stage = t(current.message) if current.message
							progress = current.progress if current.progress != undefined
							imba.commit!
						failure = current.error or t('Операция завершилась ошибкой') if current and current.status == 'failed'
					catch issue
						# The control plane is expected to disappear briefly during the switch.
						failure = null
					throw new Error(failure) if failure
					try
						const response = await window.fetch('/healthz', {cache: 'no-store', signal: window.AbortSignal.timeout(3000)})
						if response.ok
							const state = await response.json!
							if state.version == payload.version
								completed = true
								break
					catch
						continue
				throw new Error(t('settings.update.restart_wait')) unless completed
			elif action == 'engine.update' or action.startsWith('service.')
				let completed = false
				const limit = action == 'engine.update' ? 240 : 60
				for attempt in [0 ... limit]
					await new Promise(do(resolve) setTimeout(resolve, 500))
					let current = null
					try
						const state = await store.api('GET', '/api/v1/operations')
						current = state.operations.find do(item) item.id == operation.id
					catch
						continue
					if current and current.status == 'completed'
						completed = true
						break
					throw new Error(current.error or t('Операция завершилась ошибкой')) if current and current.status == 'failed'
				throw new Error(t('Операция выполняется дольше ожидаемого')) unless completed
			if updating
				store.hold = false
				window.location.reload!
				return
			await store.load!
			if action == 'engine.update' or action.startsWith('service.')
				store.data.system = await store.api('GET', '/api/v1/system')
			store.hold = false
			store.close!
		catch issue
			error = issue.message
		finally
			store.hold = false if longRunning
			saving = false
			imba.commit!

	<self.outpost-modal-backdrop role="dialog" aria-modal="true" aria-label=store.confirmation.preview.title tabindex="-1" @click.self=store.close>
		<div.outpost-modal>
			<header.outpost-modal-header>
				<span.outpost-modal-mark><outpost-icon name="check-circle">
				<div>
					<h2> store.confirmation.preview.title
					<p> updating? ? t('settings.update.confirm') : t('Подтвердите выполнение операции.')
				<button.outpost-modal-close type="button" disabled=saving @click=store.close aria-label=t('action.close')><outpost-icon name="x">
			<div.outpost-modal-body>
				if updating? and !saving
					<section.update-release-notes>
						<strong> t('settings.update.whats_new', {version: payload.version})
						if notes.length
							<ul>
								for note in notes
									<li> note
						else
							<p> t('settings.update.notes_fallback')
					for item in (store.confirmation.preview.changes or [])
						<p.update-interruption> item
				elif !updating?
					const changes = store.confirmation.preview.changes or []
					if changes.length > 1
						<ul.confirm-changes>
							for item in changes
								<li> item
					elif changes.length == 1
						<p> changes[0]
				if updating? and saving
					<div.update-work role="status" aria-live="polite">
						<div>
							<outpost-icon name="spinner-gap">
							<span> stage
						<progress value=progress max="100" aria-label=stage>
				if error
					<div.outpost-error [mt:16px]> error
			<footer.outpost-modal-footer>
				<div.modal-actions>
					<button.outpost-button.quiet type="button" disabled=saving @click=store.close> t('action.cancel')
					<button.outpost-button type="button" disabled=saving @click=confirm>
						<outpost-icon name=(saving ? 'spinner-gap' : 'check')>
						<span> saving and updating? ? t('settings.update.working') : updating? ? t('settings.update.install') : t('action.confirm')

	css self
		.update-release-notes d:grid g:12px
		.update-release-notes strong fs:13px c:var(--outpost-text)
		.update-release-notes ul d:grid g:8px m:0 padding-inline-start:20px c:var(--outpost-text) fs:13px lh:1.45
		.update-release-notes p m:0 c:var(--outpost-muted) fs:13px lh:1.45
		.confirm-changes d:grid g:8px m:0 padding-inline-start:20px c:var(--outpost-text) fs:13px lh:1.45
		.update-interruption mt:18px c:var(--outpost-muted) fs:12px lh:1.45
		.update-work d:grid g:10px mt:18px p:14px rd:10px bgc:var(--outpost-soft) c:var(--outpost-text)
		.update-work > div d:flex ai:center g:9px fs:12px fw:650 lh:1.4
		.update-work outpost-icon.ph-spinner-gap c:var(--outpost-brand) fs:17px animation:spin 1s linear infinite
		.update-work progress w:100% h:6px accent-color:var(--outpost-brand)
		.outpost-modal-footer .outpost-button outpost-icon.ph-spinner-gap animation:spin 1s linear infinite

tag outpost-backup-modal
	store = null
	locked = true
	password = ''
	repeat = ''
	busy = false
	error = null

	get passwordBytes
		new window.TextEncoder!.encode(password).length

	get valid?
		!locked or (passwordBytes >= 12 and passwordBytes <= 200 and password == repeat)

	def exportBackup
		return unless valid?
		busy = true
		store.hold = true
		error = null
		try
			const name = "outpost-{crypto.randomUUID!}.{locked ? 'age' : 'tar'}"
			const output = "/var/lib/outpost/backups/{name}"
			const payload = locked ? {output: output, passphrase: password} : {output: output}
			const preview = await store.api('POST', '/api/v1/operations/preview', {action: 'backup.export', payload: payload})
			const operation = await store.api('POST', '/api/v1/operations/confirm', {confirmationId: preview.confirmationId, action: 'backup.export', payload: payload})
			for attempt in [0 .. 59]
				await new Promise(do(resolve) setTimeout(resolve, 500))
				let current = null
				try
					const state = await store.api('GET', '/api/v1/operations')
					current = state.operations.find(do(item) item.id == operation.id)
				catch
					continue
				if current and current.status == 'completed'
					await store.load!
					store.hold = false
					window.location.assign("/api/v1/backups/{name}")
					store.close!
					return
				throw new Error(current.error or t('Не удалось создать резервную копию')) if current and current.status == 'failed'
			throw new Error(t('Резервная копия создаётся дольше ожидаемого. Проверьте операции в Системе.'))
		catch issue
			error = issue.message
		finally
			store.hold = false
			busy = false
			imba.commit!

	<self.outpost-modal-backdrop role="dialog" aria-modal="true" aria-label=t('Экспорт резервной копии') tabindex="-1" @click.self=store.close>
		<form.outpost-modal @submit.prevent=exportBackup>
			<header.outpost-modal-header>
				<span.outpost-modal-mark><outpost-icon name="download-simple">
				<div>
					<h2> t('backup.download')
					<p> t('backup.card.subtitle')
				<button.outpost-modal-close type="button" @click=store.close aria-label=t('action.close')><outpost-icon name="x">
			<div.outpost-modal-body>
				<p> t('backup.includes')
				<div.backup-domain>
					<outpost-icon name="link-simple">
					<span> t('backup.domain', {domain: store.data.system.domain})
				<label.protect>
					<input type="checkbox" bind=locked autofocus>
					<span>
						<strong> t('Защитить копию паролем')
						<small> t('Рекомендуется: в архиве находятся ключи и данные подключений.')
				if locked
					<div.modal-form>
						<label.outpost-field>
							<span> t('Пароль')
							<input type="password" bind=password autocomplete="new-password" placeholder=t('Не менее 12 символов')>
						<label.outpost-field>
							<span> t('Повторите пароль')
							<input type="password" bind=repeat autocomplete="new-password">
				elif !locked
					<div.backup-warning>
						<outpost-icon name="warning-circle">
						<span> t('Копия без пароля не зашифрована. Любой, у кого окажется файл, сможет получить доступ к её содержимому.')
				if locked and password and passwordBytes < 12
					<div.outpost-error> t('Минимум 12 символов')
				elif locked and password and passwordBytes > 200
					<div.outpost-error> t('Максимум 200 байт')
				elif locked and repeat and password != repeat
					<div.outpost-error> t('Пароли не совпадают')
				elif error
					<div.outpost-error role="alert"> error
				elif busy
					<p.modal-status aria-live="polite"> locked ? t('Создаём зашифрованную копию…') : t('Создаём резервную копию…')
				if locked
					<p.password-note>
						<outpost-icon name="key">
						<span> t('backup.password_note')
			<footer.outpost-modal-footer>
				<div.modal-actions>
					<button.outpost-button.quiet type="button" @click=store.close> t('action.cancel')
					<button.outpost-button type="submit" disabled=(busy or !valid?)> busy ? t('Создаём…') : t('Создать и скачать')

	css self
		.backup-domain d:grid gtc:20px minmax(0,1fr) ai:start g:10px mt:18px p:12px 14px rd:10px bgc:var(--outpost-success-soft) c:var(--outpost-text) fs:12px lh:1.45
		.backup-domain outpost-icon mt:1px c:var(--outpost-success) fs:18px
		.protect d:grid gtc:20px minmax(0,1fr) ai:start g:11px mt:22px p:14px bd:1px solid var(--outpost-line) rd:11px bgc:var(--outpost-soft) cursor:pointer
		.protect input s:18px mt:1px accent-color:var(--outpost-brand)
		.protect strong, .protect small d:block
		.protect strong c:var(--outpost-text) fs:14px fw:700
		.protect small mt:5px c:var(--outpost-muted) fs:12px fw:500 lh:1.4
		.modal-form mt:16px
		.modal-form input bd:1px solid blue2 bgc:var(--outpost-white) bxs:0 1px 2px black/5
		.modal-form input@focus bc:var(--outpost-brand) bxs:0 0 0 3px blue1
		.outpost-error mt:14px
		.backup-warning d:grid gtc:20px minmax(0,1fr) ai:start g:10px mt:16px p:12px 14px rd:10px bgc:var(--outpost-soft) c:var(--outpost-muted) fs:12px lh:1.45
		.backup-warning outpost-icon mt:1px c:var(--outpost-warning) fs:18px
		.modal-status mt:16px c:var(--outpost-muted) fs:13px
		.password-note d:flex ai:flex-start g:8px mt:14px c:var(--outpost-muted) fs:11px lh:1.45
		.password-note outpost-icon mt:1px fl:0 0 auto c:var(--outpost-brand) fs:14px

tag outpost-domain-modal
	store = null
	error = null

	def reload
		error = null
		try
			store.selected = {payload: {}}
			store.confirmation = await store.api('POST', '/api/v1/operations/preview', {action: 'nginx.reload', payload: {}})
			store.open('confirm')
		catch issue
			error = issue.message
			imba.commit!

	<self.outpost-modal-backdrop role="dialog" aria-modal="true" aria-label=t('Домен и TLS') tabindex="-1" @click.self=store.close>
		<div.outpost-modal.domain-modal>
			<header.outpost-modal-header>
				<span.outpost-modal-mark><outpost-icon name="globe">
				<div>
					<h2> t('Домен и TLS')
					<p> t('Публичный адрес и сертификат сервера.')
				<button.outpost-modal-close type="button" @click=store.close aria-label=t('action.close')><outpost-icon name="x">
			<div.outpost-modal-body>
				<p> t('Публичный адрес задаётся при установке сервера. Здесь можно проверить текущую конфигурацию Nginx и перечитать её без остановки прокси-движков.')
				<div.domain-facts>
					<div><span> t('Домен'); <strong.technical> store.data.system.domain
					<div><span> 'TLS'; <strong.success> store.data.system.tls.status == 'valid' ? t('Действителен') : t('Требует проверки')
				if error
					<div.outpost-error role="alert" [mt:14px]> error
			<footer.outpost-modal-footer>
				<div.modal-actions>
					<button.outpost-button.quiet type="button" @click=store.close> t('Закрыть')
					<button.outpost-button type="button" @click=reload> t('Проверить Nginx')

	css self
		.domain-modal w:min(620px,100%)
		.domain-facts mt:22px bd:1px solid var(--outpost-line) rd:10px of:hidden
		.domain-facts > div mih:58px d:flex ai:center jc:space-between g:20px p:0 15px bdt:1px solid var(--outpost-line) c:var(--outpost-muted) fs:14px
		.domain-facts > div@first-child bdt:0
		.domain-facts strong c:var(--outpost-text)
		.domain-facts strong.success c:var(--outpost-success)

tag outpost-token-modal
	store = null
	name = 'Codex MCP'
	access = 'manage'
	created = null
	busy = false
	copied = false
	error = null

	get permissions
		tokenScopes[access]

	get summary
		return t('network.token.read') if access == 'read'
		t('network.token.manage')

	def create
		busy = true
		error = null
		try
			created = await store.api('POST', '/api/v1/tokens', {
				name: name
				scopes: permissions
			})
			await store.load!
			await store.secure!
		catch issue
			error = issue.message
		finally
			busy = false
			imba.commit!

	def copy
		try
			await window.navigator.clipboard.writeText(created.token)
			copied = true
		catch issue
			error = issue.message
		imba.commit!

	<self.outpost-modal-backdrop role="dialog" aria-modal="true" aria-label=t('API-токен') tabindex="-1" @click.self=store.close>
		<div.outpost-modal.token-modal>
			<header.outpost-modal-header>
				<span.outpost-modal-mark .success=created>
					<outpost-icon name=(created ? 'check' : 'key')>
				<div>
					<h2> created ? t('Токен готов') : t('Создать токен')
					<p> created ? t('Скопируйте токен — после закрытия он исчезнет.') : t('Токен для приложения или автоматизации.')
				<button.outpost-modal-close type="button" @click=store.close aria-label=t('action.close')><outpost-icon name="x">
			if created
				<div.outpost-modal-body>
					<div.token-label>
						<span> t('Ваш токен')
						<small> t('Показывается один раз')
					<div.token-secret>
						<code> created.token
						<button.token-copy type="button" @click=copy aria-label=(copied ? t('Токен скопирован') : t('Скопировать токен')) title=(copied ? t('Скопировано') : t('Скопировать'))>
							<outpost-icon name=(copied ? 'check' : 'copy')>
					<div.token-reminder.outpost-inline-note>
						<outpost-icon name=(access == 'read' ? 'eye' : 'wrench')>
						<span> summary
					<outpost-mcp-connection>
				<footer.outpost-modal-footer>
					<div.modal-actions>
						<button.outpost-button type="button" @click=store.close> t('Готово')
			else
				<div.outpost-modal-body>
					<div.modal-form>
						<label.outpost-field>
							<span> t('Название')
							<input bind=name autofocus autocomplete="off" placeholder=t('Например, Codex MCP')>
						<fieldset.access-options>
							<legend> t('Доступ')
							<div.access-grid>
								<label.access-option .selected=(access == 'read')>
									<span.access-icon><outpost-icon name="eye">
									<span.access-copy>
										<strong> t('Только чтение')
										<small> t('Состояние, трафик, подключения и маршруты без изменений')
									<input type="radio" bind=access value="read">
								<label.access-option .selected=(access == 'manage')>
									<span.access-icon><outpost-icon name="wrench">
									<span.access-copy>
										<strong> t('Управление')
										<small> t('Подключения и секретные ссылки, маршруты и подтверждаемые операции')
									<input type="radio" bind=access value="manage">
					if error
						<div.outpost-error role="alert" [mt:14px]> error
				<footer.outpost-modal-footer>
					<div.modal-actions>
						<button.outpost-button.quiet type="button" @click=store.close> t('action.cancel')
						<button.outpost-button type="button" disabled=(busy or !name.trim!) @click=create>
							<outpost-icon name=(busy ? 'spinner-gap' : 'key')>
							<span> busy ? t('Создаём…') : t('Создать токен')

	css self
		.token-modal w:min(540px,100%)
		.token-reminder p:12px 13px rd:10px fs:12px lh:1.45
		.access-options miw:0 m:0 p:0 bd:0
		.access-options legend mb:8px c:var(--outpost-muted) fs:13px fw:650
		.access-grid d:grid gtc:repeat(2,minmax(0,1fr)) g:10px
		.access-option d:grid gtc:34px minmax(0,1fr) 18px ai:start g:10px p:12px bd:1px solid var(--outpost-line) rd:11px bgc:var(--outpost-white) cursor:pointer tween:border-color 160ms ease, background-color 160ms ease
		.access-option.selected bc:var(--outpost-brand) bgc:var(--outpost-soft)
		.access-icon s:34px d:grid ja:center rd:9px bgc:var(--outpost-auth-start) c:var(--outpost-brand) fs:16px
		.access-copy strong, .access-copy small d:block
		.access-copy strong c:var(--outpost-text) fs:12px
		.access-copy small mt:4px c:var(--outpost-muted) fs:11px fw:500 lh:1.4
		.access-option input s:17px mt:8px accent-color:var(--outpost-brand)
		.token-label d:flex ai:baseline jc:space-between g:12px mb:8px
		.token-label span c:var(--outpost-text) fs:13px fw:700
		.token-label small c:var(--outpost-muted) fs:11px
		.token-secret d:grid gtc:minmax(0,1fr) 34px ai:center g:8px padding-block:8px padding-inline:14px 8px bd:1px solid var(--outpost-line) rd:11px bgc:var(--outpost-soft)
		.token-secret code min-width:0 c:var(--outpost-navy) font-family:"SFMono-Regular", "SF Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace; font-variant-ligatures:none fs:13px lh:1.45 white-space:nowrap ofx:auto
		.token-copy s:34px d:grid ja:center p:0 bd:1px solid blue2 rd:9px bgc:var(--outpost-white) c:var(--outpost-brand) cursor:pointer tween:background-color 160ms ease, border-color 160ms ease
		.token-copy@hover bgc:var(--outpost-auth-start) bc:var(--outpost-brand)
		.token-copy > outpost-icon fs:15px
		.token-reminder mt:12px bgc:var(--outpost-auth-start) c:var(--outpost-muted)
		.token-reminder > outpost-icon c:var(--outpost-brand) fs:16px
		.outpost-modal-footer .outpost-button outpost-icon.ph-spinner-gap animation:spin 1s linear infinite
		@media(max-width: 520px)
			.access-grid gtc:1fr
			.token-secret code white-space:normal word-break:break-all
