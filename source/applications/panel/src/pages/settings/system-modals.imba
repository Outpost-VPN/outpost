import {t} from '../../locales/i18n.imba'

tag outpost-confirm-modal
	store = null
	saving = false
	error = null
	stage = null
	progress = 0
	active = false
	pollTimer = null
	pollResolve = null
	holding = false

	def mount
		active = true

	def unmount
		active = false
		if pollTimer
			window.clearTimeout(pollTimer)
			pollTimer = null
		if pollResolve
			const done = pollResolve
			pollResolve = null
			done!
		if holding
			store.hold = false
			holding = false

	def pause ms
		return Promise.resolve! unless active
		new Promise do(resolve)
			pollResolve = resolve
			const finish = do
				pollTimer = null
				pollResolve = null
				resolve!
			pollTimer = window.setTimeout(finish, ms)

	get payload
		return store.selected.payload if store.selected and store.selected.payload
		{service: store.selected.name}

	get updating?
		store.confirmation and store.confirmation.action == 'update.apply'

	get notes
		return store.selected.notes if store.selected and store.selected.notes
		[]

	def confirm
		return if saving or !store.confirmation
		const updating = updating?
		const action = store.confirmation.action
		const currentPayload = payload
		const longRunning = updating or action == 'engine.update' or action.startsWith('service.')
		saving = true
		error = null
		if longRunning
			store.hold = true
			holding = true
		if updating
			stage = t('operation.update_verifying')
			progress = 15
		try
			let confirmationId = store.confirmation.confirmationId
			unless confirmationId
				const fresh = await store.api('POST', '/api/v1/operations/preview', {action: action, payload: currentPayload})
				return unless active
				store.confirmation = fresh
				confirmationId = fresh.confirmationId
			let operation = null
			try
				operation = await store.api('POST', '/api/v1/operations/confirm', {confirmationId: confirmationId, action: action, payload: currentPayload})
			catch issue
				if active and store.confirmation
					store.confirmation = {...store.confirmation, confirmationId: null}
				throw issue
			if active and store.confirmation
				store.confirmation = {...store.confirmation, confirmationId: null}
			return unless active
			if updating
				let completed = false
				for attempt in [0 ... 180]
					await pause(750)
					return unless active
					let failure = null
					try
						const state = await store.api('GET', '/api/v1/operations')
						return unless active
						const current = state.operations.find do(item) item.id == operation.id
						if current
							stage = t(current.message) if current.message
							progress = current.progress if current.progress != undefined
							imba.commit!
						failure = t(current.error or 'settings.update.failed') if current and current.status == 'failed'
					catch issue
						return unless active
						# The control plane is expected to disappear briefly during the switch.
						failure = null
					throw new Error(failure) if failure
					try
						const response = await window.fetch('/healthz', {cache: 'no-store', signal: window.AbortSignal.timeout(3000)})
						return unless active
						if response.ok
							const state = await response.json!
							return unless active
							if state.version == currentPayload.version
								completed = true
								break
					catch
						return unless active
						continue
				throw new Error(t('settings.update.restart_wait')) unless completed
			elif action == 'engine.update' or action.startsWith('service.')
				let completed = false
				const limit = action == 'engine.update' ? 240 : 60
				for attempt in [0 ... limit]
					await pause(500)
					return unless active
					let current = null
					try
						const state = await store.api('GET', '/api/v1/operations')
						return unless active
						current = state.operations.find do(item) item.id == operation.id
					catch
						return unless active
						continue
					if current and current.status == 'completed'
						completed = true
						break
					throw new Error(current.error or t('Операция завершилась ошибкой')) if current and current.status == 'failed'
				throw new Error(t('Операция выполняется дольше ожидаемого')) unless completed
			return unless active
			if updating
				store.hold = false
				holding = false
				window.location.reload!
				return
			await store.load!
			return unless active
			if action == 'engine.update' or action.startsWith('service.')
				const system = await store.api('GET', '/api/v1/system')
				return unless active
				store.data.system = system if store.data
			store.hold = false
			holding = false
			store.close!
		catch issue
			error = issue.message if active
		finally
			if holding
				store.hold = false
				holding = false
			if active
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
	active = true
	holding = false
	pollTimer = null
	pollResolve = null

	def unmount
		active = false
		if pollTimer
			window.clearTimeout(pollTimer)
			pollTimer = null
		if pollResolve
			const done = pollResolve
			pollResolve = null
			done!
		if holding
			store.hold = false
			holding = false

	def pause ms
		return Promise.resolve! unless active
		new Promise do(resolve)
			pollResolve = resolve
			const finish = do
				pollTimer = null
				pollResolve = null
				resolve!
			pollTimer = window.setTimeout(finish, ms)

	get passwordBytes
		new window.TextEncoder!.encode(password).length

	get valid?
		!locked or (passwordBytes >= 12 and passwordBytes <= 200 and password == repeat)

	def exportBackup
		return unless valid? and !busy
		const runEpoch = store.epoch
		busy = true
		store.hold = true
		holding = true
		error = null
		try
			const name = "outpost-{crypto.randomUUID!}.{locked ? 'age' : 'tar'}"
			const output = "/var/lib/outpost/backups/{name}"
			const payload = locked ? {output: output, passphrase: password} : {output: output}
			const preview = await store.api('POST', '/api/v1/operations/preview', {action: 'backup.export', payload: payload})
			return if !active or store.epoch != runEpoch or !store.data
			const operation = await store.api('POST', '/api/v1/operations/confirm', {confirmationId: preview.confirmationId, action: 'backup.export', payload: payload})
			return if !active or store.epoch != runEpoch or !store.data
			for attempt in [0 .. 59]
				await pause(500)
				return if !active or store.epoch != runEpoch or !store.data
				let current = null
				try
					const state = await store.api('GET', '/api/v1/operations')
					return if !active or store.epoch != runEpoch or !store.data
					current = state.operations.find(do(item) item.id == operation.id)
				catch
					return if !active or store.epoch != runEpoch or !store.data
					continue
				if current and current.status == 'completed'
					await store.load!
					return if !active or store.epoch != runEpoch or !store.data
					store.hold = false
					holding = false
					window.location.assign("/api/v1/backups/{name}")
					store.close!
					return
				throw new Error(current.error or t('Не удалось создать резервную копию')) if current and current.status == 'failed'
			throw new Error(t('backup.timeout'))
		catch issue
			error = issue.message if active and store.epoch == runEpoch
		finally
			if holding
				store.hold = false
				holding = false
			if active
				busy = false
				imba.commit!

	<self.outpost-modal-backdrop role="dialog" aria-modal="true" aria-label=t('Экспорт резервной копии') tabindex="-1" @click.self=store.close>
		<form.outpost-modal @submit.prevent=exportBackup>
			<header.outpost-modal-header>
				<span.outpost-modal-mark><outpost-icon name="download-simple">
				<div>
					<h2> t('backup.download')
					<p> t('backup.card.subtitle')
				<button.outpost-modal-close type="button" disabled=busy @click=store.close aria-label=t('action.close')><outpost-icon name="x">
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
					<button.outpost-button.quiet type="button" disabled=busy @click=store.close> t('action.cancel')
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
