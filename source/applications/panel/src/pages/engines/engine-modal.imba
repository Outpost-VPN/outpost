import {engines as definitions} from '@outpost/shared/engines'
import {t} from '../../locales/i18n.imba'

tag outpost-code-editor
	syntax = 'yaml'
	change = null
	view = null
	active = false

	def mount
		active = true
		const {createCodeEditor} = await import('../../code-editor.ts')
		return unless active
		view = createCodeEditor({
			parent: self
			doc: data or ''
			syntax: syntax == 'json' ? 'json' : 'yaml'
			ariaLabel: t('Редактор конфигурации {format}', {format: syntax == 'json' ? 'JSON' : 'YAML'})
			onChange: do(next)
				data = next
				change(data) if change
				imba.commit!
		})

	def unmount
		active = false
		view.destroy! if view
		view = null

	<self dir="ltr">

	css self
		d:block mih:220px bd:1px solid var(--outpost-line) rd:11px bgc:white of:hidden

global css
	outpost-code-editor
		.cm-editor h:clamp(220px, 45vh, 420px) bgc:white c:var(--outpost-text) fs:13px
		.cm-editor.cm-focused outline:none
		.cm-scroller of:auto lh:1.55 font-family:"SFMono-Regular", "SF Mono", ui-monospace, Menlo, Monaco, Consolas, "Liberation Mono", monospace; font-variant-ligatures:none
		.cm-content, .cm-line font-family:inherit
		.cm-gutters bgc:var(--outpost-soft) c:#8A97AD border-right:1px solid var(--outpost-line)
		.cm-activeLine, .cm-activeLineGutter bgc:#F4F7FC
		.cm-content p:12px 0
		.cm-line px:12px
		.cm-matchingBracket bgc:#E6EEFF c:var(--outpost-brand) ol:1px solid #9FC0F7 rd:3px
		.cm-nonmatchingBracket bgc:#FFF0F0 c:#C43228
		.cm-lintRange-error, .cm-lintPoint-error text-decoration-color:#D63C32
		.cm-tooltip-lint p:9px 11px fs:12px

tag outpost-engine-modal
	store = null
	engine = ''
	template = ''
	preset = null
	preview = null
	busy = false
	checking = false
	show = false
	stamp = 0

	def setup
		engine = store.selected.engine
		preset = store.selected.preset
		template = preset and ['available','conflict'].includes(preset.status) ? preset.template : store.selected.template

	def mount
		check!

	def unmount
		stamp++

	get waiting? do busy or checking
	get changed? do !waiting? and preview and preview.valid and (preview.changed !== undefined ? preview.changed : preview.diff != t('Без изменений'))
	get blocked? do !changed?
	get lines do (preview and preview.diff or '').split('\n')

	def edit value
		template = value
		check!

	def check
		const current = ++stamp
		checking = true
		show = false
		imba.commit!
		await new Promise do(resolve) window.setTimeout(resolve, 350)
		return if current != stamp
		try
			const result = await store.api('POST', '/api/v1/engines/configurations/preview', {engine: engine, template: template})
			preview = result if current == stamp
		catch issue
			preview = {valid: false, errors: [issue.message]} if current == stamp
		finally
			if current == stamp
				checking = false
				imba.commit!

	def diff
		return unless changed?
		show = true

	def apply
		return unless changed?
		stamp++
		busy = true
		store.hold = true
		checking = false
		try
			preview = await store.api('POST', '/api/v1/engines/configurations/preview', {engine: engine, template: template})
			return if !preview.valid
			await store.api('POST', '/api/v1/engines/configurations/apply', {engine: engine, template: template})
			await store.load!
			store.hold = false
			store.close!
		catch issue
			preview = {valid: false, errors: [issue.message]}
		finally
			store.hold = false
			busy = false
			imba.commit!

	<self.outpost-modal-backdrop role="dialog" aria-modal="true" aria-label=t('Конфигурация прокси-движка') tabindex="-1" @click.self=store.close>
		<div.outpost-modal.engine-modal>
			<header.outpost-modal-header>
				<span.outpost-modal-mark><outpost-icon name="code">
				<div>
					<h2> t('Конфигурация {engine}', {engine: definitions[engine].name})
					<p> t('Проверка шаблона выполняется во время ввода.')
				<button.outpost-modal-close type="button" disabled=busy @click=store.close aria-label=t('action.close')><outpost-icon name="x">
			<div.outpost-modal-body>
				if preset and preset.status == 'conflict'
					<div.outpost-error.editor-error aria-live="polite">
						<strong> t('Новый системный пресет пересекается с пользовательскими изменениями.')
						<span> preset.conflicts.map(do(item) item.path).join(', ')
				elif preset and preset.status == 'invalid'
					<div.outpost-error.editor-error aria-live="polite"> preset.errors.join('\n')
				elif preset and preset.status == 'available'
					<div.validation-state.validation-ok>
						<outpost-icon name="git-merge">
						<span> t('Пользовательские изменения совмещены с новым системным пресетом.')
				<div.outpost-field.raw-field>
					<div.editor-head>
						<span> t('Шаблон')
						<small> t('{format} · Enter сохраняет отступ · Tab — 2 пробела', {format: definitions[engine].format})
					<outpost-code-editor bind=template syntax=definitions[engine].format.toLowerCase! change=(do(value) edit(value))>
				if checking
					<div.validation-state.validation-checking aria-live="polite">
						<outpost-icon name="spinner-gap">
						<span> t('Проверяем конфигурацию…')
				elif preview
					if preview.valid
						<div.validation-state.validation-ok>
							<outpost-icon name="check-circle">
							<span> t('Синтаксис и защищённые блоки корректны')
					else
						<div.outpost-error.editor-error aria-live="polite"> preview.errors.join('\n')
			<footer.outpost-modal-footer>
				<div.modal-actions.engine-actions>
					<button.outpost-button.secondary.diff-button type="button" disabled=!changed? @click=diff> t('Показать diff')
					<button.outpost-button.quiet type="button" disabled=busy @click=store.close> t('action.cancel')
					<button.outpost-button type="button" disabled=blocked? @click=apply> t('Применить')
		if show
			<global @keydown.esc=(show = false)>
			<div.diff-backdrop @click.self=(show = false)>
				<div.outpost-modal.diff-modal role="dialog" aria-modal="true" aria-labelledby="engine-diff-title">
					<header.outpost-modal-header>
						<span.outpost-modal-mark><outpost-icon name="git-diff">
						<div>
							<h2#engine-diff-title> t('Изменения конфигурации')
							<p> t('Сравнение с текущей активной конфигурацией')
						<button.outpost-modal-close type="button" @click=(show = false) aria-label=t('action.close')><outpost-icon name="x">
					<div.outpost-modal-body>
						<pre.engine-diff>
							for line in lines
								<span.diff-line .removed=(line.startsWith('- ')) .added=(line.startsWith('+ '))> line or ' '
					<footer.outpost-modal-footer>
						<div.modal-actions>
							<button.outpost-button type="button" @click=(show = false)> t('Закрыть')

	css
		.engine-modal width: min(980px, calc(100vw - 40px))
		.raw-field display: grid; gap: 8px
		.editor-head d:flex ai:center jc:space-between g:18px
		.editor-head > span c:var(--outpost-text) fs:13px fw:650
		.editor-head small c:var(--outpost-muted) fs:11px fw:500
		.validation-state d:flex ai:center g:8px mt:14px lh:1 white-space:nowrap
		.validation-state > outpost-icon s:16px d:grid ja:center fl:0 0 16px fs:16px lh:1
		.validation-state span d:block lh:1.35
		.validation-checking c:var(--outpost-muted)
		.validation-checking > outpost-icon animation:spin 1s linear infinite
		.validation-ok color: #159447
		.editor-error mt:14px white-space:pre-wrap
		.engine-actions .diff-button margin-inline-end:auto
		.engine-actions button@disabled pe:none cursor:default tween:none
		.diff-backdrop pos:fixed inset-block:0 inset-inline:0 zi:220 d:grid place-items:center p:24px bgc:black/24 backdrop-filter:blur(3px)
		.diff-modal w:min(760px, calc(100vw - 48px))
		.engine-diff mah:min(56vh, 520px) m:0 py:10px of:auto rd:9px bgc:#0E172B c:#DDE7F7 font:12px/1.55 "SFMono-Regular", "SF Mono", ui-monospace, Menlo, Monaco, Consolas, monospace white-space:pre
		.diff-line d:block miw:max-content px:16px py:2px
		.diff-line.removed bgc:red5/18 c:red1
		.diff-line.added bgc:green5/18 c:green1
		@media(max-width: 680px)
			.editor-head ai:flex-start fld:column g:4px
			.validation-state span white-space:normal
			.engine-actions flw:wrap
			.engine-actions .diff-button w:100% margin-inline-end:0
